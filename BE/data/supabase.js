const { Pool } = require('pg');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

function connectionOptions() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Set DATABASE_URL in BE/.env first.');
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('Invalid DATABASE_URL');
  }
  if (!['postgresql:', 'postgres:'].includes(url.protocol))
    throw new Error('Expected a PostgreSQL connection string.');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.port === '6543') throw new Error('Use Supabase Session pooler on port 5432.');
  for (const key of ['ssl', 'sslmode', 'sslrootcert', 'sslkey', 'sslcert', 'options'])
    url.searchParams.delete(key);
  const supabaseHost = url.hostname.endsWith('.pooler.supabase.com') || url.hostname.endsWith('.supabase.co');
  const ca = process.env.DATABASE_CA_FILE || (supabaseHost && path.join(__dirname, 'prod-ca-2021.crt'));
  return {
    connectionString: url.toString(),
    max: 5,
    connectionTimeoutMillis: 10000,
    ssl: local ? false : { rejectUnauthorized: true, ...(ca && { ca: fs.readFileSync(ca, 'utf8') }) },
    onConnect: async (client) => {
      await client.query("SET search_path TO retail; SET TIME ZONE 'Asia/Ho_Chi_Minh'");
    },
  };
}
const pool = new Pool(connectionOptions());
pool.on('error', (err) => console.error('PostgreSQL connection error', err.code));
async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
module.exports = { pool, transaction };
