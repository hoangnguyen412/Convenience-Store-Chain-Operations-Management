const router = require('express').Router();
const { pool, transaction } = require('../data/supabase');
const { positive, fail, audit } = require('../middleware/auth');
const fields = `*, CASE WHEN is_active THEN 'active' ELSE 'inactive' END status`;
router.get('/', async (req, res) =>
  res.json((await pool.query('SELECT ' + fields + ' FROM stores ORDER BY id')).rows),
);
router.get('/:id', async (req, res) => {
  const {
    rows: [branch],
  } = await pool.query('SELECT ' + fields + ' FROM stores WHERE id=$1', [positive(req.params.id)]);
  if (!branch) fail(404, 'Branch not found');
  res.json(branch);
});
async function save(req, res) {
  const id = req.params.id ? positive(req.params.id) : null;
  const { name, address, manager, status } = req.body || {};
  if (!id && (!name || !address || !manager)) fail(400, 'Missing branch details');
  if (status != null && !['active', 'inactive'].includes(status)) fail(400, 'Invalid status');
  const active = req.method === 'DELETE' ? false : status == null ? null : status === 'active';
  const branch = await transaction(async (client) => {
    await client.query("SELECT set_config('retail.actor',$1,true)", [String(req.user.id)]);
    const result = id
      ? await client.query(
          `UPDATE stores SET name=coalesce($1,name),address=coalesce($2,address),
   manager=coalesce($3,manager),is_active=coalesce($4,is_active) WHERE id=$5 RETURNING ` + fields,
          [name, address, manager, active, id],
        )
      : await client.query(
          'INSERT INTO stores(name,address,manager) VALUES ($1,$2,$3) RETURNING ' + fields,
          [name, address, manager],
        );
    const row = result.rows[0];
    if (!row) fail(404, 'Branch not found');
    if (!id)
      await client.query('INSERT INTO inventory(store_id,product_id) SELECT $1,id FROM products', [row.id]);
    if (active === false)
      await client.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE store_id=$1)', [
        id,
      ]);
    await audit(client, req.user.id, 'branch:' + row.id + ':' + req.method);
    return row;
  });
  res.status(id ? 200 : 201).json({ branch });
}
router.post('/', save);
router.put('/:id', save);
router.delete('/:id', save);
module.exports = router;
