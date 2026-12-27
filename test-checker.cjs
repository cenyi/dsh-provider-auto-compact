// Drives the real check panel with a fake React and a fake fetch, so the
// selection, request shape and incremental result painting are proven without
// a browser or a live Provider.
const path = require('node:path');
const assert = require('node:assert/strict');

const CATALOG = {
  groups: [
    { id: 'omniai', name: 'OmniAI', models: [{ id: 'good', name: 'Good' }, { id: 'empty', name: 'Empty' }] },
    { id: 'keyruo', name: 'Keyruo', models: [{ id: 'relay', name: 'Relay' }, { id: 'slow', name: 'Slow' }] },
  ],
  failures: [{ id: 'xingchiapi', name: 'XingChiaPi', message: '503 from the relay' }],
};
const LINES = [
  { provider: 'omniai', model: 'good', ok: true, elapsed: 120, sample: 'ok' },
  { provider: 'omniai', model: 'empty', ok: false, code: 'EMPTY_RESPONSE', message: 'no text', elapsed: 90 },
  { provider: 'keyruo', model: 'relay', ok: false, code: 'PI_AI_ERROR', message: 'upstream', elapsed: 300 },
  { provider: 'keyruo', model: 'slow', ok: true, elapsed: 2100, sample: 'ok' },
];

let cursor = 0;
const hooks = [];
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState(initial) {
    const at = cursor++;
    if (!(at in hooks)) hooks[at] = typeof initial === 'function' ? initial() : initial;
    return [hooks[at], value => { hooks[at] = typeof value === 'function' ? value(hooks[at]) : value; }];
  },
  useEffect(effect, deps) {
    const at = cursor++;
    const previous = hooks[at];
    const changed = !previous || deps.some((dep, index) => dep !== previous.deps[index]);
    hooks[at] = { deps, cleanup: changed ? (previous?.cleanup?.(), effect()) : previous.cleanup };
  },
  useCallback(callback, deps) {
    const at = cursor++;
    const previous = hooks[at];
    if (!previous || deps.some((dep, index) => dep !== previous.deps[index])) hooks[at] = { callback, deps };
    return hooks[at].callback;
  },
  useSyncExternalStore(_subscribe, get) { return get(); },
};

const requests = [];
let probeLines = LINES;
globalThis.fetch = async (url, options) => {
  requests.push({ url, options });
  // The panel reads text first so an error reply without JSON still shows its status.
  if (url === '/_ptc/catalog') return { ok: true, status: 200, text: async () => JSON.stringify(CATALOG) };
  if (url !== '/_ptc/probe') throw Error(`unexpected ${url}`);
  let index = 0;
  const encoder = new TextEncoder();
  return {
    ok: true, status: 200,
    body: { getReader: () => ({ read: async () => index < probeLines.length
      ? { value: encoder.encode(`${JSON.stringify(probeLines[index++])}\n`), done: false }
      : { value: undefined, done: true } }) },
  };
};
globalThis.window = {
  addEventListener() {}, removeEventListener() {},
  __ModuleLoader__: { load(definition) { globalThis.__plugin = definition.factory(() => React); } },
};

const settled = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await new Promise(resolve => setImmediate(resolve)); };
const flat = children => children.flatMap(child => Array.isArray(child) ? flat(child) : child == null || child === false ? [] : [child]);
const findAll = (node, test, found = []) => {
  if (!node || typeof node !== 'object' || node === true) return found;
  if (test(node)) found.push(node);
  for (const child of flat(node.children ?? [])) findAll(child, test, found);
  return found;
};
const byClass = (node, name) => findAll(node, item => String(item.props?.className ?? '').split(' ').includes(name));
const buttonWithText = (node, text) => findAll(node, item => item.type === 'button' && flat(item.children).includes(text))[0];
const textOf = node => flat(node?.children ?? []).map(child => typeof child === 'object' ? textOf(child) : String(child)).join('');

