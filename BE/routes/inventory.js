const router = require('express').Router();
const { randomUUID } = require('node:crypto');
const { pool, transaction } = require('../data/supabase');
const { allow, positive, scope, fail, audit } = require('../middleware/auth');
const catalog = `SELECT p.*,c.name category,coalesce(max(i.threshold),p.stock_threshold) AS threshold,
 coalesce(sum(i.available/p.factor),0)::int current_stock
 FROM products p JOIN categories c ON p.category_id=c.id
 LEFT JOIN stock_levels i ON coalesce(p.base_id,p.id)=i.product_id AND ($1::int IS NULL OR i.store_id=$1)
 WHERE ($2::int IS NULL OR p.id=$2) GROUP BY p.id,c.name ORDER BY p.id`;
function status(row, role) {
  const result = {
    ...row,
    status: row.current_stock === 0 ? 'critical' : row.current_stock <= row.threshold ? 'low' : 'ok',
  };
  if (role !== 'admin') {
    delete result.threshold;
    delete result.stock_threshold;
    delete result.cost;
  }
  return result;
}
router.get(['/products', '/products/:id'], async (req, res) => {
  const id = req.params.id ? positive(req.params.id) : null;
  const { rows } = await pool.query(catalog, [scope(req, req.query.store_id), id]);
  if (id && !rows.length) fail(404, 'Product not found');
  res.json(id ? status(rows[0], req.user.role) : rows.map((row) => status(row, req.user.role)));
});
router.get('/inventory/alerts', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT p.*,c.name category,i.threshold,i.available current_stock,i.store_id,s.name store_name
 FROM stock_levels i JOIN products p ON i.product_id=p.id JOIN categories c ON c.id=p.category_id JOIN stores s ON s.id=i.store_id
 WHERE s.is_active AND p.active AND p.base_id IS NULL AND i.available<=i.threshold AND ($1::int IS NULL OR i.store_id=$1) ORDER BY i.store_id,p.id`,
    [scope(req, req.query.store_id)],
  );
  res.json({ alerts: rows.map((row) => status(row, req.user.role)), count: rows.length });
});
router.get('/inventory/receipts', allow('admin', 'manager'), async (req, res) => {
  const { rows } = await pool.query(
    "SELECT m.created_at AS time,s.name AS store,p.name,m.quantity FROM stock_movements m JOIN stores s ON s.id=m.store_id JOIN products p ON p.id=m.product_id WHERE m.kind='receipt' AND ($1::int IS NULL OR m.store_id=$1) ORDER BY m.created_at DESC,m.id DESC LIMIT 20",
    [scope(req, req.query.store_id)],
  );
  res.json(rows);
});
async function receive(client, storeId, id, qty, userId) {
  await require('./stock').lock(client, storeId, id);
  if (!storeId) fail(400, 'Choose a store');
  const result = await client.query(
    `UPDATE inventory SET current_stock=current_stock+$1,updated_at=now()
 WHERE product_id=$2 AND store_id=$3 AND EXISTS(SELECT 1 FROM stores WHERE id=$3 AND is_active)`,
    [positive(qty), id, storeId],
  );
  if (!result.rowCount) fail(404, 'Store or product unavailable');
  await client.query(
    `INSERT INTO stock_movements(store_id,product_id,kind,quantity,created_by)
 VALUES ($1,$2,'receipt',$3,$4)`,
    [storeId, id, qty, userId],
  );
  await audit(client, userId, 'receipt:' + storeId + ':' + id);
}
async function save(req, res) {
  const id = req.params.id ? positive(req.params.id) : null;
  const { name, sku, category, price, threshold, current_stock, store_id } = req.body || {};
  const product = await transaction(async (client) => {
    await client.query("SELECT set_config('retail.actor',$1,true)", [String(req.user.id)]);
    let categoryId;
    if (category) {
      const result = await client.query(
        'INSERT INTO categories(name) VALUES ($1) ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING id',
        [category],
      );
      categoryId = result.rows[0].id;
    }
    const result = id
      ? await client.query(
          `UPDATE products SET name=coalesce($1,name),category_id=coalesce($2,category_id),
   price=coalesce($3,price),stock_threshold=coalesce($4,stock_threshold) WHERE id=$5 RETURNING id`,
          [name, categoryId, price, threshold, id],
        )
      : await client.query(
          `INSERT INTO products(sku,name,category_id,price,stock_threshold) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [sku || randomUUID(), name, categoryId, price, threshold ?? 10],
        );
    if (!result.rowCount) fail(404, 'Product not found');
    const productId = result.rows[0].id;
    if (!id) {
      await client.query('INSERT INTO inventory(store_id,product_id) SELECT id,$1 FROM stores', [
        productId,
      ]);
      if (current_stock) await receive(client, scope(req, store_id), productId, current_stock, req.user.id);
    }
    await audit(client, req.user.id, 'product:' + productId + ':' + req.method);
    return (await client.query(catalog, [scope(req, store_id), productId])).rows[0];
  });
  res.status(id ? 200 : 201).json({ product: status(product, req.user.role) });
}
router.post('/products', allow('admin'), save);
router.put('/products/:id', allow('admin'), save);
router.put('/products/:id/stock', allow('admin', 'manager'), async (req, res) => {
  const id = positive(req.params.id);
  const store = scope(req, req.body?.store_id);
  const product = await transaction(async (client) => {
    await client.query("SELECT set_config('retail.actor',$1,true)", [String(req.user.id)]);
    await receive(client, store, id, req.body?.quantity, req.user.id);
    return (await client.query(catalog, [store, id])).rows[0];
  });
  res.json({ product: status(product, req.user.role) });
});
module.exports = router;
