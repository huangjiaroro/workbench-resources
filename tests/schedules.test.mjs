import test from 'node:test';
import assert from 'node:assert/strict';
import {activate} from '../resources/extensions/plugins/workbench.schedules/backend/index.mjs';
test('schedule extension queues only due occurrences and stops on disposal',t=>{
 let tick,dispatches=0,cleared=false,handler,submissions=0,state='queued',due=['a'.repeat(64)];const timer={unref(){}};
 t.mock.method(globalThis,'setInterval',(fn,ms)=>{assert.equal(ms,15000);tick=fn;return timer;});
 t.mock.method(globalThis,'clearInterval',value=>{assert.equal(value,timer);cleared=true;});
 const ctl=new AbortController(),disposers=[];
 activate({signal:ctl.signal,provide(){},use(service){if(service==='host.plans.occurrences')return {due:()=>due,dispatch(occurrence){assert.equal(occurrence,due[0]);dispatches++;due=[];return {accepted:true};}};assert.equal(service,'host.jobs.queue');return {register(kind,fn){assert.equal(kind,'dispatch-occurrence');handler=fn;},submit(request){assert.equal(request.payload.occurrence,due[0]);submissions++;return {id:'job'};},get:()=>({state})};},onDispose:fn=>disposers.push(fn)});
 tick();tick();assert.equal(submissions,1);assert.equal(dispatches,0);handler({occurrence:due[0]},{signal:ctl.signal});state='completed';tick();assert.equal(dispatches,1);assert.equal(submissions,1);ctl.abort();for(const dispose of disposers)dispose();tick();assert.equal(submissions,1);assert.equal(cleared,true);
});


test('one unavailable receipt or failed submission cannot prevent other due occurrences',t=>{
 const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);let tick,attempts=[],second=false;const ctl=new AbortController(),disposers=[];
 t.mock.method(globalThis,'setInterval',fn=>{tick=fn;return {unref(){}};});t.mock.method(globalThis,'clearInterval',()=>{});t.mock.method(console,'error',()=>{});
 activate({signal:ctl.signal,provide(){},onDispose:fn=>disposers.push(fn),use(service){if(service==='host.plans.occurrences')return {due:()=>[a,b,c]};return {register(){},get(id){if(id===a)throw Error('stale');return {state:'queued'};},submit(r){const id=r.payload.occurrence;attempts.push(id);if(id===b&&!second)throw Error('temporary failure');return {id};}};}});
 tick();assert.deepEqual(attempts,[a,b,c]);second=true;tick();assert.deepEqual(attempts,[a,b,c,a,b]);ctl.abort();for(const dispose of disposers)dispose();
});
