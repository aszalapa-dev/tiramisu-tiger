import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {createNativeVideoSequence} from '../hero-dec01/native-video-sequence.js';

// F1 (30/11) : flux leger. Fixture repris de native-video-sequence.test.mjs, avec en plus : les octets legers ranges apres ceux
// de la HD, une horloge manuelle (chaque minuteur part a son echeance), un decodeur aux etats WebCodecs (image cle exigee apres
// configure ou flush, refus une fois ferme) et la couche de chaque image. decoders[0] = HD, decoders[1] = leger.
// Deux regles sont verifiees a chaque dessin, dans tous les tests : l'image est entre la precedente et la pose demandee (jamais de
// retour en arriere), et une image legere ne remplace pas la HD de la meme pose.
// Les cas des sept defauts trouves le 30/11 par ce fichier (reconfiguration a chaque pose, abandon incomplet, etc.) sont desormais corriges.
const tick=async()=>{for(let i=0;i<2;i++)await new Promise(resolve=>setImmediate(resolve));};
const COUNT=120,LAST=COUNT-1;

// 20 fragments HD de 6 poses (10 octets par pose) ; 10 fragments legers de 12 poses (4 octets par pose) ; sections a 0 et 60.
function liteManifest({hdSize=10}={}){
  const packets=(size,gop)=>Array.from({length:COUNT},(_,i)=>({offset:i*size,size,key:i%gop===0,timestamp:i*33333}));
  const parts=(size,poses,name)=>Array.from({length:COUNT/poses},(_,i)=>({start:i*poses*size,end:(i+1)*poses*size,url:`${name}-${i}.h264`}));
  return {
    width:640,height:760,revision:'test1',lookahead:70,incrementalDecode:true,
    frames:Array.from({length:COUNT},(_,i)=>i+'.webp'),
    framing:{productLock:{top:.8,bottom:.8,left:.5,right:.5,frames:Array.from({length:COUNT},()=>[320,380,300])}},
    video:{
      bytes:COUNT*hdSize,codec:'avc1.42c020',codedWidth:1280,codedHeight:760,packets:packets(hdSize,6),parts:parts(hdSize,6,'part'),
      sections:[
        {start:0,width:320,height:440,codedWidth:640,codedHeight:440,alphaWidth:320,codec:'avc1.42c01f',anchor:[160,220,260]},
        {start:60,width:640,height:760,codedWidth:960,codedHeight:760,alphaWidth:320,codec:'avc1.42c020',anchor:[320,380,300]},
      ],
    },
    proxy:{
      bytes:COUNT*4,revision:'lite1',packets:packets(4,12),parts:parts(4,12,'lite'),
      sections:[
        {start:0,width:160,height:220,codedWidth:320,codedHeight:220,alphaWidth:160,codec:'avc1.42c01f',anchor:[80,110,130]},
        {start:60,width:320,height:380,codedWidth:480,codedHeight:380,alphaWidth:160,codec:'avc1.42c01f',anchor:[160,190,150]},
      ],
    },
  };
}
const without=(manifest,key)=>{delete manifest[key];return manifest;};

function fixture({manifest=liteManifest(),supportGate,supported=()=>true,status=()=>200,emit,defer,broken={},isOffline,onOnline,onPreload,lockProductSize=true,hidden=false,clock=1000,tracing=true}={}){
  const {video,proxy}=manifest;
  const requests=[],draws=[],frames=[],decoders=[],errors=[],presents=[],traces=[],probes=[],doubleCloses=[],raf=new Map(),timers=new Map();
  const emitting={hd:true,lite:true,...emit},deferred={hd:false,lite:false,...defer};
  let timerID=0,nextRAF=0,time=clock,target=0,readyCount=0,size={width:390,height:500};
  let resizeHook,visibilityHook,hiddenHook,contextLost;
  // Garde-fou : une boucle sans fin du lecteur (decodage ou requetes) fait echouer le test au lieu de le bloquer.
  let runaway='';
  const all=new Uint8Array(video.bytes+COUNT*4);
  video.packets.forEach((packet,i)=>all.fill(i,packet.offset,packet.offset+packet.size));
  for(let i=0;i<COUNT;i++)all.fill(i,video.bytes+i*4,video.bytes+(i+1)*4);
  const sectionOf=(layer,index)=>((layer==='lite'?proxy.sections:video.sections)??[{...video,start:0}]).filter(section=>section.start<=index).at(-1);
  const canvas={width:0,height:0,dataset:{},addEventListener(){},removeEventListener(){}};
  const environment={
    baseURL:'https://site.test/',pixelRatio:3,compact:true,now:()=>time,isOffline,onOnline,
    setTimer(fn,delay){const id=++timerID;timers.set(id,{fn,delay,due:time+delay});return id;},clearTimer:id=>timers.delete(id),
    measure:()=>size,isHidden:()=>hidden,onPresent:index=>presents.push(index),
    observeResize:hook=>{resizeHook=hook;return()=>resizeHook=null;},
    observeVisibility:hook=>{visibilityHook=hook;return()=>visibilityHook=null;},
    onDocumentVisibility:hook=>{hiddenHook=hook;return()=>hiddenHook=null;},
    schedule:callback=>{raf.set(++nextRAF,callback);return nextRAF;},cancel:id=>raf.delete(id),
    isConfigSupported:async config=>{
      probes.push(config);await (typeof supportGate==='function'?supportGate(config):supportGate);return {supported:supported(config)};
    },
    createChunk:init=>init,
    createRenderer(_canvas,hooks){
      contextLost=hooks.onContextLost;
      return {resize(){},dispose(){this.disposed=true;},draw(frame,pose){
        const previous=draws.at(-1);
        assert.equal(frame.closed,false,'A closed frame is never drawn');
        assert.equal(pose.codedWidth,sectionOf(frame.layer,frame.index).codedWidth,'A frame is drawn with the section of its own layer');
        if(previous){
          assert.ok(Math.min(previous.index,target)<=frame.index&&frame.index<=Math.max(previous.index,target),
            `Pose ${frame.index} is not between ${previous.index} and ${target}`);
          assert.ok(previous.index!==frame.index||previous.layer!=='hd'||frame.layer==='hd','A light image never replaces HD of the same pose');
        }
        draws.push({index:frame.index,layer:frame.layer,pose,time});
      }};
    },
    createDecoder({output,error}){
      const layer=decoders.length?'lite':'hd';
      const emitFrame=chunk=>{
        const frame={index:chunk.data[0],layer,timestamp:chunk.timestamp,closed:false,close(){if(this.closed)doubleCloses.push(this);this.closed=true;}};
        frames.push(frame);output(frame);
      };
      const decoder={
        layer,state:'unconfigured',keyNeeded:true,configs:[],inputs:[],jobs:[],batches:[],flushCount:0,emitFrame,
        configure(config){
          if(this.state==='closed')throw new DOMException('Closed','InvalidStateError');
          if(broken.configure===layer)throw new DOMException('Configure refused','NotSupportedError');
          this.configs.push(config);this.state='configured';this.keyNeeded=true;
        },
        decode(chunk){
          if(this.state!=='configured')throw new DOMException('Not configured','InvalidStateError');
          if(broken.decode===layer)throw new DOMException('Decode refused','DataError');
          if(this.keyNeeded&&chunk.type!=='key')throw new DOMException('Key frame required','DataError');
          this.keyNeeded=false;this.inputs.push(chunk);this.jobs.push(chunk);
          if(this.inputs.length>20000){runaway='decode';return;}
          if(emitting[layer])queueMicrotask(()=>{
            const index=this.jobs.indexOf(chunk);
            if(index>=0&&this.state==='configured'){this.jobs.splice(index,1);emitFrame(chunk);}
          });
        },
        flush(){
          if(this.state!=='configured')return Promise.reject(new DOMException('Not configured','InvalidStateError'));
          if(broken.flush===layer)return Promise.reject(new DOMException('Flush failed','EncodingError'));
          this.flushCount++;this.keyNeeded=true;
          const jobs=this.jobs.splice(0);
          return new Promise((resolve,reject)=>{
            const batch={jobs,finished:false,reject,finish(){this.finished=true;for(const chunk of jobs.splice(0))emitFrame(chunk);resolve();}};
            this.batches.push(batch);if(!deferred[layer])queueMicrotask(()=>batch.finish());
          });
        },
        stop(){this.state='closed';for(const batch of this.batches)batch.reject(new DOMException('Aborted','AbortError'));},
        close(){if(this.state==='closed')throw new DOMException('Closed','InvalidStateError');this.stop();},
        crash(reason='decode failed'){this.stop();error(new DOMException(reason,'EncodingError'));},
      };
      decoders.push(decoder);return decoder;
    },
    fetch:async(url,options={})=>{
      const address=new URL(String(url),'https://site.test/');
      if(address.pathname==='/manifest.json')return {ok:true,json:async()=>manifest};
      const [,name,index]=/^\/(?:assets\/.*\/)?([a-z-]*[a-z])(?:-(\d+))?\.h264$/.exec(address.pathname)??[];
      const request={url:address.href,path:address.pathname,search:address.search,kind:name==='lite'?'lite':'hd',
        index:Number(index),options,aborted:false,finished:false,sent:0};
      requests.push(request);
      if(requests.length>1000){runaway='requests';return new Promise(()=>{});}
      options.signal?.addEventListener('abort',()=>{
        request.aborted=true;request.waiter?.reject(new DOMException('Aborted','AbortError'));request.waiter=null;
      });
      const code=name?status(request):404;
      if(code!==200){request.finished=true;return {ok:false,status:code};}
      return {ok:true,status:200,body:{getReader(){return request.reader={queue:[],read(){
        if(this.queue.length)return Promise.resolve(this.queue.shift());
        return new Promise((resolve,reject)=>{request.waiter={resolve,reject};});
      },cancel:()=>Promise.resolve()};}}};
    },
  };
  const player=createNativeVideoSequence({canvas,manifestUrl:'/manifest.json',lockProductSize,directScroll:true,onPreload,
    onReady(){readyCount++;},onError:error=>errors.push(error),trace:tracing?(...args)=>traces.push(args):undefined},environment);
  player.ready.catch(()=>{});
  const f={
    player,manifest,canvas,requests,draws,frames,decoders,errors,presents,traces,probes,doubleCloses,raf,timers,
    get readyCount(){return readyCount;},get time(){return time;},get last(){return draws.at(-1);},get layer(){return canvas.dataset.layer;},
    get open(){return frames.filter(frame=>!frame.closed).length;},
    get off(){return traces.filter(([name])=>name==='lite:off').map(([,reason])=>reason);},
    // Section d'un dessin ; centre et diametre de la canette a l'ecran.
    section:draw=>sectionOf(draw.layer,draw.index),
    body({layer,index,pose:{productRect,width}}){
      const [x,y,diameter]=sectionOf(layer,index).anchor,scale=productRect.width/width;
      return [productRect.x+x*scale,productRect.y+y*scale,diameter*scale];
    },
    // Requetes d'une couche (et d'un fragment) ; puis celles encore en vol.
    of:(kind,index)=>requests.filter(r=>r.kind===kind&&(index===undefined||r.index===index)),
    flying:(kind,index)=>f.of(kind,index).filter(r=>!r.aborted&&!r.finished),
    async flush(){
      for(let round=0;round<6;round++){
        await tick();if(!raf.size)return;
        const callbacks=[...raf.values()];raf.clear();for(const callback of callbacks)callback();
      }
      await tick();
    },
    async advance(ms){
      const end=time+ms;
      while(true){
        const next=[...timers].filter(([,timer])=>timer.due<=end).sort((a,b)=>a[1].due-b[1].due||a[0]-b[0])[0];
        if(!next)break;
        timers.delete(next[0]);time=Math.max(time,next[1].due);next[1].fn();await f.flush();
      }
      time=end;await f.flush();
    },
    async seek(index,{paint=true}={}){target=index;player.render(index/LAST);await (paint?f.flush():tick());},
    async move(index,elapsed=25){await f.advance(elapsed);await f.seek(index);},
    // Une pose par pas, dans les deux sens. 25 ms par pose = 40 poses par seconde, couverture demandee : 12 poses.
    async sweep(from,to,{elapsed=25,step=1}={}){
      const delta=Math.sign(to-from)*step;
      for(let index=from+delta;delta>0?index<=to:index>=to;index+=delta)await f.move(index,elapsed);
    },
    async feed(request,bytes=Infinity,{paint=true}={}){
      await tick();
      assert.ok(request?.reader&&!request.aborted&&!request.finished,'The fragment is streaming');
      const part=(request.kind==='lite'?proxy:video).parts[request.index],shift=request.kind==='lite'?video.bytes:0;
      const from=part.start+shift+request.sent,to=Math.min(part.end+shift,from+bytes);request.sent+=to-from;
      const items=[{value:all.slice(from,to),done:false}];
      if(to===part.end+shift){items.push({done:true});request.finished=true;}
      if(request.waiter){const waiter=request.waiter;request.waiter=null;waiter.resolve(items.shift());}
      request.reader.queue.push(...items);
      await (paint?f.flush():tick());
    },
    async drop(request,error=new TypeError('Load failed')){
      await tick();assert.ok(request?.waiter,'The fragment is streaming');
      const waiter=request.waiter;request.waiter=null;request.finished=true;waiter.reject(error);await f.flush();
    },
    async load(kind,...indices){
      for(const index of indices){const [request]=f.flying(kind,index);assert.ok(request,`${kind} ${index} is in flight`);await f.feed(request);}
    },
    async loadAll(kind){while(f.flying(kind).length)await f.feed(f.flying(kind)[0]);},
    // Depart courant : premiere image HD affichee et flux leger complet, au meme instant (aucune mesure de debit).
    async start({hd=[]}={}){
      await f.flush();await f.load('hd',0);await f.loadAll('lite');await f.load('hd',...hd);
      assert.deepEqual([f.last?.index,f.last?.layer],[0,'hd']);
    },
    setEmit(layer,value){emitting[layer]=value;},setDefer(layer,value){deferred[layer]=value;},
    // Fin d'un vidage retenu (defer) ; ou une seule image du lot retenu (defer ou emit:false), suivie ou non d'un affichage.
    async finish(layer){
      const batch=decoders.find(decoder=>decoder.layer===layer).batches.find(item=>!item.finished);
      assert.ok(batch,'A flushed batch is waiting');batch.finish();await f.flush();
    },
    async step(layer,{paint=true}={}){
      const decoder=decoders.find(item=>item.layer===layer),jobs=decoder.batches.find(item=>item.jobs.length)?.jobs??decoder.jobs;
      const chunk=jobs.shift();assert.ok(chunk,'An output is waiting');decoder.emitFrame(chunk);await (paint?f.flush():tick());
      return chunk.data[0];
    },
    resize(value){size=value;resizeHook?.();},visible(value){visibilityHook?.(value);},hide(value){hidden=value;hiddenHook?.();},
    lose(){contextLost?.(new Error('lost'));},
    // Fin commune : pas d'erreur, puis plus rien d'ouvert apres dispose.
    async end(expectedErrors=0){
      assert.equal(runaway,'','The player does not loop');
      assert.equal(errors.length,expectedErrors,String(errors[0]??'An error was expected'));
      player.dispose();await tick();
      assert.equal(timers.size,0,'No timer survives dispose');assert.equal(raf.size,0);
      assert.ok(decoders.every(decoder=>decoder.state==='closed'),'Every decoder is closed');
      assert.equal(f.open,0,'Every frame is closed');assert.equal(doubleCloses.length,0,'No frame is closed twice');
      assert.ok(requests.every(request=>request.aborted||request.finished),'No request survives dispose');
    },
  };
  return f;
}
const names=list=>list.map(request=>request.path.split('/').at(-1).replace('.h264',''));
const gate=()=>{let open;const wait=new Promise(resolve=>{open=resolve;});return {wait,open};};

