const { get, post, all, txt, positive, amount, fail } = require('./work');
const { saveImage } = require('./accounts');
function barcode(value) {
  if (!value) return null;
  const code = txt(value, 40);
  if (!/^[\w.-]+$/.test(code)) fail(400, 'Invalid barcode');
  if (
    /^\d{13}$/.test(code) &&
    Array.from(code).reduce((s, n, i) => s + Number(n) * (i % 2 ? 3 : 1), 0) % 10
  )
    fail(400, 'Invalid EAN-13 checksum');
  return code;
}
get('/catalog', 'admin', async ({ rows }) => ({
  products: await rows(
    'SELECT p.*,b.name brand,c.name category FROM products p LEFT JOIN brands b ON p.brand_id=b.id JOIN categories c ON c.id=p.category_id ORDER BY p.id DESC',
  ),
  categories: await rows('SELECT * FROM categories ORDER BY name'),
  brands: await rows('SELECT * FROM brands ORDER BY name'),
  history: await rows(
    'SELECT h.*,p.name,u.full_name FROM price_history h JOIN products p ON p.id=h.product_id LEFT JOIN users u ON u.id=h.modified_by ORDER BY h.id DESC LIMIT 250',
  ),
}));
for (const table of ['brands', 'categories']) {
  post('/' + table, 'admin', async ({ b, one, log }) => {
    const name = txt(b.name);
    const result = b.id
      ? await one('UPDATE ' + table + ' SET name=$1 WHERE id=$2 RETURNING id', [name, positive(b.id)])
      : await one('INSERT INTO ' + table + '(name) VALUES($1) RETURNING id', [name]);
    await log(table + '.saved', { ...result, name });
  });
}
post('/catalog', 'admin', async ({ b, one, c, rows, log }) => {
  const id = b.id ? positive(b.id) : null;
  const before = id ? await one('SELECT * FROM products WHERE id=$1 FOR UPDATE', [id]) : null;
  const photo = await saveImage(c, b.photo);
  const values = [
    txt(b.name),
    txt(b.sku),
    barcode(b.barcode),
    positive(b.category_id),
    b.brand_id ? positive(b.brand_id) : null,
    txt(b.unit),
    amount(b.cost),
    positive(b.price),
    amount(b.stock_threshold),
    b.description || '',
    b.active !== false,
    photo === undefined ? before?.photo : photo,
  ];
  const p = await one(
    id
      ? 'UPDATE products SET name=$1,sku=$2,barcode=$3,category_id=$4,brand_id=$5,unit=$6,cost=$7,price=$8,stock_threshold=$9,description=$10,active=$11,photo=$12 WHERE id=$13 RETURNING *'
      : 'INSERT INTO products(name,sku,barcode,category_id,brand_id,unit,cost,price,stock_threshold,description,active,photo) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *',
    id ? [...values, id] : values,
  );
  if (!id) await rows('INSERT INTO inventory(store_id,product_id) SELECT id,$1 FROM stores', [p.id]);
  if (before?.photo?.startsWith('/media/') && before.photo !== p.photo)
    await rows('DELETE FROM media WHERE id=$1', [before.photo.slice(7)]);
  await log('catalog.saved', { id: p.id, sku: p.sku });
  return { id: p.id };
});
post('/catalog/import', 'admin', async ({ b, one, rows, log }) => {
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 1000) fail(400, 'Choose 1–1000 rows');
  const seen = new Set();
  for (const row of b.items) {
    const sku = txt(row.sku),
      code = barcode(row.barcode),
      name = txt(row.name),
      category = txt(row.category);
    if (seen.has(sku) || (code && seen.has('barcode:' + code)))
      fail(409, 'Duplicate SKU or barcode: ' + sku);
    seen.add(sku);
    if (code) seen.add('barcode:' + code);
    positive(row.price);
    amount(row.cost || 0);
    if ((await rows('SELECT id FROM products WHERE sku=$1 OR barcode=$2', [sku, code])).length)
      fail(409, 'Existing SKU or barcode: ' + sku);
    if (!b.preview) {
      const p = await one(
        'WITH cat AS (INSERT INTO categories(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING id) INSERT INTO products(category_id,sku,name,barcode,price,cost,unit) SELECT id,$2,$3,$4,$5,$6,$7 FROM cat RETURNING id',
        [category, sku, name, code, row.price, row.cost || 0, row.unit || 'piece'],
      );
      await rows('INSERT INTO inventory(store_id,product_id) SELECT id,$1 FROM stores', [p.id]);
    }
  }
  if (!b.preview) await log('catalog.import', { count: b.items.length });
  return { count: b.items.length };
});
get('/options', all, async ({ rows, store }) => ({
  stores: await rows(
    'SELECT id,name FROM stores WHERE is_active AND ($1::int IS NULL OR id=$1) ORDER BY name',
    [store()],
  ),
  products: await rows(
    "SELECT id,sku||' · '||name AS name FROM products WHERE active AND base_id IS NULL ORDER BY name",
  ),
}));
