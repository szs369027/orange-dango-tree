import schema from '../assets/scene-schema.js';

const MAX_BODY = 1550000;
const MAX_STORAGE = 100000000;
const MAX_SCENES = 2000;
const idPattern = /^[a-f0-9]{48}$/;
const tokenPattern = /^[a-f0-9]{64}$/;
const encode = value => new TextEncoder().encode(value);
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const randomId = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const hash = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encode(value))));

async function readBody(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Error('415');
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new Error('413');
  if (!request.body) throw new Error('400');
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY) { await reader.cancel(); throw new Error('413'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch (_) { throw new Error('400'); }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const allowed = env.ALLOWED_ORIGIN || 'https://szs369027.github.io';
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Vary': 'Origin'
    };
    if (origin === allowed) {
      headers['Access-Control-Allow-Origin'] = allowed;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, If-Match';
      headers['Access-Control-Max-Age'] = '86400';
    }
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
    if (origin && origin !== allowed) return reply({ error: 'origin' }, 403);
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/scenes\/([a-f0-9]{48})$/);
    const create = url.pathname === '/scenes' && request.method === 'POST';
    const update = !!match && request.method === 'PUT';
    if (request.method === 'OPTIONS' && (match || url.pathname === '/scenes')) {
      return new Response(null, { status: origin === allowed ? 204 : 403, headers });
    }
    if (url.pathname === '/health' && request.method === 'GET') return reply({ ok: true });
    if (!create && !update && !(match && request.method === 'GET')) return reply({ error: 'not_found' }, 404);
    try {
      if (match && request.method === 'GET') {
        const row = await env.DB.prepare('SELECT snapshot, revision FROM scenes WHERE id = ?').bind(match[1]).first();
        return row ? reply({ id: match[1], revision: row.revision, snapshot: JSON.parse(row.snapshot) })
          : reply({ error: 'not_found' }, 404);
      }
      if (origin !== allowed) return reply({ error: 'origin' }, 403);
      if (env.SAVE_LIMITER) {
        const limit = await env.SAVE_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
        if (!limit.success) return reply({ error: 'rate_limit' }, 429);
      }
      const body = await readBody(request);
      let snapshot;
      try { snapshot = schema.normalize(body.snapshot); }
      catch (_) { return reply({ error: 'invalid_scene' }, 400); }
      snapshot.savedAt = new Date().toISOString();
      const content = JSON.stringify(snapshot);
      const size = encode(content).byteLength;
      if (size > 1500000) return reply({ error: 'too_large' }, 413);
      if (create) {
        if (!tokenPattern.test(body.writeToken || '')) return reply({ error: 'invalid_token' }, 400);
        const id = randomId();
        const result = await env.DB.prepare(`INSERT INTO scenes (id, token_hash, snapshot, bytes, updated_at)
          SELECT ?, ?, ?, ?, ? FROM scene_usage WHERE id = 1 AND bytes + ? <= ? AND records < ?`)
          .bind(id, await hash(body.writeToken), content, size, snapshot.savedAt, size, MAX_STORAGE, MAX_SCENES).run();
        if (!result.meta.changes) return reply({ error: 'capacity' }, 507);
        return reply({ id, revision: 1, savedAt: snapshot.savedAt }, 201);
      }
      const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') || '';
      if (!tokenPattern.test(token)) return reply({ error: 'forbidden' }, 403);
      const expected = Number(request.headers.get('If-Match'));
      if (!Number.isInteger(expected) || expected < 1) return reply({ error: 'revision_required' }, 400);
      const row = await env.DB.prepare('SELECT token_hash, revision FROM scenes WHERE id = ?').bind(match[1]).first();
      if (!row || row.token_hash !== await hash(token)) return reply({ error: 'forbidden' }, 403);
      if (row.revision !== expected) return reply({ error: 'conflict' }, 409);
      const result = await env.DB.prepare(`UPDATE scenes SET snapshot = ?, bytes = ?, updated_at = ?, revision = revision + 1
        WHERE id = ? AND revision = ? AND
        (SELECT bytes FROM scene_usage WHERE id = 1) + ? - scenes.bytes <= ?`)
        .bind(content, size, snapshot.savedAt, match[1], expected, size, MAX_STORAGE).run();
      if (!result.meta.changes) {
        const current = await env.DB.prepare('SELECT revision FROM scenes WHERE id = ?').bind(match[1]).first();
        return reply({ error: current?.revision !== expected ? 'conflict' : 'capacity' }, current?.revision !== expected ? 409 : 507);
      }
      return reply({ id: match[1], revision: expected + 1, savedAt: snapshot.savedAt });
    } catch (error) {
      const status = Number(error.message);
      return reply({ error: [400, 413, 415].includes(status) ? 'invalid_request' : 'unavailable' },
        [400, 413, 415].includes(status) ? status : 503);
    }
  }
};
