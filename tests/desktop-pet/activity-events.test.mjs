import {test} from 'node:test';
import assert from 'node:assert/strict';
import {followPetActivity,activityTopic} from '../../resources/extensions/plugins/workbench.desktop-pet/src/follow-pet-activity.ts';
const pause=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((ok,no)=>{resolve=ok;reject=no;});return {promise,resolve,reject};};
const notice={id:'stable-finished',roundId:'round',kind:'finished',title:'任务',status:'completed'};
const snap=(cursor,notices=[],more=false)=>({cursor,notices,more,working:false,rounds:[],selected:null,progress:null});
function fixture(){
  let listener, query={roundId:null,conversationId:'one'};const gate=deferred(),reads=[],ui=[],clears=[];
  const flow=followPetActivity({
    listen(fn){listener=fn;return ()=>listener=undefined;},
    subscribe(){return gate.promise;},
    read(input){const request=deferred();reads.push({input,...request});return request.promise;},
    query:()=>query,render:(next,selected,fresh)=>ui.push({cursor:next.cursor,selected,fresh}),
    clear:reason=>clears.push(reason),
  });
  return {gate,flow,reads,ui,clears,send:(type,data={})=>listener?.({type:'extension.event',topic:activityTopic,frame:{type,...data}}),
    change:q=>{query=q;listener?.({type:'context.changed'});}};
}
test('pet follows host subscription before snapshot; racing changes drain cursors and notices exactly once in the UI',async()=>{
  const f=fixture();
  f.send('changed');assert.equal(f.reads.length,0);
  f.send('snapshot');f.gate.resolve();await pause();assert.equal(f.reads.length,1);
  f.send('changed');f.send('changed');f.reads[0].resolve(snap(11));await pause();
  assert.equal(f.reads.length,2);assert.equal(f.reads[1].input.after,11);
  f.reads[1].resolve(snap(12,[notice,notice],true));await pause();
  assert.equal(f.reads[2].input.after,12);
  f.reads[2].resolve(snap(13,[notice]));await pause();
  assert.deepEqual(f.ui.map(x=>x.fresh.length),[0,1,0]);
  await pause();assert.equal(f.reads.length,3);f.flow.stop();f.send('changed');assert.equal(f.reads.length,3);
});
test('deactivation erases pending UI, denies stale reads and starts a fresh cursor after activation',async()=>{
  const f=fixture();f.gate.resolve();await pause();
  f.reads[0].resolve(snap(10));await pause();f.send('changed');
  f.send('unavailable');assert.match(f.clears.at(-1),/启用/);
  f.send('changed');assert.equal(f.reads.length,2);
  f.send('reset');assert.equal(f.reads[2].input.after,null);
  f.reads[2].resolve(snap(30));await pause();f.reads[1].resolve(snap(20,[notice]));await pause();
  assert.deepEqual(f.ui.map(x=>x.cursor),[10,30]);assert.deepEqual(f.ui.flatMap(x=>x.fresh),[]);f.flow.stop();
});
test('pet remains passive without an active subscription; on activation context/round switch discards old response',async()=>{
  const f=fixture();f.gate.reject(Error('denied'));await pause();assert.equal(f.reads.length,0);assert.match(f.clears.at(-1),/启用/);
  f.send('reset');f.change({roundId:'two',conversationId:'new'});f.reads[0].resolve(snap(1,[notice]));await pause();
  assert.deepEqual(f.ui,[]);assert.deepEqual(f.reads[1].input,{roundId:'two',conversationId:'new',after:null});
  f.reads[1].resolve(snap(2));await pause();f.flow.stop();assert.equal(f.ui[0].selected,'two');
});
