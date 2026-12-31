const bcrypt = require('bcrypt');
const { stores: branches, catalog } = require('./vietnam');
async function seed(client, small) {
  const name = small ? 'vn-small' : 'vn-full';
  const previous = (await client.query('SELECT name FROM seed_runs')).rows[0];
  if (previous) {
    if (previous.name !== name && previous.name !== name.slice(3))
      throw new Error('Different dataset already installed. Choose a fresh database.');
    console.log('Seed already installed. Keeping existing records.');
    return;
  }
  const existing = await client.query(
    'SELECT 1 FROM stores UNION ALL SELECT 1 FROM users UNION ALL SELECT 1 FROM products LIMIT 1',
  );
  if (existing.rowCount) throw new Error('Seed needs an empty retail database.');
  const stores = small ? branches.slice(0, 2) : branches;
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
 VALUES ('admin@example.test','Nguy\u1ec5n Minh Kh\u00f4i','admin',$1)`,
    [passwords.admin],
  );
  for (const [index, store] of stores.entries()) {
    const manager = store.team[0];
    const {
      rows: [branch],
    } = await client.query('INSERT INTO stores(name,address,manager) VALUES ($1,$2,$3) RETURNING id', [
      store.name,
      store.address,
      manager,
    ]);
    for (let i = 0; i < 6; i++) {
      const role = i === 0 ? 'manager' : 'staff';
      const fullName = store.team[i];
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
  await populate(client, small);
  await client.query('INSERT INTO seed_runs(name) VALUES ($1)', [name]);
}
async function populate(client, small) {
  const people = branches.slice(0, small ? 2 : 5).flatMap((branch, i) =>
    branch.team.map((name, j) => {
      const login = (j === 0 ? 'manager' + (i + 1) : 'staff' + (i * 5 + j)) + '@example.test';
      const parts = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/\u0111/g, 'd')
        .split(' ');
      return {
        name,
        login,
        email:
          parts.at(-1) +
          '.' +
          parts
            .slice(0, -1)
            .map((w) => w[0])
            .join('') +
          '@cschain.example',
        days: (j === 0 ? 900 : 60) + ((i * 137 + j * 53) % 520),
      };
    }),
  );
  await client.query(
    `WITH people AS (SELECT * FROM jsonb_to_recordset($1) t(name text,login text,email text,days int)),
 renamed AS (UPDATE employees e SET full_name=p.name,email=p.email,hired_on=current_date-p.days FROM people p WHERE e.email=p.login RETURNING e.user_id,e.full_name)
 UPDATE users u SET full_name=r.full_name FROM renamed r WHERE u.id=r.user_id`,
    [JSON.stringify(people)],
  );
  const products = catalog(small);
  const categories = [...new Set(products.map((p) => p.category))];
  await client.query('INSERT INTO categories(name) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING', [
    categories,
  ]);
  await client.query(
    `INSERT INTO products(sku,name,category_id,price,cost,stock_threshold,image_cell)
 SELECT p.sku,p.name,c.id,p.price,p.cost,p.threshold,p.image_cell
 FROM jsonb_to_recordset($1) p(sku text,name text,category text,price int,cost int,threshold int,image_cell int)
 JOIN categories c ON c.name=p.category ORDER BY p.sku ON CONFLICT(sku) DO UPDATE SET name=excluded.name,category_id=excluded.category_id,price=excluded.price,cost=excluded.cost,stock_threshold=excluded.stock_threshold,image_cell=excluded.image_cell`,
    [JSON.stringify(products)],
  );
  await client.query(
    `CREATE TEMP TABLE sample_days ON COMMIT DROP AS
 SELECT coalesce($1::date,current_date-1)-i AS day FROM generate_series(0,$2::int-1) i`,
    [process.env.SEED_END_DATE || null, small ? 7 : 365],
  );
  await client.query(
    require('node:fs').readFileSync(require('node:path').join(__dirname, 'sales-seed.sql'), 'utf8'),
  );
  await require('./reorder')(client,products.map(p=>p.sku));
}
module.exports = seed;
module.exports.populate = populate;
