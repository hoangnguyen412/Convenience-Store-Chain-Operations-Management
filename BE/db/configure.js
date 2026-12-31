const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const file = path.resolve(__dirname, '../.env');
if (!fs.existsSync(file)) {
  const template = fs.readFileSync(file + '.example', 'utf8');
  const content = template.replace(
    /^(JWT_SECRET|SEED_\w+_PASSWORD)=$/gm,
    (_, key) => key + '=' + randomBytes(32).toString('base64url'),
  );
  fs.writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
  console.log('Created BE/.env with individual credentials. Fill in DATABASE_URL.');
} else {
  console.log('Keeping existing BE/.env.');
}
