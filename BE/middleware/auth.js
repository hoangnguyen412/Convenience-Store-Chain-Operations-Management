const jwt = require('jsonwebtoken');
const { pool } = require('../data/supabase');
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32)
  throw new Error('Set a random JWT_SECRET of 32+ characters in BE/.env');
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function sign(user, id) {
  return jwt.sign({ sub: String(user.id), sid: id }, secret, { expiresIn: '15m', algorithm: 'HS256' });
}
const validUser = `SELECT u.id,u.must_change,u.email,u.full_name AS name,u.role,u.store_id
 FROM users u LEFT JOIN stores s ON s.id=u.store_id
 WHERE u.is_active AND (u.role='admin' OR s.is_active)`;
function getClaims(req, ignoreExpiration = false) {
  const token = req.headers.authorization?.split(' ');
  if (token?.[0] !== 'Bearer') return null;
  try {
    return jwt.verify(token[1], secret, { algorithms: ['HS256'], ignoreExpiration });
  } catch {
    return null;
  }
}
async function authenticate(req, res, next) {
  const claims = getClaims(req);
  if (!claims) fail(401, 'Invalid or expired session');
  const {
    rows: [user],
  } = await pool.query(
    validUser +
      ` AND u.id=$1 AND EXISTS
 (SELECT 1 FROM sessions WHERE id=$2 AND user_id=u.id AND expires_at>now())`,
    [claims.sub, claims.sid],
  );
  if (!user) fail(401, 'Session expired');
  if(user.must_change && !(req.baseUrl==='/api/auth'&&req.path==='/password'))fail(403,'Change your temporary password first');
  req.user = user;
  req.sessionId = claims.sid;
  next();
}
function allow(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) fail(403, 'Access denied');
    next();
  };
}
function positive(value) {
  const n = Number(value);
  if (!['string', 'number'].includes(typeof value) || !Number.isInteger(n) || n < 1 || n > 2147483647)
    fail(400, 'Expected a positive integer');
  return n;
}
function scope(req, requested) {
  const storeId = requested == null ? req.user.store_id : positive(requested);
  if (req.user.store_id !== null && storeId !== req.user.store_id) fail(403, 'Outside assigned store');
  return storeId;
}
async function audit(client, id, action) {
  await client.query('INSERT INTO audit_logs(user_id,action) VALUES ($1,$2)', [id, action]);
}
module.exports = { getClaims, authenticate, allow, scope, positive, fail, sign, validUser, audit };
