const router = require('express').Router();
const bcrypt = require('bcrypt');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const { pool, transaction } = require('../data/supabase');
const { getClaims, sign, authenticate, fail, validUser, audit } = require('../middleware/auth');
const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/api/auth',
};
const digest = (value) => createHash('sha256').update(value).digest('hex');
function cookieHash(req) {
  const cookie = req.headers.cookie?.split(/; */).find((value) => value.startsWith('retail_refresh='));
  return digest(cookie?.slice('retail_refresh='.length) || '');
}
const attempts = rateLimit({
  windowMs: 900000,
  limit: 15,
  skipSuccessfulRequests: true,
  message: { error: 'Too many attempts. Try again later.' },
});
function sendSession(res, user, id, refresh) {
  res.cookie('retail_refresh', refresh, { ...cookieOptions, maxAge: 7 * 86400000 });
  res.json({ user, token: sign(user, id) });
}
router.post('/login', attempts, async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || Buffer.byteLength(password) > 72)
    fail(400, 'Check email and password');
  const {
    rows: [account],
  } = await pool.query('SELECT id,password_hash FROM users WHERE email=$1', [
    email.trim().toLowerCase(),
  ]);
  if (!account || !(await bcrypt.compare(password, account.password_hash)))
    fail(401, 'Invalid credentials');
  const id = randomUUID();
  const refresh = randomBytes(32).toString('hex');
  const user = await transaction(async (client) => {
    const {
      rows: [current],
    } = await client.query(validUser + ' AND u.id=$1 AND u.password_hash=$2 FOR UPDATE OF u', [
      account.id,
      account.password_hash,
    ]);
    if (!current) fail(401, 'Account unavailable');
    await client.query('DELETE FROM sessions WHERE user_id=$1 AND expires_at<=now()', [current.id]);
    await client.query("INSERT INTO sessions(id,user_id,refresh_hash,expires_at) VALUES ($1,$2,$3,now()+interval '7 days')", [
      id,
      current.id,
      digest(refresh),
    ]);
    await audit(client, current.id, 'login');
    return current;
  });
  sendSession(res, user, id, refresh);
});
router.post('/refresh', async (req, res) => {
  const claims = getClaims(req, true);
  const refresh = randomBytes(32).toString('hex');
  const session = await transaction(async (client) => {
    const {
      rows: [row],
    } = await client.query(
      `UPDATE sessions SET refresh_hash=$1,expires_at=now()+interval '7 days'
    WHERE refresh_hash=$2 AND expires_at>now() RETURNING id,user_id`,
      [digest(refresh), cookieHash(req)],
    );
    if (!row || (claims && claims.sid !== row.id)) fail(401, 'Session expired');
    const {
      rows: [user],
    } = await client.query(validUser + ' AND u.id=$1', [row.user_id]);
    if (!user) fail(401, 'Account unavailable');
    return { user, id: row.id };
  });
  sendSession(res, session.user, session.id, refresh);
});
router.post('/logout', async (req, res) => {
  const claims = getClaims(req, true);
  if (claims)
    await pool.query('DELETE FROM sessions WHERE id=$1 AND user_id=$2', [claims.sid, claims.sub]);
  else await pool.query('DELETE FROM sessions WHERE refresh_hash=$1', [cookieHash(req)]);
  res.clearCookie('retail_refresh', cookieOptions).sendStatus(204);
});
router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));
router.get('/profile', authenticate, (req, res) => res.json({ profile: req.user }));
router.patch('/password', authenticate, attempts, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (
    typeof currentPassword !== 'string' ||
    typeof newPassword !== 'string' ||
    newPassword.length < 12 ||
    Buffer.byteLength(newPassword) > 72
  )
    fail(400, 'Use 12 characters or more, up to 72 bytes');
  await transaction(async (client) => {
    const {
      rows: [row],
    } = await client.query('SELECT password_hash FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
    if (!(await bcrypt.compare(currentPassword, row.password_hash))) fail(403, 'Current password is incorrect');
    if (currentPassword === newPassword) fail(400, 'Choose a different password');
    await client.query('UPDATE users SET must_change=false,password_hash=$1 WHERE id=$2', [
      await bcrypt.hash(newPassword, 12),
      req.user.id,
    ]);
    await client.query('DELETE FROM sessions WHERE user_id=$1', [req.user.id]);
    await audit(client, req.user.id, 'password_changed');
  });
  res.clearCookie('retail_refresh', cookieOptions).sendStatus(204);
});
module.exports = router;
