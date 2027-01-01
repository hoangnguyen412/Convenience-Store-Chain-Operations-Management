const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');

test(
  'Retail integration on a fresh local PostgreSQL database',
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const url = new URL(process.env.TEST_DATABASE_URL);
    assert.ok(
      ['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.endsWith('_test'),
      'Use a disposable local *_test database',
    );
    process.env.DATABASE_URL = url.href;
    for (const key of [
      'JWT_SECRET',
      'SEED_ADMIN_PASSWORD',
      'SEED_MANAGER_PASSWORD',
      'SEED_STAFF_PASSWORD',
    ]) {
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
      if (response.headers.has('set-cookie'))
        data.cookie = response.headers.get('set-cookie').split(';')[0];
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
    await call('/work/accounts', 403, manager);
    const { employees: available } = await call('/work/accounts', 200, admin);
    const password = randomBytes(16).toString('hex');
    await call('/work/accounts', 200, admin, {
      employee_id: available[0].id,
      email: 'hired@example.test',
      password,
    });
    const hire = await login('hired', password);
    await call('/products', 403, hire);
    await call(
      '/auth/password',
      204,
      hire,
      { currentPassword: password, newPassword: password + 'a' },
      'PATCH',
    );
    await call('/products', 200, await login('hired', password + 'a'));
    await call('/work/catalog', 403, staff);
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
    assert.equal(
      (await call('/products/' + product.id, 200, staff)).current_stock,
      product.current_stock + 1,
    );
    await call('/orders', 200, staff);
    const work = (path, body, user = admin, status = 200) => call('/work/' + path, status, user, body);
    const supplier = await work('suppliers', { name: 'Local', contact: 'Office', lead_days: 1 });
    const offer = await work('offers', { supplier_id: supplier.id, product_id: 1, cost: 6200 });
    const po = await work('purchasing', { supplier_id: supplier.id, store_id: 1 }, manager);
    const poAction = (action, body = {}, user = admin, status = 200) =>
      work('purchasing', { id: po.id, action, ...body }, user, status);
    const purchaseLine = await poAction('add', { offer_id: offer.id, quantity: 5 });
    await poAction('pending');
    await poAction('approved', {}, manager, 403);
    await poAction('approved');
    await poAction('ordered');
    for (const [accepted, expiry] of [
      [3, '2099-02-01'],
      [2, '2099-01-01'],
    ])
      await poAction('receive', {
        accepted,
        expiry,
        made: '2024-01-01',
        line_id: purchaseLine.id,
        code: expiry,
      });
    await call('/orders', 201, staff, { store_id: 1, items: [{ product_id: 1, quantity: 3 }] });
    const wh = await work('warehouse', undefined, manager);
    assert.equal(wh.lots.length, 1);
    assert.equal(wh.lots[0].remaining, 2);
    const transfer = await work('transfers', { store_id: 1, destination: 2, product_id: 1, quantity: 1 });
    for (const action of ['approve', 'ship', 'receive'])
      await work('transfers', { id: transfer.id, action, received: 1 });
    await work('transfers', { id: transfer.id, action: 'receive', received: 1 }, admin, 409);
    await work('packs', { id: 2, base_id: 1, factor: 6 });
    const first = await call('/products/1', 200, manager);
    await call('/orders', 201, staff, { store_id: 1, items: [{ product_id: 2, quantity: 1 }, line] });
    assert.equal((await call('/products/1', 200, manager)).current_stock, first.current_stock - 7);
    await work('purchasing');
    const open = await work('shifts', { store_id: 1, opening: 500000, register: 'A' });
    const member = await work('customers', { name: 'Member', phone: '0900000000' });
    await work('promotions', {
      code: 'TEST',
      kind: 'percent',
      value: 10,
      starts: '2020-01-01',
      ends: '2099-01-01',
      max_uses: 1,
    });
    const saleBody = {
      store_id: 1,
      items: [{ product_id: 1, quantity: 2 }],
      customer_id: member.id,
      code: 'TEST',
      request_id: require('crypto').randomUUID(),
    };
    const estimate = await call('/orders/quote', 200, admin, saleBody);
    const [a, z] = await Promise.all([1, 2].map(() => call('/orders', 201, admin, saleBody)));
    assert.equal(a.id, z.id);
    assert.equal(a.total_amount, estimate.due);
    await call('/orders', 409, admin, { ...saleBody, request_id: require('crypto').randomUUID() });
    const history = await work('orders?id=' + a.id);
    const ref = await work('returns', {
      order_id: a.id,
      item_id: history.orders[0].items[0].id,
      quantity: 1,
      reason: 'Test',
      resell: true,
    });
    const partial = await work('returns/review', { id: ref.id, action: 'approve' });
    assert.equal(Number(partial.amount), Math.floor(estimate.due / 2));
    await work('returns/review', { id: ref.id, action: 'approve' }, admin, 409);
    const rest = await work('returns', { order_id: a.id, reason: 'Return', resell: true });
    await work('returns/review', { id: rest.id, action: 'approve' });
    const closed = await work('shifts', { id: open.id, action: 'close', counted: 500000 });
    assert.equal(+closed.expected, 500000);
    await work('shifts');
    await work('customers?customer_id=' + member.id);
    await work('promotions');
    const receipt = await fetch('http://127.0.0.1:' + server.address().port + '/api/receipt/' + a.token);
    assert.equal(receipt.status, 200);
    const receiptBody = await receipt.json();
    assert.equal(receiptBody.payment, 'refunded');
    assert.equal(Object.hasOwn(receiptBody, 'customer_id'), false);
    const notices = await work('notifications');
    if (notices.messages.length) await work('notifications', { key: notices.messages[0].key });
    await work('activity', undefined, staff, 403);
    assert.ok((await work('activity')).events.some((x) => x.action === 'inventory.update'));
    const stockCount = await work('counts', { store_id: 1, product_id: 1 });
    await work('counts', { id: stockCount.id, actual: 1, reason: 'Count test' });
    await work('counts', { id: stockCount.id, action: 'approve' });
    const race = async (bodies) =>
      Promise.all(
        bodies.map(
          async (body) =>
            (
              await fetch('http://127.0.0.1:' + server.address().port + '/api/orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + admin.token },
                body: JSON.stringify({ ...body, request_id: require('crypto').randomUUID() }),
              })
            ).status,
        ),
      );
    const finalUnit = { store_id: 1, items: [{ product_id: 1, quantity: 1 }] };
    assert.deepEqual((await race([finalUnit, finalUnit])).sort(), [201, 409]);
    await work('promotions', {
      code: 'ONCE',
      kind: 'fixed',
      value: 500,
      starts: '2020-01-01',
      ends: '2099-01-01',
      max_uses: 1,
    });
    await call('/products/3/stock', 200, admin, { quantity: 10, store_id: 1 }, 'PUT');
    const discounted = { store_id: 1, items: [{ product_id: 3, quantity: 1 }], code: 'ONCE' };
    assert.deepEqual((await race([discounted, discounted])).sort(), [201, 409]);
    await work('policies', {
      store_id: 1,
      product_id: 3,
      minimum: 3,
      maximum: 20,
      safety: 3,
      lead_days: 1,
    });
    await work('warehouse', undefined, manager);
    await work('transfers', { store_id: 2, destination: 1, product_id: 3, quantity: 1 }, manager, 403);
    process.env.VNP_TMN_CODE = 'TESTCODE';
    process.env.VNP_HASH_SECRET = randomBytes(32).toString('hex');
    process.env.VNP_RETURN_URL = 'http://localhost:5191/work/orders';
    const pending = await call('/orders', 201, admin, {
      store_id: 1,
      items: [{ product_id: 3, quantity: 1 }],
      method: 'vnpay',
    });
    assert.equal(pending.payment, 'pending');
    assert.equal(new URL(pending.url).hostname, 'sandbox.vnpayment.vn');
    const callback = new URLSearchParams(
      Object.entries({
        vnp_TmnCode: 'TESTCODE',
        vnp_TxnRef: String(pending.id),
        vnp_Amount: String(pending.total_amount * 100),
        vnp_ResponseCode: '00',
        vnp_TransactionStatus: '00',
        vnp_TransactionNo: 'fixture123',
      }).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    const signed = require('node:crypto')
      .createHmac('sha512', process.env.VNP_HASH_SECRET)
      .update(callback.toString())
      .digest('hex');
    const notify = async (signature) =>
      (
        await (
          await fetch(
            'http://127.0.0.1:' +
              server.address().port +
              '/api/vnpay/ipn?' +
              callback +
              '&vnp_SecureHash=' +
              signature,
          )
        ).json()
      ).RspCode;
    assert.equal(await notify('0'.repeat(128)), '97');
    assert.equal(await notify(signed), '00');
    assert.equal(await notify(signed), '02');
    assert.equal((await work('orders?id=' + pending.id)).orders[0].payment, 'paid');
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
  },
);
