const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {createRequire,registerHooks}=require('node:module');
const {pathToFileURL}=require('node:url');
const anchor=path.join(process.env.DSH_INSTALL_DIR,'package.json');
const req=createRequire(anchor);
const dsh=name=>req('@deepseek-ai/dsh-'+name);
registerHooks({resolve(specifier,context,next){
  if(context.parentURL?.startsWith(pathToFileURL(__dirname).href) && (specifier==='zod'||specifier.startsWith('@deepseek-ai/'))) return next(specifier,{...context,parentURL:pathToFileURL(anchor).href});
  return next(specifier,context);
}});
const {Context}=req('@deepseek-ai/cordis');
const {LlmAdapter,createUserMessage,isAgentLoopRequest}=dsh('llm');
// Isolate from the shipped config so a user edit never changes test meaning.
const configPath=path.join(require('node:os').tmpdir(),`ptc-loop-${process.pid}.json`);
fs.writeFileSync(configPath,JSON.stringify({threshold:95,providers:['omniai','keyruo','xingchiapi'],retry:{summary:0,upstream:0},onCompactionFailure:'stop'}));
process.env.PROVIDER_TURN_COMPACT_CONFIG=configPath;
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'compact-loop-'));
const user=text=>createUserMessage({source:{kind:'human'},content:[{type:'text',text}]});
const history=[], summaries=[], executed=[];
let fail=false, chain=true, liveAgent;
const inputs=[];
class Local extends LlmAdapter {
  async *stream(options){
    const {messages,provider,model}=options;
    const business=isAgentLoopRequest(options);
    const snapshot={provider,model,assistants:messages.filter(m=>m.role==='assistant').length,checkpoint:JSON.stringify(messages).includes('local-summary-marker'),tail:messages.at(-1)?.role};
    (business?history:summaries).push(snapshot);
    if(business){
      inputs.push(messages.map(m=>m.id));
      const calls=messages.flatMap(m=>m.content.filter(c=>c.type==='tool-call').map(c=>c.id));
      assert.deepEqual(messages.filter(m=>m.role==='tool').map(m=>m.toolCallId),calls);
    }
    if(!business && fail) throw new Error('injected summary failure');
    if(history.length>200||summaries.length>9) throw new Error('unexpected extra request');
    const tool=business && chain && history.length<=95;
    const block=tool?{type:'tool-call',id:'call-'+history.length,name:'tick',arguments:'{}'}:{type:'text',text:business?'end of task':'local-summary-marker'};
    yield {type:'block-start',index:0,blockType:block.type};
    yield {type:'block-end',index:0,block};
    yield {type:'usage',usage:{inputTokens:1200,outputTokens:15,totalTokens:1215}};
    yield {type:'finish',reason:tool?'tool-calls':'stop'};
  }
}
async function start(){
  const ctx=new Context(), fibers=[];
  const mount=async (p,c={},scope=ctx)=>{const f=scope.plugin(p,c);fibers.push(f);await f.await();};
  await mount(dsh('session-persistence-jsonl'),{root});
  for(const name of ['session-data-persisted','session-store','session-projection','token-meter','system-prompt','tools','llm','agent','agent-loop'])await mount(dsh(name).default);
  const native=dsh('tool-registry-native');
  await mount(native.default??native);
  ctx.llm.registerAdapter(['omniai','keyruo','xingchiapi'],new Local());
  const group=ctx.isolate('compaction');
  await mount(dsh('compaction-basic').default,{auto:false},group);
  const plugin=await import('./index.js');
  await mount(plugin,{},group);
  const view=await ctx.sessionProjections.register(plugin.definition);
  ctx.tools.register(dsh('tools').defineTool({name:'tick',description:'local test only',parameters:{},output:{schema:{type:'string'},render:(_,value)=>[{type:'text',text:value}]},execute:async()=>{
    executed.push(history.length);
    if(history.length===47)liveAgent.model.select({provider:'keyruo',model:'local-2'});
    if(history.length===70)liveAgent.model.select({provider:'xingchiapi',model:'local-3'});
    return 'tick result '.repeat(100);
  }}));
  const close=async()=>{await view.dispose();for(const f of fibers.reverse())await f.dispose();};
  return {ctx,view,close,group};
}
async function run(){
  const runtime=await start();
  const {ctx,view}=runtime;
  const policy=await import('./policy.js');
  const counted=state=>policy.targetCount(state,policy.TARGETS);
  const {agent,dispose}=await ctx.agents.create({sessionId:'loop-test',agentOptions:{provider:'omniai',model:'local-1'}});
  liveAgent=agent;
  try{
    agent.followup(user('Run local ticks'));
    await agent.whenIdle();
    const s=agent.session;
    if(history.length!==96||executed.length!==95)console.log({history:history.length,summaries,executed:executed.length,events:Array.from({length:Math.min(s.seq,9)},(_,i)=>s.eventAt(s.seq-1-i)).map(e=>[e.type,JSON.stringify(e.data).slice(0,380)])});
    assert.equal(history.length,96);assert.equal(executed.length,95);
    assert.equal(history[46].provider,'omniai');assert.equal(history[47].provider,'keyruo');
    assert.equal(history[69].provider,'keyruo');assert.equal(history[70].provider,'xingchiapi');
    assert.equal(history[94].assistants,94);assert.equal(history[94].checkpoint,false);
    assert.equal(summaries.length,1);assert.equal(history[95].assistants,20);
    assert.equal(history[95].checkpoint,true);assert.equal(history[95].tail,'tool');
    assert.equal(counted(view.stateOf(s)),1);
  }finally{await dispose();await runtime.close();}
  const restored=await start();
  const resumed=await restored.ctx.agents.resume({resumeSessionId:'loop-test',agentOptions:{provider:'omniai',model:'local-1'}});
  try{
    assert.equal(counted(restored.view.stateOf(resumed.agent.session)),1);
    assert.equal(restored.view.stateOf(resumed.agent.session).successes,1);
    resumed.agent.followup(user('Confirm restored session'));
    await resumed.agent.whenIdle();
    assert.equal(history.length,97);assert.equal(history[96].checkpoint,true);
    assert.equal(counted(restored.view.stateOf(resumed.agent.session)),2);
    const a=resumed.agent, state=()=>restored.view.stateOf(a.session);
    const signal=new AbortController().signal;
    assert.ok(await restored.group.compaction.compactNow(a,signal));
    assert.equal(counted(state()),0);assert.equal(state().successes,2);
    const retained=policy.assistantCount(a.session), steps=95-retained;
    for(let i=0;i<steps;i++){
      if(i===50)a.model.select({provider:'omniai',model:'local-3'});
      a.followup(user('local check '+i));await a.whenIdle();
    }
    assert.equal(counted(state()),steps);assert.equal(policy.assistantCount(a.session),95);
    const pending=user('preserve-me');fail=true;
    a.followup(pending);await a.whenIdle();fail=false;
    assert.equal(counted(state()),steps);assert.equal(history.length,97+steps);
    assert.equal(a.session.eventAt(a.session.seq-1).data.reason.error.message,'injected summary failure');
    assert.equal(a.session.eventAt(a.session.seq-2).data.inserted[0].id,pending.id);
    a.steer(user('continue'));await a.whenIdle();
    assert.equal(inputs.slice(97+steps).flat().filter(id=>id===pending.id).length,1);
    assert.equal(state().successes,3);
    let overflowReset=false;
    restored.ctx.on('agent/pre-step',async(payload,next)=>{
      assert.ok(await restored.group.compaction.compactIfNeeded(a,'context-overflow',payload.signal));
      overflowReset=counted(state())===0 && state().successes===4;
      return next();
    });
    a.followup(user('check overflow'));await a.whenIdle();
    assert.ok(overflowReset);assert.equal(counted(state()),1);assert.equal(state().successes,4);
  }finally{await resumed.dispose();await restored.close();}
  console.log(JSON.stringify({loop:'pass',requests:history.length,executed:executed.length,before:history[94],after:history[95],reopened:history[96],summaries}));
}
run().catch(e=>{console.error(e);process.exitCode=1;});
