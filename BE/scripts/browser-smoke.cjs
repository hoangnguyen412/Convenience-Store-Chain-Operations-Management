const { chromium } = require('playwright-core');
const { once } = require('node:events');
const { resolve } = require('node:path');
const { randomBytes } = require('node:crypto');
process.chdir(resolve(__dirname, '../..'));
const assert = require('node:assert/strict');
const url = new URL(process.env.TEST_DATABASE_URL);
assert.ok(
  ['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname.endsWith('_test'),
  'Use a fresh local *_test database',
);
Object.assign(process.env, {
  DATABASE_URL: url.href,
  CLIENT_URL: 'http://localhost:5191',
  VITE_API_URL: 'http://localhost:3091/api',
  JWT_SECRET: randomBytes(32).toString('hex'),
});
for (const role of ['ADMIN', 'MANAGER', 'STAFF'])
  process.env['SEED_' + role + '_PASSWORD'] = randomBytes(24).toString('hex');
const app = require(resolve('BE/server.js'));
const { pool } = require(resolve('BE/data/supabase.js'));
async function check() {
  assert.equal(
    (await pool.query("SELECT to_regnamespace('retail') AS schema")).rows[0].schema,
    null,
    'Use an empty database',
  );
  await require('../db/manage')('setup', true);
  const server = app.listen(3091);
  await once(server, 'listening');
  const vite = await import(
    require('node:url').pathToFileURL(resolve('FE/node_modules/vite/dist/node/index.js')).href
  );
  const front = await vite.createServer({ root: resolve('FE'), server: { port: 5191, strictPort: true } });
  let browser;
  try {
    await front.listen();
    browser = await chromium.launch({ channel: 'chrome' });
    for (const width of [1440, 390]) {
      const mobile = width === 390;
      const page = await browser.newPage({
        viewport: { width, height: mobile ? 844 : 900 },
        deviceScaleFactor: mobile ? 1 : 0.65,
      });
      const issues = [];
      page.on('pageerror', (e) => issues.push(e.message));
      page.on('response', (res) => {
        if (res.status() >= 400) issues.push(res.url() + ' ' + res.status());
      });
      page.on('dialog', (d) => d.accept());
      page.setDefaultTimeout(6000);
      const btn = (name) => page.getByRole('button', { name, exact: true });
      const go = async (label) => page.getByRole('link', { name: label, exact: true }).click();
      async function shot(name) {
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(150);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (overflow) issues.push('overflow ' + name);
      }
      await page.goto('http://localhost:5191/');
      await page.locator('.storefront').waitFor();
      await page.evaluate(() => document.images[0].decode());
      await shot('login');
      await page.locator('#email').fill('admin@example.test');
      await page.locator('#password').fill(process.env.SEED_ADMIN_PASSWORD);
      await btn('Sign in').click();
      await page.waitForURL('**/dashboard');
      await page.locator('.stock-row').first().waitFor();
      await shot('dash');
      for (const section of [
        'profile',
        'accounts',
        'catalog',
        'purchasing',
        'warehouse',
        'shifts',
        'promotions',
        'customers',
        'orders',
        'activity',
        'notifications',
      ]) {
        await page.goto('http://localhost:5191/work/' + section);
        await page.locator('.work-section').first().waitFor();
        await shot(section);
      }

      await go('POS');
      await page.locator('.product').first().waitFor();
      await page.locator('.product').first().click();
      await shot('pos');
      await btn('Customer view').click();
      await page.getByRole('searchbox').fill('tra xanh');
      await page.locator('article.product').first().waitFor();
      assert.equal(await page.locator('aside,.sku-list,.masthead,.quantity').count(), 0);
      await shot('buyer');
      await btn('Back to POS').click();

      await page.getByRole('searchbox').fill('SKU-0001');
      assert.equal(await page.locator('.product').count(), 1);
      if (mobile) await page.locator('.cart-toggle').click();
      await page.locator('.stepper button').last().click();
      await shot('cart');
      await btn('Checkout').click();
      await btn('Confirm payment').click();
      await page.locator('dialog[open]').waitFor();
      await btn('Close').click();
      await go('Inventory');
      await page.locator('tbody .pack').first().waitFor();
      await shot('inv');
      await page.getByRole('searchbox').fill('SKU-0001');
      assert.equal(await page.locator('tbody .pack').count(), 1);
      await btn('Restock').click();
      await page.locator('.modal.show input').fill('2');
      await btn('Confirm Restock').click();
      await page.locator('.modal.show').waitFor({ state: 'hidden' });
      await btn('Stock Import').click();
      await page.locator('.import-grid').waitFor();
      await shot('import');
      await page.getByRole('button', { name: /Alerts/ }).click();
      await page.locator('tbody .pack').first().waitFor();
      await shot('alerts');
      for (const label of ['Branches', 'Employees', 'Reports']) {
        await go(label);
        await page.locator('tbody td:not([colspan])').first().waitFor();
        await shot(label);
      }
      await btn('By Branch').click();
      await page.locator('progress').first().waitFor();
      await btn('Monthly').click();
      await page.locator('progress').first().waitFor();
      await shot('branch-report');
      await btn('Logout').click();
      await page.waitForURL('http://localhost:5191/');
      for (const role of ['manager', 'staff']) {
        await page.locator('#email').fill(role + '1@example.test');
        await page.locator('#password').fill(process.env['SEED_' + role.toUpperCase() + '_PASSWORD']);
        await btn('Sign in').click();
        await go('Inventory');
        await page.locator('tbody .pack').first().waitFor();
        assert.equal(await page.getByText(/threshold/i).count(), 0);
        await shot(role);
        await page.getByRole('button', { name: /Alerts/ }).click();
        await page
          .getByRole('heading', { name: /low stock/i })
          .first()
          .waitFor()
          .catch(() => {});
        assert.equal(await page.getByText(/threshold/i).count(), 0);
        await btn('Logout').click();
      }
      console.log(width, issues);
      assert.deepEqual(issues, []);
      await page.close();
    }
  } finally {
    await browser?.close();
    await front.close();
    server.close();
    await pool.end();
  }
}
check().catch((err) => {
  console.error(err);
  process.exit(1);
});