// ---- 1. Manifeste du flux leger (readProxy) ----

test('F1.1: a consistent light stream is read beside the HD and every light pose shows its own bytes',async()=>{
  const f=fixture();await f.start();
  assert.deepEqual(f.off,[]);assert.equal(f.decoders.length,2);
  assert.equal(f.decoders[1].configs.length,0,'The light decoder waits for its first image');
  await f.sweep(0,LAST);
  assert.deepEqual(f.presents,Array.from({length:COUNT},(_,i)=>i),'Each pose is drawn once, from its own packets');
  assert.deepEqual(f.draws.map(draw=>draw.layer),Array.from({length:COUNT},(_,i)=>i<3?'hd':'lite'));
  assert.deepEqual([f.decoders[1].configs[0].codedWidth,f.decoders[1].configs.at(-1).codedWidth],[320,480],'One format per light section');
  await f.end();
});

test('F1.1: one section and parts of several groups, as published, are accepted too',async()=>{
  const manifest=liteManifest(),{proxy}=manifest;
  proxy.sections.pop();proxy.parts=Array.from({length:5},(_,i)=>({start:i*96,end:(i+1)*96,url:`lite-${i}.h264`}));
  const f=fixture({manifest});await f.start();
  assert.deepEqual(f.off,[]);assert.equal(f.of('lite').length,5);
  await f.sweep(0,LAST);
  assert.deepEqual(f.presents,Array.from({length:COUNT},(_,i)=>i));assert.deepEqual([f.last.layer,f.last.pose.codedWidth],['lite',320]);
  await f.end();
});

// Un seul defaut a la fois, le reste du manifeste restant coherent quand c'est possible.
const inconsistent={
  'no byte count':p=>{delete p.bytes;},
  'zero bytes':p=>{p.bytes=0;},
  'fractional bytes':p=>{p.bytes=480.5;},
  'one byte short':p=>{p.bytes--;p.parts.at(-1).end--;},
  'one byte too many':p=>{p.bytes++;p.parts.at(-1).end++;},
  'more than 16 MiB':p=>{p.bytes=16*1024*1024+1;p.packets.at(-1).size+=p.bytes-480;p.parts.at(-1).end=p.bytes;},
  'no packets':p=>{delete p.packets;},
  'a missing packet':p=>{p.packets.pop();},
  'one pose less than the video':p=>{p.packets.pop();p.bytes-=4;p.parts.at(-1).end-=4;},
  'one pose more than the video':p=>{p.packets.push({offset:p.bytes,size:4,key:true});p.bytes+=4;p.parts.at(-1).end+=4;},
  'a hole between packets':p=>{p.packets[5].offset++;p.packets[5].size--;},
  'overlapping packets':p=>{p.packets[5].offset--;},
  'an empty packet':p=>{p.packets[5].size=0;Object.assign(p.packets[6],{offset:20,size:8});},
  'a negative size':p=>{p.packets[5].size=-4;Object.assign(p.packets[6],{offset:16,size:12});},
  'a first packet that is not a key':p=>{p.packets[0].key=false;},
  'a key flag that is not a boolean':p=>{p.packets[24].key=1;},
  'a group of 13 images':p=>{p.packets[12].key=false;p.packets[13].key=true;p.parts[0].end=p.parts[1].start=52;},
  'a group of 24 images':p=>{p.packets[12].key=false;p.parts.splice(0,2,{start:0,end:96,url:'lite-0.h264'});},
  'no parts':p=>{delete p.parts;},
  'an empty part list':p=>{p.parts=[];},
  'a missing part':p=>{p.parts.splice(3,1);},
  'a hole between parts':p=>{p.parts[1].start+=4;},
  'a null part':p=>{p.parts[2]=null;},
  'a part that does not start on a key':p=>{p.parts[0].end=p.parts[1].start=20;},
  'an empty part':p=>{p.parts.splice(1,0,{start:48,end:48,url:'lite-x.h264'});},
  'an inverted part':p=>{p.parts[1].end=0;},
  'parts that stop before the end':p=>{p.parts.at(-1).end-=4;},
  'parts that go past the end':p=>{p.parts.at(-1).end+=4;},
  'a part without an URL':p=>{p.parts[2].url='';},
  'no sections':p=>{delete p.sections;},
  'an empty section list':p=>{p.sections=[];},
  'sections that do not start at 0':p=>{p.sections[0].start=12;},
  'sections out of order':p=>{p.sections[1].start=0;},
  'a section past the last pose':p=>{p.sections[1].start=COUNT;},
  'a section that does not start on a key':p=>{p.sections[1].start=61;},
  'a coded width different from width + alpha':p=>{p.sections[1].codedWidth++;},
  'a narrower alpha plane than declared':p=>{p.sections[0].alphaWidth-=2;},
  'a coded height different from the height':p=>{p.sections[0].codedHeight-=2;},
  'a section without width':p=>{p.sections[0].width=0;p.sections[0].codedWidth=p.sections[0].alphaWidth;},
  'another codec':p=>{p.sections[0].codec='vp09.00.10.08';},
  'no codec':p=>{delete p.sections[0].codec;},
  'no anchor':p=>{delete p.sections[0].anchor;},
  'an anchor of two numbers':p=>{p.sections[0].anchor=[80,110];},
  'an anchor that is not numeric':p=>{p.sections[1].anchor=['160',190,150];},
  'an anchor with NaN':p=>{p.sections[1].anchor=[160,NaN,150];},
  'an anchor without diameter':p=>{p.sections[1].anchor=[160,190,0];},
};
async function playHd(manifest,options={}){
  const f=fixture({manifest,...options});await f.flush();assert.deepEqual(f.errors.map(String),[]);
  await f.load('hd',0);await f.sweep(0,5);await f.loadAll('hd');
  await f.seek(40);await f.loadAll('hd');await f.sweep(40,36);await f.advance(500);await f.loadAll('hd');
  const seen={requests:f.requests.map(r=>r.path+r.search),draws:f.draws.map(draw=>draw.layer+draw.index),
    decoders:f.decoders.map(decoder=>decoder.inputs.length),layer:f.layer,probes:f.probes.length};
  const {off}=f;await f.end();return {seen,off};
}
test('F1.1: an inconsistent light stream is ignored without error and HD plays exactly as before',async()=>{
  const {seen:before,off:silent}=await playHd(without(liteManifest(),'proxy'));
  assert.equal(before.draws.at(-1),'hd36');assert.equal(before.decoders.length,1);assert.equal(before.layer,undefined);assert.deepEqual(silent,[]);
  for(const [name,spoil] of Object.entries(inconsistent)){
    const manifest=liteManifest();spoil(manifest.proxy);
    const {seen,off}=await playHd(manifest);
    assert.deepEqual(seen,before,name);assert.deepEqual(off,['manifeste'],name);
  }
  for(const proxy of ['yes',true,[],{}]){
    const {seen,off}=await playHd({...liteManifest(),proxy});
    assert.deepEqual(seen,before,JSON.stringify(proxy));assert.deepEqual(off,['manifeste'],JSON.stringify(proxy));
  }
});

