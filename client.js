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
    `;
    const keys = ['threshold', 'providers', 'summaryRetries', 'upstreamRetries', 'retryProviderCodes', 'onCompactionFailure'];
    const display = value => Array.isArray(value) ? value.join(', ') : String(value ?? '');
    function parse(key, text) {
      if (key === 'providers' || key === 'retryProviderCodes') {
        const list = [...new Set(text.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean))];
        if (!list.length) throw Error('missing');
        return list;
      }
      if (key === 'onCompactionFailure') return text;
      const n = Number(text);
      if (!text.trim() || !Number.isInteger(n) || (key === 'threshold' ? n < 2 || n > 1000 : n < 0 || n > 5)) throw Error('invalid');
      return n;
    }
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
          const msg = busy ? 'saving' : !state.writable ? 'readonly' : stale ? 'conflict' : notice;
          return h('form', { className: 'ptc-form', onSubmit: save }, h('style', null, css), h('h3', null, t('settings')),
            field('threshold', 'hint', 'input', { type: 'number', min: 2, max: 1000, step: 1 }),
            field('providers', 'split', 'input', { type: 'text', spellCheck: false }),
            field('summaryRetries', 'retries', 'input', retry), field('upstreamRetries', 'retries', 'input', retry),
            field('retryProviderCodes', 'retryHint', 'textarea', { rows: 4, spellCheck: false }),
            field('onCompactionFailure', null, 'select'),
            h('footer', null, h('span', { role: ['failure','invalid','missing','conflict'].includes(msg) ? 'alert' : 'status' }, msg && t(msg)),
              draft && h('button', { type: 'button', onClick: reset, disabled: busy }, t('reset')),
              h('button', { type: 'button', onClick: restoreDefaults, disabled: locked || stale || !canRestore }, t('defaults')),
              h('button', { type: 'submit', disabled: locked || !draft || stale }, t('save'))));
        }
        for (const target of [{ name: 'plugins.bundle.config', key: '@local/provider-turn-compact' }, { name: 'settings.section', id, label: () => t('title'), order: 45 }]) {
          ctx.slots.inject(target.name, () => ctx.slots.register({ ...target, locale: id }, Editor));
        }
      },
    };
  },
});
