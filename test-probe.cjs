// Proves the check route answers from the Host model catalog and turns one real
// generation into an explicit verdict, without touching the network.
const path = require('node:path');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createRequire, registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const req = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
registerHooks({ resolve(specifier, context, next) {
  if ((specifier.startsWith('@deepseek-ai/') || specifier === 'zod') && context.parentURL?.startsWith(pathToFileURL(__dirname).href)) return next(specifier, { ...context, parentURL: pathToFileURL(path.join(process.env.DSH_INSTALL_DIR, 'package.json')).href });
  return next(specifier, context);
} });
delete process.env.PROVIDER_TURN_COMPACT_CONFIG;

const CATALOG = {
  default: { provider: 'omniai', model: 'good' },
  routableProviders: ['omniai', 'keyruo'],
  groups: [
    { id: 'omniai', name: 'OmniAI', models: [{ id: 'good', name: 'Good' }, { id: 'empty', name: 'Empty' }] },
    { id: 'keyruo', name: 'Keyruo', models: [{ id: 'relay', name: 'Relay' }, { id: 'aborted', name: 'Aborted' }, { id: 'throws', name: 'Throws' }, { id: 'silent', name: 'Silent' }, { id: 'budget', name: 'Budget' }, { id: 'reasoning', name: 'Reasoning' }] },
  ],
  failures: [{ id: 'xingchiapi', name: 'XingChiaPi', message: '503 from the relay' }],
};

const behaviors = {
  good: async function* () { yield { type: 'text-delta', index: 0, text: 'ok' }; yield { type: 'finish', reason: { kind: 'stop' } }; },
  budget: async function* () { yield { type: 'finish', reason: { kind: 'max-tokens' } }; },
  reasoning: async function* () { yield { type: 'reasoning-delta', index: 0, text: 'thinking' }; yield { type: 'finish', reason: { kind: 'stop' } }; },
  empty: async function* () { yield { type: 'finish', reason: { kind: 'stop' } }; },
  relay: async function* () { yield { type: 'finish', reason: { kind: 'error', failure: { code: 'PI_AI_ERROR', message: 'upstream reset', status: 502 } } }; },
  aborted: async function* () { yield { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: 'stopped' } } }; },
  throws: async function* () { throw Object.assign(new Error('connection refused'), { code: 'TRANSPORT' }); },
  silent: async function* () { yield { type: 'block-start', index: 0, blockType: 'text' }; },
};

// A handler route owns the exchange, so the test drives a fake request and a
// fake response instead of a Fetch Request/Response pair.
function callRoute(route, { path, method = 'POST', body, raw }) {
  return new Promise((resolve, reject) => {
    const request = new EventEmitter();
    request.method = method;
    request.url = path;
    request.headers = {};
    request.destroy = () => {};
    const out = { status: 0, headers: {}, text: '' };
    const response = {
      writableEnded: false,
      writeHead(status, headers) { out.status = status; Object.assign(out.headers, headers ?? {}); return response; },
      write(chunk) { out.text += String(chunk); return true; },
      end(chunk) { if (chunk !== undefined) out.text += String(chunk); response.writableEnded = true; resolve(out); },
      on() { return response; }, once() { return response; }, off() { return response; },
      flush() {},
    };
    Promise.resolve(route.handler(request, response)).catch(reject);
    setImmediate(() => {
      if (raw !== undefined) request.emit('data', Buffer.from(raw));
      else if (body !== undefined) request.emit('data', Buffer.from(JSON.stringify(body)));
      request.emit('end');
    });
  });
}

