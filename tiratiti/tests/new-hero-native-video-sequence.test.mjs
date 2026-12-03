import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNativeVideoSequence} from '../hero-dec01/native-video-sequence.js';

const tick=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
function metadata(count=18,gop=6){return {width:640,height:760,revision:'test1',frames:Array.from({length:count},(_,i)=>i+'.webp'),video:{url:'packed.h264',bytes:count*10,codec:'avc1.42c020',codedWidth:1280,codedHeight:760,packets:Array.from({length:count},(_,i)=>({offset:i*10,size:10,key:i%gop===0,timestamp:i*33333}))}};}

function fixture({isOffline,onOnline,supportGate,manifest=metadata(),deferDecode=false,supported=true,rendererFailure=false,fixedScale=false,lockProductSize=false,referenceElement,referenceSize,realRenderer=false,size:initialSize,onLayout,now,compact,directScroll=false,emitWithoutFlush=false,configureFailure=false,embedded}={}){
  const requests=[],draws=[],frames=[],decoders=[],errors=[],presents=[],raf=new Map(),readers=[];
  const timers=new Map();let timerID=0;
  let emitMode=emitWithoutFlush;
  let nextRAF=0,resizeHook,visibilityHook,hiddenHook,hidden=false,readyCount=0,contextLost;
  let size=initialSize||{width:390,height:500};
  const all=new Uint8Array(manifest.video.bytes);manifest.video.packets.forEach((packet,index)=>all.fill(index,packet.offset,packet.offset+packet.size));
  let gpuChecks=0,manifestRequests=0;
  const uniforms={},gpu={NO_ERROR:0,getError:()=>{gpuChecks++;return 0;},isContextLost:()=>false,getShaderParameter:()=>true,getProgramParameter:()=>true,getAttribLocation:()=>0,getUniformLocation:(_program,name)=>name};
  for(const name of ['createShader','createProgram','createBuffer','createTexture'])gpu[name]=()=>({});
  for(const name of ['shaderSource','compileShader','deleteShader','attachShader','linkProgram','deleteProgram','bindBuffer','bufferData','useProgram','enableVertexAttribArray','vertexAttribPointer','activeTexture','bindTexture','texParameteri','uniform1i','disable','enable','blendFunc','clearColor','viewport','pixelStorei','clear','deleteTexture','deleteBuffer'])gpu[name]=()=>{};
  let uploaded;
  gpu.uniform1f=(name,value)=>{uniforms[name]=value;};
  gpu.uniform2f=(name,x,y)=>{uniforms[name]=[x,y];};gpu.texImage2D=(...args)=>{uploaded=args.at(-1);};gpu.drawArrays=()=>draws.push({index:uploaded.index,uniforms:{...uniforms}});
  const canvas={width:0,height:0,dataset:{},getContext:()=>gpu,addEventListener(){},removeEventListener(){},parentElement:{clientWidth:12,clientHeight:12}};
  if(embedded)canvas.ownerDocument={
    baseURI:'https://site.test/',defaultView:globalThis,querySelector:()=>embedded,
  };
  const view={
    baseURL:'https://site.test/',pixelRatio:3,now,compact,isOffline,onOnline,setTimer(fn,delay){const id=++timerID;timers.set(id,{fn,delay});return id;},clearTimer:id=>timers.delete(id),measure:()=>size,isHidden:()=>hidden,
    observeResize:hook=>{resizeHook=hook;return()=>resizeHook=null;},
    observeVisibility:hook=>{visibilityHook=hook;return()=>visibilityHook=null;},
    onDocumentVisibility:hook=>{hiddenHook=hook;return()=>hiddenHook=null;},
    schedule:callback=>{raf.set(++nextRAF,callback);return nextRAF;},cancel:id=>raf.delete(id),onPresent:i=>presents.push(i),
    isConfigSupported:async config=>{if(supportGate)await supportGate;return {supported:typeof supported==='function'?supported(config):supported};},createChunk:init=>init,
    createRenderer(_canvas,hooks){
      if(rendererFailure)throw new Error('No GPU');contextLost=hooks.onContextLost;
      return {draw(frame,pose){assert.equal(frame.closed,false);draws.push({index:frame.index,pose});},resize(){},dispose(){this.disposed=true;}};
    },
    createDecoder({output,error}){
      const emit=chunk=>{const frame={index:chunk.data[0],timestamp:chunk.timestamp,closed:false,close(){assert.equal(this.closed,false,'Frame closed twice');this.closed=true;}};frames.push(frame);output(frame);};
      const decoder={state:'unconfigured',jobs:[],batches:[],inputs:[],flushCount:0,closed:false,configure(config){if(configureFailure)throw new Error('Configure unsupported');this.config=config;this.state='configured';},
        decode(chunk){this.inputs.push(chunk);this.jobs.push(chunk);if(emitMode)queueMicrotask(()=>{const index=this.jobs.indexOf(chunk);if(index>=0){this.jobs.splice(index,1);emit(chunk);}});},
        flush(){this.flushCount++;const jobs=this.jobs.splice(0);return new Promise((resolve,reject)=>{
          const batch={jobs,finish(){for(const chunk of jobs)emit(chunk);resolve();},reject};this.batches.push(batch);if(!deferDecode)queueMicrotask(()=>batch.finish());
        });},close(){this.state='closed';this.closed=true;},error};decoders.push(decoder);return decoder;
    },
    fetch:async(url,options={})=>{
      if(url.includes('manifest.json')){manifestRequests++;return {ok:true,json:async()=>manifest};}
      const request={url,options,aborted:false};requests.push(request);
      options.signal?.addEventListener('abort',()=>{request.aborted=true;request.waiter?.reject(new DOMException('aborted','AbortError'));request.reject?.(new DOMException('aborted','AbortError'));});
      if(options.headers?.Range)return new Promise((resolve,reject)=>{request.resolve=resolve;request.reject=reject;});
      return {ok:true,status:200,body:{getReader(){const reader={queue:[],done:false,read(){if(this.queue.length)return Promise.resolve(this.queue.shift());if(this.done)return Promise.resolve({done:true});return new Promise((resolve,reject)=>{request.waiter={resolve,reject};});},cancel(){this.done=true;}};request.reader=reader;readers.push(reader);return reader;}}};
    }
  };
  if(realRenderer)delete view.createRenderer;
  if(referenceSize)view.measureReference=()=>referenceSize;
  const player=createNativeVideoSequence({canvas,manifestUrl:'/manifest.json',fixedScale,lockProductSize,directScroll,referenceElement,onLayout,onReady(){readyCount++;},onError:error=>errors.push(error)},view);player.ready.catch(()=>{});
  const f={player,canvas,requests,draws,frames,decoders,errors,presents,raf,all,timers,
    async runTimers(){const jobs=[...timers.values()];timers.clear();for(const job of jobs)job.fn();await f.flush();},
    get readyCount(){return readyCount;},get manifestRequests(){return manifestRequests;},get gpuChecks(){return gpuChecks;},
    async flush(){await tick();const callbacks=[...raf.values()];raf.clear();for(const callback of callbacks)callback();await tick();},
    async feed(start,end){await tick();const request=requests.find(r=>r.reader&&!r.aborted);assert.ok(request,'Stream started');const item={value:all.slice(start,end),done:false};if(request.waiter){request.waiter.resolve(item);request.waiter=null;}else request.reader.queue.push(item);await f.flush();},
    async feedPart(request,start,end,{done=false}={}){
      await tick();
      assert.ok(request.reader&&!request.aborted,'Part is streaming');
      const items=[{value:all.slice(start,end),done:false},...(done?[{done:true}]:[])];
      if(request.waiter){request.waiter.resolve(items.shift());request.waiter=null;}
      request.reader.queue.push(...items);await f.flush();
    },
    async range(request,{status=206,start,end}={}){assert.ok(request?.resolve,'Priority range pending');const rangeStart=start??Number(/bytes=(\d+)/.exec(request.options.headers.Range)[1]);const rangeEnd=end??Number(/-(\d+)$/.exec(request.options.headers.Range)[1])+1;const data=status===200?all:all.slice(rangeStart,rangeEnd);request.resolve({ok:true,status,headers:{get:name=>name.toLowerCase()==='content-range'?`bytes ${rangeStart}-${rangeStart+data.length-1}/${all.length}`:null},arrayBuffer:async()=>data.buffer});await f.flush();},
    async partialRange(request,{status=206}={}){
      const [,start,end]=/bytes=(\d+)-(\d+)/.exec(request.options.headers.Range),reader={queue:[],done:false,waiter:null};
      reader.read=()=>reader.queue.length?Promise.resolve(reader.queue.shift()):new Promise((resolve,reject)=>{reader.waiter={resolve,reject};});
      reader.cancel=()=>{reader.done=true;reader.waiter?.resolve({done:true});reader.waiter=null;return Promise.resolve();};
      request.resolve({ok:true,status,headers:{get:()=>status===206?`bytes ${start}-${end}/${all.length}`:null},body:{getReader:()=>reader}});await tick();
      return async(start,end)=>{const item={done:false,value:all.slice(start,end)};if(reader.waiter){reader.waiter.resolve(item);reader.waiter=null;}else reader.queue.push(item);await f.flush();};
    },
    async complete(){const batch=decoders[0]?.batches.find(b=>!b.finished);assert.ok(batch);batch.finished=true;batch.finish();await f.flush();},
    setEmit(value){emitMode=value;},
    resize(value){size=value;resizeHook?.();},visible(value){visibilityHook?.(value);},hide(value){hidden=value;hiddenHook?.();},lose(){contextLost?.(new Error('lost'));}
  };return f;
}

