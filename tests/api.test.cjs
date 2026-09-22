const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeHandler } = require('../backend/index.js');
const token = 'test-only-access-token-with-32-characters';
const record = { id: '28ac54d9-f1bd-4aaf-9854-210439ee8f99', subject: '자료구조', durationSeconds: 1500, startedAt: '2026-09-22T00:00:00.000Z', mode: 'manual' };
const event = body => ({ routeKey: 'POST /sessions', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
test('unauthorized requests never access storage', async () => {
  const handler = makeHandler({ token, store: { list() { throw Error('must not run'); } } });
  assert.equal((await handler({ routeKey: 'GET /sessions', headers: {} })).statusCode, 401);
});
test('valid record is saved and fetched; extra fields are stripped', async () => {
  const items = []; const handler = makeHandler({ token, store: { put: async r => items.push(r), list: async () => items } });
  assert.equal((await handler(event({ ...record, video: 'should not save' }))).statusCode, 201);
  assert.equal(items[0].video, undefined); assert.equal(items[0].durationSeconds, 1500);
  const result = await handler({ routeKey: 'GET /sessions', headers: { authorization: `Bearer ${token}` } });
  assert.equal(JSON.parse(result.body).items[0].subject, '자료구조');
});
test('invalid durations and malformed payloads are rejected', async () => {
  const handler = makeHandler({ token, store: { put() { throw Error('must not run'); } } });
  for (const durationSeconds of [-1, 0, 1.5, 86401, '60']) assert.equal((await handler(event({ ...record, durationSeconds }))).statusCode, 400);
  for (const body of [null, [], { ...record, subject: '' }, { ...record, id: '../x' }, { ...record, startedAt: 'yesterday' }]) assert.equal((await handler(event(body))).statusCode, 400);
  assert.equal((await handler({ ...event(record), body: '{' })).statusCode, 400);
  assert.equal((await handler({ ...event(record), body: 'x'.repeat(2049) })).statusCode, 413);
});
test('retries with the same id return success without a second write', async () => {
  const items = new Map();
  const handler = makeHandler({ token, store: { put: async item => {
    if (items.has(item.id)) { const error = Error(); error.name = 'ConditionalCheckFailedException'; throw error; }
    items.set(item.id, item);
  } } });
  assert.equal((await handler(event(record))).statusCode, 201);
  const retry = await handler(event(record)); assert.equal(retry.statusCode, 200); assert.equal(JSON.parse(retry.body).duplicate, true); assert.equal(items.size, 1);
});
test('base64 API Gateway payload is accepted', async () => {
  const handler = makeHandler({ token, store: { put: async () => {} } });
  assert.equal((await handler({ ...event(record), isBase64Encoded: true, body: Buffer.from(JSON.stringify(record)).toString('base64') })).statusCode, 201);
});
test('storage failures return a retryable error without internal details', async () => {
  const handler = makeHandler({ token, store: { put: async () => { throw Error('private detail'); } } });
  const result = await handler(event(record)); assert.equal(result.statusCode, 500); assert.ok(!result.body.includes('private detail'));
});
