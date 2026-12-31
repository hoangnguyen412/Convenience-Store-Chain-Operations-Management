const express = require('express');
const cors = require('cors');
const { pool } = require('./data/supabase');
const { authenticate, allow } = require('./middleware/auth');
const app = express();
const origin = process.env.CLIENT_URL || 'http://localhost:5173';
app.use(cors({ origin, credentials: true }));
app.use(express.json({ limit: '4mb' }));
app.use((req, res, next) => {
  if (req.headers.origin && req.headers.origin !== origin && req.method !== 'GET')
    return res.sendStatus(403);
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json'))
    return res.sendStatus(415);
  res.set('Cache-Control', 'no-store');
  next();
});
app.get('/api/health', (req, res) => res.json({ status: 'OK' }));
app.get('/api/health/db', async (req, res) => {
  try {
    await pool.query('SELECT 1 FROM retail.users LIMIT 1');
    res.json({ status: 'OK' });
  } catch {
    res.status(503).json({ status: 'Database unavailable or not initialized' });
  }
});
app.use('/api/auth', require('./routes/auth'));
app.get('/api/media/:id', async (req, res) => {
  const {
    rows: [img],
  } = await pool.query('SELECT content FROM media WHERE id=$1', [req.params.id]);
  if (!img) return res.sendStatus(404);
  res.type('image/webp').send(img.content);
});
app.use('/api', authenticate);
require('./routes/accounts');
require('./routes/catalog');
require('./routes/warehouse');
require('./routes/purchasing');
app.use('/api/work', require('./routes/work').router);
app.use('/api/employees', allow('admin', 'manager'), require('./routes/employees'));
app.use('/api/branches', allow('admin'), require('./routes/branches'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/sales', allow('admin', 'manager'), require('./routes/sales'));
app.use('/api', require('./routes/inventory'));
app.use('/api', require('./routes/api'));
app.use((req, res) => res.status(404).json({ message: 'Endpoint not found' }));
app.use((err, req, res, next) => {
  if (err.code === '23505') return res.status(409).json({ message: 'Duplicate record' });
  if (['23503', '22007', '22008', '23514', '23502', '23503', '22003', '22P02'].includes(err.code))
    return res.status(400).json({ message: 'Invalid value or reference' });
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ message: err.message });
  console.error('Request failed', err.code || err.name);
  res.status(500).json({ message: 'Internal server error' });
});
if (require.main === module) {
  const port = Number(process.env.PORT || 3001);
  app.listen(port, () => console.log('API http://localhost:' + port + '/api'));
}
module.exports = app;
