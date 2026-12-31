const { get, post, all, positive, amount, fail, txt } = require('./work');
get('/customers', all, async ({ rows, q, store, u }) => {
  const id = q.customer_id ? positive(q.customer_id) : null;
  return {
    members: await rows(
      'SELECT * FROM members WHERE ($1::int IS NULL OR id=$1) AND ($2::text IS NULL OR phone=$2) ORDER BY id DESC LIMIT 500',
      [id, q.phone || null],
    ),
    history: id
      ? await rows(
          'SELECT id,created_at,method,payment,total_amount,refunded FROM orders WHERE customer_id=$1 AND ($2::int IS NULL OR store_id=$2) ORDER BY id DESC LIMIT 100',
          [id, store()],
        )
      : [],
    ledger: id
      ? await rows(
          'SELECT id,order_id,points,reason,created_at,expires_at FROM point_log WHERE customer_id=$1 ORDER BY id DESC LIMIT 100',
          [id],
        )
      : [],
    role: u.role,
  };
});
post('/customers', all, async ({ b, one, log }) => {
  const phone = txt(b.phone).replace(/[ .-]/g, '');
  if (!/^0\d{9}$/.test(phone)) fail(400, 'Enter a 10-digit Vietnamese mobile number');
  const member = await one('INSERT INTO customers(name,phone) VALUES($1,$2) RETURNING id', [
    txt(b.name),
    phone,
  ]);
  await log('member.created', member);
  return member;
});
get('/promotions', 'admin', async ({ rows }) => ({
  offers: await rows(
    'SELECT p.*,p.starts::text,p.ends::text,s.name branch,t.name product FROM promotions p LEFT JOIN stores s ON s.id=p.store_id LEFT JOIN products t ON t.id=p.product_id ORDER BY p.id DESC',
  ),
}));
post('/promotions', 'admin', async ({ b, one, log }) => {
  if (b.id) {
    const r = await one('UPDATE promotions SET active=NOT active WHERE id=$1 RETURNING id,active', [
      positive(b.id),
    ]);
    await log('voucher.toggled', r);
    return r;
  }
  const optional = (v) => (v && v !== 'all' ? positive(v) : null);
  const first = optional(b.product_id),
    second = optional(b.second_id);
  if (b.kind === 'combo' && (!first || !second || first === second))
    fail(400, 'Choose two distinct products');
  if (['percent', 'expiry'].includes(b.kind) && positive(b.value) > 100)
    fail(400, 'Percent cannot exceed 100');
  const promo = await one(
    'INSERT INTO promotions(code,kind,value,minimum,starts,ends,start_hour,end_hour,store_id,product_id,second_id,max_uses,per_customer) VALUES(upper($1),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id',
    [
      txt(b.code, 32),
      b.kind,
      b.kind === 'three_for_two' ? 0 : positive(b.value),
      amount(b.minimum || 0),
      b.starts,
      b.ends,
      amount(b.start_hour ?? 0),
      positive(b.end_hour || 24),
      optional(b.store_id),
      first,
      second,
      optional(b.max_uses),
      optional(b.per_customer),
    ],
  );
  await log('voucher.created', promo);
  return promo;
});
get('/holds', all, async ({ rows, u, branch, q }) => ({
  holds: await rows('SELECT id,label,items FROM holds WHERE user_id=$1 AND store_id=$2 ORDER BY id DESC', [
    u.id,
    branch(q.store_id),
  ]),
  bank:
    process.env.BANK_BIN && process.env.BANK_ACCOUNT
      ? { bin: process.env.BANK_BIN, account: process.env.BANK_ACCOUNT }
      : null,
}));
post('/holds', all, async ({ b, u, branch, one }) => {
  if (b.id)
    return one('DELETE FROM holds WHERE id=$1 AND user_id=$2 AND store_id=$3 RETURNING id', [
      positive(b.id),
      u.id,
      branch(b.store_id),
    ]);
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 500) fail(400, 'Invalid cart');
  return one('INSERT INTO holds(user_id,store_id,label,items) VALUES($1,$2,$3,$4) RETURNING id', [
    u.id,
    branch(b.store_id),
    txt(b.label),
    JSON.stringify(b.items.map((i) => ({ id: positive(i.id), quantity: positive(i.quantity) }))),
  ]);
});
