const router = require('express').Router();
const { pool, transaction } = require('../data/supabase');
const { positive, scope, fail, audit } = require('../middleware/auth');
router.get(['/', '/:id'], async (req, res) => {
  const id = req.params.id ? positive(req.params.id) : null;
  const result = await pool.query(
    `SELECT e.*,s.name AS store_name FROM employees e JOIN stores s ON s.id=e.store_id
 WHERE ($1::int IS NULL OR e.store_id=$1) AND ($2::int IS NULL OR e.id=$2) ORDER BY e.id`,
    [scope(req, req.query.store_id), id],
  );
  if (id && !result.rowCount) fail(404, 'Employee not found');
  res.json(id ? result.rows[0] : result.rows);
});
async function save(req, res) {
  const id = req.params.id ? positive(req.params.id) : null;
  const { email, full_name, role, shift, store_name, store_id, is_active } = req.body || {};
  const employee = await transaction(async (client) => {
    await client.query("SELECT set_config('retail.actor',$1,true)", [String(req.user.id)]);
    let store = scope(req, store_id);
    if (store_name) {
      const {
        rows: [branch],
      } = await client.query('SELECT id FROM stores WHERE name=$1 AND is_active', [store_name]);
      if (!branch) fail(400, 'Unknown store');
      store = scope(req, branch.id);
    }
    const active = req.method === 'DELETE' ? false : is_active;
    const result = id
      ? await client.query(
          `UPDATE employees SET email=coalesce(lower($1),email),full_name=coalesce($2,full_name),
   role=coalesce($3,role),shift=coalesce($4,shift),store_id=coalesce($5,store_id),is_active=coalesce($6,is_active)
   WHERE id=$7 AND ($8::int IS NULL OR store_id=$8) RETURNING *`,
          [email, full_name, role, shift, store, active, id, req.user.store_id],
        )
      : await client.query(
          `INSERT INTO employees(email,full_name,role,shift,store_id)
   VALUES (lower($1),$2,$3,$4,$5) RETURNING *`,
          [email, full_name, role, shift || 'morning', store],
        );
    const row = result.rows[0];
    if (!row) fail(404, 'Employee not found');
    if (row.user_id) {
      const {
        rows: [user],
      } = await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [row.user_id]);
      if (
        req.user.role !== 'admin' &&
        (user.role !== (row.role === 'cashier' ? 'staff' : row.role) || active === false)
      )
        fail(403, 'Only admins manage login access');
      await client.query(
        `UPDATE users SET full_name=$1,role=$2,store_id=$3,is_active=is_active AND $4 WHERE id=$5`,
        [
          row.full_name,
          row.role === 'cashier' ? 'staff' : row.role,
          row.store_id,
          row.is_active,
          row.user_id,
        ],
      );
      if (!row.is_active || row.store_id !== user.store_id || row.role !== user.role)
        await client.query('DELETE FROM sessions WHERE user_id=$1', [row.user_id]);
    }
    await audit(client, req.user.id, 'employee:' + row.id + ':' + req.method);
    return row;
  });
  res.status(id ? 200 : 201).json({ employee });
}
router.post('/', save);
router.put('/:id', save);
router.delete('/:id', save);
module.exports = router;
