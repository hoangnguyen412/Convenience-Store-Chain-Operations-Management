const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');

test('Phase 1 on a fresh local PostgreSQL database', { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(
    ['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.endsWith('_test'),
    'Use a disposable local *_test database',
  );
  process.env.DATABASE_URL = url.href;
  for (const key of ['JWT_SECRET', 'SEED_ADMIN_PASSWORD', 'SEED_MANAGER_PASSWORD', 'SEED_STAFF_PASSWORD']) {
    process.env[key] = randomBytes(32).toString('hex');
  }
  const { pool } = require('../data/supabase');
  t.after(() => pool.end());
  const run = require('../db/manage');
  assert.equal(
    (await pool.query("SELECT to_regnamespace('retail') AS schema")).rows[0].schema,
    null,
    'Use an empty database',
  );
  await run('setup', true);
  await run('setup', true);
  const server = require('../server').listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  async function call(path, status, session = {}, body, method = body ? 'POST' : 'GET') {
    const headers = { 'Content-Type': 'application/json' };
    if (session.token) headers.Authorization = 'Bearer ' + session.token;
    if (session.cookie) headers.Cookie = session.cookie;
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      headers,
      method,
      body: JSON.stringify(body),
    });
    assert.equal(response.status, status, method + ' ' + path + ' returned ' + response.status);
    const data = response.status === 204 ? {} : await response.json();
    if (response.headers.has('set-cookie')) data.cookie = response.headers.get('set-cookie').split(';')[0];
    return data;
  }
  const login = (name, password, status = 200) =>
    call('/auth/login', status, {}, { email: name + '@example.test', password });
  await call('/health/db', 200);
  await call('/employees', 401, {}, {});
  await login('admin', 'wrong', 401);
  const admin = await login('admin', process.env.SEED_ADMIN_PASSWORD);
  const manager = await login('manager1', process.env.SEED_MANAGER_PASSWORD);
  const staff = await login('staff1', process.env.SEED_STAFF_PASSWORD);
  assert.equal((await call('/auth/me', 200, admin)).user.role, 'admin');
  await call('/work/accounts',403,manager);
  const {employees:available}=await call('/work/accounts',200,admin);
  const password=randomBytes(16).toString('hex');
  await call('/work/accounts',200,admin,{employee_id:available[0].id,email:'hired@example.test',password});
  const hire=await login('hired',password);
  await call('/products',403,hire);
  await call('/auth/password',204,hire,{currentPassword:password,newPassword:password+'a'},'PATCH');
  await call('/products',200,await login('hired',password+'a'));
  await call('/work/catalog',403,staff);
  await call('/branches', 403, staff);
  await call('/sales', 403, staff);
  await call('/products?store_id=2', 403, manager);
  await call('/products/1/stock', 403, staff, { quantity: 1 }, 'PUT');
  await call('/employees', 200, manager);
  await call('/dashboard', 200, manager);
  for (const period of ['daily', 'weekly', 'monthly']) {
    await call('/sales?period=' + period, 200, admin);
    await call('/sales/by-branch?period=' + period, 200, admin);
  }
  const product = (await call('/products?store_id=1', 200, admin))[0];
  assert.ok(product.threshold > 0);
  const privateFields = ['threshold', 'stock_threshold', 'cost'];
  const received = await call('/products/' + product.id + '/stock', 200, manager, { quantity: 2 }, 'PUT');
  for (const session of [manager, staff]) {
    const list = await call('/products', 200, session);
    const detail = await call('/products/' + product.id, 200, session);
    const { alerts } = await call('/inventory/alerts', 200, session);
    for (const item of [...list, ...alerts, detail, received.product]) {
      assert.ok(item.status);
      for (const field of privateFields) assert.equal(Object.hasOwn(item, field), false);
    }
  }
  const employees = await call('/employees', 200, manager);
  await call('/employees/' + employees[0].id, 200, manager, { shift: 'morning' }, 'PUT');
  await login('manager1', process.env.SEED_MANAGER_PASSWORD);
  const line = { product_id: product.id, quantity: 1 };
  await call('/orders', 403, staff, { store_id: 2, items: [line] });
  await call('/orders', 409, staff, {
    store_id: 1,
    items: [line, { product_id: 999999, quantity: 1 }],
  });
  await call('/orders', 201, staff, { store_id: 1, items: [line] });
  assert.equal((await call('/products/' + product.id, 200, staff)).current_stock, product.current_stock + 1);
  await call('/orders', 200, staff);
  const expired = require('jsonwebtoken').sign(
    { sub: String(staff.user.id), sid: require('jsonwebtoken').decode(staff.token).sid },
    process.env.JWT_SECRET,
    { expiresIn: -1 },
  );
  await call('/auth/me', 401, { token: expired });
  const refreshed = await call('/auth/refresh', 200, staff, {});
  await call('/auth/refresh', 401, staff, {});
  await call('/auth/logout', 204, refreshed, {});
  await call('/auth/me', 401, staff);
  const newPassword = randomBytes(20).toString('hex');
  await call('/auth/password', 403, admin, { currentPassword: 'wrong', newPassword }, 'PATCH');
  await call(
    '/auth/password',
    400,
    admin,
    {
      currentPassword: process.env.SEED_ADMIN_PASSWORD,
      newPassword: process.env.SEED_ADMIN_PASSWORD,
    },
    'PATCH',
  );
  await call('/auth/me', 200, admin);
  await call(
    '/auth/password',
    204,
    admin,
    { currentPassword: process.env.SEED_ADMIN_PASSWORD, newPassword },
    'PATCH',
  );
  await call('/auth/me', 401, admin);
  await login('admin', process.env.SEED_ADMIN_PASSWORD, 401);
  await login('admin', newPassword);
  await pool.query("UPDATE users SET is_active=false WHERE email='manager1@example.test'");
  await call('/auth/me', 401, manager);
  await login('manager1', process.env.SEED_MANAGER_PASSWORD, 401);

  await run('verify');
});