test('first complete packet paints before the stream completes; no idle RAF or bulk decode',async()=>{
  const f=fixture();await f.feed(0,10);await f.player.ready;
  assert.equal(f.draws.at(-1)?.index,0);assert.equal(f.readyCount,1);assert.equal(f.requests.length,1);
  assert.equal(f.canvas.width,585);assert.equal(f.canvas.height,750);assert.equal(f.raf.size,0);
  assert.equal(f.frames.length,1);f.player.dispose();assert.ok(f.frames.every(frame=>frame.closed));
});

test('the packed renderer supports a narrower alpha plane without moving or shrinking the RGB frame',async()=>{
  const manifest=metadata();
  manifest.video.alphaWidth=320;
  manifest.video.codedWidth=960;
  const f=fixture({manifest,realRenderer:true});
  await f.feed(0,10);
  await f.player.ready;
  const {uniforms}=f.draws.at(-1);
  assert.equal(uniforms.colorFraction,640/960);
  assert.deepEqual(uniforms.texel,[.5/960,.5/760]);
  assert.equal(uniforms.fit[0],1);
  f.player.dispose();
});

test('a partly received opening keyframe continues on the original stream without another round trip',async()=>{
  const f=fixture();await f.feed(0,5);assert.equal(f.requests.length,1,'Already arriving prefix bytes must not trigger a duplicate priority fetch');
  await f.feed(5,10);await f.player.ready;assert.equal(f.draws.at(-1)?.index,0);assert.equal(f.requests.length,1);f.player.dispose();
});

test('random GOP seek decodes preceding key through target and closes intermediate frames',async()=>{
  const f=fixture();await f.feed(0,f.all.length);f.player.render(10/17);await f.flush();
  assert.equal(f.draws.at(-1)?.index,10);const last=f.decoders[0].batches.at(-1);
  assert.deepEqual(last.jobs.map(j=>j.data[0]),[6,7,8,9,10]);assert.equal(last.jobs[0].type,'key');
  assert.ok(f.frames.filter(frame=>!frame.closed).length<=2);f.player.dispose();
});

test('slow batches coalesce newer targets, preserve useful advance, and never paint old reverse output',async()=>{
  const f=fixture({deferDecode:true});await f.feed(0,f.all.length);await f.complete();
  f.player.render(10/17);await tick();f.player.render(11/17);await tick();await f.complete();
  assert.equal(f.draws.at(-1)?.index,10,'Useful late result advances instead of freezing');await f.complete();assert.equal(f.draws.at(-1)?.index,11);
  f.player.render(16/17);await tick();f.player.render(4/17);await tick();await f.complete();
  assert.equal(f.draws.at(-1)?.index,11,'Old forward batch cannot overwrite a reversed request');await f.complete();assert.equal(f.draws.at(-1)?.index,4);
  assert.ok(f.decoders[0].batches.every(b=>b.jobs.length<=6));f.player.dispose();
});

test('one priority range loads an unreceived target GOP without waiting for sequential prefix',async()=>{
  const f=fixture();await f.feed(0,10);f.player.render(10/17);await tick();
  const request=f.requests.find(r=>r.options.headers?.Range);assert.equal(request.options.headers.Range,'bytes=60-179');
  await f.range(request);assert.equal(f.draws.at(-1)?.index,10);
  assert.equal(f.requests.length,3,'One urgent window is followed by one resumed prefix stream');assert.equal(f.requests.at(-1).options.headers.Range,'bytes=10-179');
  f.player.dispose();assert.ok(f.requests.every(r=>r.aborted));
});

test('forward lookahead remains within its byte budget and keeps a partly loaded covered range',async()=>{
  const manifest=metadata(100);let offset=0;
  manifest.video.packets.forEach(packet=>{packet.offset=offset;packet.size=packet.key?90000:12000;offset+=packet.size;});manifest.video.bytes=offset;
  const f=fixture({manifest});await f.feed(0,90000);f.player.render(10/99);await tick();const request=f.requests.at(-1);
  const [,start,end]=/bytes=(\d+)-(\d+)/.exec(request.options.headers.Range).map(Number);
  assert.ok(end-start+1<=512*1024,'The lookahead has a fixed byte ceiling');
  assert.ok(end>=manifest.video.packets[22].offset+manifest.video.packets[22].size-1,'Future covered GOPs should not need another RTT');
  const feed=await f.partialRange(request);f.player.render(16/99);await tick();
  await feed(start,manifest.video.packets[17].offset+manifest.video.packets[17].size);assert.equal(f.draws.at(-1)?.index,16);
  f.player.render(22/99);await tick();assert.equal(f.requests.length,2,'A useful partly loaded window is not restarted');assert.equal(request.aborted,false);
  f.visible(false);assert.ok(f.requests.every(r=>r.aborted),'Both background and priority suspend outside the viewport');f.player.dispose();
});

test('tiny packets cannot expand a priority window past six GOPs',async()=>{
  const f=fixture({manifest:metadata(100)});await f.feed(0,10);f.player.render(10/99);await tick();
  assert.equal(f.requests.at(-1).options.headers.Range,'bytes=60-419');f.player.dispose();
});

