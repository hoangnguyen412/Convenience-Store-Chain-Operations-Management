const test = require('node:test');
const assert = require('node:assert/strict');
const { catalog, stores } = require('../db/vietnam');

test('Vietnam assortment has unique names, complete units and profitable pack prices', () => {
  const products = catalog();
  assert.equal(products.length, 400);
  assert.equal(new Set(products.map((p) => p.name)).size, 400);
  assert.equal(new Set(products.map((p) => p.sku)).size, 400);
  assert.equal(new Set(stores.flatMap((s) => s.team)).size, 30);
  for (const [i, p] of products.entries()) {
    assert.equal(p.image_cell, Math.floor(i / 8));
    assert.match(p.name, / · .+ [0-9,]+ (ml|L|g)$/);
    assert.ok(p.price > p.cost && p.cost > 0 && p.price % 500 === 0);
    if (i % 2) {
      const units = Number(p.name.match(/(?:lốc|combo) (\d+)/)[1]);
      assert.ok(p.price < products[i - 1].price * units && p.price > products[i - 1].price);
    }
  }
});