(async () => {
  // The artifact registers itself through window.__ModuleLoader__; importing it
  // only runs that registration.
  await import('./client.js');
  const plugin = globalThis.__plugin;
  const results = [];
  const check = label => results.push(label);
  let Checker;
  let Editor;
  const mutateCalls = [];
  let snapshot = {
    status: 'ready', revision: 1, writable: true,
    value: { threshold: 95, providers: ['omniai', 'keyruo'], summaryRetries: 1, upstreamRetries: 2, retryProviderCodes: ['SERVER'], onCompactionFailure: 'continue', checkButton: true, autoContinue: true, autoContinueProviders: ['omniai'], autoContinueRetries: 2, proxyEnabled: true, proxyPort: 18787 },
    base: { threshold: 95, providers: ['omniai', 'keyruo', 'xingchiapi'], summaryRetries: 1, upstreamRetries: 2, retryProviderCodes: ['SERVER'], onCompactionFailure: 'continue', checkButton: true, autoContinue: true, autoContinueProviders: ['omniai', 'keyruo', 'xingchiapi'], autoContinueRetries: 2, proxyEnabled: true, proxyPort: 18787 },
  };
  const form = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    mutate: async (ops, revision) => { mutateCalls.push({ ops, revision }); return true; },
  };
  plugin.apply({
    effect: callback => callback(),
    locale: { register: () => () => {}, bind: () => key => key },
    configForms: { get: () => form },
    slots: {
      inject: (_name, callback) => callback(),
      register: (target, component) => {
        if (target.name === 'shell.overlay') Checker = component;
        if (target.name === 'settings.section') Editor = component;
      },
    },
  });
  assert.ok(Checker, 'the check panel registers into shell.overlay');
  const render = () => { cursor = 0; return Checker(); };

  let tree = render();
  assert.equal(byClass(tree, 'ptc-panel').length, 0, 'the panel starts closed');
  assert.equal(byClass(tree, 'ptc-launch').length, 1, 'the floating launcher is always present');
  check('the floating launcher renders and the panel starts closed');

  byClass(tree, 'ptc-launch')[0].props.onClick();
  await settled();
  tree = render();
  assert.equal(requests[0].url, '/_ptc/catalog');
  assert.equal(requests[0].options.method, 'POST', 'the catalog call is a POST like the probe');
  const panel = byClass(tree, 'ptc-panel')[0];
  assert.ok(panel, 'opening the launcher shows the panel');
  const groups = byClass(panel, 'ptc-group');
  assert.equal(groups.length, 2, 'one block per Provider');
  assert.equal(byClass(panel, 'ptc-row').length, 4, 'every model of both Providers is listed');
  // The locale stub returns keys, so the assertions read the keys the panel asks for.
  assert.match(textOf(panel), /4 checkSelected/, 'models of the configured Providers start ticked');
  check('opening loads the Host catalog and pre-selects the configured Providers');

  assert.match(textOf(panel), /XingChiaPi: 503 from the relay/, 'a Provider that failed to list its models is named');
  check('providers whose catalog load failed are listed with their message');

  buttonWithText(panel, 'checkNone').props.onClick();
  tree = render();
  assert.equal(byClass(tree, 'ptc-row').filter(row => row.children[0].props.checked).length, 0);
  assert.equal(buttonWithText(tree, 'checkStart').props.disabled, true, 'nothing selected disables the start button');
  check('clearing the selection empties it and disables the start button');

  buttonWithText(byClass(tree, 'ptc-panel')[0], 'checkAll').props.onClick();
  tree = render();
  assert.equal(byClass(tree, 'ptc-row').filter(row => row.children[0].props.checked).length, 4);
  check('select all ticks every model');

  const firstGroupHead = byClass(tree, 'ptc-grouphead')[0].children[0];
  firstGroupHead.props.onChange();
  tree = render();
  assert.equal(byClass(tree, 'ptc-row').filter(row => row.children[0].props.checked).length, 2, 'unchecking a Provider clears only its models');
  // Re-read the control: the handler closes over the selection of its render.
  byClass(tree, 'ptc-grouphead')[0].children[0].props.onChange();
  tree = render();
  assert.equal(byClass(tree, 'ptc-row').filter(row => row.children[0].props.checked).length, 4, 'checking a Provider restores only its models');
  check('a Provider checkbox toggles exactly its own models');

  const submit = buttonWithText(tree, 'checkStart');
  assert.equal(submit.props.disabled, false);
  // Submitting the form is what the button does; awaiting the body drains the
  // stream so the painted rows can be read.
  await byClass(tree, 'ptc-panel')[0].props.onSubmit({ preventDefault() {} });
  await settled(20);
  tree = render();
  const probe = requests.find(request => request.url === '/_ptc/probe');
  assert.ok(probe, 'starting a check posts to the probe route');
  assert.deepEqual(JSON.parse(probe.options.body).targets, [
    { provider: 'omniai', model: 'good' }, { provider: 'omniai', model: 'empty' },
    { provider: 'keyruo', model: 'relay' }, { provider: 'keyruo', model: 'slow' },
  ]);
  check('starting a check posts exactly the ticked Provider and model pairs');

  const rows = byClass(tree, 'ptc-row');
  const stateOf = model => textOf(rows.find(row => textOf(row).startsWith(model)));
  assert.match(stateOf('Good'), /checkAvailable/);
  assert.match(stateOf('Empty'), /checkUnavailable/);
  assert.match(stateOf('Relay'), /checkUnavailable/);
  assert.match(stateOf('Slow'), /checkAvailable · 2\.1s/, 'a slow answer still reports its own latency');
  assert.match(stateOf('Relay'), /PI_AI_ERROR/, 'the failure code is shown next to the verdict');
  check('each streamed line is painted on its own model row with code and latency');

  const footerText = textOf(byClass(tree, 'ptc-panel')[0]);
  assert.match(footerText, /checkAvailable 2 \/ 4/, 'the footer summarises the run');
  assert.equal(buttonWithText(tree, 'checkStart').props.disabled, false, 'the button re-enables after the run');
  check('the footer summarises the run and the button returns to idle');

  // A transport failure must not leave the panel stuck in "checking".
  probeLines = [];
  requests.length = 0;
  globalThis.fetch = async url => { requests.push({ url }); if (url === '/_ptc/probe') throw Error('network down'); return { ok: true, status: 200, text: async () => JSON.stringify(CATALOG) }; };
  tree = render();
  await byClass(tree, 'ptc-panel')[0].props.onSubmit({ preventDefault() {} });
  await settled(20);
  tree = render();
  assert.match(textOf(byClass(tree, 'ptc-panel')[0]), /network down/, 'the transport error is surfaced');
  assert.equal(buttonWithText(tree, 'checkStart').props.disabled, false, 'a failed run still re-enables the button');
  check('a transport failure surfaces in the footer and re-enables the button');

  // An error reply with no body must name its status instead of a parse error.
  globalThis.fetch = async () => ({ ok: false, status: 405, text: async () => '' });
  tree = render();
  buttonWithText(tree, 'checkRefresh').props.onClick();
  await settled(20);
  tree = render();
  assert.match(textOf(byClass(tree, 'ptc-panel')[0]), /HTTP 405/, 'an empty error reply reports its status');
  check('an empty error reply reports its HTTP status instead of a JSON parse error');

  // The switch is a projection of the settings form, not a second preference.
  snapshot = { ...snapshot, value: { ...snapshot.value, checkButton: false } };
  tree = render();
  assert.equal(tree, null, 'switching the check off removes the floating entry entirely');
  check('turning the model check switch off hides the floating button');

  snapshot = { ...snapshot, value: { ...snapshot.value, checkButton: true } };
  tree = render();
  assert.equal(byClass(tree, 'ptc-launch').length, 1, 'the button returns when the switch is back on');
  assert.equal(textOf(byClass(tree, 'ptc-launch-text')[0]), 'checkLaunch', 'the label is its own element so it can be laid out vertically');
  check('turning it back on restores the button with a separate vertical label');

  const styleText = textOf(findAll(tree, node => node.type === 'style')[0]);
  assert.match(styleText, /writing-mode:\s*vertical-rl/, 'the label is laid out vertically');
  assert.match(styleText, /\.ptc-launch \{[^}]*flex-direction:\s*column/, 'the button stacks its icon above the label');
  check('the floating button stacks its icon above a vertical label');

  // Closing the switch while the panel is open must also close the panel, so it
  // does not reappear open when the switch comes back on.
  byClass(tree, 'ptc-launch')[0].props.onClick();
  await settled();
  tree = render();
  assert.ok(byClass(tree, 'ptc-panel')[0], 'the panel opens again');
  snapshot = { ...snapshot, value: { ...snapshot.value, checkButton: false } };
  tree = render();
  assert.equal(tree, null, 'the floating entry disappears');
  snapshot = { ...snapshot, value: { ...snapshot.value, checkButton: true } };
  tree = render();
  assert.equal(byClass(tree, 'ptc-panel').length, 0, 'the panel does not come back open');
  check('turning the switch off while the panel is open closes the panel');

  // The settings form owns the switch: it sits below the compaction rows and
  // saves a real boolean rather than the draft's "true"/"false" string.
  assert.ok(Editor, 'the settings form is registered');
  let editorHooks = false;
  const renderEditor = () => { cursor = 0; if (!editorHooks) { hooks.length = 0; editorHooks = true; } return Editor(); };
  tree = renderEditor();
  const editorRows = tree.children.filter(child => child?.type === 'label');
  assert.equal(editorRows.length, 9, 'the eight compaction rows plus the switch');
  assert.equal(editorRows.at(-1).children[1].props.name, 'checkButton', 'the switch sits below the compaction settings');
  check('the settings form lists the switch after the six compaction fields');

  let toggle = findAll(tree, node => node.props?.name === 'checkButton')[0];
  assert.equal(toggle.props.type, 'checkbox');
  assert.equal(toggle.props.checked, true, 'the switch reflects the saved value');
  toggle.props.onChange({ target: { checked: false } });
  tree = renderEditor();
  assert.equal(findAll(tree, node => node.props?.name === 'checkButton')[0].props.checked, false, 'the draft drives the switch');
  await tree.props.onSubmit({ preventDefault() {} });
  await settled(4);
  const op = mutateCalls.at(-1)?.ops.find(item => item.path[0] === 'checkButton');
  assert.deepEqual(op, { op: 'set', path: ['checkButton'], value: false }, 'the switch saves a boolean');
  check('toggling the switch saves a boolean for checkButton');

  // "Reset to defaults" must cover the switch as well as the compaction rows.
  snapshot = { ...snapshot, value: { ...snapshot.value, checkButton: false } };
  tree = renderEditor();
  assert.equal(findAll(tree, node => node.props?.name === 'checkButton')[0].props.checked, false, 'the saved value drives the switch');
  buttonWithText(tree, 'defaults').props.onClick();
  tree = renderEditor();
  assert.equal(findAll(tree, node => node.props?.name === 'checkButton')[0].props.checked, true, 'reset restores the switch');
  check('reset to defaults turns the model check switch back on');

  // The continuation row sits below the switch: two inputs and one toggle button.
  tree = renderEditor();
  const autoRow = byClass(tree, 'ptc-auto')[0];
  assert.ok(autoRow, 'the settings form has the automatic continuation row');
  const autoInputs = findAll(autoRow, node => node.type === 'input');
  assert.deepEqual(autoInputs.map(input => input.props.name), ['autoContinueProviders', 'autoContinueRetries'], 'the row holds the provider list and the continue count');
  assert.equal(autoInputs[1].props.type, 'number', 'the continue count is a number');
  assert.equal(autoInputs[1].props.min, 0, 'the count starts at zero');
  assert.equal(autoInputs[1].props.max, 5, 'the count is capped');
  const autoButton = byClass(autoRow, 'ptc-auto-btn')[0];
  assert.equal(autoButton.props.type, 'button', 'the switch is a button');
  assert.equal(autoButton.props['aria-pressed'], true, 'the switch shows the saved state');
  assert.match(textOf(autoButton), /autoOn/);
  check('the automatic continuation row holds two inputs and a toggle button below the switch');

  autoButton.props.onClick();
  tree = renderEditor();
  assert.equal(byClass(tree, 'ptc-auto-btn')[0].props['aria-pressed'], false, 'the draft drives the switch');
  assert.match(textOf(byClass(tree, 'ptc-auto-btn')[0]), /autoOff/);
  // Both comma styles are accepted and the count stays numeric.
  findAll(tree, node => node.props?.name === 'autoContinueProviders')[0].props.onChange({ target: { value: 'omniai，keyruo' } });
  findAll(tree, node => node.props?.name === 'autoContinueRetries')[0].props.onChange({ target: { value: '3' } });
  tree = renderEditor();
  await tree.props.onSubmit({ preventDefault() {} });
  await settled(4);
  const autoOps = mutateCalls.at(-1)?.ops ?? [];
  assert.deepEqual(autoOps.find(item => item.path[0] === 'autoContinue'), { op: 'set', path: ['autoContinue'], value: false }, 'the switch saves a boolean');
  assert.deepEqual(autoOps.find(item => item.path[0] === 'autoContinueProviders'), { op: 'set', path: ['autoContinueProviders'], value: ['omniai', 'keyruo'] }, 'both comma styles are accepted');
  assert.deepEqual(autoOps.find(item => item.path[0] === 'autoContinueRetries'), { op: 'set', path: ['autoContinueRetries'], value: 3 }, 'the count saves as a number');
  check('the continuation row saves the switch, both comma styles and the numeric count');

  // Reset to defaults restores the continuation row as well.
  snapshot = { ...snapshot, value: { ...snapshot.value, autoContinue: false, autoContinueProviders: [], autoContinueRetries: 0 } };
  tree = renderEditor();
  buttonWithText(tree, 'defaults').props.onClick();
  tree = renderEditor();
  assert.equal(byClass(tree, 'ptc-auto-btn')[0].props['aria-pressed'], true, 'reset restores the switch');
  assert.equal(findAll(tree, node => node.props?.name === 'autoContinueRetries')[0].props.value, '2', 'reset restores the count');
  check('reset to defaults restores the automatic continuation row');

  // A Host still running an older build has no autoContinue nodes, so saving
  // them would fail; the row must explain that instead of failing silently.
  snapshot = {
    ...snapshot,
    base: { threshold: 95, providers: ['omniai', 'keyruo', 'xingchiapi'], summaryRetries: 1, upstreamRetries: 2, retryProviderCodes: ['SERVER'], onCompactionFailure: 'continue', checkButton: true },
  };
  tree = renderEditor();
  const staleNote = byClass(tree, 'ptc-auto-stale')[0];
  assert.ok(staleNote, 'the row explains that the Host is an older build');
  assert.equal(staleNote.props.role, 'alert', 'the explanation is an alert');
  const staleRow = byClass(tree, 'ptc-auto')[0];
  assert.equal(findAll(staleRow, node => node.props?.name === 'autoContinueProviders')[0].props.disabled, true, 'the provider input is read-only');
  assert.equal(findAll(staleRow, node => node.props?.name === 'autoContinueRetries')[0].props.disabled, true, 'the count input is read-only');
  assert.equal(byClass(staleRow, 'ptc-auto-btn')[0].props.disabled, true, 'the switch is read-only');
  check('an older Host build disables the continuation row and explains why');

  // With the current Host the row is editable again and the warning is gone.
  snapshot = { ...snapshot, base: { ...snapshot.base, autoContinue: true, autoContinueProviders: ['omniai'], autoContinueRetries: 2 } };
  tree = renderEditor();
  assert.equal(byClass(tree, 'ptc-auto-stale').length, 0, 'the warning disappears once the Host knows the fields');
  assert.equal(byClass(tree, 'ptc-auto-btn')[0].props.disabled, false, 'the switch is editable again');
  check('a current Host build leaves the continuation row editable');

  console.log(JSON.stringify({ checker: 'pass', passed: results.length, checks: results }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