test('F1.1: without a locked product size the light stream is ignored',async()=>{
  const manifest=liteManifest();delete manifest.video.sections;
  const {seen:before}=await playHd(without(structuredClone(manifest),'proxy'),{lockProductSize:false});
  const {seen,off}=await playHd(manifest,{lockProductSize:false});
  assert.deepEqual(seen,before);assert.deepEqual(off,['manifeste']);
});

test('F1.1: null light entries are ignored like any other defect',{
},async()=>{
  const {seen:before}=await playHd(without(liteManifest(),'proxy'));
  for(const spoil of [p=>{p.packets[5]=null;},p=>{p.sections[1]=null;}]){
    const manifest=liteManifest();spoil(manifest.proxy);
    const {seen,off}=await playHd(manifest);
    assert.deepEqual(seen,before);assert.deepEqual(off,['manifeste']);
  }
});

test('F1.1: a light stream without a product position for every pose is ignored',{
},async()=>{
  for(const spoil of [m=>{delete m.framing;},m=>{m.framing.productLock.frames.length=2;}]){
    const manifest=liteManifest();delete manifest.video.sections;spoil(manifest);
    const f=fixture({manifest});await f.flush();await f.load('hd',0);await f.loadAll('lite');
    await f.sweep(0,8);assert.deepEqual(f.errors.map(String),[]);assert.deepEqual(f.off,['manifeste']);
    await f.end();
  }
});

// ---- 2. Ordre et nombre des requetes ----

test('F1.2: the light stream leaves first, two requests at a time, with its own version ; HD keeps one fragment meanwhile',async()=>{
  const f=fixture();await f.flush();
  assert.deepEqual(names(f.requests),['lite-0','lite-1','part-0']);
  const order=[];
  while(f.flying('lite').length){
    assert.ok(f.flying('lite').length<=2&&f.flying('hd').length<=1);
    const [next]=f.flying('lite');order.push(next.index);await f.feed(next);
  }
  assert.deepEqual(order,Array.from({length:10},(_,i)=>i),'From the current pose onwards, each light part once');
  assert.equal(f.of('lite').length,10);
  assert.ok(f.of('lite').every(request=>request.search==='?v=lite1'&&request.options.cache==='force-cache'));
  assert.ok(f.of('hd').every(request=>request.search==='?v=test1'&&request.options.cache==='force-cache'));
  assert.deepEqual(names(f.of('hd')),['part-0'],'One HD fragment, the one of the current pose');
  assert.equal(f.draws.length,0,'Nothing moved : the poster waits for the HD image');
  await f.load('hd',0);assert.deepEqual([f.last.index,f.last.layer],[0,'hd']);
  assert.deepEqual(names(f.flying('hd')),['part-1','part-2'],'Once the light stream is complete, HD anticipates again');
  await f.end();
});

test('F1.2: light parts are requested by distance to the pose, the part of the pose first',async()=>{
  const f=fixture();f.player.render(50/LAST);await f.flush();
  assert.deepEqual(names(f.requests),['lite-4','lite-5','part-8']);
  const order=[];
  while(f.flying('lite').length){const [next]=f.flying('lite');order.push(next.index);await f.feed(next);}
  assert.deepEqual(order,[4,5,3,6,2,7,1,8,0,9]);
  await f.end();
});

test('F1.2: a new pose changes the next light request without cancelling those in flight ; a reversal prefers the parts behind',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);
  await f.seek(50);
  assert.deepEqual(names(f.flying('lite')),['lite-0','lite-1'],'Two requests in flight are finished');
  await f.load('lite',0);assert.deepEqual(names(f.flying('lite')),['lite-1','lite-4']);
  await f.load('lite',1);assert.deepEqual(names(f.flying('lite')),['lite-4','lite-5']);
  await f.load('lite',4);assert.deepEqual(names(f.flying('lite')),['lite-5','lite-3']);
  // En arriere (pose 49, fragment 4) : a distance egale, le fragment 2 passe avant le 6.
  await f.seek(49);assert.deepEqual([f.last.index,f.last.layer],[49,'lite']);
  await f.load('lite',5);assert.deepEqual(names(f.flying('lite')),['lite-3','lite-2']);
  await f.load('lite',3);assert.deepEqual(names(f.flying('lite')),['lite-2','lite-6']);
  await f.end();
});

test('F1.2: a light stream without revision keeps normal cache validation',async()=>{
  const manifest=liteManifest();delete manifest.proxy.revision;
  const f=fixture({manifest});await f.flush();
  assert.deepEqual(names(f.of('lite')),['lite-0','lite-1']);
  assert.ok(f.of('lite').every(request=>request.search===''&&request.options.cache===undefined));
  assert.ok(f.of('hd').every(request=>request.search==='?v=test1'));
  await f.end();
});

test('F1.2: during a motion, HD asks for nothing new while the light stream is loading',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);
  assert.deepEqual([f.last.index,f.last.layer],[0,'hd']);
  await f.load('lite',0);await f.sweep(0,20);await f.load('lite',1);await f.sweep(20,30);await f.load('lite',2,3);
  assert.deepEqual(names(f.of('hd')),['part-0'],'No HD request during the motion');
  await f.advance(140);
  assert.deepEqual(names(f.flying('hd')),['part-5'],'At rest, the fragment of the pose and only that one');
  await f.load('lite',4);
  assert.deepEqual(names(f.flying('hd')),['part-5'],'Still one at a time while the light stream is loading');
  await f.sweep(30,40);
  assert.deepEqual(names(f.flying('hd')),['part-5'],'The fragment in flight is kept when the motion resumes');
  await f.load('hd',5);await f.sweep(40,50);
  assert.deepEqual(names(f.of('hd')),['part-0','part-5'],'And is not replaced before the next rest');
  await f.end();
});

test('a stalled light stream allows one HD transfer at a time until the first light byte arrives',async()=>{
  const f=fixture({clock:0,tracing:false});await f.flush();await f.load('hd',0);
  await f.advance(1950);await f.move(3,10);await f.move(6,16);
  assert.deepEqual(names(f.of('hd')),['part-0'],'The light stream gets the first two seconds');
  await f.move(9,24);
  assert.deepEqual(names(f.flying('hd')),['part-1']);
  await f.move(18,16);await f.move(27,16);
  assert.deepEqual(names(f.of('hd')),['part-0','part-1'],'The swipe does not cancel or duplicate the transfer');
  await f.load('hd',1);
  assert.deepEqual(names(f.flying('hd')),['part-4'],'Only the latest target, no speculative requests');
  await f.load('hd',4);
  assert.deepEqual([f.last.index,f.last.layer],[27,'hd']);
  await f.move(36,16);await f.feed(f.flying('lite',1)[0],1);
  await f.move(45,16);await f.load('hd',6);await f.move(54,16);
  assert.deepEqual(names(f.of('hd')),['part-0','part-1','part-4','part-6'],'A byte from either light request restores normal priorities');
  assert.equal(f.flying('lite').length,2);
  await f.end();
});

test('F1.2: after a jump, the HD fragment already in flight is finished before the one of the new pose is requested',async()=>{
  const f=fixture();await f.flush();await f.seek(50);await f.advance(500);
  assert.deepEqual(names(f.of('hd')),['part-0']);assert.equal(f.of('hd')[0].aborted,false);
  await f.load('hd',0);assert.deepEqual(names(f.flying('hd')),['part-8']);
  await f.load('hd',8);assert.deepEqual([f.last.index,f.last.layer],[50,'hd']);
  assert.equal(f.flying('hd').length,0,'No anticipation while the light stream is loading');
  await f.end();
});

test('F1.2: before the first image, the HD fragment of the pose is requested even during a motion',async()=>{
  const check=gate(),f=fixture({supportGate:check.wait});await f.flush();
  await f.load('hd',0);await f.sweep(0,8);
  assert.deepEqual(names(f.flying('hd')),['part-1']);
  check.open();await f.flush();await f.load('hd',1);assert.equal(f.last.index,8);
  await f.end();
});

test('F1.2: an HD fragment received beyond a quarter is finished, a barely started one is given up',async()=>{
  for(const [bytes,kept] of [[59999,false],[60000,true]]){
    const f=fixture({manifest:liteManifest({hdSize:40000})});await f.start();
    const [part]=f.flying('hd',1);await f.feed(part,bytes);
    await f.seek(80);assert.equal(part.aborted,!kept,`${bytes} of 240000 bytes`);
    await f.end();
  }
});

// ---- 3. Image legere en mouvement ----

test('F1.3: during a motion without HD, the light image is drawn with its own geometry, at the place of the HD can',async()=>{
  const f=fixture();await f.start();
  for(const [pose,light,hd] of [[8,320,640],[70,480,960]]){
    await f.sweep(pose-4,pose);
    const soft=f.last;
    assert.deepEqual([soft.index,soft.layer,f.layer,f.canvas.dataset.frame,f.presents.at(-1)],[pose,'lite','lite',String(pose+1),pose]);
    assert.equal(soft.pose.codedWidth,light);assert.equal(soft.pose.width,f.section(soft).width);assert.equal(soft.pose.codedHeight,f.section(soft).codedHeight);
    await f.advance(140);await f.loadAll('hd');
    const sharp=f.last;
    assert.deepEqual([sharp.index,sharp.layer,f.layer,sharp.pose.codedWidth],[pose,'hd','hd',hd]);
    assert.ok(f.body(sharp).every((value,i)=>Math.abs(value-f.body(soft)[i])<1e-9),'Same centre and same diameter in both layers');
    await f.seek(pose+20);await f.advance(500);
  }
  await f.end();
});

