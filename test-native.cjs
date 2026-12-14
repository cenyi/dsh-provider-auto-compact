const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createRequire, registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const req = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'));
registerHooks({resolve(specifier, context, next) {
  if ((specifier.startsWith('@deepseek-ai/') || specifier === 'zod') && context.parentURL?.startsWith(pathToFileURL(__dirname).href)) return next(specifier, { ...context, parentURL: pathToFileURL(path.join(process.env.DSH_INSTALL_DIR, 'package.json')).href });
  return next(specifier, context);
}});
(async () => {
  // Isolate from the shipped config so a user edit never changes test meaning.
  const configPath = path.join(os.tmpdir(), `ptc-native-${process.pid}.json`);
  fs.writeFileSync(configPath, JSON.stringify({ threshold: 95, providers: ['omniai', 'keyruo', 'xingchiapi'], retry: { summary: 0, upstream: 0 }, onCompactionFailure: 'stop' }));
  process.env.PROVIDER_TURN_COMPACT_CONFIG = configPath;
  const { Context } = req('@deepseek-ai/cordis');
  const { SessionStore } = req('@deepseek-ai/dsh-session-store');
  const Data = req('@deepseek-ai/dsh-session-data-persisted').default;
  const { SessionProjectionRegistry } = req('@deepseek-ai/dsh-session-projection');
  const { TokenMeter } = req('@deepseek-ai/dsh-token-meter');
  const { BasicCompactionEngine } = req('@deepseek-ai/dsh-compaction-basic');
  const { createUserMessage, createAssistantMessage } = req('@deepseek-ai/dsh-llm');
  const plugin = await import('./index.js');
  const policy = await import('./policy.js');
  let calls = 0, fail = false;
  class Engine extends BasicCompactionEngine {
    static inject = ['tokenMeter', 'sessions', 'sessionProjections'];
    async summarize() { calls++; if (fail) throw new Error('injected summary failure'); return { summary: [{type:'text',text:'checkpoint'}], provider:'omniai',model:'fixture' }; }
  }
  const ctx = new Context();
  const fibers = [];
  try {
    for (const P of [Data, SessionStore, SessionProjectionRegistry, TokenMeter]) fibers.push(await ctx.plugin(P));
    fibers.push(await ctx.plugin(Engine, {auto:false}));
    fibers.push(await ctx.plugin(plugin));
    const handle = await ctx.sessionProjections.register(plugin.definition);
    let id = 0;
    const pool = [];
    for (let i=0;i<16;i++) pool.push(await ctx.sessionData.create(`test-${++id}`));
    function session(n, routes = ['omniai','keyruo']) {
      const s = ctx.sessions.prepare(pool.shift(), {mode:'create'});
      ctx.sessions.enter(s);
      ctx.sessions.announce(s);
      s.append('turn/start',{turn:0});
      for (let i=0;i<n;i++) add(s,i,routes[i%routes.length]);
      return s;
    }
    function add(s,i,provider) {
      s.append('request/header',{header:{config:{provider,model:`model-${i%3}`}},reason:i?'change':'initial'});
      s.append('step/start',{turn:0,step:i});
      s.append('user/message',createUserMessage({content:[{type:'text',text:'task '.repeat(200)}],source:{kind:'human'}}),{surfaceOp:'append'});
      s.append('assistant/message',{turn:0,step:i,message:createAssistantMessage({content:[{type:'text',text:'answer '.repeat(200)}],source:{provider,model:`model-${i%3}`}}),stream:[]},{surfaceOp:'append'});
      s.append('step/end',{turn:0,step:i});
    }
    async function pre(s, provider='omniai', decision={kind:'enter',messages:[]}, signal=new AbortController().signal) {
      const agent = {session:s,options:{provider,model:'fixture'}};
      return ctx.waterfall('agent/pre-step',{agent,signal,modelSelection:{provider,model:'fixture'},turn:0,step:100,messages:[]},async()=>decision);
    }
    const results=[];
    const check=(label)=>results.push(label);
    const counted=(s)=>policy.targetCount(handle.stateOf(s),policy.TARGETS);
    const s=session(94);
    await pre(s); assert.equal(calls,0); assert.equal(counted(s),94); check('94 mixed-route calls do not compact');
    add(s,94,'keyruo'); const decision={kind:'enter',messages:[],sentinel:123};
    assert.equal(await pre(s,'keyruo',decision),decision);
    assert.equal(calls,1); assert.equal(policy.assistantCount(s),20); assert.equal(counted(s),0); check('95 mixed-route calls compact once; retain20; preserve decision');
    await pre(s); assert.equal(calls,1); check('no duplicate compaction');
    const other=session(95,['other']); await pre(other,'other'); assert.equal(calls,1); check('other provider isolated');
    const third=session(95,['omniai','xingchiapi']); const thirdBefore=calls;
    await pre(third,'xingchiapi');
    assert.equal(calls,thirdBefore+1); assert.equal(counted(third),0); assert.equal(policy.assistantCount(third),20);
    check('xingchiapi shares the same session cycle and compacts at 95');
    const lookalike=session(95,['xingchiapi-preview']); await pre(lookalike,'xingchiapi-preview');
    assert.equal(calls,thirdBefore+1); check('provider ids are matched exactly, not by prefix');
    await pre(other,'omniai'); assert.equal(calls,3); check('switch to target protects effective history');
    const rejected=session(95); await pre(rejected,'omniai',{kind:'reject',reason:'fixture'}); assert.equal(calls,3); check('rejected step does not compact');
    const failed=session(95); fail=true; await assert.rejects(pre(failed),/injected summary failure/); assert.equal(counted(failed),95); assert.equal(policy.assistantCount(failed),95); fail=false; check('failed summary preserves history and count');
    const abort=new AbortController(); abort.abort(); await assert.rejects(pre(failed,'keyruo',decision,abort.signal)); check('cancelled step does not request summary');
    await pre(failed); assert.equal(counted(failed),0); check('recovery after failed summary');
    const events=[]; for(let seq=0;seq<s.seq;seq++) events.push(s.eventAt(seq));
    assert.deepEqual(events.reduce(policy.fold,policy.initialState()),handle.stateOf(s)); check('durable replay matches live projection');
    const retry=session(94); retry.append('assistant/attempt',{turn:0,step:95,stream:[]});
    const retryDecision={kind:'retry'};
    await ctx.waterfall('agent/request-error',{agent:{session:retry,options:{provider:'keyruo',model:'fixture'}},provider:'keyruo',signal:new AbortController().signal,failure:{},turn:0,step:95},async()=>retryDecision);
    assert.equal(counted(retry),0); check('same-step permitted retry checks 95th settled attempt');
    const terminal=session(95); const previous=calls;
    await ctx.waterfall('agent/request-error',{agent:{session:terminal},provider:'keyruo',signal:new AbortController().signal,failure:{}},async()=>undefined);
    assert.equal(calls,previous); check('terminal failures never retried indiscriminately');
    const incoming=createUserMessage({content:[{type:'text',text:'must not lose this instruction'}],source:{kind:'human'}});
    const restoreSession=session(95), restored=[]; fail=true;
    await assert.rejects(ctx.waterfall('agent/pre-step',{agent:{session:restoreSession,options:{provider:'omniai',model:'fixture'},inbox:{splice:(target,start,remove,items)=>restored.push(...items)}},signal:new AbortController().signal,modelSelection:{provider:'omniai',model:'fixture'},messages:[incoming]},async()=>({kind:'enter',messages:[incoming]})),/injected summary failure/);
    fail=false; assert.deepEqual(restored,[incoming]); check('failed pre-step restores claimed user input');
    const concurrent=session(95), countBefore=calls; await Promise.all([pre(concurrent),pre(concurrent)]); assert.equal(calls,countBefore+1); check('concurrent checks compact once');
    const skew=session(96); await pre(skew,'keyruo'); assert.equal(policy.assistantCount(skew),20); check('already over threshold recovers at 96');
    const { createToolResultMessage } = req('@deepseek-ai/dsh-llm');
    const { toolPairingBalancedBefore } = req('@deepseek-ai/dsh-compaction');
    const tools=session(74);
    const callId='fixture-call';
    tools.append('step/start',{turn:0,step:74});
    tools.append('assistant/message',{turn:0,step:74,message:createAssistantMessage({content:[{type:'tool-call',id:callId,name:'fixture',arguments:'{}'}],source:{provider:'omniai',model:'fixture'}}),stream:[]},{surfaceOp:'append'});
    const resultSeq=tools.seq;
    tools.append('tool/result',{turn:0,step:74,message:createToolResultMessage({content:[{type:'text',text:'tool result'}],callId,isError:false})},{surfaceOp:'append'});
    tools.append('step/end',{turn:0,step:74});
    for(let i=75;i<95;i++) add(tools,i,'keyruo');
    await pre(tools);
    assert.equal(policy.assistantCount(tools),20);
    assert.ok(!tools.surface.nodes.includes(resultSeq));
    assert.ok(toolPairingBalancedBefore(tools,tools.surface.nodes.at(-1)));
    check('tool call and result are summarized together at retention boundary');
    for(let i=0;i<75;i++) add(tools,100+i,'omniai');
    await pre(tools);
    assert.equal(policy.assistantCount(tools),20);
    assert.equal(handle.stateOf(tools).successes,2);
    check('second compaction uses non-monotonic surface positions safely');
    const forged=session(94); forged.append('compaction/start',{compactionId:'fake'});
    forged.append('compaction/end',{compactionId:'fake'});
    assert.equal(counted(forged),94);
    check('successful-looking end without summary replacement never resets count');
    await handle.dispose();
    console.log(JSON.stringify({passed:results.length,checks:results},null,2));
  } finally {for(const fiber of fibers.reverse())await fiber.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
