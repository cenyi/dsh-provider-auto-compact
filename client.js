window.__ModuleLoader__.load({
  id: '@local/provider-turn-compact',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const id = 'provider-turn-compact';
    const strings = {
      zh: {
        title: '请求次数自动压缩', settings: '自动压缩设置', threshold: '压缩阈值（次）', providers: 'Provider ID 列表',
        hint: '同一会话内共享计数。输入 2–1000 的整数，达到阈值后在下次请求前压缩。',
        split: '用逗号分隔，自动去除首尾空格和重复项，区分大小写。', summaryRetries: '摘要重试次数', upstreamRetries: '上游请求重试次数',
        retryProviderCodes: '可重试错误码', retryHint: '多个错误码用逗号分隔。认证、配额等终止错误不会重试。',
        retries: '0–5 次，填 0 关闭重试。', onCompactionFailure: '压缩失败时', continue: '继续发送未压缩的历史', stop: '暂停发送并保留输入',
        save: '保存设置', reset: '撤销更改', saved: '已保存，下次请求生效。', saving: '正在保存…',
        defaults: '重置为默认值', preview: '已恢复默认值，保存后生效。', unchanged: '当前已是默认值。',
        conflict: '设置已在其他窗口更改。请撤销更改以载入最新值。', failure: '保存失败，草稿已保留。请检查配置或重新打开页面。',
        unavailable: '无法读取配置，请检查插件是否运行。', loading: '正在读取设置…', readonly: '当前连接只能查看设置。',
        missing: 'Provider 和错误码列表均不能为空。', invalid: '阈值须为 2–1000 的整数，重试次数须为 0–5 的整数。',
        checkTitle: '模型可用性检测', checkLaunch: '模型检测', checkOpen: '检测模型是否可用', checkClose: '关闭',
        checkHint: '模型清单来自模型设置。勾选后发送一条最小请求，确认真实可用。',
        checkCost: '每次检测都会真实请求一次模型，可能产生少量费用。',
        checkAll: '全选', checkNone: '清空', checkRefresh: '刷新列表', checkStart: '开始检测',
        checkRunning: '检测中…', checkAvailable: '可用', checkUnavailable: '不可用', checkChecking: '检测中',
        checkEmpty: '模型设置里没有可检测的模型。', checkFailed: '读取模型列表失败。', checkRetry: '重试',
        checkIdle: '勾选模型后开始检测。', checkLoading: '正在读取模型列表…', checkSelected: '个已选',
        checkFailures: '以下 Provider 未能读取模型列表：',
        checkButton: '模型检测开关', checkSwitchHint: '关闭后隐藏右下角的「模型检测」悬浮按钮。',
        autoContinue: '自动继续完成任务', autoContinueHint: '上游报错结束一轮后，自动补发一次「继续完成任务」。改动后点保存设置生效。',
        autoProviders: 'Provider 列表', autoProvidersHint: '用逗号分隔（中英文逗号均可），只有列表内的 Provider 失败时才自动继续；留空表示不自动继续。',
        autoRetries: '继续次数', autoRetriesHint: '连续失败时最多自动继续几次，0 表示不继续。',
        autoOn: '已开启', autoOff: '已关闭',
        autoStale: '宿主仍在运行旧版本插件，还没有自动继续这几个字段。请完全退出并重启 DSH；重启后这一行才能设置。',
        proxyEnabled: '本地代理', proxyHint: '在 127.0.0.1 启动反向代理，让 keyruo / xingchiapi 这类只认官方 Codex 客户端的 Provider 能在 DSH 里使用。代理只改 User-Agent，不接触密钥。启停设置需重启 DSH。',
        proxyPort: '代理端口', proxyPortHint: '仅监听回环地址。改端口后，还要把 cordis.patch.yml 中两家的 baseURL 端口同步改成此值，再重启 DSH。',
      },
      en: {
        title: 'Provider turn compaction', settings: 'Automatic compaction settings', threshold: 'Request threshold', providers: 'Provider IDs',
        hint: 'Enter an integer from 2 to 1000. Counts are shared within a session. Compaction runs before the next request.',
        split: 'Separate case-sensitive IDs with commas. Surrounding spaces and duplicates are ignored.', summaryRetries: 'Summary retries', upstreamRetries: 'Upstream retries',
        retryProviderCodes: 'Retryable error codes', retryHint: 'Separate codes with commas. Terminal errors such as authentication and quota failures are never retried.',
        retries: '0–5 retries. Enter 0 to disable retries.', onCompactionFailure: 'If compaction fails', continue: 'Send uncompressed history', stop: 'Pause and keep the input',
        save: 'Save settings', reset: 'Discard changes', saved: 'Saved. Applies to the next request.', saving: 'Saving…',
        defaults: 'Reset to defaults', preview: 'Defaults restored. Save to apply.', unchanged: 'Already using defaults.',
        conflict: 'Settings changed elsewhere. Discard your edits to load the latest values.', failure: 'Could not save. Your draft is preserved. Check the settings or reopen this page.',
        unavailable: 'Settings unavailable. Check that the plugin is running.', loading: 'Loading settings…', readonly: 'This connection has read-only access.',
        missing: 'Enter at least one provider and one error code.', invalid: 'Use whole numbers from 2 to 1000 for the threshold and 0 to 5 for retries.',
        checkTitle: 'Model availability', checkLaunch: 'Model check', checkOpen: 'Check whether models respond', checkClose: 'Close',
        checkHint: 'The list comes from model settings. A ticked model gets one minimal request to prove it still answers.',
        checkCost: 'Each check is a real request and may cost a small amount.',
        checkAll: 'Select all', checkNone: 'Clear', checkRefresh: 'Reload list', checkStart: 'Check selected',
        checkRunning: 'Checking…', checkAvailable: 'Available', checkUnavailable: 'Unavailable', checkChecking: 'Checking',
        checkEmpty: 'Model settings list no models to check.', checkFailed: 'Could not read the model list.', checkRetry: 'Retry',
        checkIdle: 'Tick models, then start a check.', checkLoading: 'Loading models…', checkSelected: 'selected',
        checkFailures: 'These providers did not list their models:',
        checkButton: 'Model check button', checkSwitchHint: 'Hide the floating button when off.',
        autoContinue: 'Continue the task automatically', autoContinueHint: 'When an upstream failure ends a turn, send "继续完成任务" once more. Save to apply.',
        autoProviders: 'Providers', autoProvidersHint: 'Comma-separated IDs. Only these providers trigger a continuation. Leave empty to disable.',
        autoRetries: 'Continues', autoRetriesHint: 'Maximum automatic continuations for consecutive failures. 0 disables.',
        autoOn: 'On', autoOff: 'Off',
        autoStale: 'The Host still runs an older plugin build without the continuation fields. Quit DSH completely and reopen it; this row becomes editable afterwards.',
        proxyEnabled: 'Local proxy', proxyHint: 'Run a loopback reverse proxy so providers that only accept the official Codex client (keyruo, xingchiapi) work in DSH. It rewrites only the User-Agent and never touches keys. Restart DSH after enabling or disabling.',
        proxyPort: 'Proxy port', proxyPortHint: 'Loopback only. After changing the port, also update both providers’ baseURL ports in cordis.patch.yml, then restart DSH.',
      },
    };
    const css = `
      .ptc-form {color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.5;padding:16px 0;container-type:inline-size}
      .ptc-form h3 {font-size:15px;margin:0 0 6px;font-weight:600}
      .ptc-form label {display:grid;grid-template-columns:minmax(0,1fr) minmax(190px,44%);align-items:center;gap:16px;padding:12px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .ptc-form small {display:block;color:var(--dsw-alias-label-secondary);font-size:12px;margin-top:3px}
      .ptc-form :is(input,textarea,select,button) {font:inherit;color:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);padding:6px 10px;box-sizing:border-box;max-width:100%}
      .ptc-form :is(input,textarea,select) {width:100%;min-width:0;justify-self:end}
      .ptc-form input[type=number] {max-width:110px}
      .ptc-form textarea {resize:vertical;line-height:1.4;min-height:64px}
      .ptc-form footer {display:flex;align-items:center;justify-content:flex-end;gap:10px;flex-wrap:wrap;margin-top:14px}
      .ptc-form button {cursor:pointer;font-size:13px;padding:7px 14px}
      .ptc-form button[type=submit] {color:var(--dsw-alias-bg-base);background:var(--dsw-alias-label-primary)}
      .ptc-form button:disabled {opacity:.5;cursor:default}
      .ptc-form :focus-visible {outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .ptc-form [role=alert] {color:var(--dsw-alias-state-error-primary)}
      .ptc-form [role=status] {color:var(--dsw-alias-label-secondary)}
      .ptc-form footer span {margin-right:auto;font-size:13px}
      @container (max-width:520px) {.ptc-form label {grid-template-columns:1fr;gap:6px}.ptc-form input[type=number] {justify-self:start}}
      .ptc-auto {padding:12px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .ptc-auto-head {display:flex;flex-direction:column;gap:2px;margin-bottom:8px}
      .ptc-auto-row {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .ptc-form .ptc-auto-row input {width:auto;justify-self:auto;min-width:0}
      .ptc-form .ptc-auto-providers {flex:1 1 190px}
      .ptc-form .ptc-auto-retries {flex:0 0 84px;width:84px}
      .ptc-auto-btn {cursor:pointer;font-size:13px;padding:7px 14px;flex:none}
      .ptc-auto-btn[aria-pressed=true] {color:var(--dsw-alias-bg-base);background:var(--dsw-alias-label-primary);border-color:transparent}
      .ptc-auto-btn:disabled {opacity:.5;cursor:default}
      .ptc-auto-note {display:block;color:var(--dsw-alias-label-secondary);font-size:12px;margin-top:6px}
      .ptc-auto-stale {margin:0 0 8px;color:var(--dsw-alias-state-error-primary);font-size:12px}
    `;
    const checkCss = `
      .ptc-check {position:fixed;right:20px;bottom:92px;z-index:40;display:flex;flex-direction:column;align-items:flex-end;gap:10px;pointer-events:none}
      .ptc-check > * {pointer-events:auto}
      .ptc-launch {display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;font:inherit;font-size:13px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:999px;padding:12px 8px;box-shadow:0 4px 16px rgba(0,0,0,.14)}
      .ptc-launch:hover {border-color:var(--dsw-alias-brand-primary)}
      .ptc-launch svg {display:block;flex:none}
      .ptc-launch-text {writing-mode:vertical-rl;letter-spacing:2px;line-height:1.1}
      .ptc-form .ptc-switch {justify-self:end;width:18px;height:18px;margin:0;accent-color:var(--dsw-alias-brand-primary)}
      .ptc-panel {width:min(430px,calc(100vw - 40px));max-height:min(70vh,600px);display:flex;flex-direction:column;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.5;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);border-radius:14px;box-shadow:0 12px 36px rgba(0,0,0,.22);overflow:hidden}
      .ptc-panel header {display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--dsw-alias-border-l1)}
      .ptc-panel header strong {font-size:14px;font-weight:600}
      .ptc-panel header small {color:var(--dsw-alias-label-secondary)}
      .ptc-panel header button {margin-left:auto;cursor:pointer;font:inherit;color:var(--dsw-alias-label-secondary);background:none;border:0;padding:2px 6px;border-radius:6px}
      .ptc-panel header button:hover {color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
      .ptc-panel p {margin:0}
      .ptc-body {padding:10px 14px;overflow:auto;flex:1;min-height:0}
      .ptc-hint {color:var(--dsw-alias-label-secondary);font-size:12px;margin-bottom:8px !important}
      .ptc-tools {display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px}
      .ptc-panel button {font:inherit;cursor:pointer;color:inherit;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:4px 10px;font-size:12px}
      .ptc-panel button:disabled {opacity:.5;cursor:default}
      .ptc-panel button[type=submit],.ptc-panel .ptc-primary {color:var(--dsw-alias-bg-base);background:var(--dsw-alias-label-primary);border-color:transparent}
      .ptc-group {border-top:1px solid var(--dsw-alias-border-l1)}
      .ptc-group:first-of-type {border-top:0}
      .ptc-grouphead {display:flex;align-items:center;gap:8px;padding:7px 0;cursor:pointer;font-weight:600}
      .ptc-grouphead small {margin-left:auto;font-weight:400;color:var(--dsw-alias-label-secondary)}
      .ptc-row {display:flex;align-items:center;gap:8px;padding:4px 0 4px 22px;cursor:pointer}
      .ptc-row:hover {background:var(--dsw-alias-bg-layer-2)}
      .ptc-row span:first-of-type {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .ptc-state {flex:none;font-size:12px;color:var(--dsw-alias-label-secondary)}
      .ptc-ok {color:var(--dsw-alias-state-success-primary)}
      .ptc-fail {color:var(--dsw-alias-state-error-primary)}
      .ptc-code {flex:none;font-size:11px;color:var(--dsw-alias-state-error-primary);opacity:.8;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .ptc-check :is(input[type=checkbox]) {flex:none;accent-color:var(--dsw-alias-brand-primary);margin:0}
      .ptc-panel footer {display:flex;align-items:center;gap:8px;padding:10px 14px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
      .ptc-panel footer span {flex:1;min-width:0;font-size:12px;color:var(--dsw-alias-label-secondary)}
      .ptc-panel [role=alert] {color:var(--dsw-alias-state-error-primary)}
      .ptc-check :focus-visible {outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
    `;
    const keys = ['threshold', 'providers', 'summaryRetries', 'upstreamRetries', 'retryProviderCodes', 'onCompactionFailure', 'checkButton',
      'autoContinue', 'autoContinueProviders', 'autoContinueRetries', 'proxyEnabled', 'proxyPort'];
    const display = value => Array.isArray(value) ? value.join(', ') : String(value ?? '');
    function parse(key, text) {
      if (key === 'providers' || key === 'retryProviderCodes') {
        const list = [...new Set(text.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean))];
        if (!list.length) throw Error('missing');
        return list;
      }
      // An empty continuation list is valid: it simply never matches a provider.
      if (key === 'autoContinueProviders') {
        return [...new Set(text.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean))];
      }
      if (key === 'onCompactionFailure') return text;
      if (key === 'checkButton' || key === 'autoContinue' || key === 'proxyEnabled') return text === true || text === 'true';
      const n = Number(text);
      const min = key === 'threshold' ? 2 : key === 'proxyPort' ? 1024 : 0;
      const max = key === 'threshold' ? 1000 : key === 'proxyPort' ? 65535 : 5;
      if (!text.trim() || !Number.isInteger(n) || n < min || n > max) throw Error('invalid');
      return n;
    }
    const keyOf = (provider, model) => `${provider}\u0000${model}`;
    const formatMs = ms => ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(id, strings));
        const t = ctx.locale.bind(id);
        // Both UI slots edit the same patch entry. Its ID differs from the
        // package name used by the plugin page and the Loader's include: ID.
        const form = ctx.configForms.get(id);
        const subscribe = fn => form.subscribe(fn);
        const snapshot = () => form.getSnapshot();
        function Editor() {
          const state = React.useSyncExternalStore(subscribe, snapshot);
          const [draft, setDraft] = React.useState(null);
          const [notice, setNotice] = React.useState('');
          const [busy, setBusy] = React.useState(false);
          if (state.status !== 'ready') return h('p', { role: 'status' }, t(state.status === 'unavailable' ? 'unavailable' : 'loading'));
          const stale = draft && draft.revision !== state.revision;
          const locked = busy || !state.writable;
          const reset = () => { setDraft(null); setNotice(''); };
          // The host resolves base from the bundle before applying user overrides.
          const canRestore = keys.every(key => state.base?.[key] != null);
          function restoreDefaults() {
            if (locked || stale || !canRestore) return;
            const values = {};
            for (const key of keys) {
              if (JSON.stringify(state.base[key]) !== JSON.stringify(state.value[key])) values[key] = display(state.base[key]);
            }
            const changed = Object.keys(values).length > 0;
            setDraft(changed ? { revision: state.revision, values } : null);
            setNotice(changed ? 'preview' : 'unchanged');
          }
          async function save(event) {
            event.preventDefault();
            if (!draft || locked || stale) return;
            setBusy(true);
            try {
              // Patch only edited fields, using the revision from the first edit
              // so a stale draft cannot overwrite changes from another window.
              const ops = Object.entries(draft.values).map(([key, text]) => ({ op: 'set', path: [key], value: parse(key, text) }));
              if (await form.mutate(ops, draft.revision)) { setDraft(null); setNotice('saved'); }
              else setNotice('failure');
            } catch (err) { setNotice(['invalid', 'missing'].includes(err.message) ? err.message : 'failure'); }
            finally { setBusy(false); }
          }
          function field(key, help, tag, extra) {
            const raw = state.value[key];
            // A boolean field renders as a switch: `value` is meaningless here,
            // so it carries `checked` and stores "true"/"false" like every other
            // draft entry.
            if (tag === 'checkbox') {
              const checked = (draft?.values[key] ?? display(raw)) === 'true';
              return h('label', null, h('span', null, t(key), help && h('small', null, t(help))),
                h('input', {
                  type: 'checkbox', className: 'ptc-switch', name: key, 'aria-label': t(key), disabled: locked, checked,
                  onChange: e => {
                    const value = e.target.checked ? 'true' : 'false';
                    setNotice('');
                    setDraft(prev => ({ revision: prev?.revision ?? state.revision, values: { ...prev?.values, [key]: value } }));
                  },
                }));
            }
            const props = {
              name: key, 'aria-label': t(key), disabled: locked, required: true,
              value: draft?.values[key] ?? display(raw),
              onChange: e => {
                const value = e.target.value;
                setNotice('');
                setDraft(prev => ({ revision: prev?.revision ?? state.revision, values: { ...prev?.values, [key]: value } }));
              }, ...extra,
            };
            return h('label', null, h('span', null, t(key), help && h('small', null, t(help))),
              tag === 'select' ? h(tag, props, ...['continue', 'stop'].map(value => h('option', { key: value, value }, t(value)))) : h(tag, props));
          }
          const retry = { type: 'number', min: 0, max: 5, step: 1 };
          const autoValue = key => draft?.values[key] ?? display(state.value[key]);
          const autoEnabled = autoValue('autoContinue') === 'true';
          // The Host's schema decides which fields a save may touch. A Host still
          // running an older build has no autoContinue nodes and would reject
          // them with a generic failure, so the row explains itself and stays
          // read-only until DSH is restarted.
          const hostLacksContinue = state.base != null && state.base.autoContinue === undefined;
          const autoLocked = locked || hostLacksContinue;
          const editAuto = (key, value) => {
            setNotice('');
            setDraft(prev => ({ revision: prev?.revision ?? state.revision, values: { ...prev?.values, [key]: value } }));
          };
          const msg = busy ? 'saving' : !state.writable ? 'readonly' : stale ? 'conflict' : notice;
          return h('form', { className: 'ptc-form', onSubmit: save }, h('style', null, css), h('h3', null, t('settings')),
            field('threshold', 'hint', 'input', { type: 'number', min: 2, max: 1000, step: 1 }),
            field('providers', 'split', 'input', { type: 'text', spellCheck: false }),
            field('summaryRetries', 'retries', 'input', retry), field('upstreamRetries', 'retries', 'input', retry),
            field('retryProviderCodes', 'retryHint', 'textarea', { rows: 4, spellCheck: false }),
            field('onCompactionFailure', null, 'select'),
            field('proxyEnabled', 'proxyHint', 'checkbox'),
            field('proxyPort', 'proxyPortHint', 'input', { type: 'number', min: 1024, max: 65535, step: 1 }),
            field('checkButton', 'checkSwitchHint', 'checkbox'),
            h('div', { className: 'ptc-auto' },
              hostLacksContinue && h('p', { role: 'alert', className: 'ptc-auto-stale' }, t('autoStale')),
              h('div', { className: 'ptc-auto-head' },
                h('span', null, t('autoContinue')),
                h('small', null, t('autoContinueHint'))),
              h('div', { className: 'ptc-auto-row' },
                h('input', {
                  type: 'text', className: 'ptc-auto-providers', name: 'autoContinueProviders',
                  'aria-label': t('autoProviders'), title: t('autoProvidersHint'), placeholder: t('autoProviders'),
                  spellCheck: false, disabled: autoLocked, value: autoValue('autoContinueProviders'),
                  onChange: event => editAuto('autoContinueProviders', event.target.value),
                }),
                h('input', {
                  type: 'number', className: 'ptc-auto-retries', name: 'autoContinueRetries',
                  'aria-label': t('autoRetries'), title: t('autoRetriesHint'),
                  min: 0, max: 5, step: 1, disabled: autoLocked, value: autoValue('autoContinueRetries'),
                  onChange: event => editAuto('autoContinueRetries', event.target.value),
                }),
                h('button', {
                  type: 'button', className: 'ptc-auto-btn', 'aria-pressed': autoEnabled, disabled: autoLocked,
                  onClick: () => editAuto('autoContinue', autoEnabled ? 'false' : 'true'),
                }, autoEnabled ? t('autoOn') : t('autoOff'))),
              h('small', { className: 'ptc-auto-note' }, t('autoRetriesHint'))),
            h('footer', null, h('span', { role: ['failure','invalid','missing','conflict'].includes(msg) ? 'alert' : 'status' }, msg && t(msg)),
              draft && h('button', { type: 'button', onClick: reset, disabled: busy }, t('reset')),
              h('button', { type: 'button', onClick: restoreDefaults, disabled: locked || stale || !canRestore }, t('defaults')),
              h('button', { type: 'submit', disabled: locked || !draft || stale }, t('save'))));
        }
        // The check reads the same Host catalog the model selector uses, so a
        // Provider or model added in settings appears here with no extra setup.
        function preferredProviders() {
          try {
            const state = form.getSnapshot();
            return state?.status === 'ready' && Array.isArray(state.value?.providers) ? state.value.providers : [];
          } catch { return []; }
        }
        function defaultSelection(groups) {
          const preferred = new Set(preferredProviders());
          const pool = groups.some(group => preferred.has(group.id)) ? groups.filter(group => preferred.has(group.id)) : groups;
          const chosen = {};
          for (const group of pool) for (const model of group.models ?? []) chosen[keyOf(group.id, model.id)] = true;
          return chosen;
        }
        function Checker() {
          // The switch lives in the settings form, so the floating button is a
          // projection of it rather than a separate preference.
          const config = React.useSyncExternalStore(subscribe, snapshot);
          const enabled = config?.status === 'ready' ? config.value?.checkButton !== false : true;
          const [open, setOpen] = React.useState(false);
          const [catalog, setCatalog] = React.useState({ status: 'idle', groups: [], failures: [], error: '' });
          const [selected, setSelected] = React.useState(null);
          const [results, setResults] = React.useState({});
          const [running, setRunning] = React.useState(false);
          const [note, setNote] = React.useState('');
          const load = React.useCallback(async () => {
            setCatalog(prev => ({ ...prev, status: 'loading', error: '' }));
            try {
              const response = await fetch('/_ptc/catalog', { method: 'POST' });
              // Read the text first: an error reply may carry no JSON at all,
              // and the status is the only thing that explains the failure.
              const text = await response.text();
              let body;
              try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
              if (!response.ok) {
                const detail = body?.message ?? body?.error ?? (text ? text.slice(0, 80) : '');
                throw Error(`HTTP ${response.status}${detail ? ` · ${detail}` : ''}`);
              }
              if (!body) throw Error(`HTTP ${response.status} · empty response`);
              const groups = Array.isArray(body?.groups) ? body.groups : [];
              setCatalog({ status: 'ready', groups, failures: Array.isArray(body?.failures) ? body.failures : [], error: '' });
              setSelected(previous => previous ?? defaultSelection(groups));
            } catch (error) {
              setCatalog({ status: 'error', groups: [], failures: [], error: String(error?.message ?? error) });
            }
          }, []);
          React.useEffect(() => {
            if (!open) return undefined;
            const close = event => { if (event.key === 'Escape') setOpen(false); };
            window.addEventListener('keydown', close);
            return () => window.removeEventListener('keydown', close);
          }, [open]);
          // Turning the switch off while the panel is open must not leave it
          // floating over the conversation.
          React.useEffect(() => { if (!enabled && open) setOpen(false); }, [enabled, open]);
          const toggleOpen = () => {
            const next = !open;
            setOpen(next);
            if (next && catalog.status !== 'ready' && catalog.status !== 'loading') void load();
          };
          const total = selected ? Object.keys(selected).length : 0;
          function setAll(value) {
            const next = {};
            if (value) for (const group of catalog.groups) for (const model of group.models ?? []) next[keyOf(group.id, model.id)] = true;
            setSelected(next);
          }
          function toggleGroup(group) {
            const models = group.models ?? [];
            const on = models.some(model => selected?.[keyOf(group.id, model.id)]);
            setSelected(prev => {
              const next = { ...prev };
              for (const model of models) {
                if (on) delete next[keyOf(group.id, model.id)];
                else next[keyOf(group.id, model.id)] = true;
              }
              return next;
            });
          }
          const toggleOne = key => setSelected(prev => {
            const next = { ...prev };
            if (next[key]) delete next[key]; else next[key] = true;
            return next;
          });
          async function start() {
            const targets = [];
            for (const group of catalog.groups) for (const model of group.models ?? []) {
              if (selected?.[keyOf(group.id, model.id)]) targets.push({ provider: group.id, model: model.id });
            }
            if (!targets.length || running) return;
            setRunning(true);
            setNote('');
            setResults(Object.fromEntries(targets.map(target => [keyOf(target.provider, target.model), { status: 'pending' }])));
            try {
              const response = await fetch('/_ptc/probe', {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targets }),
              });
              if (!response.ok) {
                const text = await response.text().catch(() => '');
                let detail = text;
                try { const parsed = JSON.parse(text); detail = parsed?.error ?? parsed?.message ?? text; } catch { /* plain text */ }
                throw Error(`HTTP ${response.status}${detail ? ` · ${String(detail).slice(0, 80)}` : ''}`);
              }
              if (!response.body) throw Error(`HTTP ${response.status} · no response body`);
              const reader = response.body.getReader();
              const decoder = new TextDecoder();
              let buffer = '';
              for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                let index;
                while ((index = buffer.indexOf('\n')) >= 0) {
                  const line = buffer.slice(0, index).trim();
                  buffer = buffer.slice(index + 1);
                  if (!line) continue;
                  let result;
                  try { result = JSON.parse(line); } catch { continue; }
                  const key = keyOf(result.provider, result.model);
                  setResults(prev => ({ ...prev, [key]: { status: result.ok ? 'ok' : 'fail', code: result.code, message: result.message, elapsed: result.elapsed } }));
                }
              }
            } catch (error) {
              setNote(String(error?.message ?? error));
            } finally {
              setRunning(false);
            }
          }
          const settled = Object.values(results).filter(result => result.status !== 'pending').length;
          const failed = Object.values(results).filter(result => result.status === 'fail').length;
          const status = running ? t('checkRunning')
            : note ? note
              : total === 0 ? t('checkIdle')
                : settled === total ? `${t('checkAvailable')} ${settled - failed} / ${total}` : t('checkIdle');
          const body = [];
          if (catalog.status === 'idle' || catalog.status === 'loading') {
            body.push(h('p', { role: 'status', className: 'ptc-hint' }, t('checkLoading')));
          } else if (catalog.status === 'error') {
            body.push(h('p', { role: 'alert', className: 'ptc-hint' }, `${t('checkFailed')} ${catalog.error}`));
          } else {
            body.push(h('p', { className: 'ptc-hint' }, t('checkHint')));
            body.push(h('div', { className: 'ptc-tools' },
              h('button', { type: 'button', onClick: () => setAll(true), disabled: running }, t('checkAll')),
              h('button', { type: 'button', onClick: () => setAll(false), disabled: running }, t('checkNone')),
              h('button', { type: 'button', onClick: () => { setResults({}); void load(); }, disabled: running }, t('checkRefresh'))));
            if (!catalog.groups.length) body.push(h('p', { role: 'status', className: 'ptc-hint' }, t('checkEmpty')));
            if (catalog.failures.length) body.push(h('div', { role: 'alert', className: 'ptc-hint' }, h('div', null, t('checkFailures')),
              ...catalog.failures.map(failure => h('div', { key: failure.id }, `${failure.name || failure.id}: ${failure.message}`))));
            for (const group of catalog.groups) {
              const models = group.models ?? [];
              const on = models.filter(model => selected?.[keyOf(group.id, model.id)]).length;
              body.push(h('div', { key: group.id, className: 'ptc-group' },
                h('label', { className: 'ptc-grouphead' },
                  h('input', {
                    type: 'checkbox', checked: models.length > 0 && on === models.length,
                    ref: element => { if (element) element.indeterminate = on > 0 && on < models.length; },
                    onChange: () => toggleGroup(group),
                  }),
                  h('span', null, group.name || group.id), h('small', null, `${on}/${models.length}`)),
                ...models.map(model => {
                  const key = keyOf(group.id, model.id);
                  const result = results[key];
                  return h('label', { key, className: 'ptc-row' },
                    h('input', { type: 'checkbox', checked: !!selected?.[key], onChange: () => toggleOne(key) }),
                    h('span', null, model.name || model.id),
                    result && h('span', { className: `ptc-state ptc-${result.status}` },
                      result.status === 'pending' ? t('checkChecking')
                        : `${result.status === 'ok' ? t('checkAvailable') : t('checkUnavailable')}${result.elapsed == null ? '' : ` · ${formatMs(result.elapsed)}`}`),
                    result?.code && h('small', { className: 'ptc-code', title: result.message }, result.code));
                })));
            }
          }
          if (!enabled) return null;
          return h('div', { className: 'ptc-check' }, h('style', null, checkCss),
            open && h('form', { className: 'ptc-panel', role: 'dialog', 'aria-label': t('checkTitle'),
              onSubmit: event => { event.preventDefault(); void start(); } },
            h('header', null, h('strong', null, t('checkTitle')), h('small', null, `${total} ${t('checkSelected')}`),
              h('button', { type: 'button', onClick: () => setOpen(false), 'aria-label': t('checkClose') }, '✕')),
            h('div', { className: 'ptc-body' }, ...body),
            h('footer', null, h('span', { role: note ? 'alert' : 'status' }, status),
              h('button', { type: 'submit', title: t('checkCost'), disabled: running || total === 0 }, running ? t('checkRunning') : t('checkStart')))),
            h('button', {
              type: 'button', className: 'ptc-launch', onClick: toggleOpen, 'aria-expanded': open,
              'aria-label': t('checkOpen'), title: t('checkTitle'),
            },
            h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' },
              h('path', { d: 'M8 1.6 13.4 3.4v4.3c0 3.1-2.2 5.9-5.4 6.7C4.8 13.6 2.6 10.8 2.6 7.7V3.4L8 1.6Z' }),
              h('path', { d: 'M5.6 7.9 7.3 9.6l3.2-3.4' })),
            h('span', { className: 'ptc-launch-text' }, t('checkLaunch'))));
        }
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: `${id}.check`, order: 40, label: () => t('checkTitle'), locale: id }, Checker));
        for (const target of [{ name: 'plugins.bundle.config', key: '@local/provider-turn-compact' }, { name: 'settings.section', id, label: () => t('title'), order: 45 }]) {
          ctx.slots.inject(target.name, () => ctx.slots.register({ ...target, locale: id }, Editor));
        }
      },
    };
  },
});
