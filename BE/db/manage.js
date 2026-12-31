const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pool, transaction } = require('../data/supabase');
const seed = require('./seed');
async function migrate(client) {
  await client.query('CREATE SCHEMA IF NOT EXISTS retail');
  await client.query('REVOKE ALL ON SCHEMA retail FROM PUBLIC');
  await client.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz DEFAULT now())',
  );
  const migrations = [
    '../schema.sql',
    ...fs
      .readdirSync(path.join(__dirname, 'migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => 'migrations/' + f),
  ];
  for (const file of migrations) {
    const sql = fs.readFileSync(path.join(__dirname, file), 'utf8').replaceAll('\r\n', '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const version = file === '../schema.sql' ? '001_schema.sql' : path.basename(file);
    const previous = await client.query('SELECT checksum FROM schema_migrations WHERE version=$1', [version]);
    if (previous.rowCount) {
      if (previous.rows[0].checksum !== checksum) throw new Error('Migration changed: ' + version);
      continue;
    }
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations(version,checksum) VALUES ($1,$2)', [version, checksum]);
    console.log('Applied', version);
  }
}
async function verify(client) {
  const {
    rows: [result],
  } = await client.query(`SELECT
 (SELECT count(*) FROM stores) stores,(SELECT count(*) FROM products) products,
 (SELECT count(*) FROM users) users,(SELECT count(*) FROM employees) employees,
 (SELECT count(*) FROM inventory) inventory,(SELECT count(*) FROM orders) orders,
 (SELECT count(*) FROM order_items) items,(SELECT count(*) FROM stock_movements) movements,
 (SELECT count(*) FROM orders o LEFT JOIN
 (SELECT order_id,sum(quantity::bigint*unit_price) total FROM order_items GROUP BY order_id) t
 ON t.order_id=o.id WHERE o.total_amount+o.discount IS DISTINCT FROM t.total) bad_totals,
 (SELECT count(*) FROM inventory i LEFT JOIN
 (SELECT store_id,product_id,sum(quantity) total FROM stock_movements GROUP BY store_id,product_id) m
 USING(store_id,product_id) WHERE i.current_stock<>coalesce(m.total,0)) bad_stock`);
  console.table(result);
  if (+result.bad_stock || +result.bad_totals) throw new Error('Reconciliation failed');
}
async function run(command, small) {
  await transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(12804261)');
    if (command === 'status') {
      const installed = (await client.query("SELECT to_regclass('retail.schema_migrations') AS name")).rows[0]
        .name;
      if (!installed) return console.log('Not initialized');
      return console.table((await client.query('SELECT version,applied_at FROM schema_migrations')).rows);
    }
    if (['migrate', 'setup', 'localize'].includes(command)) await migrate(client);
    if (command === 'localize') await require('./localize')(client);
    if (['setup', 'seed'].includes(command)) await seed(client, small);
    if (['setup', 'seed', 'verify', 'localize'].includes(command)) await verify(client);
  });
}
if (require.main === module) {
  run(process.argv[2], process.argv.includes('--small'))
    .catch((err) => {
      const reason =
        err.code === '28P01'
          ? '28P01: Check the Session pooler username and database password in BE/.env. URL-encode the password once.'
          : err.code || err.message;
      console.error('Database setup failed', reason);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
module.exports = run;