test('F1.3: a light image is drawn as soon as its own packets have arrived',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);
  await f.seek(8);assert.deepEqual([f.last.index,f.last.layer],[5,'hd'],'The closest HD image, nothing light has arrived');
  await f.feed(f.flying('lite',0)[0],8*4);assert.deepEqual([f.last.index,f.last.layer],[7,'lite'],'Then the closest light one');
  await f.feed(f.flying('lite',0)[0],3);assert.equal(f.last.index,7,'An incomplete packet is not decoded');
  await f.feed(f.flying('lite',0)[0],1);assert.deepEqual([f.last.index,f.last.layer],[8,'lite']);
  await f.end();
});

test('F1.3: without the exact pose, the closest one on the way is drawn, then the exact one, in both directions',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);await f.load('lite',0,1,2);
  await f.seek(40);assert.deepEqual([f.last.index,f.last.layer],[35,'lite'],'Forwards : last pose of part 2');
  await f.load('lite',3);assert.deepEqual([f.last.index,f.last.layer],[40,'lite']);
  await f.seek(80);await f.load('lite',4);await f.load('lite',6);
  assert.deepEqual([f.last.index,f.last.layer],[80,'lite']);
  await f.seek(62);assert.deepEqual([f.last.index,f.last.layer],[72,'lite'],'Backwards : first pose of part 6');
  await f.load('lite',5);assert.deepEqual([f.last.index,f.last.layer],[62,'lite']);
  await f.end();
});

test('F1.3: late light outputs never bring an older image back',async()=>{
  const manifest=liteManifest();manifest.incrementalDecode=false;
  const f=fixture({manifest,defer:{lite:true}});await f.start();
  await f.seek(20);await f.move(26);
  await f.finish('lite');
  assert.deepEqual(f.draws.map(draw=>draw.index),[0,20],'A late but useful image still advances');
  await f.move(15);await f.finish('lite');
  assert.deepEqual(f.draws.map(draw=>draw.index),[0,20],'The batch of pose 26 is too old after the reversal');
  await f.finish('lite');
  assert.deepEqual(f.draws.map(draw=>draw.index),[0,20,15]);
  await f.move(13);await f.move(22);await f.finish('lite');
  assert.equal(f.last.index,15,'Nor does a backward image come after a new forward motion');
  await f.finish('lite');assert.deepEqual(f.draws.map(draw=>draw.layer+draw.index),['hd0','lite20','lite15','lite22']);
  await f.end();
});

test('F1.3: light images never enter the cache of small reversals',async()=>{
  const manifest=liteManifest();manifest.reversibleCache=true;
  const f=fixture({manifest});await f.start();await f.sweep(0,20);
  for(const pose of [19,20,19,20,19,18,19]){
    await f.move(pose,20);
    assert.deepEqual([f.last.index,f.last.layer],[pose,'lite']);
    assert.equal(f.open,1,'Only the displayed light image stays open');
  }
  await f.end();
});

test('F1.3: a light decoder that withholds its outputs is flushed after a short wait',async()=>{
  const f=fixture({emit:{lite:false}});await f.start();
  for(const [pose,wait] of [[8,162],[12,42]]){
    await f.seek(pose);
    assert.ok([...f.timers.values()].some(timer=>timer.delay===wait),'18 ms per image to decode, 42 ms at least');
    await f.advance(wait-1);assert.notEqual(f.last.index,pose);
    await f.advance(1);assert.equal(f.last.index,pose);
    await f.advance(500);
  }
  await f.end();
});

test('F1.3: the light decoder is configured once per section and continues a group from its last image',{
},async()=>{
  const f=fixture();await f.start();await f.sweep(0,20);
  const {configs,inputs}=f.decoders[1];
  assert.equal(configs.length,1);
  assert.deepEqual(inputs.map(chunk=>chunk.data[0]),Array.from({length:21},(_,i)=>i));
  assert.deepEqual(inputs.filter(chunk=>chunk.type==='key').map(chunk=>chunk.data[0]),[0,12]);
  await f.seek(62);assert.equal(configs.length,2,'Second section');
  await f.seek(63);assert.equal(configs.length,2);
  await f.end();
});

test('F1.3: the codec check asks once per light section',{
},async()=>{
  const f=fixture();await f.flush();
  assert.equal(f.probes.length,4,'Two HD sections and two light sections');
  assert.deepEqual(f.probes.map(config=>config.codedWidth),[640,960,320,480]);
  await f.end();
});

test('F1.3: a light decoder that withholds its outputs is flushed, and after two late batches goes to flushed seeks',{
},async()=>{
  const f=fixture({emit:{lite:false}});await f.start();
  for(const pose of [8,9,10,11]){await f.seek(pose);await f.advance(300);assert.deepEqual([f.last.index,f.last.layer],[pose,'lite']);}
  assert.deepEqual(f.traces.filter(([name])=>name==='decode:lite-mode'),[['decode:lite-mode','flush-fallback']]);
  const {length}=f.draws,{time}=f;
  await f.seek(13);
  assert.deepEqual([f.last.index,f.draws.length,f.time],[13,length+1,time],'No watchdog wait any more');
  await f.end();
});

// ---- 4. Doigt arrete : la HD remplace l'image legere ----

test('F1.4: 120 ms after the last pose, the next received bytes replace the light image, not before',async()=>{
  const f=fixture();await f.start();await f.sweep(0,8);
  const [part]=f.flying('hd',1),{length}=f.draws;
  await f.advance(119);await f.feed(part,30);
  assert.deepEqual([f.last.index,f.last.layer,f.draws.length],[8,'lite',length],'The HD of pose 8 is complete, but the motion is too recent');
  await f.advance(1);await f.feed(part,1);
  assert.deepEqual([f.last.index,f.last.layer,f.layer,f.draws.length],[8,'hd','hd',length+1],'One more draw, of the same pose');
  await f.end();
});

test('F1.4: HD received during the motion replaces the light image at the 120 ms pause, without any other event',async()=>{
  const f=fixture();await f.start();await f.sweep(0,8);
  await f.load('hd',1);
  assert.deepEqual([f.last.index,f.last.layer],[8,'lite'],'Four covered poses are not enough during the motion');
  assert.equal(f.timers.size,1,'A single settle timer, armed again by each pose');
  const before=f.draws.length;
  await f.advance(119);assert.equal(f.draws.length,before);
  await f.advance(1);
  assert.deepEqual([f.last.index,f.last.layer,f.layer,f.draws.length],[8,'hd','hd',before+1]);
  assert.equal(f.timers.size,0);
  await f.advance(5000);assert.equal(f.draws.length,before+1);
  await f.end();
});

test('F1.4: the settle timer follows the last pose, not the first one',async()=>{
  const f=fixture();await f.start();await f.sweep(0,8);await f.load('hd',1);
  for(const pose of [9,10,11]){await f.move(pose,100);assert.equal(f.timers.size,1);assert.deepEqual([f.last.index,f.last.layer],[pose,'lite']);}
  await f.advance(119);assert.equal(f.last.layer,'lite');
  await f.advance(1);assert.deepEqual([f.last.index,f.last.layer],[11,'hd']);
  await f.end();
});

test('a fractional input timestamp cannot strand a light frame at the settle deadline',async()=>{
  const f=fixture({clock:1000.1});await f.start();await f.seek(8);await f.load('hd',1);
  assert.deepEqual([f.last.index,f.last.layer],[8,'lite']);
  await f.advance(120);
  assert.deepEqual([f.last.index,f.last.layer],[8,'hd']);
  await f.end();
});

test('F1.4: a small movement inside one pose does not delay the sharp image',async()=>{
  const f=fixture();await f.start();await f.sweep(0,8);await f.load('hd',1);
  for(let i=0;i<5;i++){await f.advance(23);f.player.render((8+.05*i)/LAST);await f.flush();}
  assert.equal(f.last.layer,'lite');
  await f.advance(5);assert.deepEqual([f.last.index,f.last.layer],[8,'hd'],'120 ms after the pose, whatever the finger does inside it');
  await f.end();
});

test('F1.4: after a fast gesture stopped short, the settle timer asks for the HD of the pose',async()=>{
  const f=fixture();await f.start({hd:[1,2]});await f.sweep(0,60,{elapsed:16,step:2});
  assert.deepEqual([f.last.index,f.last.layer],[60,'lite']);assert.equal(f.flying('hd').length,0,'Too fast to ask for HD');
  await f.advance(120);
  assert.deepEqual(names(f.flying('hd')),['part-10','part-11']);
  await f.load('hd',10);assert.deepEqual([f.last.index,f.last.layer,f.layer],[60,'hd','hd']);
  await f.end();
});

test('F1.4: while the light stream is loading, the settle timer asks for the HD of the pose too',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);await f.load('lite',0,1);await f.sweep(0,16);
  assert.deepEqual([f.last.index,f.last.layer],[16,'lite']);assert.equal(f.flying('hd').length,0);
  await f.advance(140);assert.deepEqual(names(f.flying('hd')),['part-2']);
  await f.load('hd',2);assert.deepEqual([f.last.index,f.last.layer],[16,'hd']);
  await f.end();
});

test('F1.4: hiding the page during the wait does not lose the sharp image',async()=>{
  const f=fixture();await f.start();await f.sweep(0,8);await f.load('hd',1);
  const before=f.draws.length;
  f.hide(true);await f.advance(1000);assert.equal(f.draws.length,before,'Nothing is drawn while hidden');assert.equal(f.timers.size,0);
  f.hide(false);await f.flush();assert.deepEqual([f.last.index,f.last.layer],[8,'hd']);
  await f.end();
});

test('F1.4: dispose during the wait leaves no timer',async()=>{
  const f=fixture();await f.start();await f.sweep(0,8);
  assert.equal(f.timers.size,1);
  f.player.dispose();assert.equal(f.timers.size,0);
  await f.end();
});

test('F1.4: without an active light stream there is no settle timer',async()=>{
  const broken=liteManifest();broken.proxy.bytes--;
  for(const manifest of [without(liteManifest(),'proxy'),broken]){
    const f=fixture({manifest});await f.flush();await f.load('hd',0);
    for(let pose=1;pose<=5;pose++){await f.move(pose);assert.equal(f.timers.size,0);}
    await f.end();
  }
});

test('F1.4: a light image never replaces the HD of the same pose, at rest or in motion',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);
  await f.load('lite',0);assert.deepEqual(f.draws.map(draw=>draw.layer+draw.index),['hd0'],'The light image of the displayed HD pose is useless');
  await f.seek(20);await f.load('hd',3);assert.deepEqual([f.last.index,f.last.layer],[20,'hd']);
  const {length}=f.draws,decoded=f.decoders[1].inputs.length;
  await f.load('lite',1);await f.advance(60);await f.load('lite',2);await f.advance(1000);await f.loadAll('lite');
  assert.equal(f.draws.length,length);assert.equal(f.decoders[1].inputs.length,decoded,'Not even decoded');
  assert.equal(f.layer,'hd');
  await f.end();
});