test('an urgent window gets the bandwidth and idle completion resumes the saved prefix without another render',async()=>{
  const f=fixture({manifest:metadata(100)});await f.feed(0,10);f.player.render(10/99);await tick();const urgent=f.requests.at(-1);
  assert.ok(f.requests[0].aborted,'The background prefix must not compete with the urgent seek');
  await f.range(urgent);assert.equal(f.draws.at(-1)?.index,10);
  const resumed=f.requests.at(-1);assert.notEqual(resumed,urgent);assert.equal(resumed.options.headers.Range,'bytes=10-999','Completion resumes the exact received prefix even when store->pump cleared the priority first');
  f.player.dispose();assert.ok(f.requests.every(r=>r.aborted));
});

test('a detached seek prefetches before its cached tail runs out without decoding future poses',async()=>{
  const f=fixture({manifest:metadata(100)});await f.feed(0,10);f.player.render(10/99);await tick();await f.range(f.requests.at(-1));
  const resumed=f.requests.at(-1);f.player.render(32/99);await f.flush();assert.equal(f.draws.at(-1)?.index,32,'The requested pose was already cached');
  const ahead=f.requests.at(-1);assert.notEqual(ahead,resumed);assert.ok(resumed.aborted);assert.equal(ahead.options.headers.Range,'bytes=420-779');
  const decoded=f.frames.length;await f.range(ahead);assert.equal(f.frames.length,decoded,'Compressed lookahead never adds decoded surfaces');
  assert.equal(f.draws.at(-1)?.index,32);f.player.dispose();
});

test('reversing inside cached poses cancels a now-useless forward prefetch and resumes the prefix',async()=>{
  const f=fixture({manifest:metadata(100)});await f.feed(0,10);f.player.render(10/99);await tick();await f.range(f.requests.at(-1));
  f.player.render(32/99);await f.flush();const ahead=f.requests.at(-1);assert.equal(ahead.options.headers.Range,'bytes=420-779');
  f.player.render(31/99);await f.flush();assert.ok(ahead.aborted,'A range wholly ahead of a reverse gesture is obsolete');
  assert.equal(f.draws.at(-1)?.index,31);assert.equal(f.requests.at(-1).options.headers.Range,'bytes=10-999');f.player.dispose();
});

test('refilling an interrupted lookahead requests missing deltas even when its keyframe is cached',async()=>{
  const f=fixture({manifest:metadata(100)});await f.feed(0,10);f.player.render(10/99);await tick();await f.range(f.requests.at(-1));
  f.player.render(32/99);await f.flush();const ahead=f.requests.at(-1),feed=await f.partialRange(ahead);await feed(420,430);
  f.player.render(31/99);await f.flush();assert.ok(ahead.aborted);const prefix=f.requests.at(-1);
  f.player.render(32/99);await f.flush();assert.equal(f.draws.at(-1)?.index,32);assert.ok(prefix.aborted,'The restored detached window must get priority again');
  assert.equal(f.requests.at(-1).options.headers.Range,'bytes=420-779','A cached key does not mean the whole future GOP is available');f.player.dispose();
});

test('a cold reverse seek keeps its target first instead of waiting behind backward lookahead',async()=>{
  const f=fixture({manifest:metadata(100)});await f.feed(0,10);f.player.render(.5);await tick();const forward=f.requests.at(-1);
  f.player.render(.4);await tick();assert.ok(forward.aborted,'A stale forward range is cancelled on reversal');
  assert.equal(f.requests.at(-1).options.headers.Range,'bytes=360-419');f.player.dispose();
});

test('a server ignoring Range is interpreted from byte zero and never corrupts cached packets',async()=>{
  const f=fixture();await f.feed(0,10);f.player.render(10/17);await tick();
  await f.range(f.requests.find(r=>r.options.headers?.Range),{status:200});assert.equal(f.draws.at(-1)?.index,10);
  f.player.render(2/17);await f.flush();assert.equal(f.draws.at(-1)?.index,2);f.player.dispose();
});

test('new cold seeks cancel obsolete priority requests and version the shared video URL',async()=>{
  const f=fixture();await f.feed(0,10);f.player.render(10/17);await tick();const old=f.requests.at(-1);
  f.player.render(16/17);await tick();assert.ok(old.aborted);const current=f.requests.at(-1);
  assert.equal(current.options.headers.Range,'bytes=120-179');assert.match(current.url,/v=test1/);assert.equal(current.options.cache,'force-cache');
  await f.range(current);assert.equal(f.draws.at(-1)?.index,16);f.player.dispose();
});

test('resize redraws visible surface while an unreceived seek is pending',async()=>{
  const f=fixture();await f.feed(0,10);f.player.render(10/17);await tick();const before=f.draws.length;
  f.resize({width:400,height:430});assert.equal(f.draws.length,before+1);assert.equal(f.draws.at(-1)?.index,0);assert.equal(f.canvas.height,645);f.player.dispose();
});

test('hidden playback suspends network and drawing; resume restores latest requested pose',async()=>{
  const f=fixture();await f.feed(0,f.all.length);const before=f.draws.length;f.visible(false);f.player.render(10/17);await f.flush();
  assert.equal(f.draws.length,before);assert.ok(f.requests[0].aborted);f.visible(true);await f.flush();assert.equal(f.draws.at(-1)?.index,10);f.player.dispose();
});

test('dispose closes late asynchronous frames without painting or resolving ready',async()=>{
  const f=fixture({deferDecode:true});await f.feed(0,10);f.player.dispose();await f.complete();assert.equal(f.draws.length,0);assert.ok(f.frames.every(frame=>frame.closed));assert.equal(f.readyCount,0);
});

test('unsupported decoder config and unavailable GPU reject readiness for loader fallback',async()=>{
  for(const options of [{supported:false},{rendererFailure:true}]){const f=fixture(options);await assert.rejects(f.player.ready);assert.equal(f.errors.length,1);assert.equal(f.draws.length,0);f.player.dispose();}
});

test('invalid offsets, excessive GOPs and mismatched packed dimensions reject before video transfer',async()=>{
  for(const mutate of [m=>m.video.packets[0].offset=-1,m=>m.video.packets[0].key=false,m=>m.video.packets[6].key=false,m=>m.video.codedWidth=640]){
    const manifest=metadata();mutate(manifest);const f=fixture({manifest});await assert.rejects(f.player.ready);assert.equal(f.requests.length,0);f.player.dispose();
  }
});

test('context loss preserves no stale decoder or frame resources and reports fallback error once',async()=>{
  const f=fixture();await f.feed(0,10);f.lose();f.lose();assert.equal(f.errors.length,1);assert.ok(f.frames.every(frame=>frame.closed));assert.ok(f.decoders[0].closed);assert.ok(f.requests.every(r=>r.aborted));f.player.dispose();
});

test('a cold forward gesture keeps its useful window and paints a late completion before the exact target arrives',async()=>{
  const f=fixture({manifest:metadata(60)});await f.feed(0,10);f.player.render(8/59);await tick();const request=f.requests.at(-1);
  assert.equal(request.options.headers.Range,'bytes=60-419');
  for(let index=9;index<=43;index++){f.player.render(index/59);await tick();}
  assert.equal(request.aborted,false,'Same-direction movement cannot starve the useful transfer');
  assert.equal(f.requests.filter(r=>r.options.headers?.Range&&!r.aborted).length,1);
  await f.range(request);assert.equal(f.draws.at(-1)?.index,41,'Late useful completion still advances while the exact target is absent');
  assert.equal(f.requests.at(-1).options.headers.Range,'bytes=420-599');
  await f.range(f.requests.at(-1));assert.equal(f.draws.at(-1)?.index,43);f.player.dispose();
});

