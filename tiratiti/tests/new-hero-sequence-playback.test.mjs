import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRenderedSequence} from '../hero-dec01/sequence-playback.js';
const flush=async()=>{for(let i=0;i<5;i++)await Promise.resolve();};
function fixture(supportsVideo=true,options={}){
 const calls=[],transitions=[];let errors=0,readyCount=0;
 function canvas(){return {dataset:{},cloneNode(){return canvas();},replaceWith(next){transitions.push(next);},after(){transitions.push('after');},remove(){transitions.push('remove');}};}
 const initial=canvas();
 const factory=backend=>options=>{
  const record={backend,options,poses:[],disposed:false};calls.push(record);
  return {ready:new Promise(()=>{}),render:p=>record.poses.push(p),dispose(){record.disposed=true;}};
 };
 const player=createRenderedSequence({...options,canvas:initial,manifestUrl:'images/manifest.json',videoManifestUrl:'video/manifest.json',
  onFallback(info){transitions.push(info?.keptFrame?'kept':'poster');},onCanvas(){transitions.push('canvas');},onReady(){readyCount++;},onError(){errors++;}},
  {supportsVideo,createVideo:factory('video'),createImages:factory('images')});
 return {player,calls,transitions,initial,get errors(){return errors;},get readyCount(){return readyCount;}};
}
test('mobile image profile applies both without WebCodecs and after a structural video failure',async()=>{
 for(const supported of [true,false]){
  const f=fixture(supported,{imageProfile:{manifestUrl:'small/manifest.json',pixelDensityLimit:2},pixelDensityLimit:3});
  await flush();
  if(supported){
   assert.equal(f.calls[0].options.pixelDensityLimit,3);
   f.calls[0].options.onError(Object.assign(new Error('unsupported'),{structural:true}));await flush();
  }
  assert.equal(f.calls.at(-1).options.manifestUrl,'small/manifest.json');
  assert.equal(f.calls.at(-1).options.pixelDensityLimit,2);
 }
});
test('a replaced video reader cannot prematurely finish the loading bar',async()=>{
 const progress=[];
 const f=fixture(true,{onPreload:value=>progress.push(value)});await flush();
 const first=f.calls[0].options;first.onPreload(.1);first.onError(new Error('reset'));await flush();
 first.onPreload(1);f.calls[1].options.onPreload(.4);
 assert.deepEqual(progress,[.1,.4]);
});
test('supported video starts automatically at the latest scroll pose',async()=>{
 const f=fixture();f.player.render(.42);await flush();
 assert.equal(f.calls[0].backend,'video');assert.equal(f.calls[0].options.manifestUrl,'video/manifest.json');
 assert.deepEqual(f.calls[0].poses,[.42]);f.calls[0].options.onReady();assert.equal((await f.player.ready).backend,'video');
});
test('unsupported devices keep the image player and original canvas',async()=>{
 const f=fixture(false);await flush();assert.equal(f.calls[0].backend,'images');
 assert.equal(f.calls[0].options.canvas,f.initial);assert.equal(f.calls[0].options.manifestUrl,'images/manifest.json');assert.deepEqual(f.transitions,[]);
});
test('a video failure before any frame retries the video once on a fresh canvas, then uses images',async()=>{
 // M2 (19/11) : un incident passager ne fait plus abandonner la video pour la visite.
 const f=fixture();await flush();f.player.render(.78);const video=f.calls[0];
 video.options.onError(new Error('codec'));video.options.onError(new Error('duplicate'));await flush();
 assert.equal(f.calls.length,2);assert.ok(video.disposed);assert.equal(f.calls[1].backend,'video');
 assert.notEqual(f.calls[1].options.canvas,f.initial);assert.deepEqual(f.calls[1].poses,[.78]);
 assert.ok(!f.transitions.includes('poster'),'A retry keeps the stage as it is');
 f.calls[1].options.onError(new Error('codec'));await flush();
 assert.equal(f.calls.length,3);assert.equal(f.calls[2].backend,'images');assert.deepEqual(f.calls[2].poses,[.78]);
 assert.equal(f.transitions.filter(item=>item==='poster').length,1);assert.equal(f.errors,0);
 video.options.onReady();assert.equal(f.readyCount,0);f.calls[2].options.onReady();assert.equal((await f.player.ready).backend,'images');
});
test('a structural video error goes straight to the images',async()=>{
 const f=fixture();await flush();
 f.calls[0].options.onError(Object.assign(new Error('Format vidéo natif indisponible.'),{structural:true}));await flush();
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].backend,'images');assert.equal(f.transitions.filter(item=>item==='poster').length,1);
});
test('a later failure keeps the last pose on screen, retries the video once and drops the old canvas at its first frame',async()=>{
 const f=fixture();await flush();f.calls[0].options.onReady();await f.player.ready;
 f.calls[0].options.canvas.dataset.frame='120';
 f.player.render(.55);f.calls[0].options.onError(new Error('context lost'));await flush();
 assert.ok(!f.transitions.includes('poster'),'The closed-can poster does not come back mid-gesture');
 assert.ok(f.transitions.includes('after'),'The replacement is placed over the last pose');assert.ok(!f.transitions.includes('remove'));
 assert.equal(f.calls[1].backend,'video');assert.deepEqual(f.calls[1].poses,[.55]);
 f.calls[1].options.onPresent(166);assert.ok(f.transitions.includes('remove'),'The old canvas leaves at the first new frame');
 f.calls[1].options.onReady();assert.equal(f.readyCount,2);
});
test('a second failure after the video retry keeps the pose and falls back to the images',async()=>{
 const f=fixture();await flush();f.calls[0].options.onReady();await f.player.ready;
 f.calls[0].options.canvas.dataset.frame='120';f.calls[0].options.onError(new Error('decoder'));await flush();
 f.calls[1].options.onReady();f.calls[1].options.canvas.dataset.frame='121';f.calls[1].options.onPresent(120);
 f.calls[1].options.onError(new Error('decoder'));await flush();
 assert.equal(f.calls.length,3);assert.equal(f.calls[2].backend,'images');
 assert.ok(f.transitions.includes('kept'));assert.ok(!f.transitions.includes('poster'));
});
test('disposal ignores late callbacks and never starts a fallback',async()=>{
 const f=fixture();await flush();f.player.dispose();f.calls[0].options.onError(new Error('late'));f.calls[0].options.onReady();await flush();
 assert.equal(f.calls.length,1);assert.equal(f.readyCount,0);await assert.rejects(f.player.ready,{name:'AbortError'});
});
test('M13: a video retry failing before its first frame keeps the last pose under the image fallback',async()=>{
 const f=fixture();await flush();f.calls[0].options.onReady();await f.player.ready;
 f.calls[0].options.canvas.dataset.frame='120';f.calls[0].options.onError(new Error('decoder'));await flush();
 assert.equal(f.calls[1].backend,'video');
 f.calls[1].options.onError(new Error('decoder again'));await flush();
 assert.equal(f.calls[2].backend,'images');
 assert.ok(f.transitions.includes('kept'));assert.ok(!f.transitions.includes('poster'),'The closed-can poster does not come back');
 assert.ok(!f.transitions.includes('remove'),'The last pose stays under until the images draw');
 f.calls[2].options.onPresent(120);
 assert.equal(f.transitions.filter(item=>item==='remove').length,1);
});
test('both backends failing reports one actionable error and stops retrying',async()=>{
 const f=fixture();await flush();f.calls[0].options.onError(new Error('video'));await flush();
 f.calls[1].options.onError(new Error('video again'));await flush();
 f.calls[2].options.onError(new Error('images'));f.calls[2].options.onError(new Error('duplicate'));await flush();
 assert.equal(f.errors,1);assert.equal(f.calls.length,3);await assert.rejects(f.player.ready,/images/);
});


test('only the active player forwards the source of a full resolution still',async()=>{
 const events=[],f=fixture(true,{onPresent:(index,source)=>events.push([index,source])});
 await flush();
 const first=f.calls[0].options;
 first.onError(Object.assign(new Error('unsupported'),{structural:true}));
 await flush();
 first.onPresent(30);
 const source={dimensions:{},blob:{}};
 f.calls[1].options.onPresent(52,source);
 f.player.dispose();
 f.calls[1].options.onPresent(56,source);
 assert.deepEqual(events,[[52,source]]);
});