test('F1.4: a decoder that delivers its group one image at a time never draws the displayed pose again',async()=>{
  const manifest=liteManifest();manifest.incrementalDecode=false;
  const f=fixture({manifest,defer:{lite:true}});await f.start({hd:[1]});
  await f.sweep(0,8);assert.deepEqual([f.last.index,f.last.layer],[8,'hd']);
  const {length}=f.draws;
  // Lot leger de la pose 9 : 0 a 9, une image et un affichage a la fois. Puis celui de la pose 11 : 0 a 11.
  await f.move(9);for(let pose=0;pose<=9;pose++)assert.equal(await f.step('lite'),pose);
  assert.deepEqual(f.draws.slice(length).map(draw=>draw.layer+draw.index),['lite9'],'HD 8 is not drawn again as a light image');
  await f.finish('lite');
  await f.move(11);for(let pose=0;pose<=11;pose++)assert.equal(await f.step('lite'),pose);
  assert.deepEqual(f.draws.slice(length).map(draw=>draw.layer+draw.index),['lite9','lite10','lite11'],'Nor light 9');
  await f.finish('lite');await f.end();
});

test('F1.4: in a small reversal, a late light image does not take the place of the HD about to be drawn',async()=>{
  const manifest=liteManifest();manifest.reversibleCache=true;
  const f=fixture({manifest,emit:{lite:false}});await f.start({hd:[1,2]});
  // HD recue : poses 0 a 17. Va-et-vient rapide autour de 13 : la HD de la pose 14, deja affichee, reste en memoire.
  for(const pose of [13,12,14,13])await f.move(pose,20);
  assert.deepEqual(f.draws.slice(-2).map(draw=>draw.layer+draw.index),['hd14','hd13']);
  const {length}=f.draws;
  await f.advance(20);await f.seek(15,{paint:false});
  assert.deepEqual(f.decoders[1].jobs.map(chunk=>chunk.data[0]),[12,13,14,15],'Pose 15 : three covered poses, light');
  await f.advance(20);await f.seek(14,{paint:false});
  for(let i=0;i<4;i++)await f.step('lite',{paint:false});
  await f.flush();assert.deepEqual(f.draws.slice(length).map(draw=>draw.layer+draw.index),['hd14']);
  await f.end();
});

test('F1.4: a light image waiting for the next display frame gives way to the HD of the same pose',async()=>{
  const f=fixture();await f.start();
  await f.seek(8,{paint:false});
  const waiting=f.frames.at(-1);assert.deepEqual([waiting.index,waiting.layer,waiting.closed,f.raf.size],[8,'lite',false,1]);
  // Toujours pas d'affichage : les fragments 1 et 2, puis deux poses du fragment 3, couvrent douze poses (8 a 19).
  for(const [index,bytes] of [[1],[2],[3,20]]){
    assert.equal(waiting.closed,false);await f.feed(f.flying('hd',index)[0],bytes,{paint:false});
  }
  assert.equal(waiting.closed,true);
  await f.flush();assert.deepEqual(f.draws.map(draw=>draw.layer+draw.index),['hd0','hd8']);
  await f.end();
});

test('F1.4: at rest, nothing is decoded or drawn again while the rest of the video arrives',async()=>{
  const f=fixture();await f.start();await f.sweep(0,20);await f.advance(140);await f.load('hd',3);
  assert.deepEqual([f.last.index,f.last.layer],[20,'hd']);
  const {length}=f.draws,frames=f.frames.length;
  await f.loadAll('hd');await f.advance(10000);
  assert.equal(f.draws.length,length);assert.equal(f.frames.length,frames);assert.equal(f.timers.size,0);assert.equal(f.raf.size,0);
  assert.equal(f.open,1);
  await f.end();
});

test('F1.4: at rest on a light image, the arrival of other fragments does not decode it again',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);await f.load('lite',0,1);await f.sweep(0,20);await f.advance(500);
  assert.deepEqual([f.last.index,f.last.layer],[20,'lite']);
  const {length}=f.draws,frames=f.frames.length;
  await f.loadAll('lite');await f.advance(1000);
  assert.equal(f.draws.length,length);assert.equal(f.frames.length,frames);
  await f.load('hd',3);assert.deepEqual([f.last.index,f.last.layer,f.draws.length],[20,'hd',length+1]);
  await f.end();
});

test('F1.4: a motion that ends during the codec check still settles on HD',{
},async()=>{
  const check=gate(),f=fixture({supportGate:check.wait});await f.flush();
  await f.load('lite',0);await f.load('hd',0);
  await f.seek(3);check.open();await f.flush();
  assert.deepEqual([f.last.index,f.last.layer],[3,'lite'],'Three covered poses are not enough during the motion');
  await f.advance(1000);
  assert.deepEqual([f.last.index,f.last.layer],[3,'hd']);
  await f.end();
});

// ---- 5. Nettete stable en mouvement (hysteresis) et vitesse ----

test('F1.5: a motion keeps HD down to a third of the need, then takes it back only with twelve covered poses',async()=>{
  const f=fixture();await f.start({hd:[1]});
  const layers=(from,to)=>f.draws.filter(draw=>draw.index>=from&&draw.index<=to).map(draw=>draw.layer+draw.index);
  // HD recue : poses 0 a 11. A 40 poses par seconde, le besoin est de 12 poses : le tiers est 4.
  await f.sweep(0,9);
  assert.deepEqual(layers(0,9),['hd0','hd1','hd2','hd3','hd4','hd5','hd6','hd7','hd8','lite9'],'Pose 8 : 4 poses couvertes. Pose 9 : 3');
  await f.load('hd',2);await f.sweep(9,12);
  assert.deepEqual(layers(10,12),['lite10','lite11','lite12'],'Six to eight covered poses : no flicker');
  await f.feed(f.flying('hd',3)[0],50);
  assert.deepEqual([f.last.index,f.last.layer],[12,'lite'],'Eleven covered poses (12 to 22)');
  await f.feed(f.flying('hd',3)[0],10);
  assert.deepEqual([f.last.index,f.last.layer],[12,'hd'],'Twelve covered poses (12 to 23)');
  await f.sweep(12,21);
  assert.deepEqual(layers(13,21),['hd13','hd14','hd15','hd16','hd17','hd18','hd19','hd20','lite21'],'Same thresholds again');
  await f.end();
});

test('F1.5: the covered poses are counted in the direction of the motion',async()=>{
  const f=fixture();await f.start();
  await f.seek(30);await f.seek(29);await f.load('hd',4,3);
  assert.deepEqual(f.of('hd').filter(request=>request.finished).map(request=>request.index),[0,4,3],'HD received : 0 to 5 and 18 to 29');
  await f.move(30);assert.deepEqual([f.last.index,f.last.layer],[30,'lite'],'Nothing is covered forwards');
  await f.move(29);assert.deepEqual([f.last.index,f.last.layer],[29,'hd'],'Backwards, twelve poses are covered (29 to 18)');
  await f.move(28);assert.deepEqual([f.last.index,f.last.layer],[28,'hd']);
  await f.move(29);assert.deepEqual([f.last.index,f.last.layer],[29,'lite'],'Forwards again, only one');
  await f.end();
});

test('F1.5: an edge of the sequence counts as covered',async()=>{
  const end=fixture();await end.start();await end.seek(108);await end.sweep(108,112);
  assert.deepEqual([end.last.index,end.last.layer],[112,'lite']);
  await end.load('hd',18);assert.equal(end.last.layer,'lite','Two covered poses');
  await end.load('hd',19);assert.deepEqual([end.last.index,end.last.layer],[112,'hd'],'Eight, up to the last pose');
  await end.end();
  const begin=fixture();await begin.flush();await begin.loadAll('lite');await begin.seek(12);await begin.sweep(12,7);
  assert.deepEqual([begin.last.index,begin.last.layer],[7,'lite']);
  await begin.load('hd',1);assert.equal(begin.last.layer,'lite','Two covered poses');
  await begin.load('hd',0);assert.deepEqual([begin.last.index,begin.last.layer],[7,'hd'],'Eight, down to the first pose');
  await begin.end();
});

// Charge, doigt arrete, les fragments HD demandes ; `partial` octets seulement pour le dernier. Revient ensuite a la pose 0.
async function fetchHd(f,indices,partial=Infinity){
  for(const [i,index] of indices.entries()){
    await f.seek(index*6);await f.advance(200);
    const [request]=f.flying('hd',index);assert.ok(request,`part-${index} is requested at rest`);
    await f.feed(request,i===indices.length-1?partial:Infinity);
  }
  await f.seek(0);await f.advance(200);assert.deepEqual([f.last.index,f.last.layer],[0,'hd']);
}

test('a fast swipe keeps HD in both directions when the stream and decoder keep up',async()=>{
  const f=fixture();await f.start();
  await fetchHd(f,[1,2,3,4,5,6,7,8,9,10,11,12,13]);
  await f.move(1);
  const decoded=f.decoders[1].inputs.length;
  for(const index of [6,11,16,15,10]){
    await f.move(index,16);
    assert.deepEqual([f.last.index,f.last.layer],[index,'hd']);
  }
  assert.equal(f.decoders[1].inputs.length,decoded);
  await f.end();
});

test('a 25 ms decode that finishes before the next finger target keeps HD at a 30 Hz input cadence',async()=>{
  const f=fixture();await f.start({hd:[1,2]});
  f.setEmit('hd',false);await f.move(1);
  await f.advance(25);await f.step('hd');
  assert.deepEqual([f.last.index,f.last.layer],[1,'hd']);
  f.setEmit('hd',true);await f.move(2,8);
  assert.deepEqual([f.last.index,f.last.layer],[2,'hd']);
  await f.end();
});

test('a late HD decode lets the light stream catch up and avoids quality jumps until the next pause',async()=>{
  const f=fixture();await f.start();await fetchHd(f,[1,2,3]);
  f.setEmit('hd',false);await f.move(1);
  await f.move(2,25);
  f.setEmit('hd',true);await f.step('hd');
  assert.deepEqual([f.last.index,f.last.layer],[2,'lite']);
  for(let index=3;index<=8;index++){
    await f.move(index);assert.deepEqual([f.last.index,f.last.layer],[index,'lite']);
  }
  await f.advance(120);assert.deepEqual([f.last.index,f.last.layer],[8,'hd']);
  await f.move(9);assert.deepEqual([f.last.index,f.last.layer],[9,'hd']);
  await f.end();
});

