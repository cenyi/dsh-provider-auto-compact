// Proves the plugin exposes a Settings form schema and honours those values
// without any config file, which is what the GUI edits.
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire, registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const req = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
registerHooks({ resolve(specifier, context, next) {
  if ((specifier.startsWith('@deepseek-ai/') || specifier === 'zod') && context.parentURL?.startsWith(pathToFileURL(__dirname).href)) return next(specifier, { ...context, parentURL: pathToFileURL(path.join(process.env.DSH_INSTALL_DIR, 'package.json')).href });
  return next(specifier, context);
} });
delete process.env.PROVIDER_TURN_COMPACT_CONFIG;

(async () => {
  const { Context } = req('@deepseek-ai/cordis');
  const { SessionStore } = req('@deepseek-ai/dsh-session-store');
  const Data = req('@deepseek-ai/dsh-session-data-persisted').default;
  const { SessionProjectionRegistry } = req('@deepseek-ai/dsh-session-projection');
  const { TokenMeter } = req('@deepseek-ai/dsh-token-meter');
  const { BasicCompactionEngine } = req('@deepseek-ai/dsh-compaction-basic');
  const { createUserMessage, createAssistantMessage } = req('@deepseek-ai/dsh-llm');
  const plugin = await import('./index.js');
  const policy = await import('./policy.js');

  const results = [];
  const check = (label) => results.push(label);
  // The host exposes a schema. The client is responsible for rendering it.
  const json = plugin.Config.toJSON();
  const root = json.refs?.[json.uid] ?? json;
  const fields = Object.keys(root.dict ?? {});
  const expected = ['threshold', 'providers', 'summaryRetries', 'upstreamRetries', 'retryProviderCodes', 'onCompactionFailure', 'checkButton',
    'autoContinue', 'autoContinueProviders', 'autoContinueRetries', 'proxyEnabled', 'proxyPort'];
  for (const field of expected) {
    assert.ok(fields.includes(field), `Config must expose ${field}; got ${JSON.stringify(fields)} from ${JSON.stringify(json).slice(0, 200)}`);
  }
  // dsh-settings projects live fields beneath volatile nodes. The plugin reads
  // each reference separately, so the containing object stays ordinary.
  for (const field of expected) {
    const ref = root.dict[field];
    const node = typeof ref === 'number' ? json.refs?.[ref] : ref;
    assert.equal(node?.meta?.volatile, true, `${field} must be editable through Settings`);
  }
  assert.notEqual(plugin.Config.meta.volatile, true, 'the Config object itself must not be volatile');
  check('Settings schema exposes every field as volatile and keeps the object ordinary');

  let calls = 0;
  class Engine extends BasicCompactionEngine {
    static inject = ['tokenMeter', 'sessions', 'sessionProjections'];
    async summarize() { calls++; return { summary: [{ type: 'text', text: 'checkpoint' }], provider: 'omniai', model: 'fixture' }; }
  }
  const ctx = new Context();
  const fibers = [];
  try {
    for (const P of [Data, SessionStore, SessionProjectionRegistry, TokenMeter]) fibers.push(await ctx.plugin(P));
    fibers.push(await ctx.plugin(Engine, { auto: false }));
    // Exactly what the Loader does with a row's config: validate it, then hand
    // each volatile field to apply() as a wrapper read through .get().
    const fiber = await ctx.plugin(plugin, { threshold: 10, providers: ['omniai', 'xingchiapi'], summaryRetries: 0, upstreamRetries: 0, onCompactionFailure: 'stop' });
    fibers.push(fiber);
    assert.equal(fiber.config.threshold, 10, 'the fiber holds the resolved settings');
    const defaultValue = key => {
      const ref = root.dict[key];
      const node = typeof ref === 'number' ? json.refs?.[ref] : ref;
      return node?.meta?.default;
    };
    assert.deepEqual(defaultValue('autoContinueProviders'), ['omniai', 'keyruo', 'xingchiapi'], 'the continuation list has its own default');
    assert.equal(defaultValue('autoContinueRetries'), 2, 'the continuation count has its own default');
    assert.equal(defaultValue('autoContinue'), true, 'automatic continuation is on by default');
    const handle = await ctx.sessionProjections.register(plugin.definition);
    const pool = [];
    for (let i = 0; i < 8; i++) pool.push(await ctx.sessionData.create(`settings-${i}`));
    const session = (n, provider) => {
      const s = ctx.sessions.prepare(pool.shift(), { mode: 'create' });
      ctx.sessions.enter(s); ctx.sessions.announce(s);
      s.append('turn/start', { turn: 0 });
      for (let i = 0; i < n; i++) {
        s.append('request/header', { header: { config: { provider, model: 'fixture' } }, reason: i ? 'change' : 'initial' });
        s.append('step/start', { turn: 0, step: i });
        s.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'task '.repeat(200) }], source: { kind: 'human' } }), { surfaceOp: 'append' });
        s.append('assistant/message', { turn: 0, step: i, message: createAssistantMessage({ content: [{ type: 'text', text: 'answer '.repeat(200) }], source: { provider, model: 'fixture' } }), stream: [] }, { surfaceOp: 'append' });
        s.append('step/end', { turn: 0, step: i });
      }
      return s;
    };
    const pre = (s, provider) => ctx.waterfall('agent/pre-step', {
      agent: { session: s, options: { provider, model: 'fixture' }, inbox: { splice: () => {} } },
      signal: new AbortController().signal, modelSelection: { provider, model: 'fixture' }, turn: 0, step: 900, messages: [],
    }, async () => ({ kind: 'enter', messages: [] }));

    const tenth = session(10, 'omniai');
    await pre(tenth, 'omniai');
    assert.equal(calls, 1);
    assert.equal(policy.targetCount(handle.stateOf(tenth), ['omniai', 'xingchiapi']), 0);
    check('form threshold 10 triggers at 10 without any config file');

    const other = session(10, 'keyruo');
    await pre(other, 'keyruo');
    assert.equal(calls, 1); check('a provider left out of the form list is ignored');

    const third = session(10, 'xingchiapi');
    await pre(third, 'xingchiapi');
    assert.equal(calls, 2); check('a provider added in the form list counts immediately');

    // The Loader commits volatile references before it considers a fiber restart.
    const { Entry } = req('@deepseek-ai/cordis-plugin-loader');
    const running = fiber.committed;
    const config = { ...fiber.config, threshold: 7, providers: ['keyruo'] };
    assert.equal(Entry.prototype._commitVolatile.call({ fiber, ctx, options: { id: plugin.name, config } }), true);
    assert.ok(fiber.committed === running, 'the update must keep the running instance');
    await pre(session(7, 'omniai'), 'omniai');
    assert.equal(calls, 2, 'removed provider no longer triggers');
    await pre(session(6, 'keyruo'), 'keyruo');
    assert.equal(calls, 2, 'new provider below the new threshold');
    await pre(session(7, 'keyruo'), 'keyruo');
    assert.equal(calls, 3, 'new provider triggers at the new threshold');
    check('live Cordis update changes providers and threshold without a restart');

    // Form mode fills the continuation defaults even when the row is absent.
    const continued = [];
    const autoAgent = {
      session: session(0, 'omniai'),
      inbox: { nextTurn: [] },
      followup: message => { continued.push(message); },
    };
    const terminal = await ctx.waterfall('agent/request-error', {
      agent: autoAgent, provider: 'omniai', failure: { code: 'PI_AI_ERROR', message: 'upstream_error: Upstream request failed' },
      turn: 0, step: 0, signal: new AbortController().signal,
    }, async () => undefined);
    assert.equal(terminal, undefined, 'the failure stays terminal for the loop');
    assert.equal(continued.length, 0, 'the continuation waits for the failed turn to settle');
    ctx.emit('agent/status', { agent: autoAgent, status: 'idle' });
    assert.equal(continued.length, 1, 'the default settings continue the task once the turn settles');
    assert.equal(continued[0].content[0].text, '继续完成任务', 'the continuation carries the user\'s own phrase');
    check('form mode continues the task with the default continuation settings');

    await handle.dispose();
    console.log(JSON.stringify({ settings: 'pass', passed: results.length, checks: results }, null, 2));
  } finally {
    for (const fiber of fibers.reverse()) await fiber.dispose();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