test('all-IDR assets decode exactly one packet for each arbitrary target',async()=>{
  const f=fixture({manifest:metadata(18,1)});await f.feed(0,f.all.length);
  for(const index of [14,2,17,0]){f.player.render(index/17);await f.flush();assert.equal(f.draws.at(-1)?.index,index);assert.equal(f.decoders[0].batches.at(-1).jobs.length,1);}
  f.player.dispose();
});

test('opening scale and fixed-size dialog use the authored timeline without changing native poses',async()=>{
  for(const fixedScale of [false,true]){
    const manifest=metadata();manifest.timeline={rotationFrames:12,turns:1,rotationEnd:.68,openingStart:.7,openingEnd:.96,openingFrameStep:.05,openingScale:.86,shrinkStart:.62,shrinkEnd:.7};
    const f=fixture({manifest,fixedScale});await f.feed(0,f.all.length);f.player.render(.85);await f.flush();
    assert.equal(f.draws.at(-1)?.index,15);assert.ok(Math.abs(f.draws.at(-1).pose.relativeScale-(fixedScale?1/.86:1))<1e-9);f.player.dispose();
  }
});

test('a truncated stream and malformed Content-Range report loader fallback instead of hanging',async()=>{
  const cold=fixture();await tick();cold.requests[0].waiter.resolve({done:true});await cold.flush();await assert.rejects(cold.player.ready,/incomplet/);assert.equal(cold.errors.length,1);cold.player.dispose();
  const f=fixture();await f.feed(0,10);f.player.render(10/17);await tick();
  f.requests.at(-1).resolve({ok:true,status:206,headers:{get:()=>`bytes 0-59/${f.all.length}`},arrayBuffer:async()=>f.all.slice(0,60).buffer});
  await f.flush();assert.match(f.errors[0]?.message,/Plage vidéo invalide/);assert.ok(f.frames.every(frame=>frame.closed));f.player.dispose();
});

test('unversioned legacy video URLs keep normal cache validation',async()=>{
  const manifest=metadata();delete manifest.revision;const f=fixture({manifest});await f.feed(0,10);
  assert.equal(f.requests[0].options.cache,undefined);assert.equal(new URL(f.requests[0].url).search,'');f.player.dispose();
});

test('a decoder failure reports once and immediately releases the current native surface',async()=>{
  const f=fixture();await f.feed(0,10);f.decoders[0].error(new Error('decode failed'));f.decoders[0].error(new Error('again'));
  assert.equal(f.errors.length,1);assert.ok(f.frames.every(frame=>frame.closed));assert.equal(f.raf.size,0);f.player.dispose();
});

test('resuming after a hidden resize redraws the retained frame even at exactly the same pose',async()=>{
  const f=fixture();await f.feed(0,10);const before=f.draws.length;
  f.visible(false);f.resize({width:400,height:430});await f.flush();assert.equal(f.draws.length,before);
  f.visible(true);await f.flush();assert.equal(f.draws.length,before+1);assert.equal(f.draws.at(-1)?.index,0);
  assert.equal(f.frames.length,1,'Restoring the backing buffer does not decode another frame');f.player.dispose();
});

const overscanMetadata=()=>{const m=metadata();m.layout={width:640,height:760,top:760};m.height=1520;m.video.codedHeight=1520;return m;};
const projectedY=(f,v)=>{const uniforms=f.draws.at(-1).uniforms;return -((1-2*v)*uniforms.fit[1]+(uniforms.offset?.[1]||0))*f.canvas.height/2;};

test('extended raster preserves original body size and center while revealing space above it',async()=>{
  const old=fixture({realRenderer:true});await old.feed(0,10);
  const referenceElement={getBoundingClientRect:()=>({width:390,height:500})};
  const f=fixture({manifest:overscanMetadata(),realRenderer:true,referenceElement,size:{width:390,height:844}});await f.feed(0,10);
  assert.equal(f.canvas.height,1266,'Backing buffer follows the larger presentation canvas');
  for(const originalY of [0,.5,1])assert.ok(Math.abs(projectedY(f,.5+originalY*.5)-projectedY(old,originalY))<1e-9,'Original lower-half image keeps its exact body projection');
  assert.ok(projectedY(f,.35)<projectedY(f,.5),'Additional top raster can display the detached lid above the old image edge');
  assert.ok(projectedY(f,.35)>-f.canvas.height/2,'Its extra upper space lies inside the expanded canvas');
  assert.equal(f.decoders[0].config.codedHeight,1520);old.player.dispose();f.player.dispose();
});

test('reference-only size changes redraw the retained overscan frame without another decode',async()=>{
  const rect={width:390,height:500},referenceElement={getBoundingClientRect:()=>rect},f=fixture({manifest:overscanMetadata(),realRenderer:true,referenceElement,size:{width:390,height:844}});
  await f.feed(0,10);const before=f.draws.length,oldFit=f.draws.at(-1).uniforms.fit[0];
  rect.width=300;f.resize({width:390,height:844});
  assert.equal(f.draws.length,before+1);assert.ok(f.draws.at(-1).uniforms.fit[0]<oldFit);assert.equal(f.frames.length,1);f.player.dispose();
});

test('standalone legacy canvases ignore their parent size and keep the original centered fit',async()=>{
  const f=fixture({realRenderer:true});await f.feed(0,10);const uniforms=f.draws.at(-1).uniforms;
  assert.equal(uniforms.fit[0],1);assert.ok(Math.abs(uniforms.fit[1]-760*(585/640)/750)<1e-9);assert.ok(Math.abs(projectedY(f,.5))<1e-9);f.player.dispose();
});

test('layout validation and unsupported tall decode dimensions reject before video transfer',async()=>{
  for(const mutate of [m=>m.layout.width=639,m=>m.layout.top=-1,m=>m.layout.height=761,m=>m.layout.top=NaN]){
    const manifest=overscanMetadata();mutate(manifest);const f=fixture({manifest});await tick();assert.equal(f.requests.length,0,'Invalid layout must stop before transferring the video');await assert.rejects(f.player.ready);f.player.dispose();
  }
  const f=fixture({manifest:overscanMetadata(),supported:config=>config.codedHeight<=1000});await assert.rejects(f.player.ready,/Format vidéo natif/);assert.equal(f.requests.length,0);f.player.dispose();
});

test('transformed poster bounds determine physical can scale and shifted center inside the large canvas',async()=>{
  const canvasRect={width:351,height:759.6,left:10,top:20};
  const referenceSize={width:287.82,height:369,left:41.59,top:235.1};
  const f=fixture({manifest:overscanMetadata(),realRenderer:true,referenceSize,size:canvasRect});await f.feed(0,10);
  const xRatio=f.canvas.width/canvasRect.width,yRatio=f.canvas.height/canvasRect.height;
  const expectedWidth=referenceSize.width*xRatio,expectedScale=Math.min(expectedWidth/640,referenceSize.height*yRatio/760);
  const uniforms=f.draws.at(-1).uniforms;
  assert.ok(Math.abs(uniforms.fit[0]*f.canvas.width-640*expectedScale)<1e-9);
  const centerDeltaY=(referenceSize.top+referenceSize.height/2-canvasRect.top-canvasRect.height/2)*yRatio;
  assert.ok(Math.abs(projectedY(f,.75)-centerDeltaY)<1e-9,'Original body center follows the translated poster');
  const centerDeltaX=(referenceSize.left+referenceSize.width/2-canvasRect.left-canvasRect.width/2)*xRatio;
  assert.ok(Math.abs(uniforms.offset[0]*f.canvas.width/2-centerDeltaX)<1e-9);f.player.dispose();
});

