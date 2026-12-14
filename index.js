import { z } from 'zod';
import schema from '@deepseek-ai/schemastery';
import { statSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { toolPairingBalancedBefore } from '@deepseek-ai/dsh-compaction';
import { initialState, fold, TARGETS, THRESHOLD, assistantCount, selectRange, targetCount } from './policy.js';

export const name = 'provider-turn-compact';
export const inject = ['sessionProjections', 'compaction'];
// Largest retained tail (20) plus one full request of slack: the history guard
// waits until history outgrows anything a compaction could have kept, so even
// threshold 21 never summarizes on every single request.
const HISTORY_FLOOR = 22;

// client.js renders the editor. Setting this variable before module load selects
// a separate JSON source. currentConfig checks its mtime at most twice a second.
const FILE_MODE = process.env.PROVIDER_TURN_COMPACT_CONFIG !== undefined;
const CONFIG_PATH = FILE_MODE ? resolve(process.env.PROVIDER_TURN_COMPACT_CONFIG) : '';

// Host classification of provider-side failures worth retrying. The host's own
// llm-retry already covers SERVER/TRANSPORT/TIMEOUT/EMPTY_RESPONSE/RATE_LIMIT;
// PI_AI_ERROR and UNKNOWN are what a relay reports when it fails without a
// usable status, which is exactly the `upstream_error` shape.
const DEFAULT_RETRY_CODES = Object.freeze(['PI_AI_ERROR', 'UNKNOWN', 'SERVER', 'TRANSPORT', 'TIMEOUT', 'STREAM_CLOSED', 'EMPTY_RESPONSE', 'RATE_LIMIT', 'MALFORMED_RESPONSE']);
const DEFAULT_RETRY = Object.freeze({ summary: 1, upstream: 2, providerCodes: DEFAULT_RETRY_CODES });
const DEFAULT_ON_FAILURE = 'continue';
// Codes that a retry can never fix. They veto before any message text is read,
// so a relay that writes "upstream" or a 5xx number into an auth error can never
// turn a terminal failure into a retry loop.
const TERMINAL_CODES = Object.freeze(['AUTH', 'INVALID_REQUEST', 'INVALID_CREDENTIAL', 'INVALID_CONFIG', 'MISSING_CREDENTIAL', 'NO_CREDENTIAL_STORE', 'QUOTA', 'ACCOUNT_QUOTA', 'ACCOUNT_SIGN_IN_REQUIRED', 'ACCOUNT_TOKEN_INVALID', 'CONTEXT_WINDOW_EXCEEDED', 'MODEL_UNSUPPORTED', 'UNKNOWN_MODEL', 'CONTENT_REFUSED', 'UNSUPPORTED_CONTENT', 'UNSUPPORTED_OPTION', 'UNSUPPORTED_REASONING_EFFORT', 'INVALID_TOOL_ARGUMENTS']);
// Only an unambiguous transport/relay wording counts; a bare number is not a
// status, so `max tokens 1500` or `request id 25007` stay terminal.
const TRANSIENT_MESSAGE = /upstream|network|socket|timed? out|ECONN[A-Z]+|temporar(?:il)?y|stream (?:closed|ended)|connection (?:reset|closed)|bad gateway|service unavailable|gateway timeout|\b(?:500|502|503|504)\b/i;
const SUMMARY_RETRY_PATTERN = /no text summary content|empty (?:response|summary)|upstream|network|socket|timed? out|ECONN[A-Z]+|rate.?limit|bad gateway|service unavailable|gateway timeout/i;

const DEFAULTS = Object.freeze({
  threshold: THRESHOLD,
  providers: Object.freeze([...TARGETS]),
  summaryRetries: DEFAULT_RETRY.summary,
  upstreamRetries: DEFAULT_RETRY.upstream,
  retryProviderCodes: DEFAULT_RETRY.providerCodes,
  onCompactionFailure: DEFAULT_ON_FAILURE,
});

// Keep the root object ordinary. Settings projects the six volatile fields and
// the Loader can replace their values without restarting the running instance.
export const Config = schema.object({
  threshold: schema.number().step(1).min(2).max(1000).default(DEFAULTS.threshold)
    .description('已结算请求达到多少次后压缩一次；最小 2，实际保留 min(20, threshold-1) 条回复').volatile(),
  providers: schema.array(schema.string()).default([...DEFAULTS.providers])
    .description('参与共享计数的 Provider ID，精确匹配，例如 omniai、keyruo、xingchiapi').volatile(),
  summaryRetries: schema.number().step(1).min(0).max(5).default(DEFAULTS.summaryRetries)
    .description('摘要返回空文本或遇到瞬时错误时的重试次数，0 表示不重试').volatile(),
  upstreamRetries: schema.number().step(1).min(0).max(5).default(DEFAULTS.upstreamRetries)
    .description('业务请求遇到瞬时上游错误时的自动重试次数，0 表示不重试').volatile(),
  retryProviderCodes: schema.array(schema.string()).default([...DEFAULTS.retryProviderCodes])
    .description('允许重试的失败码；AUTH、QUOTA、INVALID_REQUEST 等终止码始终不重试').volatile(),
  onCompactionFailure: schema.union([schema.const('continue'), schema.const('stop')]).default(DEFAULTS.onCompactionFailure)
    .description('压缩失败后继续发请求（continue）还是阻止发送并保留输入（stop）').volatile(),
});

let config = { threshold: DEFAULTS.threshold, providers: [...DEFAULTS.providers], retry: DEFAULT_RETRY, onCompactionFailure: DEFAULTS.onCompactionFailure };
// The last usable settings snapshot. Volatile form fields mutate in place, so
// every request re-reads them instead of caching the values from apply().
let formRead = null;
let formConfig = config;
let stamp = -1;
let checkedAt = 0;
let lastError = '';

// A volatile field reaches apply() as a wrapper whose `.get()` returns the live
// value; ordinary fields and file values arrive as plain data.
function readField(value, fallback) {
  if (value === undefined || value === null) return fallback;
  return typeof value.get === 'function' ? value.get() : value;
}

// A value may come from the apply() argument, from a volatile wrapper, or from
// the fiber's live config, which is where the Loader keeps the current values.
function makeReader(param, live) {
  return (key, fallback) => {
    const fromParam = readField(param?.[key], undefined);
    if (fromParam !== undefined) return fromParam;
    const fromLive = readField(live?.[key], undefined);
    return fromLive === undefined ? fallback : fromLive;
  };
}

// Accepts the form shape, wrapper fields, and the older nested `retry` file shape.
function acceptWith(read) {
  const retry = read('retry', {});
  const threshold = read('threshold', DEFAULTS.threshold);
  const providers = read('providers', DEFAULTS.providers);
  const onCompactionFailure = read('onCompactionFailure', DEFAULTS.onCompactionFailure);
  const summary = read('summaryRetries', undefined) ?? retry.summary ?? DEFAULTS.summaryRetries;
  const upstream = read('upstreamRetries', undefined) ?? retry.upstream ?? DEFAULTS.upstreamRetries;
  const codes = read('retryProviderCodes', undefined) ?? retry.providerCodes ?? DEFAULTS.retryProviderCodes;
  // One assistant message must survive compaction, so 2 is the smallest useful cycle.
  if (!Number.isInteger(threshold) || threshold < 2) throw new Error('threshold must be an integer >= 2');
  if (!Array.isArray(providers) || providers.length === 0) throw new Error('providers must be a non-empty array');
  for (const provider of providers) {
    if (typeof provider !== 'string' || provider.length === 0) throw new Error('every provider must be a non-empty string');
  }
  for (const [field, value] of [['summaryRetries', summary], ['upstreamRetries', upstream]]) {
    if (!Number.isInteger(value) || value < 0 || value > 5) throw new Error(`${field} must be an integer from 0 to 5`);
  }
  if (!Array.isArray(codes) || codes.length === 0) throw new Error('retryProviderCodes must be a non-empty array');
  for (const code of codes) {
    if (typeof code !== 'string' || code.length === 0) throw new Error('every retryProviderCodes entry must be a non-empty string');
  }
  if (onCompactionFailure !== 'continue' && onCompactionFailure !== 'stop') throw new Error('onCompactionFailure must be "continue" or "stop"');
  return {
    threshold, providers: [...new Set(providers)],
    retry: {
      summary,
      upstream,
      providerCodes: [...new Set(codes)],
    },
    onCompactionFailure,
  };
}

function accept(raw) {
  if (raw !== undefined && (raw === null || typeof raw !== 'object' || Array.isArray(raw))) throw new Error('config must be a JSON object');
  return acceptWith(makeReader(raw, undefined));
}

function currentConfig(ctx) {
  if (!FILE_MODE) {
    try { formConfig = acceptWith(formRead); }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== lastError) { lastError = message; ctx.logger.warn(`provider turn compaction: keeping the previous settings, rejected: ${message}`); }
    }
    return formConfig;
  }
  const now = Date.now();
  if (now - checkedAt < 500) return config;
  checkedAt = now;
  let stats;
  try { stats = statSync(CONFIG_PATH); }
  catch {
    if (stamp !== 0) { stamp = 0; config = { threshold: THRESHOLD, providers: TARGETS.slice(), retry: DEFAULT_RETRY, onCompactionFailure: DEFAULT_ON_FAILURE }; lastError = ''; }
    return config;
  }
  if (stats.mtimeMs === stamp) return config;
  stamp = stats.mtimeMs;
  try {
    config = accept(JSON.parse(readFileSync(CONFIG_PATH, 'utf8')));
    if (lastError) { ctx.logger.info(`provider turn compaction: config reloaded (threshold ${config.threshold}, ${config.providers.length} providers)`); lastError = ''; }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message !== lastError) { lastError = message; ctx.logger.warn(`provider turn compaction: keeping the previous config, ${CONFIG_PATH} rejected: ${message}`); }
  }
  return config;
}