test('F1.5: the need grows with the speed : fifty covered poses at 200 poses per second, and a third to keep HD',async()=>{
  for(const [bytes,expected] of [[10,'lite'],[20,'hd']]){
    const f=fixture();await f.start();
    // HD recue : poses 0 a 5 et 12 a 60 (49 poses) ou 61 (50 poses). Le fragment 1 reste en vol.
    await fetchHd(f,[2,3,4,5,6,7,8,9,10],bytes);
    await f.sweep(0,12,{elapsed:10,step:2});
    assert.deepEqual([f.last.index,f.last.layer],[12,expected]);
    if(expected==='hd'){
      // Le tiers de 50 est 16,7 : HD tant que 17 poses sont couvertes (44 a 61 : 18), legere a 16 (46 a 61).
      const {length}=f.draws;await f.sweep(12,46,{elapsed:10,step:2});
      assert.deepEqual(f.draws.slice(length-1).map(draw=>draw.layer+draw.index),
        [...Array.from({length:17},(_,i)=>'hd'+(12+2*i)),'lite46']);
    }
    await f.end();
  }
});

test('F1.5: the need grows with the speed backwards too',async()=>{
  for(const [elapsed,expected] of [[10,'lite'],[50,'hd']]){
    const f=fixture();await f.start();await fetchHd(f,[5,6,7,8,9]);
    await f.seek(70);await f.advance(200);await f.sweep(70,58,{elapsed,step:2});
    assert.deepEqual([f.last.index,f.last.layer],[58,expected],`29 covered poses at ${2000/elapsed} poses per second`);
    await f.end();
  }
});

test('F1.5: above 90 poses per second, HD asks for nothing new and keeps what is in flight',async()=>{
  const f=fixture();await f.start({hd:[1]});
  assert.deepEqual(names(f.flying('hd')),['part-2']);
  await f.sweep(0,80,{elapsed:16,step:2});
  assert.deepEqual(names(f.of('hd')),['part-0','part-1','part-2'],'125 poses per second');
  assert.deepEqual(names(f.flying('hd')),['part-2'],'The fragment in flight is not thrown away');
  assert.deepEqual([f.last.index,f.last.layer],[80,'lite']);
  await f.load('hd',2);assert.equal(f.flying('hd').length,0,'Nor replaced');
  await f.sweep(80,90,{elapsed:12});
  assert.ok(f.flying('hd').length>0,'At 83 poses per second HD is requested again');
  await f.end();
  const alone=fixture({manifest:without(liteManifest(),'proxy')});await alone.flush();await alone.load('hd',0,1,2);
  await alone.sweep(0,40,{elapsed:16,step:2});
  assert.equal(alone.flying('hd').length,2,'Without a light stream, HD is requested at any speed, as before');
  await alone.end();
});

test('F1.5: a fast link keeps asking for HD above 90 poses per second',async()=>{
  for(const [milliseconds,asks] of [[.05,true],[.2,false]]){
    const f=fixture();await f.flush();await f.load('hd',0);
    await f.load('lite',0);await f.advance(milliseconds);await f.loadAll('lite');await f.load('hd',1,2);
    assert.deepEqual(f.traces.filter(([name])=>name==='lite:done').map(([,,mbps])=>mbps),[Math.round(480*8/milliseconds/1000)]);
    await f.sweep(0,40,{elapsed:16,step:2});
    assert.equal(f.flying('hd').length>0,asks,`${Math.round(480*8/milliseconds/1000)} Mbit/s`);
    await f.end();
  }
});

// ---- 6. Panne du flux leger : abandonne sans erreur, la HD continue ----

// Apres l'abandon : plus aucune requete legere, plus aucune image legere, et la HD va jusqu'au bout du geste.
async function playsOnHd(f,asked=f.of('lite').length){
  assert.equal(f.off.length,1,'Abandoned once');assert.equal(f.errors.length,0,String(f.errors[0]));
  assert.equal(f.flying('lite').length,0,'The light requests are cancelled');
  if(f.decoders[1])assert.equal(f.decoders[1].state,'closed');
  const {length}=f.draws,from=Math.max(0,f.last?.index??0);
  for(let pose=from+1;pose<=from+12;pose++){await f.move(pose);await f.loadAll('hd');}
  await f.advance(500);await f.loadAll('hd');
  assert.deepEqual([f.last.index,f.last.layer,f.layer],[from+12,'hd','hd']);
  assert.ok(f.draws.slice(length).every(draw=>draw.layer==='hd'),'No light image any more');
  assert.equal(f.of('lite').length,asked,'No light request any more');
  await f.end();
}

test('F1.6: a light part that answers 500 is asked three times, then the light stream is dropped without an error',async()=>{
  const f=fixture({status:request=>request.kind==='lite'&&request.index===1?500:200});await f.flush();await f.load('hd',0);
  await f.loadAll('lite');
  assert.deepEqual(names(f.of('lite')).sort(),Array.from({length:10},(_,i)=>'lite-'+i),'The other parts go on meanwhile');
  assert.deepEqual([...f.timers.values()].map(timer=>timer.delay),[250]);
  await f.advance(249);assert.equal(f.of('lite',1).length,1);
  await f.advance(1);assert.equal(f.of('lite',1).length,2);assert.deepEqual([...f.timers.values()].map(timer=>timer.delay),[1000]);
  assert.deepEqual(f.off,[]);
  await f.advance(1000);
  assert.equal(f.of('lite',1).length,3);assert.match(f.off[0],/500/);
  await playsOnHd(f);
});

test('F1.6: dropping the light stream cancels its requests in flight',async()=>{
  const f=fixture({status:request=>request.kind==='lite'&&request.index===1?500:200});await f.flush();await f.load('hd',0);
  await f.load('lite',0);await f.advance(250);await f.load('lite',2);await f.advance(1000);
  assert.deepEqual([f.of('lite',1).length,f.off.length],[2,0],'Two other parts are in flight : the last attempt waits for its turn');
  assert.deepEqual(names(f.flying('lite')),['lite-3','lite-4']);const [,last]=f.flying('lite');
  await f.load('lite',3);
  assert.equal(f.of('lite',1).length,3);assert.match(f.off[0],/500/);assert.equal(last.aborted,true);
  await playsOnHd(f);
});

test('F1.6: two failures followed by a success are not a breakdown',async()=>{
  let refusals=2;
  const f=fixture({status:request=>request.kind==='lite'&&request.index===1&&refusals-->0?500:200});await f.flush();await f.load('hd',0);
  await f.loadAll('lite');await f.advance(250);await f.advance(1000);
  assert.equal(f.of('lite',1).length,3);await f.load('lite',1);
  assert.deepEqual(f.off,[]);await f.sweep(0,20);assert.deepEqual([f.last.index,f.last.layer],[20,'lite']);
  await f.end();
});

test('F1.6: the attempts of a light part are renewed after ten quiet seconds',async()=>{
  // Troisieme echec 9,999 s apres le deuxieme : abandon. Apres 10 s : nouveau budget, premiere reprise a 250 ms.
  for(const [quiet,dropped] of [[8999,true],[9000,false]]){
    const f=fixture();await f.flush();await f.load('hd',0);
    await f.drop(f.flying('lite',0)[0]);await f.loadAll('lite');
    await f.advance(250);await f.drop(f.flying('lite',0)[0]);
    await f.advance(1000);await f.advance(quiet);await f.drop(f.flying('lite',0)[0]);
    assert.equal(f.off.length,dropped?1:0);
    if(dropped){await playsOnHd(f);continue;}
    assert.deepEqual([...f.timers.values()].map(timer=>timer.delay),[250]);
    await f.advance(250);await f.load('lite',0);await f.sweep(0,9);assert.deepEqual([f.last.index,f.last.layer],[9,'lite']);
    await f.end();
  }
});

test('F1.6: a truncated or interrupted light part is asked again, and a part that is too long drops the light stream',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);
  const [short]=f.flying('lite',0);await f.feed(short,20);
  short.waiter.resolve({done:true});short.waiter=null;short.finished=true;await f.flush();
  const [cut]=f.flying('lite',1);await f.feed(cut,20);await f.drop(cut);
  assert.deepEqual(f.off,[]);assert.equal(f.timers.size,1,'One retry timer for both parts');
  await f.load('lite',2,3,4,5,6,7,8);await f.advance(250);assert.deepEqual([f.of('lite',0).length,f.of('lite',1).length],[2,1]);
  await f.load('lite',0);await f.load('lite',1);await f.sweep(0,20);assert.deepEqual([f.last.index,f.last.layer],[20,'lite']);
  const [long]=f.flying('lite',9);long.waiter.resolve({value:new Uint8Array(49),done:false});long.waiter=null;long.finished=true;await f.flush();
  assert.match(f.off[0],/trop long/);
  await playsOnHd(f);
});

test('F1.6: a light part that does not exist drops the light stream at once',async()=>{
  const f=fixture({status:request=>request.kind==='lite'?404:200});await f.flush();
  assert.match(f.off[0],/404/);assert.equal(f.timers.size,0,'No retry');assert.equal(f.of('lite').length,2);
  await f.load('hd',0);assert.deepEqual([f.last.index,f.last.layer],[0,'hd']);
  await playsOnHd(f);
});

test('F1.6: a light part refused during the codec check drops the light stream before its decoder exists',async()=>{
  const check=gate(),f=fixture({supportGate:check.wait,status:request=>request.kind==='lite'?404:200});await f.flush();
  assert.match(f.off[0],/404/);assert.equal(f.decoders.length,0);
  check.open();await f.flush();assert.equal(f.decoders.length,1);assert.equal(f.probes.length,2,'The light format is not even checked');
  await f.load('hd',0);await playsOnHd(f);
});

test('F1.6: a light decoding error in motion leaves the last image, then HD takes over',async()=>{
  const f=fixture();await f.start();await f.sweep(0,20);
  assert.deepEqual([f.last.index,f.last.layer],[20,'lite']);
  f.decoders[1].crash('light decoder lost');await f.flush();
  assert.deepEqual(f.off,['light decoder lost']);assert.equal(f.open,1,'The displayed image stays');
  assert.equal(f.last.index,20);
  await playsOnHd(f);
});

test('F1.6: a light decoding error gives up the batch in flight and closes the image waiting to be drawn',async()=>{
  for(const emits of [false,true]){
    const f=fixture({emit:{lite:emits}});await f.start();
    await f.seek(8,{paint:false});
    assert.deepEqual([f.decoders[1].jobs.length,f.raf.size],emits?[0,1]:[9,0]);
    f.decoders[1].crash();await f.flush();
    assert.equal(f.off.length,1);assert.equal(f.frames.filter(frame=>frame.layer==='lite'&&!frame.closed).length,0);
    assert.deepEqual([f.last.index,f.last.layer],[5,'hd'],'HD goes on with its closest image');
    await f.load('hd',1);assert.deepEqual([f.last.index,f.last.layer],[8,'hd']);
    await f.end();
  }
});