test('layout callback expands the canvas before final reference measurement and first draw',async()=>{
  const size={width:390,height:500},seen=[];
  const f=fixture({manifest:overscanMetadata(),realRenderer:true,referenceSize:{width:390,height:500},size,onLayout(layout){seen.push(layout);size.height=844;}});
  await f.feed(0,10);assert.equal(seen.length,1);assert.equal(seen[0].top,760);assert.equal(f.canvas.height,1266);
  assert.ok(Math.abs(projectedY(f,.75))<1e-9);f.player.dispose();
});


test('HD video can restore the logical height when product placement is locked',async()=>{
  const manifest=metadata();
  manifest.video.codedHeight=700;
  manifest.framing={productLock:{top:2.2,bottom:1,left:.5,right:.5,
    frames:manifest.frames.map(()=>[320,380,300])}};
  const f=fixture({manifest,lockProductSize:true});
  await f.feed(0,10);await f.player.ready;
  assert.equal(f.decoders[0].config.codedHeight,700);
  assert.equal(f.draws.at(-1).pose.height,760);
  assert.ok(f.draws.at(-1).pose.productRect.height>0);
  f.player.dispose();
  const legacy=fixture({manifest});
  await assert.rejects(legacy.player.ready,/Manifeste vidéo invalide/);
  legacy.player.dispose();
});


test('a CDN sending the entire stream for a range does not restart download on reversal',async()=>{
  const f=fixture({manifest:metadata(100)});
  await f.feed(0,10);await f.player.ready;
  f.player.render(.82);await f.flush();
  const seek=f.requests.at(-1),feed=await f.partialRange(seek,{status:200});
  await feed(0,40);
  f.player.render(.25);await f.flush();
  assert.equal(seek.aborted,false);
  assert.equal(f.requests.length,2);
  await feed(40,260);
  assert.equal(f.draws.at(-1).index,25);
  f.player.dispose();
});


test('the GPU validates the first upload without stalling every subsequent frame',async()=>{
  const f=fixture({realRenderer:true});
  await f.feed(0,f.all.length);await f.player.ready;
  assert.equal(f.gpuChecks,1);
  for(const index of [1,2,1,3]){f.player.render(index/17);await f.flush();}
  assert.equal(f.draws.length,5);
  assert.equal(f.gpuChecks,1);
  f.player.dispose();
});


test('adaptive prefetch bounds urgent GOP windows by measured transfer rate',async()=>{
  for(const [elapsed,received,expected] of [[22,32_768,260_000],[40,131_072,520_000]]){
    const manifest=metadata(180);manifest.adaptiveRange=true;
    let offset=0,clock=0;
    for(const packet of manifest.video.packets){packet.offset=offset;packet.size=packet.key?80_000:10_000;offset+=packet.size;}
    manifest.video.bytes=offset;
    const f=fixture({manifest,now:()=>clock});
    await f.feed(0,16_384);
    clock=elapsed;
    await f.feed(16_384,16_384+received);
    f.player.render(72/179);await tick();
    const [,start,end]=/bytes=(\d+)-(\d+)/.exec(f.requests.at(-1).options.headers.Range).map(Number);
    const length=end-start+1;
    assert.equal(length,expected);
    f.player.dispose();
  }
});


test('incremental seeks reuse contiguous deltas and restart with IDR on reverse',async()=>{
  const manifest=metadata();manifest.incrementalDecode=true;
  const f=fixture({manifest,directScroll:true,emitWithoutFlush:true});
  await f.feed(0,f.all.length);await f.player.ready;
  assert.equal(f.canvas.dataset.decoderMode,'incremental');
  f.player.render(2/17);await f.flush();assert.equal(f.draws.at(-1).index,2);
  f.player.render(6/17);await f.flush();assert.equal(f.draws.at(-1).index,6);
  f.player.render(1/17);await f.flush();assert.equal(f.draws.at(-1).index,1);
  const decoder=f.decoders[0];
  assert.deepEqual(decoder.inputs.map(chunk=>[chunk.data[0],chunk.type]),[[0,'key'],[1,'delta'],[2,'delta'],[6,'key'],[0,'key'],[1,'delta']]);
  assert.equal(decoder.flushCount,0);
  assert.equal(f.frames.filter(frame=>!frame.closed).length,1);
  f.player.dispose();assert.equal(f.timers.size,0);assert.ok(f.frames.every(frame=>frame.closed));
});

test('the incremental watchdog tolerates a cold first decode, then falls back after two late batches',async()=>{
  // M1 (19/11) : un premier decodage lent (decodeur a froid, surfaces HD) ne coupe plus le mode incremental pour la visite.
  const manifest=metadata();manifest.incrementalDecode=true;
  const f=fixture({manifest,directScroll:true});await f.feed(0,f.all.length);
  assert.equal(f.canvas.dataset.decoderMode,'incremental');assert.equal(f.timers.size,1);assert.equal(f.draws.length,0);
  assert.equal([...f.timers.values()][0].delay,42);
  await f.runTimers();await f.player.ready;
  assert.equal(f.canvas.dataset.decoderMode,'incremental','A cold first batch is flushed without leaving incremental mode');
  assert.equal(f.draws.at(-1).index,0);
  f.player.render(2/17);await f.flush();assert.equal(f.timers.size,1);
  await f.runTimers();assert.equal(f.draws.at(-1).index,2);
  assert.equal(f.canvas.dataset.decoderMode,'incremental','One late batch is tolerated');
  f.player.render(4/17);await f.flush();await f.runTimers();assert.equal(f.draws.at(-1).index,4);
  assert.equal(f.canvas.dataset.decoderMode,'flush-fallback','A decoder that withholds output twice uses flushed GOP seeks');
  f.player.render(5/17);await f.flush();assert.equal(f.draws.at(-1).index,5);
  // After every flush, decoding restarts from the GOP keyframe, as WebCodecs requires.
  assert.deepEqual(f.decoders[0].inputs.map(chunk=>chunk.data[0]),[0,0,1,2,0,1,2,3,4,0,1,2,3,4,5]);
  assert.equal(f.decoders[0].inputs[0].type,'key');assert.equal(f.decoders[0].inputs[1].type,'key');assert.equal(f.decoders[0].inputs[4].type,'key');
  assert.equal(f.decoders[0].flushCount,4);assert.equal(f.timers.size,0);
  f.player.dispose();
});

test('an on-time incremental batch clears an earlier late batch',async()=>{
  const manifest=metadata();manifest.incrementalDecode=true;
  const f=fixture({manifest,directScroll:true});await f.feed(0,f.all.length);
  await f.runTimers();await f.player.ready;
  for(const index of [2,4,7,9]){
    // Alternate a late batch with a batch whose output arrives before its watchdog.
    const late=index===2||index===7;
    f.setEmit(!late);
    f.player.render(index/17);await f.flush();
    if(late){assert.equal(f.timers.size,1);await f.runTimers();}
    assert.equal(f.draws.at(-1).index,index);
    assert.equal(f.canvas.dataset.decoderMode,'incremental');
  }
  // On-time batches continue from the decoder cursor ; a flushed batch restarts at the keyframe.
  assert.deepEqual(f.decoders[0].inputs.map(chunk=>chunk.data[0]),[0,0,1,2,0,1,2,3,4,6,7,6,7,8,9]);
  f.player.dispose();assert.equal(f.timers.size,0);
});

