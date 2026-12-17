export const THRESHOLD = 95;
export const TARGETS = ['omniai', 'keyruo', 'xingchiapi'];
export const isTarget = provider => TARGETS.includes(provider);
export const initialState = () => ({ provider: '', successes: 0, pending: null, byProvider: {} });

// Count every settled attempt per provider. Which providers matter, and the
// threshold, are decided at request time from live config, so changing either
// never rewrites how durable history folds.
export function fold(state, event) {
  const d = event.data;
  if (event.type === 'request/header') return { ...state, provider: d.header.config.provider };
  if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
    const provider = event.type === 'assistant/message' ? (d.message.source?.provider ?? state.provider) : state.provider;
    const byProvider = { ...state.byProvider, [provider]: (state.byProvider[provider] ?? 0) + 1 };
    return { ...state, byProvider };
  }
  // Only a matching summary, surface replacement and successful end establish
  // a new baseline. A prune or an interrupted transaction keeps the old counts.
  if (event.type === 'compaction/start') return { ...state, pending: { id: d.compactionId, start: event.seq, summary: -1, replacement: false, range: null } };
  const pending = state.pending;
  if (!pending) return state;
  if (event.type === 'compaction/summary' && d.compactionId === pending.id) {
    return { ...state, pending: { ...pending, summary: event.seq, range: d.shadowedRange } };
  }
  if (event.type === 'user/message' && pending.summary >= 0 && event.seq === pending.summary + 1) {
    const op = event.surfaceOp;
    const replacement = op?.op === 'replace' && op.startSeq === pending.range?.start && op.endSeq === pending.range?.end
      && event.sourceEventSeqs?.includes(pending.summary) && event.sourceEventSeqs?.includes(pending.start);
    return { ...state, pending: { ...pending, replacement: Boolean(replacement) } };
  }
  if (event.type === 'compaction/end' && d.compactionId === pending.id) {
    const success = d.error === undefined && pending.replacement;
    return { ...state, pending: null, byProvider: success ? {} : state.byProvider, successes: state.successes + Number(success) };
  }
  return state;
}

// Configured providers share one session-wide cycle; anything else is ignored.
export function targetCount(state, providers = TARGETS) {
  return providers.reduce((total, provider) => total + (state.byProvider[provider] ?? 0), 0);
}

export function assistantCount(session) {
  return session.surface.nodes.reduce((n, seq) => n + Number(session.eventAt(seq)?.type === 'assistant/message'), 0);
}

// Fallback for the host's toolPairingBalancedBefore when that package cannot be
// imported, as happens for a linked install. A cut is balanced when every tool
// call before it already has its result. The compaction service validates every
// range again, so a lenient answer only costs a rejected attempt.
export function toolPairingBalance(session) {
  const cut = new Map();
  let open = 0;
  for (const seq of session.surface.nodes) {
    cut.set(seq, open === 0);
    const type = session.eventAt(seq)?.type;
    if (type === 'tool/call') open++;
    else if (type === 'tool/result') open = Math.max(0, open - 1);
  }
  return seq => {
    if (!cut.has(seq)) throw new Error(`tool-pairing balance: surface seq ${seq} not found`);
    return cut.get(seq);
  };
}

// Surface positions, never numeric seq order: summaries replace old regions with new seqs.
export function selectRange(session, balancedBefore, retain = 20) {
  const nodes = session.surface.nodes;
  const first = session.eventAt(nodes[0])?.type === 'system/message' ? 1 : 0;
  let keep = nodes.length;
  let assistants = 0;
  for (let i = nodes.length - 1; i >= first; i--) {
    if (session.eventAt(nodes[i])?.type === 'assistant/message' && ++assistants >= retain) { keep = i; break; }
  }
  // For retry-only cycles with little output, retain the latest message.
  if (keep === nodes.length) keep = Math.max(first, nodes.length - 1);
  // Keep the immediately preceding user prompt with the retained answer.
  if (keep > first && session.eventAt(nodes[keep - 1])?.type === 'user/message') keep--;
  while (keep > first && !balancedBefore(session, nodes[keep])) keep--;
  if (keep <= first || !balancedBefore(session, nodes[first])) return null;
  if (!nodes.slice(first, keep).some(seq => session.eventAt(seq)?.type === 'assistant/message')) return null;
  return { start: nodes[first], end: nodes[keep - 1] };
}
