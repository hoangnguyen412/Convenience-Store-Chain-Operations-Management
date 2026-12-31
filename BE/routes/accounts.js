const bcrypt = require('bcrypt');
const { get, post, all, txt, email, positive, fail } = require('./work');
const { randomUUID } = require('node:crypto');
const sharp = require('sharp');
async function image(value) {
  if (!value) return value === '' ? null : undefined;
  if (typeof value !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(value))
    fail(400, 'Upload a PNG, JPEG or WebP');
  try {
    const photo = await sharp(Buffer.from(value.split(',')[1], 'base64'), { limitInputPixels: 20000000 })
      .rotate()
      .resize(700, 700, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    if (photo.length > 1048576) fail(400, 'Image too large');
    return photo;
  } catch {
    fail(400, 'Invalid or oversized image');
  }
}
async function saveImage(c, input, avatar = false) {
  const data = await image(input);
  if (!data) return data;
  if (avatar) return 'data:image/webp;base64,' + data.toString('base64');
  const id = randomUUID();
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { createClient } = require('@supabase/supabase-js');
    const { storage } = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    const bucket = 'retail-products';
    const { data: existing } = await storage.getBucket(bucket);
    if (!existing) {
      const { error } = await storage.createBucket(bucket, {
        public: true,
        allowedMimeTypes: ['image/webp'],
        fileSizeLimit: 1048576,
      });
      if (error) fail(502, 'Cannot create product bucket');
    } else if (!existing.public) fail(409, 'Configure retail-products as a public product-only bucket');
    const file = id + '.webp';
    const { error } = await storage.from(bucket).upload(file, data, { contentType: 'image/webp' });
    if (error) fail(502, 'Storage upload failed');
    return storage.from(bucket).getPublicUrl(file).data.publicUrl;
  }
  await c.query('INSERT INTO media VALUES ($1,$2)', [id, data]);
  return '/media/' + id;
}
get('/profile', all, async ({ u, rows, one, req }) => ({
  profile: await one('SELECT full_name,email,phone,avatar FROM users WHERE id=$1', [u.id]),
  sessions: await rows(
    'SELECT id,started_at,expires_at,id=$2 AS current FROM sessions WHERE user_id=$1 AND expires_at>now() ORDER BY started_at DESC',
    [u.id, req.sessionId],
  ),
  logins: await rows(
    "SELECT created_at FROM audit_logs WHERE user_id=$1 AND action='login' ORDER BY created_at DESC LIMIT 20",
    [u.id],
  ),
}));
post('/profile', all, async ({ u, b, one, log, c }) => {
  const avatar = await saveImage(c, b.avatar, true);
  const name = txt(b.full_name),
    address = email(b.email);
  if (address !== u.email) {
    const account = await one('SELECT password_hash FROM users WHERE id=$1 FOR UPDATE', [u.id]);
    if (!(await bcrypt.compare(b.password || '', account.password_hash)))
      fail(403, 'Enter your current password to change email');
  }
  await one(
    'UPDATE users SET full_name=$1,email=$2,phone=$3,avatar=CASE WHEN $4 THEN $5 ELSE avatar END WHERE id=$6 RETURNING id',
    [name, address, b.phone || null, avatar !== undefined, avatar, u.id],
  );
  await c.query('UPDATE employees SET full_name=$1 WHERE user_id=$2', [name, u.id]);
  await log('profile.updated');
});
post('/sessions/revoke', all, async ({ u, req, b, one }) =>
  one('DELETE FROM sessions WHERE user_id=$1 AND id=$2 AND id<>$3 RETURNING id', [
    u.id,
    b.id,
    req.sessionId,
  ]),
);
get('/accounts', 'admin', async ({ rows }) => ({
  accounts: await rows(
    'SELECT u.id,u.full_name,u.email,u.role,s.name branch,u.is_active,u.must_change,(SELECT count(*) FROM sessions WHERE user_id=u.id AND expires_at>now()) sessions FROM users u LEFT JOIN stores s ON u.store_id=s.id ORDER BY u.id',
  ),
  employees: await rows(
    'SELECT id,full_name AS name FROM employees WHERE user_id IS NULL AND is_active ORDER BY full_name',
  ),
}));
post('/accounts', 'admin', async ({ b, u, one, rows, log }) => {
  let id = b.id ? positive(b.id) : null;
  if (u.id === id) fail(403, 'Use your own profile');
  if (!id || b.action === 'reset') {
    if (typeof b.password !== 'string' || b.password.length < 12 || Buffer.byteLength(b.password) > 72)
      fail(400, 'Temporary password must be 12 characters to 72 bytes');
    const hash = await bcrypt.hash(b.password, 12);
    if (!id) {
      const e = await one(
        'SELECT * FROM employees WHERE id=$1 AND is_active AND user_id IS NULL FOR UPDATE',
        [positive(b.employee_id)],
      );
      id = (
        await one(
          'INSERT INTO users(full_name,email,role,password_hash,store_id,must_change) VALUES($1,$2,$3,$4,$5,true) RETURNING id',
          [e.full_name, email(b.email), e.role === 'manager' ? 'manager' : 'staff', hash, e.store_id],
        )
      ).id;
      await rows('UPDATE employees SET user_id=$1 WHERE id=$2', [id, e.id]);
    } else
      await one(
        "UPDATE users SET password_hash=$1,must_change=true WHERE id=$2 AND role<>'admin' RETURNING id",
        [hash, id],
      );
  } else if (['lock', 'unlock'].includes(b.action)) {
    await one(
      "UPDATE users SET is_active=$1 WHERE id=$2 AND role<>'admin' AND ($1=false OR EXISTS(SELECT 1 FROM employees WHERE user_id=$2 AND is_active)) RETURNING id",
      [b.action === 'unlock', id],
    );
  } else fail(400, 'Unknown action');
  await rows('DELETE FROM sessions WHERE user_id=$1', [id]);
  await log('account.' + (b.id ? b.action : 'created'), { id });
});
module.exports = { saveImage };
