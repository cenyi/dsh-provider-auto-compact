// The end-to-end path the panel actually uses: a real DSH WebServer, a real
// plugin apply(), and real HTTP requests. The earlier suites drive the handler
// directly, which cannot catch a host rule such as "a resource route only
// answers GET and HEAD".
const path = require('node:path');
const assert = require('node:assert/strict');
const http = require('node:http');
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
  routableProviders: ['omniai'],
  groups: [{ id: 'omniai', name: 'OmniAI', models: [{ id: 'good', name: 'Good' }, { id: 'relay', name: 'Relay' }] }],
  failures: [],
};
const behaviors = {
  good: async function* () { yield { type: 'text-delta', index: 0, text: 'ok' }; yield { type: 'finish', reason: { kind: 'stop' } }; },
  relay: async function* () { yield { type: 'finish', reason: { kind: 'error', failure: { code: 'PI_AI_ERROR', message: 'upstream', status: 502 } } }; },
};

function post(origin, pathname, body, method = 'POST') {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, origin);
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const request = http.request({
      host: url.hostname, port: url.port, path: url.pathname, method,
      headers: payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': payload.length },
    }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
    });
    request.on('error', reject);
    if (payload !== undefined) request.write(payload);
    request.end();
  });
}

(async () => {
  const { Context } = req('@deepseek-ai/cordis');
  const webserver = req('@deepseek-ai/dsh-host-webserver');
  const WebServer = webserver.WebServer ?? webserver.default;
  const plugin = await import('./index.js');
  const results = [];
  const check = label => results.push(label);

  const ctx = new Context();
  ctx.provide('llm', { stream: options => behaviors[options.model](options) });
  ctx.provide('modelController', { catalog: async () => CATALOG });
  ctx.provide('sessionProjections', { register: async () => ({ stateOf: () => ({ provider: '', successes: 0, pending: null, byProvider: {} }), dispose: async () => {} }) });
  ctx.provide('compaction', { compactRegion: async () => null });
  ctx.provide('logger', { info() {}, warn() {}, error() {}, debug() {} });
  // Admission is what the shipped composition answers from a session cookie;
  // here it is the only thing faked, and it is what a real caller relies on.
  let admitted = true;
  ctx.on('webserver/authorize', () => admitted
    ? { kind: 'allow', peer: { signal: new AbortController().signal } }
    : undefined);

  const server = await ctx.plugin(WebServer, { host: '127.0.0.1', port: 0 });
  const fiber = await ctx.plugin(plugin, { threshold: 95, providers: ['omniai'], summaryRetries: 1, upstreamRetries: 2, onCompactionFailure: 'continue' });
  const origin = ctx.webServer.getOrigin();
  try {
    // The failure that shipped: a resource route answers POST with an empty 405.
    const catalog = await post(origin, '/_ptc/catalog', {});
    assert.equal(catalog.status, 200, `catalog over real HTTP answered ${catalog.status}: ${catalog.text.slice(0, 120)}`);
    assert.match(catalog.headers['content-type'], /application\/json/);
    assert.deepEqual(JSON.parse(catalog.text).groups, CATALOG.groups);
    check('a real authenticated POST to the catalog route returns the Host catalog');

    const probe = await post(origin, '/_ptc/probe', { targets: [{ provider: 'omniai', model: 'good' }, { provider: 'omniai', model: 'relay' }] });
    assert.equal(probe.status, 200, `probe over real HTTP answered ${probe.status}: ${probe.text.slice(0, 120)}`);
    assert.match(probe.headers['content-type'], /ndjson/);
    const lines = probe.text.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(lines.length, 2);
    assert.equal(lines.find(line => line.model === 'good').ok, true);
    assert.equal(lines.find(line => line.model === 'relay').code, 'PI_AI_ERROR');
    check('a real authenticated POST to the probe route streams one verdict per route');

    assert.equal((await post(origin, '/_ptc/catalog', undefined, 'GET')).status, 405);
    assert.equal((await post(origin, '/_ptc/probe', { targets: [] })).status, 400);
    assert.equal((await post(origin, '/_ptc/missing', {})).status, 404);
    check('the real server still refuses GET, empty targets and unknown paths');

    admitted = false;
    const denied = await post(origin, '/_ptc/catalog', {});
    assert.ok(denied.status >= 400, `an unauthenticated caller must not reach the route, got ${denied.status}`);
    admitted = true;
    check('an unauthenticated caller is refused by the host before the handler runs');

    await fiber.dispose();
    assert.equal((await post(origin, '/_ptc/catalog', {})).status, 404, 'the route is gone once the plugin is disposed');
    check('disposing the plugin removes the route from the running server');

    // Cold boot: the plugin applies before the HTTP carrier exists. The route
    // must still be there once the carrier starts.
    {
      const late = new Context();
      late.provide('llm', { stream: options => behaviors[options.model](options) });
      late.provide('modelController', { catalog: async () => CATALOG });
      late.provide('sessionProjections', { register: async () => ({ stateOf: () => ({ provider: '', successes: 0, pending: null, byProvider: {} }), dispose: async () => {} }) });
      late.provide('compaction', { compactRegion: async () => null });
      late.provide('logger', { info() {}, warn() {}, error() {}, debug() {} });
      late.on('webserver/authorize', () => ({ kind: 'allow', peer: { signal: new AbortController().signal } }));
      const early = await late.plugin(plugin, { threshold: 95, providers: ['omniai'], summaryRetries: 1, upstreamRetries: 2, onCompactionFailure: 'continue' });
      const lateServer = await late.plugin(WebServer, { host: '127.0.0.1', port: 0 });
      const lateOrigin = late.webServer.getOrigin();
      const served = await post(lateOrigin, '/_ptc/catalog', {});
      assert.equal(served.status, 200, `a carrier that starts after the plugin answered ${served.status}`);
      await early.dispose();
      await lateServer.dispose();
    }
    check('a carrier that starts after the plugin still serves the route');
  } finally {
    await server.dispose();
  }

  console.log(JSON.stringify({ http: 'pass', passed: results.length, checks: results }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
