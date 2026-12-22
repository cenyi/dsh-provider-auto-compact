// Proves the automatic continuation end to end with a real Agent loop: a
// transient upstream failure that spends the retry budget queues the same
// follow-up prompt the user would type, the configured count bounds consecutive
// failures, a completed turn refills that allowance, and a provider outside the
// list, a terminal code or a count of zero never continues.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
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
const configPath = path.join(os.tmpdir(), `ptc-continue-${process.pid}.json`);
const base = {
  threshold: 95, providers: ['omniai'], retry: { summary: 0, upstream: 0 }, onCompactionFailure: 'stop',
  autoContinue: true, autoContinueProviders: ['omniai'], autoContinueRetries: 2,
};
fs.writeFileSync(configPath, JSON.stringify(base));
process.env.PROVIDER_TURN_COMPACT_CONFIG = configPath;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'compact-continue-'));
const sleep = ms => new Promise(done => setTimeout(done, ms));
const user = text => createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] });
const upstream = () => ({ code: 'PI_AI_ERROR', message: 'upstream_error: Upstream service temporarily unavailable' });
const requests = [];
let failurePlan = [];
class Local extends LlmAdapter {
  async *stream(options) {
    if (!isAgentLoopRequest(options)) {
      yield { type: 'block-start', index: 0, blockType: 'text' };
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'local-summary-marker' } };
      yield { type: 'finish', reason: { kind: 'stop' } };
      return;
    }
    requests.push(options.provider);
    if (failurePlan.length) {
      yield { type: 'finish', reason: { kind: 'error', failure: failurePlan.shift() } };
      return;
    }
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: 'task finished' };
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'task finished' } };
    yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 3, totalTokens: 13 } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }
}
async function start() {
  const ctx = new Context();
  const fibers = [];
  const mount = async (plugin, config = {}, scope = ctx) => { const fiber = scope.plugin(plugin, config); fibers.push(fiber); await fiber.await(); };
  await mount(dsh('session-persistence-jsonl'), { root });
  for (const name of ['session-data-persisted', 'session-store', 'session-projection', 'token-meter', 'system-prompt', 'tools', 'llm', 'agent', 'agent-loop']) await mount(dsh(name).default);
  const native = dsh('tool-registry-native');
  await mount(native.default ?? native);
  ctx.llm.registerAdapter(['omniai', 'keyruo'], new Local());
  const group = ctx.isolate('compaction');
  await mount(dsh('compaction-basic').default, { auto: false }, group);
  const plugin = await import('./index.js');
  await mount(plugin, {}, group);
  const view = await ctx.sessionProjections.register(plugin.definition);
  const close = async () => { await view.dispose(); for (const fiber of fibers.reverse()) await fiber.dispose(); };
  return { ctx, view, close };
}
const events = session => Array.from({ length: session.seq }, (_, index) => session.eventAt(index));
const continuations = session => events(session).filter(event => event.type === 'user/message'
  && event.data?.source?.kind === 'user'
  && event.data?.content?.some?.(block => block?.type === 'text' && block.text === '继续完成任务'));
const lastTurn = session => events(session).filter(event => event.type === 'turn/end').at(-1)?.data?.reason?.kind;
async function run() {
  const runtime = await start();
  const { ctx } = runtime;
  const results = [];
  const check = label => results.push(label);
  let counter = 0;
  // One agent, one prompt, then report what the loop did before it is disposed.
  const attempt = async (provider, plan) => {
    failurePlan = plan;
    const before = requests.length;
    const { agent, dispose } = await ctx.agents.create({ sessionId: `continue-${counter++}`, agentOptions: { provider, model: 'local-1' } });
    try {
      agent.followup(user('finish the task'));
      await agent.whenIdle();
      return { requests: requests.length - before, continuations: continuations(agent.session).length, lastTurn: lastTurn(agent.session) };
    } finally {
      await dispose();
    }
  };

  let result = await attempt('omniai', [upstream()]);
  assert.equal(result.requests, 2, 'one transient failure is followed by exactly one automatic continuation');
  assert.equal(result.continuations, 1, 'the continuation prompt is recorded once');
  assert.equal(result.lastTurn, 'completed', 'the continued turn finishes the task');
  check('a transient upstream failure continues the task automatically and finishes it');

  result = await attempt('omniai', [upstream(), upstream(), upstream()]);
  assert.equal(result.requests, 3, 'the first two failures continue and the third reaches the limit');
  assert.equal(result.continuations, 2, 'the configured count bounds the continuations');
  assert.equal(result.lastTurn, 'error', 'an exhausted task still ends failed');
  check('the continue count bounds consecutive automatic continuations');

  // A completed turn refills the allowance, so a later failure continues again.
  const reused = await ctx.agents.create({ sessionId: 'continue-refill', agentOptions: { provider: 'omniai', model: 'local-1' } });
  try {
    failurePlan = [upstream()];
    requests.length = 0;
    reused.agent.followup(user('first attempt'));
    await reused.agent.whenIdle();
    assert.equal(requests.length, 2, 'the first failure continues');
    assert.equal(lastTurn(reused.agent.session), 'completed');
    failurePlan = [upstream()];
    reused.agent.followup(user('second attempt'));
    await reused.agent.whenIdle();
    assert.equal(continuations(reused.agent.session).length, 2, 'the refilled allowance continues a later failure too');
    assert.equal(lastTurn(reused.agent.session), 'completed');
    check('a completed turn refills the automatic continuation allowance');
  } finally {
    await reused.dispose();
  }

  result = await attempt('keyruo', [upstream()]);
  assert.equal(result.requests, 1, 'a provider outside the continuation list is left alone');
  assert.equal(result.continuations, 0);
  check('a provider outside the continuation list never continues');

  result = await attempt('omniai', [{ code: 'AUTH', message: 'invalid api key' }]);
  assert.equal(result.requests, 1, 'a terminal failure is not continued');
  assert.equal(result.continuations, 0);
  check('a terminal failure code never continues');

  await sleep(600);
  fs.writeFileSync(configPath, JSON.stringify({ ...base, autoContinueRetries: 0 }));
  await sleep(600);
  result = await attempt('omniai', [upstream()]);
  assert.equal(result.requests, 1, 'a count of zero disables the continuation');
  assert.equal(result.continuations, 0);
  check('a continue count of zero disables automatic continuation');

  await runtime.close();
  console.log(JSON.stringify({ continue: 'pass', passed: results.length, checks: results }, null, 2));
}
run().catch(error => { console.error(error); process.exitCode = 1; });
