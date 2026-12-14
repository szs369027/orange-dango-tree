import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from './worker.mjs';

function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('./migrations/0001_scenes.sql', import.meta.url), 'utf8'));
  const DB = { prepare(sql) {
    const statement = sqlite.prepare(sql);
    return { bind(...values) { return {
      async first() { return statement.get(...values) || null; },
      async run() { const result = statement.run(...values); return { meta: { changes: Number(result.changes) } }; }
    }; } };
  } };
  const env = { DB, ALLOWED_ORIGIN: 'https://szs369027.github.io', SAVE_LIMITER: { limit: async () => ({ success: true }) } };
  const snapshot = JSON.parse(readFileSync(new URL('../data/latest.json', import.meta.url), 'utf8'));
  const token = 'a'.repeat(64);
  const request = (method, path, body, extra = {}) => worker.fetch(new Request('https://cloud.example' + path, {
    method, headers: { Origin: env.ALLOWED_ORIGIN, 'Content-Type': 'application/json', ...extra },
    ...(body ? { body: JSON.stringify(body) } : {})
  }), env);
  return { sqlite, env, snapshot, token, request };
}

test('anonymous create, read without write key, owner update and conflict protection', async () => {
  const { sqlite, snapshot, token, request } = setup();
  try {
    const created = await request('POST', '/scenes', { snapshot, writeToken: token });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const saved = await (await request('GET', '/scenes/' + id)).json();
    assert.equal(saved.snapshot.items.length, snapshot.items.length);
    assert.equal(saved.token_hash, undefined);
    assert.equal(saved.writeToken, undefined);
    snapshot.settings.glazeEdition = 'berry';
    assert.equal((await request('PUT', '/scenes/' + id, { snapshot })).status, 403);
    assert.equal((await request('PUT', '/scenes/' + id, { snapshot }, { Authorization: 'Bearer ' + 'b'.repeat(64), 'If-Match': '1' })).status, 403);
    const updated = await request('PUT', '/scenes/' + id, { snapshot }, { Authorization: 'Bearer ' + token, 'If-Match': '1' });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).revision, 2);
    assert.equal((await request('PUT', '/scenes/' + id, { snapshot }, { Authorization: 'Bearer ' + token, 'If-Match': '1' })).status, 409);
    assert.equal((await (await request('GET', '/scenes/' + id)).json()).snapshot.settings.glazeEdition, 'berry');
    const actual = sqlite.prepare('SELECT SUM(bytes) AS bytes, COUNT(*) AS records FROM scenes').get();
    const usage = sqlite.prepare('SELECT bytes, records FROM scene_usage WHERE id = 1').get();
    assert.deepEqual(usage, actual);
  } finally { sqlite.close(); }
});

test('rejects malformed, oversized, foreign-origin, rate-limited and full-capacity writes', async () => {
  const { sqlite, snapshot, token, request, env } = setup();
  try {
    assert.equal((await request('POST', '/scenes', { snapshot: {}, writeToken: token })).status, 400);
    assert.equal((await request('POST', '/scenes', { snapshot, writeToken: token }, { Origin: 'https://other.example' })).status, 403);
    assert.equal((await request('POST', '/scenes', { snapshot, writeToken: token }, { 'Content-Length': '1550001' })).status, 413);
    assert.equal((await request('GET', '/scenes/' + 'f'.repeat(48))).status, 404);
    assert.equal((await request('GET', '/scenes')).status, 404);
    const preflight = await request('OPTIONS', '/scenes');
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), env.ALLOWED_ORIGIN);
    env.SAVE_LIMITER.limit = async () => ({ success: false });
    assert.equal((await request('POST', '/scenes', { snapshot, writeToken: token })).status, 429);
    env.SAVE_LIMITER.limit = async () => ({ success: true });
    sqlite.exec('UPDATE scene_usage SET records = 2000 WHERE id = 1');
    assert.equal((await request('POST', '/scenes', { snapshot, writeToken: token })).status, 507);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM scenes').get().count, 0);
  } finally { sqlite.close(); }
});
