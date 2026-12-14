// Covers the two failure classes the user hit in a real run:
//   1. "summarization produced no text summary content" — retried through the
//      host's synchronous compaction/summary-error waterfall, then optionally
//      skipped so the turn continues.
//   2. "upstream_error: Upstream request failed" — bounded retry from
//      agent/request-error for configured providers.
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

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'compact-resilience-'));
const configPath = path.join(work, 'config.json');
const base = { threshold: 95, providers: ['omniai', 'keyruo', 'xingchiapi'], retry: { summary: 1, upstream: 2 }, onCompactionFailure: 'continue' };
fs.writeFileSync(configPath, JSON.stringify(base));
process.env.PROVIDER_TURN_COMPACT_CONFIG = configPath;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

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
  let plan = [];
  class Engine extends BasicCompactionEngine {
    static inject = ['tokenMeter', 'sessions', 'sessionProjections'];
    async summarize() {
      calls++;
      const step = plan.shift() ?? 'ok';
      if (step === 'empty') throw new Error('summarization produced no text summary content');
      if (step === 'upstream') throw Object.assign(new Error('upstream_error: Upstream request failed'), { code: 'PI_AI_ERROR' });
      if (step === 'auth') throw Object.assign(new Error('upstream_error: Upstream request failed (401)'), { code: 'AUTH' });
      if (step === 'deterministic') throw new Error('no provider/model available for summarization: set both BasicCompactionConfig summarization fields');
      return { summary: [{ type: 'text', text: 'checkpoint' }], provider: 'omniai', model: 'fixture' };
    }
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
    for (let i = 0; i < 24; i++) pool.push(await ctx.sessionData.create(`resilience-${i}`));
    const session = (n, provider = 'omniai') => {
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
    const counted = (s) => policy.targetCount(handle.stateOf(s), policy.TARGETS);
    const pre = (s, provider = 'omniai', restored = []) => ctx.waterfall('agent/pre-step', {
      agent: { session: s, options: { provider, model: 'fixture' }, inbox: { splice: (target, start, remove, items) => restored.push(...items) } },
      signal: new AbortController().signal, modelSelection: { provider, model: 'fixture' }, turn: 0, step: 900, messages: [],
    }, async () => ({ kind: 'enter', messages: [] }));

    // 1. Empty summary once, then a usable summary: the host retries through us.
    plan = ['empty', 'ok'];
    const retried = session(95);
    await pre(retried);
    assert.equal(calls, 2);
    assert.equal(counted(retried), 0);
    check('empty summary is retried through compaction/summary-error and then succeeds');

    // 2. Empty summary forever: bounded retries, then the turn continues.
    plan = ['empty', 'empty', 'empty'];
    calls = 0;
    const skipped = session(95);
    await pre(skipped);
    assert.equal(calls, 2, 'one retry means two summary attempts');
    assert.equal(counted(skipped), 95);
    check('persistent empty summary stops retrying and lets the turn continue');

    // 3. Upstream failure on the summary: also retried, then continues.
    plan = ['upstream', 'upstream', 'upstream'];
    calls = 0;
    const upstreamSummary = session(95);
    await pre(upstreamSummary);
    assert.equal(calls, 2);
    assert.equal(counted(upstreamSummary), 95);
    check('PI_AI_ERROR during summarization is retried then tolerated');

    // 3b. A terminal summary error and a deterministic configuration error must
    //     not consume retries or be treated as transient.
    plan = ['auth'];
    calls = 0;
    const authSummary = session(95);
    await pre(authSummary);
    assert.equal(calls, 1); assert.equal(counted(authSummary), 95);
    check('terminal summary errors are not retried');
    plan = ['deterministic'];
    calls = 0;
    const deterministic = session(95);
    await pre(deterministic);
    assert.equal(calls, 1);
    check('deterministic summary configuration errors are not retried');

    // 4. Upstream business request failure: bounded retries, then the error surfaces.
    const failing = session(95);
    const failure = { code: 'PI_AI_ERROR', message: 'upstream_error: Upstream request failed' };
    const fire = () => ctx.waterfall('agent/request-error', { agent: { session: failing }, provider: 'omniai', failure, turn: 0, step: 9, signal: new AbortController().signal }, async () => undefined);
    assert.equal((await fire())?.kind, 'retry');
    assert.equal((await fire())?.kind, 'retry');
    assert.equal(await fire(), undefined);
    check('upstream failures retry the configured number of times, then surface');

    // 5. A non-transient failure is never retried by this plugin.
    const denied = session(95);
    const other = await ctx.waterfall('agent/request-error', { agent: { session: denied }, provider: 'omniai', failure: { code: 'AUTH', message: 'invalid api key' }, turn: 0, step: 10, signal: new AbortController().signal }, async () => undefined);
    assert.equal(other, undefined); check('AUTH and other terminal failures are not retried');
    // A relay that writes "upstream" or a status number into a terminal error
    // must not turn it into a retry.
    for (const [code, message] of [
      ['AUTH', 'upstream_error: Upstream request failed (401)'],
      ['QUOTA', 'upstream quota exhausted'],
      ['INVALID_REQUEST', 'upstream rejected: payload too large'],
      ['INVALID_CREDENTIAL', 'timeout while reading key'],
      ['INVALID_REQUEST', 'max tokens 1500 exceeded'],
    ]) {
      const terminal = session(95);
      const decision = await ctx.waterfall('agent/request-error', { agent: { session: terminal }, provider: 'omniai', failure: { code, message }, turn: 0, step: 12, signal: new AbortController().signal }, async () => undefined);
      assert.equal(decision, undefined, `${code} must not be retried: ${message}`);
    }
    check('terminal codes veto retry even when the message looks like an upstream failure');

    // 6. A provider outside the list never gets the retry treatment.
    const outsider = session(95, 'other');
    const skippedProvider = await ctx.waterfall('agent/request-error', { agent: { session: outsider }, provider: 'other', failure, turn: 0, step: 11, signal: new AbortController().signal }, async () => undefined);
    assert.equal(skippedProvider, undefined); check('providers outside the list are left alone');

    // 7. onCompactionFailure "stop" restores the old blocking behaviour.
    await sleep(600);
    fs.writeFileSync(configPath, JSON.stringify({ ...base, onCompactionFailure: 'stop' }));
    await sleep(600);
    plan = ['empty', 'empty', 'empty'];
    calls = 0;
    const restored = [];
    const blocking = session(95);
    await assert.rejects(pre(blocking, 'omniai', restored), /no text summary content|摘要/);
    assert.equal(calls, 2); assert.equal(counted(blocking), 95);
    check('onCompactionFailure "stop" still blocks instead of sending');

    // 8. No safe region: "continue" must actually let the turn through, and
    //    "stop" must still refuse. An unpaired tool call right at the start of
    //    the surface makes every later position unusable for a summary.
    const dangling = (n) => {
      const s = ctx.sessions.prepare(pool.shift(), { mode: 'create' });
      ctx.sessions.enter(s); ctx.sessions.announce(s);
      s.append('turn/start', { turn: 0 });
      s.append('request/header', { header: { config: { provider: 'omniai', model: 'fixture' } }, reason: 'initial' });
      s.append('step/start', { turn: 0, step: 0 });
      s.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'task' }], source: { kind: 'human' } }), { surfaceOp: 'append' });
      s.append('assistant/message', { turn: 0, step: 0, message: createAssistantMessage({ content: [{ type: 'tool-call', id: 'never-resolved', name: 'fixture', arguments: '{}' }], source: { provider: 'omniai', model: 'fixture' } }), stream: [] }, { surfaceOp: 'append' });
      s.append('step/end', { turn: 0, step: 0 });
      for (let i = 1; i < n; i++) {
        s.append('request/header', { header: { config: { provider: 'omniai', model: 'fixture' } }, reason: 'change' });
        s.append('step/start', { turn: 0, step: i });
        s.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'task '.repeat(200) }], source: { kind: 'human' } }), { surfaceOp: 'append' });
        s.append('assistant/message', { turn: 0, step: i, message: createAssistantMessage({ content: [{ type: 'text', text: 'answer '.repeat(200) }], source: { provider: 'omniai', model: 'fixture' } }), stream: [] }, { surfaceOp: 'append' });
        s.append('step/end', { turn: 0, step: i });
      }
      return s;
    };
    calls = 0;
    const stopShape = dangling(95);
    await assert.rejects(pre(stopShape), /没有可安全压缩|no text summary/);
    assert.equal(calls, 0); check('onCompactionFailure "stop" refuses when no safe region exists');

    await sleep(600);
    fs.writeFileSync(configPath, JSON.stringify(base));
    await sleep(600);
    calls = 0;
    const continueShape = dangling(95);
    await pre(continueShape);
    assert.equal(calls, 0); assert.equal(counted(continueShape), 95);
    check('onCompactionFailure "continue" lets the turn through when no safe region exists');

    await handle.dispose();
    console.log(JSON.stringify({ resilience: 'pass', passed: results.length, checks: results }, null, 2));
  } finally {
    for (const fiber of fibers.reverse()) await fiber.dispose();
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
