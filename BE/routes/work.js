const express = require('express');
const { transaction } = require('../data/supabase');
const { allow, scope, positive, fail } = require('../middleware/auth');
const router = express.Router();
function txt(value, max = 150) {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    fail(400, 'Check required text fields');
  return value.trim();
}
function amount(value) {
  if (value === 0 || value === '0') return 0;
  return positive(value);
}
function email(value) {
  const input = txt(value).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input)) fail(400, 'Enter a valid email');
  return input;
}
function route(method, path, roles, fn) {
  router[method](path, allow(...roles.split(' ')), async (req, res) => {
    const result = await transaction(async (c) => {
      const rows = async (sql, params = []) => (await c.query(sql, params)).rows;
      const one = async (...args) => {
        const [r] = await rows(...args);
        if (!r) fail(409, 'Record unavailable or already processed');
        return r;
      };
      const u = req.user,
        b = req.body || {},
        q = req.query;
      const store = (value) => scope(req, value || null);
      const branch = (value) => positive(store(value));
      const log = (action, details = {}, id = u.store_id) =>
        rows('INSERT INTO audit_logs(user_id,action,store_id,details) VALUES ($1,$2,$3,$4)', [
          u.id,
          action,
          id,
          details,
        ]);
      if (method !== 'get') await rows("SELECT set_config('retail.actor',$1,true)", [String(u.id)]);
      return fn({ c, rows, one, u, b, q, req, store, branch, log });
    });
    res.json(result ?? { ok: true });
  });
}
const all = 'admin manager staff',
  managers = 'admin manager';
const get = (...args) => route('get', ...args),
  post = (...args) => route('post', ...args);
module.exports = { router, get, post, all, managers, txt, email, amount, positive, fail };
