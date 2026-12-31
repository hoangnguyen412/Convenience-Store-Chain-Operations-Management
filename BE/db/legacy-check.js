// Compare the untouched 180-day sample against a fresh copy, ignoring sequence order and setup timestamps.
const { createHash } = require('node:crypto');
const projections = {
  stores: 'id,name,address,manager,is_active',
  users: 'id,email,full_name,role,store_id,is_active',
  employees: 'id,user_id,store_id,full_name,email,role,shift,is_active',
  categories: 'id,name',
  products: 'id,sku,name,category_id,cost,price,stock_threshold',
  inventory: 'store_id,product_id,current_stock',
  orders: 'id,store_id,created_by,total_amount,status,created_at',
  order_items: 'order_id,product_id,quantity,unit_price',
  stock_movements: 'store_id,product_id,order_id,created_by,kind,quantity,created_at',
};
async function fingerprint(client) {
  const hashes = {};
  for (const [table, fields] of Object.entries(projections)) {
    const { rows } = await client.query(`SELECT ` + fields + ' FROM ' + table);
    const lines = rows.map((row) => JSON.stringify(row)).sort();
    hashes[table] = createHash('sha256').update(lines.join('\n')).digest('hex');
  }
  return hashes;
}
module.exports = { projections, fingerprint };
