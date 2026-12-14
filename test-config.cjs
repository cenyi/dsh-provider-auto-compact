// Proves the threshold and provider list come from live config data rather than
// from the loaded module, so editing config.json applies without a DSH restart.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { createRequire, registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const req = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
registerHooks({ resolve(specifier, context, next) {
  if ((specifier.startsWith('@deepseek-ai/') || specifier === 'zod') && context.parentURL?.startsWith(pathToFileURL(__dirname).href)) return next(specifier, { ...context, parentURL: pathToFileURL(path.join(process.env.DSH_INSTALL_DIR, 'package.json')).href });
  return next(specifier, context);
} });

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'compact-config-'));
const configPath = path.join(work, 'config.json');
const write = (value) => fs.writeFileSync(configPath, JSON.stringify(value), 'utf8');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
write({ threshold: 3, providers: ['omniai'] });
process.env.PROVIDER_TURN_COMPACT_CONFIG = configPath;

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
  let calls = 0;
  class Engine extends BasicCompactionEngine {
    static inject = ['tokenMeter', 'sessions', 'sessionProjections'];
    async summarize() { calls++; return { summary: [{ type: 'text', text: 'checkpoint' }], provider: 'omniai', model: 'fixture' }; }
  }
  const ctx = new Context();
  const fibers = [];
  const results = [];
  const check = (label) => results.push(label);
  try {
    for (const P of [Data, SessionStore, SessionProjectionRegistry, TokenMeter]) fibers.push(await ctx.plugin(P));
    fibers.push(await ctx.plugin(Engine, { auto: false }));
    fibers.push(await ctx.plugin(plugin));
    const handle = await ctx.sessionProjections.register(plugin.definition);
    const pool = [];
    for (let i = 0; i < 16; i++) pool.push(await ctx.sessionData.create(`config-${i}`));
    const session = (n, provider) => {
      const s = ctx.sessions.prepare(pool.shift(), { mode: 'create' });
      ctx.sessions.enter(s);
      ctx.sessions.announce(s);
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
    const pre = (s, provider) => ctx.waterfall('agent/pre-step', { agent: { session: s, options: { provider, model: 'fixture' } }, signal: new AbortController().signal, modelSelection: { provider, model: 'fixture' }, turn: 0, step: 500, messages: [] }, async () => ({ kind: 'enter', messages: [] }));

    // threshold 3, providers [omniai]
    await pre(session(3, 'omniai'), 'omniai');
    assert.equal(calls, 1); check('threshold 3 from config triggers at 3 instead of 95');
    await pre(session(2, 'omniai'), 'omniai');
    assert.equal(calls, 1); check('below the configured threshold nothing happens');
    await pre(session(3, 'keyruo'), 'keyruo');
    assert.equal(calls, 1); check('a provider outside the configured list is ignored');

    // rewrite the same file: threshold 2, providers [keyruo, xingchiapi]
    await sleep(600);
    write({ threshold: 2, providers: ['keyruo', 'xingchiapi'] });
    await sleep(600);
    await pre(session(2, 'keyruo'), 'keyruo');
    assert.equal(calls, 2); check('adding a provider takes effect in the same process');
    await pre(session(3, 'omniai'), 'omniai');
    assert.equal(calls, 2); check('removing a provider takes effect in the same process');
    await pre(session(2, 'xingchiapi'), 'xingchiapi');
    assert.equal(calls, 3); check('lowering the threshold applies without restart');

    // an invalid edit must not break the running policy
    await sleep(600);
    write({ threshold: 0, providers: [] });
    await sleep(600);
    const kept = session(2, 'keyruo');
    await pre(kept, 'keyruo');
    assert.equal(calls, 4); check('invalid config is rejected and the previous config keeps working');

    // deleting the file falls back to the built-in defaults
    await sleep(600);
    fs.unlinkSync(configPath);
    await sleep(600);
    await pre(session(2, 'omniai'), 'omniai');
    assert.equal(calls, 4); check('missing config falls back to the default threshold');

    // A threshold at or below the default 20 retained replies must still finish,
    // instead of blocking the conversation forever after one successful summary.
    await sleep(600);
    write({ threshold: 10, providers: ['omniai'] });
    await sleep(600);
    const small = session(12, 'omniai');
    await pre(small, 'omniai');
    assert.equal(calls, 5);
    assert.equal(policy.assistantCount(small), 9);
    assert.equal(policy.targetCount(handle.stateOf(small), ['omniai']), 0);
    check('threshold 10 keeps 9 replies and does not block the turn');

    const quiet = session(10, 'other');
    await pre(quiet, 'omniai');
    assert.equal(calls, 5); check('history below the guard floor does not summarize on every request');
    const guard = session(22, 'other');
    await pre(guard, 'omniai');
    assert.equal(calls, 6); assert.equal(policy.assistantCount(guard), 9);
    check('the history guard still fires once history really grows');

    // Threshold 21 leaves a 20-reply tail, so the guard must still allow one
    // full request before summarizing again.
    await sleep(600);
    write({ threshold: 21, providers: ['omniai'] });
    await sleep(600);
    const edge = session(21, 'omniai');
    await pre(edge, 'omniai');
    assert.equal(calls, 7); assert.equal(policy.assistantCount(edge), 20);
    const relaxed = session(20, 'other');
    await pre(relaxed, 'omniai');
    assert.equal(calls, 7); check('threshold 21 leaves one request of slack before summarizing again');

    await sleep(600);
    write({ threshold: 2, providers: ['omniai'] });
    await sleep(600);
    const tiny = session(3, 'omniai');
    await pre(tiny, 'omniai');
    assert.equal(calls, 8); assert.equal(policy.assistantCount(tiny), 1);
    check('threshold 2 keeps a single reply');

    await sleep(600);
    write({ threshold: 1, providers: ['omniai'] });
    await sleep(600);
    const afterInvalid = session(2, 'omniai');
    await pre(afterInvalid, 'omniai');
    assert.equal(calls, 9); check('threshold 1 is rejected and the previous threshold keeps working');

    const state = handle.stateOf(kept);
    assert.deepEqual(policy.targetCount(state, ['keyruo', 'xingchiapi']), 0);
    check('config changes never rewrite the durable fold');
    await handle.dispose();
    console.log(JSON.stringify({ config: 'pass', passed: results.length, checks: results }, null, 2));
  } finally {
    for (const fiber of fibers.reverse()) await fiber.dispose();
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
