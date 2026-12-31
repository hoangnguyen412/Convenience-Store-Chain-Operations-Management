const { fail, positive } = require('./work');
async function lock(c, s, p) {
  const {
    rows: [row],
  } = await c.query(
    'SELECT i.current_stock FROM inventory i JOIN stores s ON s.id=i.store_id JOIN products p ON p.id=i.product_id WHERE i.store_id=$1 AND i.product_id=$2 AND s.is_active AND p.base_id IS NULL FOR UPDATE OF i',
    [s, p],
  );
  if (!row) fail(409, 'Choose an active branch and a base unit');
  return row.current_stock;
}
async function move(c, s, p, qty, user, kind = 'adjustment', order = null) {
  if (!qty) return;
  await c.query(
    'UPDATE inventory SET current_stock=current_stock+$3,updated_at=now() WHERE store_id=$1 AND product_id=$2',
    [s, p, qty],
  );
  await c.query(
    'INSERT INTO stock_movements(store_id,product_id,quantity,created_by,kind,order_id) VALUES($1,$2,$3,$4,$5,$6)',
    [s, p, qty, user, kind, order],
  );
}
// Stock from before batch tracking is the unallocated balance, consumed last.
async function take(c, s, p, quantity) {
  const stock = await lock(c, s, p);
  const { rows } = await c.query(
    'SELECT id,code,remaining,made::text,expiry::text,expiry<current_date expired FROM lots WHERE store_id=$1 AND product_id=$2 AND remaining>0 ORDER BY expiry NULLS LAST,id FOR UPDATE',
    [s, p],
  );
  const free = stock - rows.reduce((n, r) => n + r.remaining, 0);
  let left = quantity;
  const parts = [];
  for (const lot of rows) {
    if (!left) break;
    if (lot.expired) continue;
    const qty = Math.min(left, lot.remaining);
    await c.query('UPDATE lots SET remaining=remaining-$1 WHERE id=$2', [qty, lot.id]);
    parts.push({ id: lot.id, qty, code: lot.code, made: lot.made, expiry: lot.expiry });
    left -= qty;
  }
  if (left > free) fail(409, 'Insufficient unexpired stock');
  if (left) parts.push({ qty: left });
  return parts;
}
async function restore(c, s, p, parts, qty, skip = 0) {
  await lock(c, s, p);
  for (const lot of parts) {
    const used = Math.min(skip, lot.qty);
    skip -= used;
    const n = Math.min(qty, lot.qty - used);
    if (n && lot.id) {
      if (
        !(
          await c.query(
            'UPDATE lots SET remaining=remaining+$1 WHERE id=$2 AND store_id=$3 AND product_id=$4',
            [n, lot.id, s, p],
          )
        ).rowCount
      )
        await c.query(
          'INSERT INTO lots(store_id,product_id,code,made,expiry,remaining) VALUES($1,$2,$3,$4,$5,$6)',
          [s, p, lot.code, lot.made, lot.expiry, n],
        );
    }
    qty -= n;
  }
  if (qty) fail(409, 'Missing allocation');
}
async function sale(c, store, items) {
  if (!store || !Array.isArray(items) || !items.length || items.length > 500)
    fail(400, 'Store and items required');
  const quantities = new Map();
  for (const i of items) {
    const id = positive(i?.product_id);
    quantities.set(id, positive((quantities.get(id) || 0) + positive(i.quantity)));
  }
  const { rows } = await c.query(
    'SELECT id,price,name,coalesce(base_id,id) base,factor FROM products WHERE id=ANY($1) AND active ORDER BY base,id FOR SHARE',
    [[...quantities.keys()]],
  );
  if (rows.length !== quantities.size) fail(409, 'Unavailable product');
  const deductions = new Map();
  let total = 0;
  for (const line of rows) {
    line.qty = quantities.get(line.id);
    total += line.qty * line.price;
    const n = positive(line.qty * line.factor);
    // Reserve the aggregate once even if the cart mixes packs and single units.
    deductions.set(line.base, positive((deductions.get(line.base) || 0) + n));
  }
  if (!Number.isSafeInteger(total)) fail(400, 'Invalid total');
  for (const [base, qty] of deductions) {
    const parts = await take(c, store, base, qty);
    for (const line of rows.filter((r) => r.base === base)) {
      let remaining = line.qty * line.factor;
      line.parts = [];
      while (remaining) {
        const part = parts[0],
          n = Math.min(part.qty, remaining);
        line.parts.push({ ...part, qty: n });
        remaining -= n;
        part.qty -= n;
        if (!part.qty) parts.shift();
      }
    }
  }
  return { lines: rows, total, deductions };
}
module.exports = { lock, take, move, restore, sale };