test('a native configure failure reaches the existing image fallback handler',async()=>{
 const manifest=metadata();manifest.incrementalDecode=true;
 const f=fixture({manifest,directScroll:true,configureFailure:true});
 await assert.rejects(f.player.ready,/Configure unsupported/);
 assert.equal(f.errors.length,1);assert.equal(f.timers.size,0);
 f.player.dispose();
});

test('sub-pose finger movement keeps an in-flight decode valid',async()=>{
  const f=fixture({directScroll:true,deferDecode:true});
  await f.feed(0,f.all.length);await f.complete();
  f.player.render(10/17);await tick();
  f.player.render(9.8/17);await tick();
  f.player.render(10.1/17);await tick();
  await f.complete();
  assert.equal(f.draws.at(-1)?.index,10,'One decode presents the pose still under the finger');
  assert.equal(f.decoders[0].batches.length,2,'Sub-pose changes do not schedule a second decode');
  f.player.dispose();
});

test('fine reversals reuse at most two decoded surfaces and free them when hidden',async()=>{
  const manifest=metadata();manifest.incrementalDecode=true;manifest.reversibleCache=true;
  let time=0;
  const f=fixture({manifest,directScroll:true,compact:true,emitWithoutFlush:true,now:()=>time});
  await f.feed(0,f.all.length);
  const seek=async index=>{time+=20;f.player.render(index/17);await f.flush();assert.equal(f.draws.at(-1)?.index,index);};
  await seek(5);
  await seek(4);
  await seek(5);
  const decodeCount=()=>f.decoders[0].inputs.length;
  const beforeFirstCacheHit=decodeCount();
  await seek(4);
  assert.equal(decodeCount(),beforeFirstCacheHit,'Returning to a nearby displayed pose uses its decoded frame');
  await seek(3);
  const beforeSecondCacheHit=decodeCount();
  await seek(2);
  assert.equal(decodeCount(),beforeSecondCacheHit,'Reverse GOP work preserves the next nearby predecessor');
  assert.ok(f.frames.filter(frame=>!frame.closed).length<=3,'At most two cached and one displayed frame are retained');
  f.visible(false);
  assert.equal(f.frames.filter(frame=>!frame.closed).length,1);
  f.player.dispose();
  assert.ok(f.frames.every(frame=>frame.closed));
  assert.equal(f.timers.size,0);
});

test('a fine reversal cache expires while the finger is idle',async()=>{
  const manifest=metadata();manifest.incrementalDecode=true;manifest.reversibleCache=true;
  let time=0;
  const f=fixture({manifest,directScroll:true,compact:true,emitWithoutFlush:true,now:()=>time});
  await f.feed(0,f.all.length);
  for(const index of [5,4,5]){time+=20;f.player.render(index/17);await f.flush();}
  assert.equal(f.frames.filter(frame=>!frame.closed).length,2);
  assert.equal(f.timers.size,1);
  await f.runTimers();
  assert.equal(f.frames.filter(frame=>!frame.closed).length,1);
  f.player.dispose();
});

function sectionMetadata(){
  const manifest=metadata();
  manifest.framing={productLock:{top:.8,bottom:.8,left:.5,right:.5,
    frames:manifest.frames.map(()=>[320,380,300])}};
  manifest.video.sections=[
    {start:0,width:320,height:440,codedWidth:640,codedHeight:440,
      alphaWidth:320,codec:'avc1.42c01f',anchor:[160,220,260]},
    {start:6,width:640,height:760,codedWidth:960,codedHeight:760,
      alphaWidth:320,codec:'avc1.42c020',anchor:[320,380,300]},
  ];
  manifest.incrementalDecode=true;
  return manifest;
}

test('coded sections switch in both directions with independent IDRs and shared body placement',async()=>{
  const manifest=sectionMetadata();
  const f=fixture({manifest,realRenderer:true,directScroll:true,lockProductSize:true,emitWithoutFlush:true});
  await f.feed(0,f.all.length);
  await f.player.ready;
  const decoder=f.decoders[0],bounds=[];
  for(const [index,chapter] of [[0,0],[8,1],[4,0]]){
    f.player.render(index/17);await f.flush();
    const section=manifest.video.sections[chapter],draw=f.draws.at(-1);
    assert.equal(draw.index,index);
    assert.equal(decoder.config.codedWidth,section.codedWidth);
    assert.equal(draw.uniforms.colorFraction,section.width/section.codedWidth);
    assert.deepEqual(draw.uniforms.texel,[.5/section.codedWidth,.5/section.codedHeight]);
    const [fitX,fitY]=draw.uniforms.fit,[offsetX,offsetY]=draw.uniforms.offset;
    const [anchorX,anchorY,diameter]=section.anchor;
    const bodyScale=fitX*f.canvas.width/section.width;
    bounds.push([
      (offsetX+1-fitX)*f.canvas.width/2+anchorX*bodyScale,
      (1-offsetY-fitY)*f.canvas.height/2+anchorY*fitY*f.canvas.height/section.height,
      diameter*bodyScale,
    ]);
  }
  for(const bound of bounds.slice(1))
    assert.ok(bound.every((value,index)=>Math.abs(value-bounds[0][index])<1e-9));
  assert.deepEqual(decoder.inputs.filter(chunk=>chunk.type==='key').map(chunk=>chunk.data[0]),[0,6,0]);
  f.player.dispose();
});

test('section boundaries require valid supported independent keyframes',async()=>{
  const manifest=sectionMetadata();
  manifest.video.sections[1].start=7;
  const bad=fixture({manifest,lockProductSize:true});
  await assert.rejects(bad.player.ready,/Section vidéo invalide/);
  assert.equal(bad.requests.length,0);bad.player.dispose();

  const unsupported=fixture({manifest:sectionMetadata(),lockProductSize:true,supported:config=>config.codedWidth<960});
  await assert.rejects(unsupported.player.ready,/Format vidéo natif/);
  assert.equal(unsupported.requests.length,0);unsupported.player.dispose();
});

function partMetadata(){
  const manifest=metadata(36);
  delete manifest.video.url;
  manifest.video.parts=Array.from({length:6},(_,index)=>({
    start:index*60,end:(index+1)*60,url:`part-${index}.h264`
  }));
  return manifest;
}

test('independent parts seek without a Range header and reuse completed bytes on reversal',async()=>{
  const f=fixture({manifest:partMetadata(),directScroll:true});
  await tick();
  assert.deepEqual(f.requests.map(request=>new URL(request.url).pathname),['/part-0.h264']);
  await f.feedPart(f.requests[0],0,10);
  await f.player.ready;
  assert.equal(f.draws.at(-1)?.index,0,'First frame does not wait for the rest of its part');
  await f.feedPart(f.requests[0],10,60,{done:true});
  const earlier=f.requests.find(request=>new URL(request.url).pathname==='/part-1.h264');
  f.player.render(34/35);await tick();
  assert.ok(earlier.aborted,'Distant seek cancels obsolete lookahead');
  const target=f.requests.find(request=>new URL(request.url).pathname==='/part-5.h264');
  assert.ok(target);
  assert.ok(f.requests.every(request=>request.options.headers?.Range===undefined));
  assert.ok(f.requests.every(request=>new URL(request.url).search==='?v=test1'));
  assert.equal(f.canvas.dataset.rangeTransport,'parts');
  await f.feedPart(target,300,360,{done:true});
  assert.equal(f.draws.at(-1)?.index,34);
  f.player.render(4/35);await f.flush();
  assert.equal(f.draws.at(-1)?.index,4,'Reversal reuses the completed opening part');
  assert.equal(f.requests.filter(request=>new URL(request.url).pathname==='/part-0.h264').length,1);
  f.player.dispose();
  assert.ok(f.requests.filter(request=>request.reader&&!request.reader.done).length>0);
  assert.ok(f.frames.every(frame=>frame.closed));
});

