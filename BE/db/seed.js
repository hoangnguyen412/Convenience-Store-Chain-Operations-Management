const bcrypt = require('bcrypt');
const categories = [
  'Beverage',
  'Food',
  'Snack',
  'Personal Care',
  'Spice',
  'Household',
  'Dairy',
  'Bakery',
  'Frozen',
  'Fruit',
];
const items = [
  'Tea',
  'Rice bowl',
  'Crackers',
  'Soap',
  'Pepper',
  'Tissues',
  'Milk',
  'Bread',
  'Dumplings',
  'Apples',
];
const districts = ['Riverside', 'Central', 'West Park', 'Lakeview', 'East Gate'];
const brands = ['Lotus', 'Meadow', 'Harbor', 'Elm', 'Sunrise'];
async function seed(client, small) {
  const name = small ? 'small' : 'full';
  const previous = (await client.query('SELECT name FROM seed_runs')).rows[0];
  if (previous) {
    if (previous.name !== name)
      throw new Error('Different dataset already installed. Choose a fresh database.');
    console.log('Seed already installed. Keeping existing records.');
    return;
  }
  const existing = await client.query(
    'SELECT 1 FROM stores UNION ALL SELECT 1 FROM users UNION ALL SELECT 1 FROM products LIMIT 1',
  );
  if (existing.rowCount) throw new Error('Seed needs an empty retail database.');
  const stores = small ? districts.slice(0, 2) : districts;
  const passwords = {};
  for (const role of ['admin', 'manager', 'staff']) {
    const key = 'SEED_' + role.toUpperCase() + '_PASSWORD';
    const password = process.env[key];
    if (!password || password.length < 12 || Buffer.byteLength(password) > 72)
      throw new Error('Check ' + key + ' in BE/.env');
    passwords[role] = await bcrypt.hash(password, 12);
  }
  await client.query(
    `INSERT INTO users(email,full_name,role,password_hash)
 VALUES ('admin@example.test','Chain Admin','admin',$1)`,
    [passwords.admin],
  );
  for (const [index, store] of stores.entries()) {
    const manager = 'Manager ' + (index + 1);
    const {
      rows: [branch],
    } = await client.query('INSERT INTO stores(name,address,manager) VALUES ($1,$2,$3) RETURNING id', [
      store,
      index + 1 + ' Market Street',
      manager,
    ]);
    for (let i = 0; i < 6; i++) {
      const role = i === 0 ? 'manager' : 'staff';
      const fullName = i === 0 ? manager : store + ' Associate ' + i;
      const email = (i === 0 ? 'manager' + (index + 1) : 'staff' + (index * 5 + i)) + '@example.test';
      let userId = null;
      if (i === 0 || (index === 0 && i === 1)) {
        const user = await client.query(
          `INSERT INTO users(email,full_name,role,store_id,password_hash)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [email, fullName, role, branch.id, passwords[role]],
        );
        userId = user.rows[0].id;
      }
      await client.query(
        `INSERT INTO employees(full_name,email,store_id,role,shift,user_id)
       VALUES ($1,$2,$3,$4,$5,$6)`,
        [fullName, email, branch.id, role, ['morning', 'afternoon', 'evening'][i % 3], userId],
      );
    }
  }
  const products = [];
  for (const [index, category] of categories.entries()) {
    for (let variant = 0; variant < (small ? 2 : 20); variant++) {
      const price = 5000 + ((index * 11 + variant * 7) % 36) * 1000;
      products.push({
        category,
        sku: 'SKU-' + String(products.length + 1).padStart(4, '0'),
        name: brands[variant % 5] + ' ' + items[index] + ' ' + (Math.floor(variant / 5) + 1),
        price,
        cost: Math.round(price * 0.7),
        threshold: 8 + index,
      });
    }
  }
  await client.query('INSERT INTO categories(name) SELECT unnest($1::text[])', [categories]);
  await client.query(
    `INSERT INTO products(sku,name,category_id,price,cost,stock_threshold)
 SELECT p.sku,p.name,c.id,p.price,p.cost,p.threshold
 FROM jsonb_to_recordset($1) p(sku text,name text,category text,price int,cost int,threshold int)
 JOIN categories c ON c.name=p.category ORDER BY p.sku`,
    [JSON.stringify(products)],
  );
  await client.query(
    `CREATE TEMP TABLE sample_days ON COMMIT DROP AS
 SELECT coalesce($1::date,current_date-1)-i AS day FROM generate_series(0,$2::int-1) i`,
    [process.env.SEED_END_DATE || null, small ? 7 : 180],
  );
  await client.query(
    require('node:fs').readFileSync(require('node:path').join(__dirname, 'sales-seed.sql'), 'utf8'),
  );
  await client.query('INSERT INTO seed_runs(name) VALUES ($1)', [name]);
}
module.exports = seed;
