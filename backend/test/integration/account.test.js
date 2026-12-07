process.env.NODE_ENV = 'test';
process.env.PG_SSL = 'disable';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret-at-least-32b';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/fishing_db';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { execFileSync } = require('child_process');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const { buildApp } = require('../../server');
const db = require('../../src/config/db');

const PASSWORD = 'haslo-integracyjne-12';
let server;
let userId;
let token;
const email = `rodo-${Date.now()}@example.test`;

const request = (opts) => new Promise((resolve, reject) => {
  const payload = opts.body ? JSON.stringify(opts.body) : null;
  const { port } = server.address();
  const req = http.request({
    hostname: '127.0.0.1',
    port,
    path: opts.path,
    method: opts.method || 'GET',
    headers: {
      ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
  }, (res) => {
    const chunks = [];
    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let json = null;
      if (raw) {
        try { json = JSON.parse(raw); } catch { json = raw; }
      }
      resolve({ status: res.statusCode, json });
    });
  });
  req.on('error', reject);
  if (payload) req.write(payload);
  req.end();
});

before(async () => {
  execFileSync(process.execPath, [
    path.join(__dirname, '../../node_modules/node-pg-migrate/bin/node-pg-migrate.js'),
    'up', '-m', 'db/migrations', '--migration-file-language', 'sql',
  ], { cwd: path.join(__dirname, '../..'), env: process.env, stdio: 'inherit' });

  const hash = await bcrypt.hash(PASSWORD, 4);
  const user = await db.query(
    `INSERT INTO users (email, password_hash, full_name, role)
     VALUES ($1, $2, 'Test RODO', 'ANGLER') RETURNING id`,
    [email, hash]
  );
  userId = user.rows[0].id;
  const tournament = await db.query(
    `INSERT INTO tournaments (name, location, event_date, created_by, status)
     VALUES ('Zawody RODO', 'Jezioro', '2026-06-01', $1, 'OPEN') RETURNING id`,
    [userId]
  );
  const tournamentId = tournament.rows[0].id;
  await db.query(
    `INSERT INTO registrations (tournament_id, user_id, sector, spot_number) VALUES ($1, $2, 'A', 1)`,
    [tournamentId, userId]
  );
  await db.query(
    `INSERT INTO chat_messages (tournament_id, user_id, content) VALUES ($1, $2, 'wiadomosc testowa')`,
    [tournamentId, userId]
  );
  token = jwt.sign(
    { id: userId, email, role: 'ANGLER', full_name: 'Test RODO' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '15m' }
  );

  server = http.createServer(buildApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});

after(async () => {
  if (userId) await db.query('DELETE FROM users WHERE id = $1', [userId]).catch(() => {});
  if (server) await new Promise((resolve) => server.close(resolve));
  await db.pool.end();
});

test('eksport i usunięcie konta', async () => {
  const anon = await request({ path: '/api/account/export' });
  assert.equal(anon.status, 401);

  const res = await request({ path: '/api/account/export', token });
  assert.equal(res.status, 200);
  assert.equal(res.json.user.email, email);
  assert.equal(res.json.chat_messages[0].content, 'wiadomosc testowa');
  assert.equal(res.json.registrations.length, 1);
  assert.equal(res.json.user.password_hash, undefined);

  const bad = await request({
    method: 'DELETE', path: '/api/account', token, body: { password: 'zle-haslo-ktore-ma-12' },
  });
  assert.equal(bad.status, 401);

  const ok = await request({
    method: 'DELETE', path: '/api/account', token, body: { password: PASSWORD },
  });
  assert.equal(ok.status, 204);

  const left = await db.query('SELECT id FROM users WHERE id = $1', [userId]);
  assert.equal(left.rowCount, 0);
  const chats = await db.query('SELECT id FROM chat_messages WHERE user_id = $1', [userId]);
  assert.equal(chats.rowCount, 0);

  const gone = await request({ path: '/api/account/export', token });
  assert.equal(gone.status, 401);
  userId = null;
});