test('F1.6: a light section that is not supported keeps the light decoder away',async()=>{
  for(const refuses of [config=>config.codedWidth===480,config=>config.codedWidth===320]){
    const f=fixture({supported:config=>!refuses(config)});await f.flush();
    assert.deepEqual(f.off,['Format leger indisponible.']);assert.equal(f.decoders.length,1);
    await f.load('hd',0);await playsOnHd(f);
  }
  const f=fixture({supportGate:config=>config.codedWidth<600?Promise.reject(new TypeError('no probe')):undefined});await f.flush();
  assert.deepEqual(f.off,['Format leger indisponible.'],'A check that fails is a refusal');
  await f.load('hd',0);await playsOnHd(f);
});

test('F1.6: an exception of the light decoder is never a playback failure',async()=>{
  for(const [broken,incrementalDecode] of [[{configure:'lite'},true],[{decode:'lite'},true],[{flush:'lite'},false]]){
    const manifest=liteManifest();manifest.incrementalDecode=incrementalDecode;
    const f=fixture({manifest,broken});await f.start();await f.sweep(0,8);
    assert.equal(f.off.length,1,JSON.stringify(broken));
    await playsOnHd(f);
  }
});

test('F1.6: a light failure does not take the watchdog away from an HD batch in flight',{
},async()=>{
  const f=fixture({emit:{hd:false}});await f.flush();await f.load('hd',0);
  assert.equal(f.draws.length,0,'The HD decoder waits for a flush');assert.equal(f.timers.size,1);
  f.decoders[1].crash();await f.flush();
  await f.advance(5000);
  assert.deepEqual([f.last?.index,f.last?.layer],[0,'hd']);
  await f.end();
});

test('F1.6: after a light failure at rest, HD still replaces the light image of the same pose',{
},async()=>{
  const f=fixture();await f.start();await f.sweep(0,20);await f.advance(500);
  assert.deepEqual([f.last.index,f.last.layer,f.flying('hd',3).length],[20,'lite',1]);
  f.decoders[1].crash();await f.flush();
  await f.loadAll('hd');await f.advance(1000);
  assert.deepEqual([f.last.index,f.last.layer],[20,'hd']);
  await f.end();
});

// ---- 7. Hors ligne ----

test('F1.7: offline, a light part waits for the network without spending its attempts',async()=>{
  let offline=true,online=null,listeners=0;
  const f=fixture({isOffline:()=>offline,onOnline:resume=>{online=resume;listeners++;return()=>{listeners--;};}});
  await f.flush();await f.load('hd',0);
  await f.drop(f.flying('lite',0)[0]);await f.drop(f.flying('lite',1)[0]);
  assert.deepEqual([f.off,f.errors,f.timers.size,listeners],[[],[],0,1],'One listener, no retry timer, no failure');
  await f.loadAll('lite');await f.advance(60000);await f.seek(3);
  assert.deepEqual([f.of('lite',0).length,f.of('lite',1).length],[1,1],'Nothing is asked again while offline');
  offline=false;online();await f.flush();
  assert.equal(listeners,0);assert.deepEqual(names(f.flying('lite')),['lite-0','lite-1']);
  // Le budget de tentatives est intact : deux echecs en ligne sont encore repris.
  await f.drop(f.flying('lite',1)[0]);await f.advance(250);
  await f.drop(f.flying('lite',1)[0]);await f.advance(1000);
  assert.deepEqual(f.off,[]);await f.load('lite',0,1);
  await f.sweep(3,20);assert.deepEqual([f.last.index,f.last.layer],[20,'lite']);
  await f.end();
});

test('F1.7: offline, HD and light parts wait together and resume together',async()=>{
  let offline=true,online=null,listeners=0;
  const f=fixture({isOffline:()=>offline,onOnline:resume=>{online=resume;listeners++;return()=>{listeners--;};}});
  await f.flush();
  for(const request of [...f.flying('lite'),...f.flying('hd')])await f.drop(request);
  while(f.flying('lite').length)await f.drop(f.flying('lite')[0]);
  await f.advance(30000);
  assert.deepEqual([listeners,f.flying('lite').length,f.flying('hd').length,f.errors.length,f.off.length],[1,0,0,0,0]);
  offline=false;online();await f.flush();
  assert.deepEqual(names([...f.flying('lite'),...f.flying('hd')]),['lite-0','lite-1','part-0']);
  await f.start();await f.end();
});

test('F1.7: disposing while a light part is offline stops waiting for the network',async()=>{
  let listeners=0;
  const f=fixture({isOffline:()=>true,onOnline:()=>{listeners++;return()=>{listeners--;};}});
  await f.flush();await f.drop(f.flying('lite',0)[0]);assert.equal(listeners,1);
  f.player.dispose();assert.equal(listeners,0);
  await f.end();
});

// ---- 8. Masquage, fermeture, ressources ----

test('F1.8: hiding the page cancels the light requests too, and showing it again asks only for what is missing',async()=>{
  for(const toggle of [(f,shown)=>f.hide(!shown),(f,shown)=>f.visible(shown)]){
    const f=fixture();await f.flush();await f.load('hd',0);await f.load('lite',0);await f.feed(f.flying('lite',1)[0],20);
    const before=[...f.flying('lite'),...f.flying('hd')];assert.deepEqual(names(before),['lite-1','lite-2']);
    toggle(f,false);await f.flush();
    assert.ok(before.every(request=>request.aborted));
    const {length}=f.requests;await f.seek(30);await f.advance(2000);assert.equal(f.requests.length,length,'Nothing is asked while hidden');
    toggle(f,true);await f.flush();
    assert.deepEqual(names(f.flying('lite')),['lite-2','lite-3'],'From the new pose, without the received part');
    assert.deepEqual(names(f.flying('hd')),['part-5']);
    await f.loadAll('lite');assert.equal(f.of('lite',0).length,1);assert.equal(f.of('lite',1).length,2);
    assert.deepEqual([f.last.index,f.last.layer],[30,'lite']);
    await f.end();
  }
});

test('F1.8: hidden and shown again at once, each missing part is asked for only once',async()=>{
  const f=fixture();await f.flush();await f.load('hd',0);
  f.hide(true);f.hide(false);await f.flush();
  assert.deepEqual(names(f.flying('lite')),['lite-0','lite-1']);
  await f.loadAll('lite');assert.equal(f.of('lite').filter(request=>!request.aborted).length,10);
  await f.end();
});

test('F1.8: hidden, a late light output is closed without being drawn, and the pose is decoded again on return',async()=>{
  const manifest=liteManifest();manifest.incrementalDecode=false;
  const f=fixture({manifest,defer:{lite:true}});await f.start();await f.seek(20);
  f.hide(true);await f.finish('lite');
  assert.deepEqual([f.draws.length,f.open],[1,1]);
  f.hide(false);await f.finish('lite');assert.deepEqual([f.last.index,f.last.layer],[20,'lite']);
  await f.end();
});

test('F1.8: dispose closes both decoders, the displayed, waiting and late images, and cancels every request',async()=>{
  const manifest=liteManifest();manifest.incrementalDecode=false;
  const f=fixture({manifest,defer:{lite:true}});await f.start();
  await f.seek(8);await f.finish('lite');assert.deepEqual([f.last.index,f.last.layer],[8,'lite']);
  await f.seek(20);assert.equal(f.decoders[1].batches.filter(batch=>!batch.finished).length,1);
  assert.equal(f.flying('hd').length,2);
  f.player.dispose();
  assert.deepEqual(f.decoders.map(decoder=>decoder.state),['closed','closed']);assert.equal(f.open,0);
  await f.finish('lite');assert.equal(f.draws.length,2);
  await f.end();
  const g=fixture();await g.start();await g.seek(8,{paint:false});
  assert.equal(g.raf.size,1);g.player.dispose();assert.equal(g.open,0,'The image waiting to be drawn');
  await g.end();
});

test('F1.8: dispose during the codec checks opens no light decoder',async()=>{
  for(const during of ['hd','lite']){
    const check=gate(),f=fixture({supportGate:config=>config.codedWidth>=600===(during==='hd')?check.wait:undefined});await f.flush();
    assert.equal(f.decoders.length,during==='hd'?0:1);
    f.player.dispose();check.open();await f.flush();
    assert.equal(f.decoders.length,during==='hd'?0:1);
    await f.end();
  }
});

test('F1.8: a playback failure closes the light layer with the rest, once',async()=>{
  for(const [name,breaks] of [['hd decoder',f=>f.decoders[0].crash()],['context',f=>{f.lose();f.lose();}]]){
    const f=fixture();await f.start();await f.sweep(0,20);
    breaks(f);await f.flush();
    assert.equal(f.errors.length,1,name);assert.deepEqual(f.decoders.map(decoder=>decoder.state),['closed','closed'],name);
    assert.equal(f.open,0,name);assert.equal(f.timers.size,0,name);assert.deepEqual(f.off,[],name);
    f.decoders[1].crash();await f.flush();assert.equal(f.errors.length,1,name);
    await f.end(1);
  }
});

// ---- 9. Restauration avec une image legere affichee ----

test('F1.9: a resize redraws the displayed light image with its own section, without decoding it again',async()=>{
  const f=fixture();await f.start();
  for(const [pose,codedWidth] of [[20,320],[70,480]]){
    await f.sweep(pose-3,pose);await f.advance(500);
    assert.deepEqual([f.last.index,f.last.layer],[pose,'lite']);
    const {length}=f.draws,frames=f.frames.length;
    f.resize({width:400+pose,height:430});await f.flush();
    assert.equal(f.draws.length,length+1);assert.deepEqual([f.last.index,f.last.layer,f.last.pose.codedWidth],[pose,'lite',codedWidth]);
    assert.equal(f.frames.length,frames);
    const [x,y,diameter]=f.body(f.last);assert.ok(Math.abs(x-f.canvas.width/2)<1e-9&&y>0&&y<f.canvas.height&&diameter>0);
  }
  await f.end();
});

test('F1.9: a hidden resize restores the light image when the page comes back',async()=>{
  const f=fixture();await f.start();await f.sweep(66,70);await f.advance(500);
  const {length}=f.draws,frames=f.frames.length;
  f.hide(true);f.resize({width:400,height:430});await f.flush();assert.equal(f.draws.length,length);
  f.hide(false);await f.flush();
  assert.equal(f.draws.length,length+1);assert.deepEqual([f.last.index,f.last.layer,f.last.pose.codedWidth],[70,'lite',480]);
  assert.equal(f.frames.length,frames);
  f.visible(false);f.resize({width:420,height:430});f.visible(true);await f.flush();
  assert.equal(f.draws.length,length+2);assert.deepEqual([f.last.index,f.last.layer],[70,'lite']);
  await f.end();
});

