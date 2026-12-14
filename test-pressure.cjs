// Real-loop proof that compaction triggered by ordinary token pressure (the
// native `compactIfNeeded(agent,'pressure')` path, driven by a separate
// compaction service instance exactly like the preset strategy in production)
// resets this plugin's shared request counter.
//
// Shape under test mirrors cordis.patch.yml: the plugin lives in its own
// isolated compaction group with `auto:false`, while token pressure is handled
// by an independent compaction backend on the same session.
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createRequire, registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const anchor = path.join(process.env.DSH_INSTALL_DIR, 'package.json');
const req = createRequire(anchor);
const dsh = name => req('@deepseek-ai/dsh-' + name);
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.startsWith(pathToFileURL(__dirname).href) && (specifier === 'zod' || specifier.startsWith('@deepseek-ai/'))) return next(specifier, { ...context, parentURL: pathToFileURL(anchor).href });
  return next(specifier, context);
} });
const { Context } = req('@deepseek-ai/cordis');
const { LlmAdapter, createUserMessage, isAgentLoopRequest } = dsh('llm');
// Isolate from the shipped config so a user edit never changes test meaning.
const configPath = path.join(require('node:os').tmpdir(), `ptc-pressure-${process.pid}.json`);
fs.writeFileSync(configPath, JSON.stringify({ threshold: 95, providers: ['omniai', 'keyruo', 'xingchiapi'] }));
process.env.PROVIDER_TURN_COMPACT_CONFIG = configPath;
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'compact-pressure-'));

// Small synthetic capacity so ordinary text reaches the pressure threshold.
const CONTEXT_WINDOW = 4000;
const MAX_TOKENS = 200;
const PRESSURE = { auto: true, thresholdRatio: 0.2, headroomTokens: 100, retainTokens: 0, maxTokens: MAX_TOKENS };

const user = text => createUserMessage({ source: { kind: 'human' }, content: [{ type: 'text', text }] });
const history = [], summaries = [], inputs = [], ids = [];
const probe = {};

class Local extends LlmAdapter {
  resolveModel(provider, model) {
    return Promise.resolve({ provider, id: model, name: model, context: { contextWindow: CONTEXT_WINDOW }, defaultMaxTokens: MAX_TOKENS });
  }
  async *stream(options) {
    const { messages } = options;
    const business = isAgentLoopRequest(options);
    (business ? history : summaries).push({ assistants: messages.filter(m => m.role === 'assistant').length, last: messages.at(-1)?.role });
    if (business) {
      inputs.push(messages.map(m => m.id));
      const calls = messages.flatMap(m => m.content.filter(c => c.type === 'tool-call').map(c => c.id));
      assert.deepEqual(messages.filter(m => m.role === 'tool').map(m => m.toolCallId), calls);
    }
    if (history.length > 40) throw new Error('unexpected extra request');
    const block = business ? { type: 'text', text: 'local answer' } : { type: 'text', text: 'local-summary-marker' };
    yield { type: 'block-start', index: 0, blockType: block.type };
    yield { type: 'block-end', index: 0, block };
    yield { type: 'usage', usage: { inputTokens: 1200, outputTokens: 15, totalTokens: 1215 } };
    yield { type: 'finish', reason: 'stop' };
  }
}

async function start() {
  const ctx = new Context(), fibers = [];
  const mount = async (p, c = {}, scope = ctx) => { const f = scope.plugin(p, c); fibers.push(f); await f.await(); };
  await mount(dsh('session-persistence-jsonl'), { root });
  for (const name of ['session-data-persisted', 'session-store', 'session-projection', 'token-meter', 'system-prompt', 'tools', 'llm', 'agent', 'agent-loop']) await mount(dsh(name).default);
  const native = dsh('tool-registry-native');
  await mount(native.default ?? native);
  ctx.llm.registerAdapter(['omniai', 'keyruo'], new Local());
  // Independent pressure backend: stands in for the preset token strategy.
  const pressure = ctx.isolate('compaction-pressure');
  await mount(dsh('compaction-basic').default, PRESSURE, pressure);
  // Plugin group, configured exactly like the shipped patch (auto:false).
  const own = ctx.isolate('compaction');
  await mount(dsh('compaction-basic').default, { auto: false }, own);
  const plugin = await import('./index.js');
  await mount(plugin, {}, own);
  const view = await ctx.sessionProjections.register(plugin.definition);
  const close = async () => { await view.dispose(); for (const f of fibers.reverse()) await f.dispose(); };
  probe.ctx = ctx;
  return { ctx, view, close, own, pressure };
}

async function run() {
  const runtime = await start();
  const { ctx, view } = runtime;
  const { agent, dispose } = await ctx.agents.create({ sessionId: 'pressure-test', agentOptions: { provider: 'omniai', model: 'local-1', maxTokens: MAX_TOKENS } });
  const policy = await import('./policy.js');
  const counted = state => policy.targetCount(state, policy.TARGETS);
  const events = [], counts = [];
  ctx.on('session/event', (session, event) => {
    if (!event.type.startsWith('compaction/')) return;
    events.push([event.seq, event.type, event.data.error?.message ?? event.data.shadowedRange ?? null]);
    if (event.type === 'compaction/end') counts.push(counted(view.stateOf(session)));
  });
  try {
    for (let i = 0; i < 6; i++) {
      const message = user(`pressure probe ${i} ` + 'the quick brown fox jumps over the lazy dog. '.repeat(80));
      ids.push(message.id);
      agent.followup(message);
      await agent.whenIdle();
      // Every request keeps its own pending prompt exactly once, in order.
      assert.equal(inputs.at(-1).filter(id => id === message.id).length, 1);
    }
    const state = view.stateOf(agent.session);
    const ends = events.filter(([, type]) => type === 'compaction/end');
    const report = { pressure: 'pass', requests: history.length, prompts: ids.length, compactions: ends.length, counts, state, summaries: summaries.length, generations: agent.session.surface.replaceGeneration, events };
    // Ordinary token pressure really compacted more than once.
    assert.ok(ends.length >= 2, JSON.stringify(report));
    assert.equal(summaries.length, ends.length);
    // Each compaction reset the shared counter, so it never accumulated past one request.
    assert.deepEqual(counts, new Array(ends.length).fill(0));
    // The last request settled after the last compaction: exactly one counted request.
    assert.equal(counted(state), 1);
    assert.equal(state.successes, ends.length);
    assert.equal(history.length, 6);
    // The plugin itself never compacted below its own threshold.
    assert.equal(history.length, ids.length);
    console.log(JSON.stringify(report));
  } finally { await dispose(); await runtime.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