test('a render during the codec check requests versioned parts only, and nothing is decoded until the check ends',async()=>{
  // M8 (19/11) : le fragment 0 partait sans ?v= pendant la verification du codec ; si sa reponse arrivait avant
  // l'allocation du tampon, store() levait une TypeError et la video etait abandonnee (bascule vers les images).
  // F1 (30/11) : le reseau part pendant cette verification (tampon et version deja prets) ; seul le decodage attend.
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const f=fixture({manifest:partMetadata(),directScroll:true,supportGate:gate});
  const path=request=>new URL(request.url).pathname,versioned=()=>f.requests.every(request=>new URL(request.url).search==='?v=test1');
  await tick();
  f.player.render(3/35);await tick();
  assert.deepEqual(f.requests.map(path),['/part-0.h264'],'The network starts during the codec check');
  await f.feedPart(f.requests[0],0,60,{done:true});
  assert.ok(versioned());
  assert.equal(f.errors.length,0,'A part received before the decoder is ready is kept');
  assert.deepEqual([f.decoders.length,f.frames.length,f.draws.length,f.readyCount],[0,0,0,0],'Nothing is decoded or drawn yet');
  release();await f.flush();await f.player.ready;
  assert.equal(f.draws.at(-1)?.index,3);assert.equal(f.readyCount,1);
  f.player.render(5/35);await f.flush();assert.equal(f.draws.at(-1)?.index,5);
  await f.feedPart(f.requests.find(request=>path(request)==='/part-1.h264'),60,120,{done:true});
  f.player.render(8/35);await f.flush();assert.equal(f.draws.at(-1)?.index,8,'Playback goes on with the next part');
  assert.equal(f.requests.filter(request=>path(request)==='/part-0.h264').length,1);
  assert.ok(versioned());assert.equal(f.errors.length,0);
  f.player.dispose();
});

test('a dropped fragment is requested again after a short wait and the video continues',async()=>{
  // M2 (19/11) : une coupure reseau passagere ne fait plus abandonner la video pour la visite.
  let time=0;
  const f=fixture({manifest:partMetadata(),directScroll:true,now:()=>time});
  await tick();
  const first=f.requests[0];
  await f.feedPart(first,0,10);await f.player.ready;
  assert.equal(f.draws.at(-1)?.index,0);
  first.waiter.reject(new TypeError('Load failed'));await f.flush();
  assert.equal(f.errors.length,0,'A transient drop is not a playback failure');
  assert.equal(f.timers.size,1);assert.equal([...f.timers.values()][0].delay,250);
  time+=260;await f.runTimers();
  const again=f.requests.filter(request=>new URL(request.url).pathname==='/part-0.h264');
  assert.equal(again.length,2,'The interrupted part is requested again');
  await f.feedPart(again[1],0,60,{done:true});
  f.player.render(5/35);await f.flush();
  assert.equal(f.draws.at(-1)?.index,5);assert.equal(f.errors.length,0);
  f.player.dispose();assert.equal(f.timers.size,0);
});

test('a fragment that keeps failing reaches the image fallback after two new attempts',async()=>{
  let time=0;
  const f=fixture({manifest:partMetadata(),directScroll:true,now:()=>time});
  await tick();
  for(let attempt=0;attempt<3;attempt++){
    const request=f.requests.filter(r=>new URL(r.url).pathname==='/part-0.h264').at(-1);
    assert.ok(request&&!request.aborted);
    await f.feedPart(request,0,5);
    request.waiter.reject(new TypeError('Load failed'));await f.flush();
    if(attempt<2){assert.equal(f.errors.length,0);time+=1100;await f.runTimers();}
  }
  assert.equal(f.errors.length,1);
  await assert.rejects(f.player.ready,/Load failed/);
  f.player.dispose();assert.equal(f.timers.size,0);
});

test('M11: one retry timer, armed on the nearest deadline and re-armed after each retry',async()=>{
  let time=0;
  const f=fixture({manifest:partMetadata(),directScroll:true,now:()=>time});
  await tick();
  await f.feedPart(f.requests[0],0,60,{done:true});await f.player.ready;
  const req=index=>f.requests.filter(r=>new URL(r.url).pathname===`/part-${index}.h264`);
  assert.equal(req(1).length,1);assert.equal(req(2).length,1);
  await f.feedPart(req(1)[0],60,65);req(1)[0].waiter.reject(new TypeError('Load failed'));await f.flush();
  assert.equal(f.timers.size,1);assert.equal([...f.timers.values()][0].delay,250);
  time=100;
  await f.feedPart(req(2)[0],120,125);req(2)[0].waiter.reject(new TypeError('Load failed'));await f.flush();
  assert.equal(f.timers.size,1,'One timer for every pending retry');
  assert.equal([...f.timers.values()][0].delay,150,'Armed on the nearest deadline');
  time=260;await f.runTimers();
  assert.equal(req(1).length,2,'The first part is requested again');
  assert.equal(f.timers.size,1);assert.equal([...f.timers.values()][0].delay,90,'Re-armed for the remaining retry');
  assert.equal(f.errors.length,0);
  f.player.dispose();assert.equal(f.timers.size,0);
});

test('M11: the retry budget of a part is renewed after ten quiet seconds',async()=>{
  let time=0;
  const f=fixture({manifest:partMetadata(),directScroll:true,now:()=>time});
  await tick();
  const part0=()=>f.requests.filter(r=>new URL(r.url).pathname==='/part-0.h264').at(-1);
  for(let k=0;k<2;k++){
    await f.feedPart(part0(),0,5);part0().waiter.reject(new TypeError('Load failed'));await f.flush();
    time+=1100;await f.runTimers();
  }
  assert.equal(f.errors.length,0);
  time+=60000;
  await f.feedPart(part0(),0,5);part0().waiter.reject(new TypeError('Load failed'));await f.flush();
  assert.equal(f.errors.length,0,'A failure long after the previous ones starts a new budget');
  assert.equal([...f.timers.values()][0].delay,250);
  f.player.dispose();assert.equal(f.timers.size,0);
});

test('M12: offline, a failed part waits for the network without spending its retries',async()=>{
  let time=0,offlineNow=true,online=null,unsubscribed=0;
  const f=fixture({manifest:partMetadata(),directScroll:true,now:()=>time,isOffline:()=>offlineNow,
    onOnline:fn=>{online=fn;return()=>{unsubscribed++;};}});
  await tick();
  const part0=()=>f.requests.filter(r=>new URL(r.url).pathname==='/part-0.h264');
  await f.feedPart(part0()[0],0,5);part0()[0].waiter.reject(new TypeError('Load failed'));await f.flush();
  time+=5000;await f.runTimers();f.player.render(2/35);await f.flush();
  assert.equal(f.errors.length,0,'Being offline is not a playback failure');
  assert.equal(part0().length,1,'No request while offline');
  assert.equal(f.timers.size,0,'No retry timer while offline');
  assert.ok(online,'Waits for the online event');
  offlineNow=false;online();await f.flush();
  assert.equal(part0().length,2,'The part is requested again when the network returns');
  await f.feedPart(part0()[1],0,60,{done:true});await f.player.ready;
  assert.equal(f.errors.length,0);assert.equal(unsubscribed,1);
  f.player.dispose();assert.equal(f.timers.size,0);
});

