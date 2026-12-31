const { createHmac, timingSafeEqual } = require('node:crypto');
const { fail, amount, positive } = require('./work');
const { transaction } = require('../data/supabase');
async function points(c, o, qty, reason) {
  if (!o.customer_id || !qty) return;
  const add = (n, expiry) =>
    c.query('INSERT INTO point_log(customer_id,order_id,points,reason,expires_at) VALUES($1,$2,$3,$4,$5)', [
      o.customer_id,
      o.id,
      n,
      reason,
      expiry,
    ]);
  await c.query('SELECT id FROM customers WHERE id=$1 FOR UPDATE', [o.customer_id]);
  if (qty > 0) {
    const expires = new Date(Date.now() + 365 * 86400000);
    expires.setUTCHours(0, 0, 0, 0);
    return add(qty, expires);
  }
  const { rows } = await c.query(
    'SELECT expires_at,sum(points)::int balance FROM point_log WHERE customer_id=$1 AND expires_at>now() GROUP BY expires_at HAVING sum(points)>0 ORDER BY expires_at',
    [o.customer_id],
  );
  for (const row of rows) {
    const n = Math.min(-qty, row.balance);
    await add(-n, row.expires_at);
    qty += n;
    if (!qty) return;
  }
  if (reason === 'redeem') fail(409, 'Insufficient points');
  await add(qty, null);
}
async function quote(c, b, store, lines, total) {
  let member = null,
    promo = null,
    discount = 0;
  if (b.customer_id) {
    const id = positive(b.customer_id);
    await c.query('SELECT id FROM customers WHERE id=$1 FOR UPDATE', [id]);
    member = (await c.query('SELECT * FROM members WHERE id=$1', [id])).rows[0];
    if (!member) fail(400, 'Customer not found');
  }
  if (b.code) {
    promo = (
      await c.query(
        `SELECT * FROM promotions WHERE code=upper(trim($1)) AND active AND current_date BETWEEN starts AND ends AND extract(hour FROM now())>=start_hour AND extract(hour FROM now())<end_hour AND (store_id IS NULL OR store_id=$2) FOR UPDATE`,
        [b.code, store],
      )
    ).rows[0];
    if (!promo || total < promo.minimum) fail(409, 'Voucher unavailable or minimum not met');
    const {
      rows: [used],
    } = await c.query(
      "SELECT count(*) uses,count(*) filter(where customer_id=$2) personal FROM orders WHERE promotion_id=$1 AND status='completed' AND payment IN ('paid','pending')",
      [promo.id, member?.id],
    );
    if (
      (promo.max_uses && +used.uses >= promo.max_uses) ||
      (promo.per_customer && (!member || +used.personal >= promo.per_customer))
    )
      fail(409, 'Voucher limit reached or membership required');
    const matched = lines.filter((l) => !promo.product_id || l.id === promo.product_id);
    const eligible = matched.reduce((n, l) => n + l.qty * l.price, 0);
    if (promo.kind === 'percent') discount = (eligible * promo.value) / 100;
    if (promo.kind === 'fixed') discount = Math.min(eligible, promo.value);
    if (promo.kind === 'three_for_two')
      discount = matched.reduce((n, l) => n + Math.floor(l.qty / 3) * l.price, 0);
    if (promo.kind === 'combo') {
      const other = lines.find((l) => l.id === promo.second_id);
      if (other && matched.length)
        discount =
          Math.min(other.qty, matched[0].qty) * Math.min(promo.value, matched[0].price + other.price);
    }
    if (promo.kind === 'expiry') {
      const {
        rows: [day],
      } = await c.query('SELECT (current_date+2)::text AS limit_date');
      for (const l of matched)
        discount +=
          (Math.floor(
            l.parts.filter((p) => p.expiry && p.expiry <= day.limit_date).reduce((n, p) => n + p.qty, 0) /
              l.factor,
          ) *
            l.price *
            promo.value) /
          100;
    }
    if (!discount) fail(409, 'No eligible items for this voucher');
  } else if (member) discount = (total * { Member: 0, Silver: 2, Gold: 5, Platinum: 8 }[member.tier]) / 100;
  const redeemed = amount(b.points || 0);
  if (redeemed && (!member || redeemed > member.points)) fail(409, 'Insufficient points');
  discount = Math.floor(discount) + redeemed * 1000;
  if (discount >= total) fail(400, 'Keep at least 1 VND payable');
  const due = total - discount;
  let cumulative = 0,
    allocated = 0;
  for (const line of lines) {
    cumulative += line.qty * line.price;
    const target = Number((BigInt(cumulative) * BigInt(due)) / BigInt(total));
    line.net = target - allocated;
    allocated = target;
  }
  return { discount, due, customer: member?.id, promotion: promo?.id, redeemed };
}
function signature(params) {
  const query = new URLSearchParams(
    Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ).toString();
  return { query, hash: createHmac('sha512', process.env.VNP_HASH_SECRET).update(query).digest('hex') };
}
function paymentUrl(o, ip) {
  if (!process.env.VNP_TMN_CODE || !process.env.VNP_HASH_SECRET || !process.env.VNP_RETURN_URL)
    fail(503, 'Configure VNPay sandbox credentials in BE/.env');
  const date = (t) =>
    new Date(+new Date(o.created_at) + 7 * 3600000 + t).toISOString().slice(0, 19).replace(/\D/g, '');
  const { query, hash } = signature({
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: process.env.VNP_TMN_CODE,
    vnp_Amount: String(BigInt(o.total_amount) * 100n),
    vnp_CurrCode: 'VND',
    vnp_TxnRef: String(o.id),
    vnp_OrderInfo: 'CS Order ' + o.id,
    vnp_OrderType: 'other',
    vnp_Locale: 'vn',
    vnp_ReturnUrl: process.env.VNP_RETURN_URL,
    vnp_IpAddr: ip.replace('::ffff:', ''),
    vnp_CreateDate: date(0),
    vnp_ExpireDate: date(900000),
  });
  return 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?' + query + '&vnp_SecureHash=' + hash;
}
async function ipn(req, res) {
  const { vnp_SecureHash: hash, ...params } = req.query;
  if (
    !process.env.VNP_HASH_SECRET ||
    !process.env.VNP_TMN_CODE ||
    params.vnp_TmnCode !== process.env.VNP_TMN_CODE ||
    typeof hash !== 'string' ||
    !/^([a-f0-9]{128})$/i.test(hash) ||
    !timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(signature(params).hash, 'hex'))
  )
    return res.json({ RspCode: '97', Message: 'Invalid signature' });
  const code = await transaction(async (c) => {
    const {
      rows: [o],
    } = await c.query("SELECT * FROM orders WHERE id=$1 AND method='vnpay' FOR UPDATE", [
      positive(params.vnp_TxnRef),
    ]);
    if (!o) return '01';
    if (String(BigInt(o.total_amount) * 100n) !== params.vnp_Amount) return '04';
    if (o.payment !== 'pending' || o.status !== 'completed') return '02';
    const ok = params.vnp_ResponseCode === '00' && params.vnp_TransactionStatus === '00';
    if (ok && !params.vnp_TransactionNo) return '99';
    await c.query(
      'UPDATE orders SET payment=$1,payment_ref=$2,paid_at=CASE WHEN $3 THEN now() END WHERE id=$4',
      [ok ? 'paid' : 'failed', ok ? params.vnp_TransactionNo : null, ok, o.id],
    );
    if (ok) await points(c, o, Math.floor(o.total_amount / 10000), 'sale');
    return '00';
  });
  res.json({ RspCode: code, Message: code === '00' ? 'Confirmed' : 'Not applied' });
}
module.exports = { points, quote, paymentUrl, ipn };