test('F1.9: a light image kept after the light stream is dropped can still be restored',async()=>{
  const f=fixture();await f.start();await f.sweep(66,70);await f.advance(500);
  f.decoders[1].crash();await f.flush();
  const {length}=f.draws;
  f.resize({width:400,height:430});await f.flush();
  assert.equal(f.draws.length,length+1);assert.deepEqual([f.last.index,f.last.layer],[70,'lite']);
  await f.end();
});

// ---- 10. Demarrage anticipe ----

// Même disposition que le build public, avec une coupure sur une image clé.
function bundled(options={}){
  const manifest=liteManifest();
  manifest.proxy.parts=[
    {start:0,end:432,url:'lite-0.h264'},
    {start:432,end:480,url:'lite-1.h264'},
  ];
  return fixture({manifest,...options});
}

test('bundled arrival gives the first turn and HD priority, without signalling the whole stream is cached',async()=>{
  const ratios=[],f=bundled({onPreload:r=>ratios.push(r)});
  await f.flush();
  assert.deepEqual(names(f.requests),['lite-0','part-0']);
  await f.load('hd',0);
  assert.equal(f.last.layer,'hd');
  await f.feed(f.flying('lite',0)[0],383);
  assert.equal(ratios.at(-1),383/384);
  assert.equal(f.of('lite',1).length,0);
  await f.feed(f.flying('lite',0)[0],1);
  assert.equal(ratios.at(-1),1);
  assert.equal(f.of('lite',1).length,1);
  assert.equal(f.of('hd').length,1);
  await f.loadAll('lite');
  assert.equal(ratios.filter(r=>r===1).length,1);
  assert.equal(f.of('hd').length,3);
  await f.end();
});

test('bundled arrival releases the other half on movement, including before codec support, and never waits on returns',async()=>{
  const check=gate(),f=bundled({supportGate:check.wait});
  await f.flush();await f.seek(0);
  assert.equal(f.of('lite',1).length,0);
  await f.seek(1);await f.seek(0);
  assert.equal(f.of('lite',1).length,1);
  check.open();await f.flush();await f.end();
  const jumped=bundled();await jumped.seek(113);
  assert.deepEqual(names(jumped.of('lite')),['lite-1','lite-0']);
  await jumped.end();
});

test('a stalled or interrupted beginning cannot starve the second bundle or count a gap as ready',async()=>{
  for(const action of ['stall','retry','timeout']){
    const ratios=[],f=bundled({onPreload:r=>ratios.push(r)});
    await f.flush();
    const [first]=f.flying('lite',0);
    if(action==='retry')await f.drop(first);
    if(action==='stall')await f.advance(350);
    if(action==='timeout'){await f.feed(first,192);await f.advance(1000);}
    assert.equal(f.of('lite',1).length,1,action);
    await f.load('lite',1);
    assert.equal(ratios.at(-1),action==='timeout' ? .5 : 0);
    await f.advance(300);await f.loadAll('lite');
    assert.equal(ratios.at(-1),1);await f.end();
  }
});

test('hiding, disabling or closing a prioritised stream leaves no timer or stray fetch',async()=>{
  for(const action of ['hide','disable','dispose']){
    const f=bundled();await f.flush();
    if(action==='dispose'){await f.end();continue;}
    if(action==='hide')f.hide(true);else f.decoders[1].crash();
    await f.advance(1500);
    assert.equal(f.of('lite',1).length,0);
    if(action==='hide'){f.hide(false);await f.flush();assert.equal(f.flying('lite',1).length,1);}
    await f.end();
  }
});

test('preload counts distinct light bytes even out of order and across retries, before the first frame',async()=>{
  const check=gate(),ratios=[];
  const f=fixture({supportGate:check.wait,onPreload:ratio=>ratios.push(ratio)});
  await f.flush();
  const [second]=f.flying('lite',1);
  await f.feed(second,24);await f.load('hd',0);await f.load('lite',0);
  assert.deepEqual(ratios,[0,24/480,72/480]);
  await f.drop(second);await f.loadAll('lite');await f.advance(250);
  const [retry]=f.flying('lite',1);
  await f.feed(retry,24);
  assert.deepEqual(ratios,[0,.05,.15,.25,.35,.45,.55,.65,.75,.85,.95]);
  await f.feed(retry);
  assert.equal(ratios.at(-1),1);assert.equal(f.readyCount,0);
  check.open();await f.flush();
  assert.equal(f.readyCount,1);
  f.decoders[1].crash();await f.flush();
  assert.equal(ratios.length,12,'Losing a fully loaded light layer never repeats completion');
  await f.end();
});

test('preload completes without waiting for HD when there is no usable light stream',async()=>{
  for(const options of [
    {manifest:without(liteManifest(),'proxy')},
    {status:request=>request.kind==='lite'?404:200},
    {supported:config=>config.codedWidth!==480},
  ]){
    const ratios=[],f=fixture({...options,onPreload:ratio=>ratios.push(ratio)});
    await f.flush();
    assert.equal(ratios.at(-1),1);assert.equal(f.readyCount,0);
    await f.load('hd',0);assert.equal(f.readyCount,1);
    assert.deepEqual(ratios.filter(ratio=>ratio===1),[1]);
    await f.end();
  }
});

test('F1.10: the network starts before the codec check ends ; nothing is decoded or drawn until then',async()=>{
  const check=gate(),f=fixture({supportGate:check.wait});await f.flush();
  assert.deepEqual(names(f.requests),['lite-0','lite-1','part-0']);
  await f.load('hd',0);await f.load('lite',0,1);
  await f.seek(3);await f.move(4);f.resize({width:400,height:430});f.hide(true);f.hide(false);await f.advance(1000);
  assert.deepEqual([f.decoders.length,f.frames.length,f.draws.length,f.readyCount,f.errors.length],[0,0,0,0,0]);
  check.open();await f.flush();await f.player.ready;
  assert.deepEqual([f.last.index,f.last.layer,f.readyCount],[4,'hd',1],'The pose reached meanwhile');
  assert.deepEqual(names(f.of('hd',0)),['part-0'],'Received once, kept');
  await f.loadAll('lite');await f.sweep(4,20);assert.deepEqual([f.last.index,f.last.layer],[20,'lite']);
  await f.end();
});

test('F1.10: even in the first milliseconds of the page, the first HD image is drawn as soon as it arrives',async()=>{
  const f=fixture({clock:20});await f.flush();await f.load('lite',0);
  assert.equal(f.draws.length,0,'Nothing moved : the poster waits for the HD image');
  await f.feed(f.flying('hd',0)[0],10);assert.deepEqual(f.draws.map(draw=>draw.layer+draw.index),['hd0']);
  await f.end();
});

test('F1.10: a page hidden from the start asks for nothing until it is shown',async()=>{
  const check=gate(),f=fixture({hidden:true,supportGate:check.wait});await f.flush();
  assert.equal(f.requests.length,0);
  f.hide(false);await f.flush();assert.deepEqual(names(f.requests),['lite-0','lite-1','part-0']);
  check.open();await f.flush();assert.equal(f.requests.length,3);
  await f.start();await f.end();
});

test('F1.10: an unsupported HD format cancels the early requests and reports one failure',async()=>{
  const f=fixture({supported:config=>config.codedWidth!==960});await f.flush();
  await assert.rejects(f.player.ready,/Format vid/);
  assert.ok(f.requests.length>0&&f.requests.every(request=>request.aborted));
  assert.equal(f.decoders.length,0);
  await f.end(1);
});

test('F1.10: without fragments, a render during the codec check does not start the stream too early',{
},async()=>{
  const manifest=without(liteManifest(),'proxy');delete manifest.video.parts;manifest.video.url='packed.h264';
  const check=gate(),f=fixture({manifest,supportGate:check.wait});await f.flush();
  await f.seek(10);
  check.open();await f.flush();
  assert.deepEqual(f.errors.map(String),[]);
  assert.ok(f.requests.length>0&&f.requests.every(request=>request.path==='/packed.h264'&&request.search==='?v=test1'));
  await f.end();
});

// ---- Ensemble ----

// Suite pseudo-aleatoire reproductible (mulberry32).
const random=seed=>()=>{
  seed=seed+0x6D2B79F5|0;
  let value=Math.imul(seed^seed>>>15,1|seed);value=value+Math.imul(value^value>>>7,61|value)^value;
  return((value^value>>>14)>>>0)/4294967296;
};
test('F1: whatever the gesture, the network and the page do, the exact pose ends up in HD with a single open image',async()=>{
  for(let seed=1;seed<=12;seed++){
    const next=random(seed),pick=count=>Math.floor(next()*count);
    const manifest=liteManifest();manifest.reversibleCache=seed%2===0;manifest.incrementalDecode=seed%3!==0;
    const f=fixture({manifest,tracing:seed>6});await f.flush();
    let pose=0,hidden=false;
    for(let step=0;step<80;step++){
      const dice=next();
      if(dice<.5){
        pose=Math.max(0,Math.min(LAST,pose+(next()<.75?1:-1)*(1+pick(next()<.2?12:3))));
        await f.move(pose,8+pick(next()<.8?40:200));
      }else if(dice<.55){pose=pick(COUNT);await f.seek(pose);}
      else if(dice<.63)await f.advance(20+pick(400));
      else if(dice<.9){
        const flying=f.flying(next()<.5?'lite':'hd');
        if(flying.length)await f.feed(flying[pick(flying.length)],next()<.5?Infinity:1+pick(40));
      }else if(dice<.95){hidden=!hidden;f.hide(hidden);await f.flush();}
      else{f.resize({width:300+pick(200),height:400+pick(300)});await f.flush();}
      assert.ok(f.open<=4&&f.flying('lite').length<=2&&f.flying('hd').length<=2,`seed ${seed}, step ${step}`);
    }
    f.hide(false);await f.flush();
    for(let round=0;round<3;round++){await f.loadAll('lite');await f.loadAll('hd');await f.advance(1000);}
    assert.deepEqual([f.last.index,f.last.layer,f.open,f.timers.size,f.raf.size],[pose,'hd',1,0,0],`seed ${seed}`);
    await f.end();
  }
});

test('F1: the published manifests carry a light stream that the player accepts',async context=>{
  const folder=new URL('../assets/hero-hd-video/',import.meta.url);
  for(const file of ['manifest-fluide.json']){
    const manifest=JSON.parse(readFileSync(new URL(file,folder)));
    if(!manifest.proxy){context.skip(`${file} : pas encore de flux leger`);continue;}
    for(const part of manifest.proxy.parts)assert.equal(statSync(new URL(part.url,folder)).size,part.end-part.start,part.url);
    const f=fixture({manifest});await f.flush();
    assert.deepEqual(f.off,[],file);assert.equal(f.decoders.length,2,file);
    assert.deepEqual(f.of('lite').map(request=>request.path.slice(1)+request.search),
      manifest.proxy.parts.slice(0,2).map(part=>part.url+'?v='+manifest.proxy.revision),file);
    await f.end();
  }
});