test('M12: disposing while offline stops waiting for the network',async()=>{
  let unsubscribed=0;
  const f=fixture({manifest:partMetadata(),directScroll:true,isOffline:()=>true,onOnline:()=>()=>{unsubscribed++;}});
  await tick();
  await f.feedPart(f.requests[0],0,5);f.requests[0].waiter.reject(new TypeError('Load failed'));await f.flush();
  f.player.dispose();
  assert.equal(unsubscribed,1);assert.equal(f.timers.size,0);assert.equal(f.errors.length,0);
});

test('M10: while the finger moves, a finished transfer never cancels the forecast or a partly received part',async()=>{
  // Scenario de l'audit (constat C1), assertion resserree : aucune annulation ni nouvelle demande d'un meme fragment.
  let time=100;
  const manifest=metadata(60);
  delete manifest.video.url;
  manifest.video.parts=Array.from({length:10},(_,i)=>({start:i*60,end:(i+1)*60,url:`part-${i}.h264`}));
  manifest.lookahead=70;
  const f=fixture({manifest,directScroll:true,now:()=>time});
  await tick();
  await f.feedPart(f.requests[0],0,60,{done:true});await f.player.ready;
  time=200;f.player.render(6/59);await tick();
  for(const pose of [9,12,15,18,20]){time+=16;f.player.render(pose/59);await tick();}
  const path=r=>new URL(r.url).pathname;
  const one=f.requests.find(r=>path(r)==='/part-1.h264'&&!r.aborted);
  assert.ok(one,'part-1 is in flight');
  const abortedBefore=new Set(f.requests.filter(r=>r.aborted));
  await f.feedPart(one,60,120,{done:true});
  const newlyAborted=f.requests.filter(r=>r.aborted&&!abortedBefore.has(r)).map(path);
  assert.deepEqual(newlyAborted,[],'No transfer is cancelled for the current pose while the finger moves');
  const counts={};for(const r of f.requests)counts[path(r)]=(counts[path(r)]||0)+1;
  assert.ok(Object.values(counts).every(n=>n===1),'No part is requested twice: '+JSON.stringify(counts));
  f.player.dispose();
});

test('part manifests cover the stream and start each file on an independent keyframe',async()=>{
  for(const mutate of [
    video=>{video.parts[0].end=50;video.parts[1].start=50;},
    video=>{video.parts.at(-1).end--;},
  ]){
    const manifest=partMetadata();
    mutate(manifest.video);
    const f=fixture({manifest});
    await assert.rejects(f.player.ready,/Fragment/);
    assert.equal(f.requests.length,0);
    f.player.dispose();
  }
});

test('a decoder that needs flushing still reuses neighboring frames during fine reversals',async()=>{
  const manifest=metadata();manifest.incrementalDecode=true;manifest.reversibleCache=true;
  let time=0;
  const f=fixture({manifest,directScroll:true,compact:true,now:()=>time});
  await f.feed(0,f.all.length);
  await f.runTimers();await f.player.ready;
  // M1 : the cold first batch is tolerated ; two later late batches select flushed GOP seeks.
  for(const index of [1,2]){f.player.render(index/17);await f.flush();await f.runTimers();}
  assert.equal(f.canvas.dataset.decoderMode,'flush-fallback');
  const seek=async index=>{time+=20;f.player.render(index/17);await f.flush();assert.equal(f.draws.at(-1)?.index,index);};
  for(const index of [5,4,5])await seek(index);
  const decoder=f.decoders[0],before=decoder.inputs.length;
  await seek(4);
  assert.equal(decoder.inputs.length,before,'A ready neighboring pose does not restart its GOP');
  assert.ok(f.frames.filter(frame=>!frame.closed).length<=3);
  f.visible(false);
  assert.equal(f.frames.filter(frame=>!frame.closed).length,1);
  f.player.dispose();
  assert.ok(f.frames.every(frame=>frame.closed));
  assert.equal(f.timers.size,0);
});

test('reversing can reuse an exact pose already in the preceding decode batch',async()=>{
  const f=fixture({directScroll:true,deferDecode:true});
  await f.feed(0,f.all.length);await f.complete();await f.player.ready;
  f.player.render(5/17);await tick();
  const decoder=f.decoders[0],before=decoder.inputs.length;
  f.player.render(4/17);
  await f.complete();
  assert.equal(f.draws.at(-1)?.index,4);
  assert.equal(decoder.inputs.length,before);
  f.player.dispose();
  assert.ok(f.frames.every(frame=>frame.closed));
});

test('reversing can retain the exact pose already queued to paint',async()=>{
  const f=fixture({directScroll:true});
  await f.feed(0,10);await f.player.ready;
  f.player.render(5/17);await tick();
  const request=f.requests.find(r=>r.reader&&!r.aborted);
  request.waiter.resolve({value:f.all.slice(10,50),done:false});request.waiter=null;
  await tick();
  assert.equal(f.draws.at(-1)?.index,0);
  assert.equal(f.raf.size,1);
  const decoder=f.decoders[0],before=decoder.inputs.length;
  f.player.render(4/17);await f.flush();
  assert.equal(f.draws.at(-1)?.index,4);
  assert.equal(decoder.inputs.length,before);
  f.player.dispose();
  assert.ok(f.frames.every(frame=>frame.closed));
});

test('the matching embedded video index starts loading without a separate manifest request',async()=>{
  const manifest=metadata();
  const f=fixture({manifest,embedded:{
    textContent:JSON.stringify(manifest),dataset:{nativeVideoManifest:'/manifest.json'},
  }});
  await f.feed(0,10);await f.player.ready;
  assert.equal(f.manifestRequests,0);
  assert.equal(f.draws.at(-1).index,0);
  f.player.dispose();
});

test('an unavailable embedded index uses the ordinary manifest request',async()=>{
  for(const [textContent,nativeVideoManifest] of [['{','/manifest.json'],['{}','/other.json']]){
    const f=fixture({embedded:{textContent,dataset:{nativeVideoManifest}}});
    await f.feed(0,10);await f.player.ready;
    assert.equal(f.manifestRequests,1);
    f.player.dispose();
  }
});

test('small fragments can finish their initial round trip while the first swipe crosses segment boundaries',async()=>{
  let time=100;
  const manifest=partMetadata();
  manifest.lookahead=70;
  const f=fixture({manifest,directScroll:true,now:()=>time});
  await tick();
  const opening=f.requests[0];
  assert.equal(new URL(opening.url).pathname,'/part-0.h264');
  f.player.render(8/35);await tick();
  time+=16;f.player.render(14/35);await tick();
  assert.equal(opening.aborted,false);
  assert.equal(f.requests.filter(request=>!request.aborted).length,2);
  await f.feedPart(opening,0,60,{done:true});
  await f.player.ready;
  assert.equal(f.draws.at(-1)?.index,5);
  assert.ok(f.requests.some(request=>new URL(request.url).pathname==='/part-5.h264'));
  f.player.dispose();
});