export const definition = {
  key: 'localProviderTurnCompact', stateVersion: 2,
  stateSchema: z.object({
    provider: z.string(), successes: z.number(),
    pending: z.object({ id: z.string(), start: z.number(), summary: z.number(), replacement: z.boolean(),
      range: z.object({ start: z.number(), end: z.number() }).nullable() }).nullable(),
    byProvider: z.record(z.string(), z.number()),
  }),
  init: initialState, apply: fold,
};

export async function apply(ctx, rawConfig) {
  // Prefer the live references supplied to apply(). Fall back to the fiber's
  // raw config when a field is absent in the resolved object.
  formRead = makeReader(rawConfig, ctx.fiber?.config);
  formConfig = acceptWith(formRead);
  const projection = await ctx.sessionProjections.register(definition);
  const locks = new WeakMap();
  // Bounded per-session retry bookkeeping. Nothing here is durable: a restart
  // simply grants a fresh allowance instead of replaying old attempts.
  const summaryRetries = new WeakMap();
  const requestRetries = new WeakMap();

  // The host asks this waterfall whether one failed summarization should be
  // retried. It is a synchronous waterfall, so the answer must be a boolean:
  // returning a promise would be read as "recovered" and retry forever.
  ctx.on('compaction/summary-error', ({ session, error }) => {
    const cfg = currentConfig(ctx);
    const message = error instanceof Error ? error.message : String(error);
    const code = error?.code;
    if (typeof code === 'string' && TERMINAL_CODES.includes(code)) return false;
    const transient = (typeof code === 'string' && cfg.retry.providerCodes.includes(code)) || SUMMARY_RETRY_PATTERN.test(message);
    if (!transient) return false;
    const used = summaryRetries.get(session) ?? 0;
    if (used >= cfg.retry.summary) return false;
    summaryRetries.set(session, used + 1);
    ctx.logger.warn(`provider turn compaction: retrying summarization (${used + 1}/${cfg.retry.summary}): ${message}`);
    return true;
  });
  ctx.on('session/event', (session, event) => {
    if (event.type === 'compaction/end') summaryRetries.delete(session);
  });

  async function ensure(agent, signal, cfg) {
    signal.throwIfAborted();
    const session = agent.session;
    const running = locks.get(session);
    if (running) { await running; signal.throwIfAborted(); return; }
    const before = projection.stateOf(session);
    const beforeAssistants = assistantCount(session);
    // The history guard is a safety net, not a second copy of the request
    // counter: with a small threshold its own floor keeps a compaction from
    // leaving so little slack that every later request summarizes again.
    const historyLimit = Math.max(cfg.threshold, HISTORY_FLOOR);
    if (targetCount(before, cfg.providers) < cfg.threshold && beforeAssistants < historyLimit) return;
    const operation = (async () => {
      // Never retain more replies than the threshold can tolerate: a fixed
      // 20 would make every threshold <= 20 unable to finish.
      const retain = Math.min(20, cfg.threshold - 1);
      const range = selectRange(session, toolPairingBalancedBefore, retain);
      if (!range) {
        if (cfg.onCompactionFailure === 'stop') throw new Error(`${cfg.threshold}次自动压缩：当前历史没有可安全压缩的完整区域，已停止继续发送请求。`);
        ctx.logger.warn('provider turn compaction: continuing without compaction because no complete region can be summarized safely');
        return;
      }
      let result;
      try { result = await ctx.compaction.compactRegion(range.start, range.end, agent, signal); }
      catch (error) {
        if (signal.aborted || cfg.onCompactionFailure === 'stop') throw error;
        const message = error instanceof Error ? error.message : String(error);
        ctx.logger.warn(`provider turn compaction: continuing without compaction because onCompactionFailure is "continue": ${message}`);
        return;
      }
      signal.throwIfAborted();
      const after = projection.stateOf(session);
      const incomplete = !result || after.successes <= before.successes;
      const unshrunk = assistantCount(session) >= beforeAssistants;
      if (incomplete || unshrunk) {
        if (cfg.onCompactionFailure === 'stop') throw new Error(incomplete
          ? `${cfg.threshold}次自动压缩：摘要未提交，已停止继续发送请求。`
          : `${cfg.threshold}次自动压缩：摘要已提交但目前没有可安全缩减的区域，已停止继续发送请求。`);
        ctx.logger.warn(`provider turn compaction: continuing without a useful compaction (${incomplete ? 'summary not committed' : 'no safe reduction'})`);
        return;
      }
      ctx.logger.info(`provider turn compaction: ${targetCount(before, cfg.providers)} counted requests; retained ${assistantCount(session)} of ${beforeAssistants} assistant messages`);
    })();
    locks.set(session, operation);
    try { await operation; } finally { if (locks.get(session) === operation) locks.delete(session); }
  }
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next();
    const cfg = currentConfig(ctx);
    if (decision.kind === 'enter' && cfg.providers.includes(payload.modelSelection.provider)) {
      try { await ensure(payload.agent, payload.signal, cfg); }
      catch (error) {
        // The loop claims input before pre-step, but admits it only after this hook.
        // Restore original input without waking the failed turn or copying runtime context.
        if (!payload.signal.aborted && payload.messages.length) payload.agent.inbox.splice('next-step', 0, 0, payload.messages);
        throw error;
      }
    }
    return decision;
  }, { prepend: true });
  // Same-step retries bypass pre-step; preserve the existing retry owner's decision.
  ctx.on('agent/request-error', async (payload, next) => {
    const decision = await next();
    const cfg = currentConfig(ctx);
    if (decision?.kind === 'retry' && cfg.providers.includes(payload.provider)) { await ensure(payload.agent, payload.signal, cfg); return decision; }
    if (decision !== undefined || payload.signal.aborted) return decision;
    if (!cfg.providers.includes(payload.provider) || cfg.retry.upstream === 0) return decision;
    const failure = payload.failure ?? {};
    const code = typeof failure.code === 'string' ? failure.code : '';
    const message = typeof failure.message === 'string' ? failure.message : '';
    if (TERMINAL_CODES.includes(code)) return decision;
    const transient = cfg.retry.providerCodes.includes(code) || TRANSIENT_MESSAGE.test(message);
    if (!transient) return decision;
    // Key the allowance by turn and step so a fresh step always starts clean.
    let perSession = requestRetries.get(payload.agent.session);
    if (perSession === undefined) { perSession = new Map(); requestRetries.set(payload.agent.session, perSession); }
    const key = `${payload.turn}:${payload.step}`;
    const used = perSession.get(key) ?? 0;
    if (used >= cfg.retry.upstream) {
      ctx.logger.warn(`provider turn compaction: giving up after ${used} upstream retries for ${payload.provider}: ${message || code}`);
      return decision;
    }
    perSession.set(key, used + 1);
    ctx.logger.warn(`provider turn compaction: retrying upstream request (${used + 1}/${cfg.retry.upstream}) for ${payload.provider}: ${message || code}`);
    await new Promise(done => setTimeout(done, Math.min(4000, 600 * (used + 1))));
    payload.signal.throwIfAborted();
    return { kind: 'retry' };
  }, { prepend: true });
}