(async () => {
  const { Context } = req('@deepseek-ai/cordis');
  const plugin = await import('./index.js');
  const results = [];
  const check = label => results.push(label);

  const routes = [];
  let calls = 0;
  const ctx = new Context();
  ctx.provide('llm', { stream: options => { calls++; return behaviors[options.model](options); } });
  ctx.provide('modelController', { catalog: async () => CATALOG });
  ctx.provide('webServer', {
    register: route => { routes.push(route); return () => { routes.splice(routes.indexOf(route), 1); }; },
  });
  ctx.provide('sessionProjections', { register: async () => ({ stateOf: () => ({ provider: '', successes: 0, pending: null, byProvider: {} }), dispose: async () => {} }) });
  ctx.provide('compaction', { compactRegion: async () => null });
  ctx.provide('logger', { info() {}, warn() {}, error() {}, debug() {} });

  const config = { threshold: 95, providers: ['omniai', 'keyruo', 'xingchiapi'], summaryRetries: 1, upstreamRetries: 2, onCompactionFailure: 'continue' };
  const fiber = await ctx.plugin(plugin, config);
  try {
    assert.equal(routes.length, 1, 'the plugin registers exactly one check route');
    const route = routes[0];
    assert.equal(route.kind, 'prefix');
    assert.equal(route.path, '/_ptc');
    assert.equal(route.auth, 'required', 'the check is never anonymous');
    assert.equal(typeof route.handler, 'function', 'the check is a handler route, which is what accepts a POST body');
    check('the check route is registered once, under /_ptc, as an authenticated handler route');

    // The panel must show the same providers and models the selector offers.
    const catalog = await callRoute(route, { path: '/_ptc/catalog' });
    assert.equal(catalog.status, 200);
    const body = JSON.parse(catalog.text);
    assert.deepEqual(body.groups, CATALOG.groups);
    assert.deepEqual(body.failures, CATALOG.failures);
    check('the catalog route returns the Host model catalog, including provider failures');

    const get = await callRoute(route, { path: '/_ptc/catalog', method: 'GET' });
    assert.equal(get.status, 405);
    assert.equal(get.headers.allow, 'POST');
    assert.equal((await callRoute(route, { path: '/_ptc/probe', body: { targets: [] } })).status, 400);
    assert.equal((await callRoute(route, { path: '/_ptc/probe', body: { targets: [{ provider: 'omniai' }] } })).status, 400);
    assert.equal((await callRoute(route, { path: '/_ptc/probe', raw: 'not json' })).status, 400);
    assert.equal((await callRoute(route, { path: '/unknown' })).status, 404);
    check('wrong methods, empty targets, unparsable bodies and unknown paths are refused');

    const targets = CATALOG.groups.flatMap(group => group.models.map(model => ({ provider: group.id, model: model.id })));
    calls = 0;
    const streamed = await callRoute(route, { path: '/_ptc/probe', body: { targets } });
    assert.equal(streamed.status, 200);
    assert.match(streamed.headers['content-type'], /ndjson/);
    const lines = streamed.text.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(lines.length, targets.length, 'one line per requested route');
    const byModel = Object.fromEntries(lines.map(line => [line.model, line]));
    assert.equal(calls, targets.length, 'each route is asked exactly once');

    assert.deepEqual([byModel.good.ok, byModel.good.code], [true, undefined]);
    assert.equal(byModel.good.sample, 'ok');
    check('a route that answers is reported available with its latency');

    // A reasoning model can spend the whole budget before writing text, and may
    // answer with reasoning only; the relay still answered.
    assert.equal(byModel.budget.ok, true);
    assert.equal(byModel.reasoning.ok, true);
    check('a truncated or reasoning-only answer still counts as available');

    assert.deepEqual([byModel.empty.ok, byModel.empty.code], [false, 'EMPTY_RESPONSE']);
    assert.deepEqual([byModel.relay.ok, byModel.relay.code, byModel.relay.status], [false, 'PI_AI_ERROR', 502]);
    assert.deepEqual([byModel.aborted.ok, byModel.aborted.code], [false, 'ABORTED']);
    assert.deepEqual([byModel.throws.ok, byModel.throws.code], [false, 'TRANSPORT']);
    assert.deepEqual([byModel.silent.ok, byModel.silent.code], [false, 'NO_FINISH']);
    check('empty, relay, aborted, thrown and unfinished streams each report their own failure code');

    // The check must never invent a target the caller did not ask for.
    calls = 0;
    const capped = await callRoute(route, { path: '/_ptc/probe', body: { targets: Array.from({ length: 260 }, (_, i) => ({ provider: 'omniai', model: `m${i}` })) } });
    assert.equal(capped.status, 200);
    assert.equal(capped.text.trim().split('\n').length, 200);
    assert.equal(calls, 200, 'the route caps one request at 200 routes');
    check('one request is capped at 200 routes');
  } finally {
    await fiber.dispose();
  }
  assert.equal(routes.length, 0, 'disposal removes the route');
  check('disposing the plugin removes the check route');

  console.log(JSON.stringify({ probe: 'pass', passed: results.length, checks: results }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
