const fs = require('node:fs');
const path = require('node:path');
const { gzipSync, gunzipSync } = require('node:zlib');
const { fingerprint, projections } = require('./legacy-check');
const { stores } = require('./vietnam');

// This is a one-off conversion for the original July–December 2026 fixture only.
const baseline = {
  stores: '605c330029ce622e06c441348cc6e2267b3862d39abe7ac8b911634e51381e14',
  users: '33735e8be54a7e0c487668f26822d3d2d68c9819a083cf338c397d3812d97ca1',
  employees: 'a1a8db2816defaf61522067e3946e87dc1e7d3b25825be7daad8b16364fa1752',
  categories: '96f06b2030ea1cfa990897580c70d95791a6d510fb67d3aac23b965bf1a9ec2f',
  products: '0e4cd15e8d358e2a406f03dc4027859e8ca32b2d2e89b91ba748af0ef43976e7',
  inventory: 'fae87699f7b0edfce953ba8c6d6bc86741d44509859908368f9f845660b97e37',
  orders: 'd0492521f1c8bd7079aa71564c274d021d8b05bd701961d6de3cacd21d80d145',
  order_items: '77e7c917d609b0b60a5185aa6196402b38e9eb5363c23de7fcd01af5c83be389',
  stock_movements: '1cae48f98675ac7f076b0ca2e542b8ac61b692a8fdfb2b2959bba8e44edad96f',
};
async function localize(client) {
  const {
    rows: [seed],
  } = await client.query('SELECT name FROM seed_runs');
  if (seed?.name === 'vn-full') return;
  if (seed?.name !== 'full') throw Error('Expected the original full dataset.');
  await client.query(
    'LOCK TABLE stores,employees,users,products,categories,inventory,orders,order_items,stock_movements IN SHARE ROW EXCLUSIVE MODE NOWAIT',
  );
  const actual = await fingerprint(client);
  for (const table of Object.keys(baseline)) {
    if (actual[table] !== baseline[table])
      throw Error('Dataset differs in ' + table + '. Conversion cancelled.');
  }
  // Retain complete affected tables and just the names/IDs of accounts, never credentials.
  const snapshot = {};
  for (const table of [...Object.keys(projections), 'seed_runs']) {
    const fields = table === 'users' ? 'id,full_name' : '*';
    snapshot[table] = (await client.query('SELECT ' + fields + ' FROM ' + table)).rows;
  }
  const dir = path.resolve(__dirname, '../../.local-backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'before-vn-' + Date.now() + '.json.gz');
  const bytes = Buffer.from(JSON.stringify(snapshot));
  fs.writeFileSync(file, gzipSync(bytes), { flag: 'wx', mode: 0o600 });
  if (!gunzipSync(fs.readFileSync(file)).equals(bytes)) throw Error('Could not verify backup');
  console.log('Verified backup', file);
  for (const [i, s] of stores.entries()) {
    await client.query('UPDATE stores SET name=$1,address=$2,manager=$3 WHERE id=$4', [
      s.name,
      s.address,
      s.team[0],
      i + 1,
    ]);
  }
  await client.query("UPDATE users SET full_name='Nguyễn Minh Khôi' WHERE role='admin'");
  await client.query(
    'DELETE FROM stock_movements; DELETE FROM order_items; DELETE FROM orders; DELETE FROM inventory',
  );
  await require('./seed').populate(client, false);
  await client.query(
    'DELETE FROM categories c WHERE NOT EXISTS (SELECT 1 FROM products WHERE category_id=c.id)',
  );
  await client.query("UPDATE seed_runs SET name='vn-full',created_at=now() WHERE name='full'");
}
module.exports = localize;
