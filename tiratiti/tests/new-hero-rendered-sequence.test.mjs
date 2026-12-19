import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createRenderedSequence} from '../hero-dec01/rendered-sequence.js';
import {heroTurnFrames} from '../hero-dec01/hero-motion.js';
const flush=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
const timeline={rotationFrames:180,turns:2,rotationEnd:.68,openingStart:.70,openingEnd:.96,openingFrameStep:1/360,openingScale:.86,shrinkStart:.62,shrinkEnd:.70};
const manifestFor=(count=100,extra={})=>({width:800,height:950,frames:Array.from({length:count},(_,i)=>`frame-${i}.webp`),...extra});

function fixture({manifest=manifestFor(),compact=true,deferDecode=false,decodeMs=0,fixedScale=false,lockProductSize=false,directScroll=false,pixelDensityLimit,cacheLimit,nativeDecoder,bandwidthMbps=0,transferBytes=42000,cacheResponses=false,swipe=false,onPreload,onPresent}={}){
  const records=[],pending=new Map(),draws=[],images=[],errors=[],rafs=new Map(),decodes=new Map(),readyStates=[];
  const compressedCache=new Set();let cacheReads=0;
  let nextRAF=0,maxRAF=0,hidden=false,visibleChanged,documentChanged,resizeChanged,size={width:400,height:500},clock=0;
  const canvas={width:0,height:0,getContext:()=>({clearRect(){},drawImage:(image,...args)=>draws.push({index:image.index,args,time:clock})})};
  if(nativeDecoder)canvas.ownerDocument={defaultView:{createImageBitmap:nativeDecoder}};
  const env={baseURL:'https://site.test/',compact,pixelRatio:3,now:()=>clock,measure:()=>size,isHidden:()=>hidden,
    observeResize:callback=>{resizeChanged=callback;return()=>resizeChanged=null;},
    observeVisibility:callback=>{visibleChanged=callback;return()=>visibleChanged=null;},
    onDocumentVisibility:callback=>{documentChanged=callback;return()=>documentChanged=null;},
    schedule:callback=>{rafs.set(++nextRAF,callback);maxRAF=Math.max(maxRAF,rafs.size);return nextRAF;},cancel:id=>rafs.delete(id),
    fetch:async(url,options={})=>{
      if(url.endsWith('manifest.json'))return {ok:true,json:async()=>manifest};
      const index=url.includes('swipe.webp')?-1:Number(/frame-(\d+)\.webp/.exec(url)[1]);
      if(cacheResponses&&compressedCache.has(index)){
        if(++cacheReads>256)throw new Error('Compressed cache is being refetched without settling');
        return {ok:true,index,blob:async()=>({index,size:transferBytes})};
      }
      const record={index,url,options,aborted:false,finished:false,started:clock,remaining:transferBytes,received:0};records.push(record);
      return new Promise((resolve,reject)=>{
        record.resolve=()=>{record.finished=true;compressedCache.add(index);if(pending.get(index)===record)pending.delete(index);resolve({ok:true,index,blob:async()=>({index,size:transferBytes})});};
        record.reject=error=>{record.finished=true;if(pending.get(index)===record)pending.delete(index);reject(error);};
        pending.set(index,record);
        options.signal?.addEventListener('abort',()=>{if(!record.finished){record.aborted=true;record.reject(new DOMException('Aborted','AbortError'));}},{once:true});
      });
    },
    decode:nativeDecoder?undefined:async (blob,options)=>{
      const image={index:blob.index,decodeOptions:options,closed:false,close(){this.closed=true;}};images.push(image);
      if(deferDecode||decodeMs)return new Promise(resolve=>{
        const complete=()=>{complete.done=true;resolve(image);};complete.due=clock+decodeMs;decodes.set(blob.index,complete);
      });
      return image;
    }
  };
  const player=createRenderedSequence({canvas,manifestUrl:'/manifest.json',fixedScale,lockProductSize,directScroll,pixelDensityLimit,cacheLimit,swipe,onPreload,onPresent,onReady:state=>readyStates.push(state),onError:error=>errors.push(error)},env);
  player.ready.catch(()=>{});
  const result={player,canvas,records,pending,draws,images,errors,rafs,decodes,readyStates,
    get maxRAF(){return maxRAF;},get readyCalls(){return readyStates.length;},
    get cacheReads(){return cacheReads;},
    async frame(){const callbacks=[...rafs.values()];rafs.clear();for(const callback of callbacks)callback();await flush();},
    async settle(){await flush();await result.frame();},
    async resolve(index){assert.ok(pending.has(index),`Frame ${index} pending`);pending.get(index).resolve();await result.settle();},
    async fail(index){assert.ok(pending.has(index),`Frame ${index} pending`);pending.get(index).reject(new Error('network'));await result.settle();},
    async drain(){for(let i=0;i<100&&pending.size;i++)await result.resolve([...pending.keys()][0]);assert.equal(pending.size,0);},
    async time(value,latency=40){
      if(bandwidthMbps){
        while(clock<value-1e-6){
          const next=Math.min(value,clock+1),active=[...pending.values()].filter(record=>record.started+latency<=clock);
          const share=active.length?bandwidthMbps*1e6/8/1000*(next-clock)/active.length:0;let changed=false;clock=next;
          for(const record of active){const bytes=Math.min(share,record.remaining);record.remaining-=bytes;record.received+=bytes;if(record.remaining<=1e-6){record.resolve();changed=true;}}
          if(decodeMs)for(const complete of decodes.values())if(!complete.done&&complete.due<=clock){complete();changed=true;}
          if(changed)await flush();
        }
      }else{
        clock=value;for(const record of [...pending.values()])if(record.started+latency<=clock)record.resolve();await flush();
        if(decodeMs)for(const complete of decodes.values())if(!complete.done&&complete.due<=clock)complete();
      }
      await result.settle();
    },
    setVisible(value){visibleChanged?.(value);},setHidden(value){hidden=value;documentChanged?.();},
    resize(value){size=value;resizeChanged?.();}
  };
  return result;
}

test('the mobile preview covers the complete SD journey in a single bounded transparent WebP',()=>{
  const folder=new URL('../assets/hero-hd-sd/',import.meta.url);
  const data=JSON.parse(readFileSync(new URL('manifest.json',folder)));
  const publicFiles=JSON.parse(readFileSync(new URL('../public-files.json',import.meta.url)));
  assert.ok(data.swipe,'Fast swipes need a local preview even when video decoding is unavailable');
  const {file,revision,width,height,tiles}=data.swipe;
  assert.ok(publicFiles.includes('assets/hero-hd-sd/'+file));
  const bytes=readFileSync(new URL(file,folder));
  assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0,16),revision);
  assert.ok(bytes.length<800000&&width*height<6000000);
  assert.equal(bytes.toString('ascii',12,16),'VP8X');assert.ok(bytes[20]&16);
  assert.deepEqual([bytes.readUIntLE(24,3)+1,bytes.readUIntLE(27,3)+1],[width,height]);
  assert.equal(tiles[0][0],0);assert.equal(tiles.at(-1)[0],336);
  let prev=-1;
  for(const [index,x,y,w,h] of tiles){
    assert.ok(index>prev&&index-prev<=4);
    assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height);
    prev=index;
  }
});

function swipeManifest(sheetCrops){
  return manifestFor(9,{
    crops:Array.from({length:9},()=>[0,0,800,950]),
    swipe:{file:'swipe.webp',revision:'abc',width:600,height:238,crops:sheetCrops,
      tiles:[[0,0,0,200,238],[4,200,0,200,238],[8,400,0,200,238]]}
  });
}
function swipeFixture(progress,sheetCrops){
  return fixture({manifest:swipeManifest(sheetCrops),directScroll:true,swipe:true,onPreload:v=>progress.push(v)});
}

test('a fast swipe draws already available poses in both directions while exact frames are offline',async()=>{
  const progress=[],f=swipeFixture(progress);await flush();
  assert.ok(f.pending.has(-1));
  await f.resolve(0);await f.resolve(-1);
  assert.equal(progress.at(-1),1);
  assert.equal(f.records.length,2,'No speculative SD frames compete with the preview');
  f.player.render(5/8);await f.settle();
  assert.equal(f.draws.at(-1).index,-1);
  assert.deepEqual(f.draws.at(-1).args.slice(0,4),[200,0,200,238]);
  f.player.render(1);await f.settle();
  assert.deepEqual(f.draws.at(-1).args.slice(0,4),[400,0,200,238]);
  f.player.render(3/8);await f.settle();
  assert.deepEqual(f.draws.at(-1).args.slice(0,4),[200,0,200,238]);
  assert.equal(f.pending.size,0,'No individual downloads chase a rapid swipe');
  await new Promise(resolve=>setTimeout(resolve,200));
  await f.resolve(3);
  assert.equal(f.draws.at(-1).index,3,'On pause the precise image replaces the preview');
  f.player.dispose();assert.ok(f.images.every(i=>i.closed));
});

test('slow phone swipes request sharp poses while moving and keep a small decoded window',async()=>{
  const f=swipeFixture([]);await flush();
  await f.resolve(0);await f.resolve(-1);
  let time=0;
  for(const index of [1,2,3,4,5,4,3]){
    time+=80;await f.time(time,Infinity);
    f.player.render(index/8);await f.settle();
    assert.ok(f.pending.size<=2);
    if(f.draws.at(-1).index!==index)await f.resolve(index);
    assert.equal(f.draws.at(-1).index,index,'A precise gesture should not have to stop for a sharp frame');
    assert.ok(f.images.filter(image=>image.index>=0&&!image.closed).length<=3);
  }
  f.player.dispose();
});

test('a gesture outrunning the connection reuses the sheet instead of cancelling a WebP on every step',async()=>{
  const f=fixture({manifest:swipeManifest(),directScroll:true,swipe:true,
    bandwidthMbps:5,transferBytes:158000});
  await flush();await f.time(700,50);
  for(let index=1;index<=8;index++){
    f.player.render(index/8);await f.time(700+index*80,50);
  }
  assert.equal(f.draws.at(-1).index,-1);
  assert.equal(f.draws.at(-1).args[0],400,'The preview shows the end of the swipe');
  const wasted=f.records.filter(record=>record.aborted).reduce((sum,record)=>sum+record.received,0);
  assert.ok(wasted<158000,'Aborted transfers consumed '+Math.round(wasted/1000)+' kB');
  f.player.dispose();
});

test('a nearby sharp frame stays visible instead of switching to a blurry tile one pose ahead',async()=>{
  const f=swipeFixture([]);await flush();
  await f.resolve(0);f.player.render(3/8);await f.resolve(3);await f.resolve(-1);
  await f.time(80,Infinity);
  f.player.render(4/8);await f.settle();
  assert.equal(f.draws.at(-1).index,3);
  await f.resolve(4);
  assert.equal(f.draws.at(-1).index,4);
  f.player.dispose();
});

test('the preview uses its own crop in HD coordinates without shifting the exact image',async()=>{
  const f=swipeFixture([],{4:[11,12.5,695,844]});await flush();
  await f.resolve(0);await f.resolve(-1);
  const [x,y,width,height]=f.draws.at(-1).args;
  f.player.render(5/8);await f.settle();
  const preview=f.draws.at(-1);
  assert.equal(preview.index,-1);
  assert.deepEqual(preview.args.slice(4),[x+11*width/800,y+12.5*height/950,695*width/800,844*height/950]);
  await f.time(100,Infinity);
  f.player.render(4/8);await f.settle();await f.resolve(4);
  assert.deepEqual(f.draws.at(-1).args,[x,y,width,height]);
  f.player.dispose();
});

test('only the direct hero shares its original WebP and manifest with the still-image layer',async()=>{
  const manifest=swipeManifest(),presentations=[];
  const onPresent=(...args)=>presentations.push(args);
  const f=fixture({manifest,directScroll:true,lockProductSize:true,swipe:true,onPresent});
  await flush();await f.resolve(0);await f.resolve(-1);
  f.player.render(5/8);await f.settle();
  assert.equal(presentations.at(-1)[0],4);
  assert.equal(presentations.at(-1)[1]?.blob,null,'Tiles cannot serve as full-size images');
  await f.time(80,Infinity);f.player.render(4/8);await f.settle();await f.resolve(4);
  const [index,source]=presentations.at(-1);
  assert.equal(index,4);
  assert.equal(source.blob.index,4);
  assert.equal(source.dimensions,manifest);
  f.player.dispose();
  const other=fixture({manifest,onPresent});await flush();await other.resolve(0);
  assert.deepEqual(presentations.at(-1),[0]);
  other.player.dispose();
});

test('a broken preview releases the intro and falls back to individual frames',async()=>{
  const progress=[],f=swipeFixture(progress);await flush();
  assert.ok(f.pending.has(-1));await f.fail(-1);await f.resolve(0);
  assert.equal(progress.at(-1),1);
  await f.drain();f.player.render(1);await f.settle();
  assert.equal(f.draws.at(-1).index,8);assert.equal(f.errors.length,0);
  f.player.dispose();
});

test('a stuck preview cannot freeze a swipe after the visitor skips the intro',async()=>{
  const f=swipeFixture([]);await flush();
  await f.resolve(0);assert.ok(f.pending.has(-1));
  f.player.render(5/8);await f.settle();
  assert.ok(f.pending.has(5),'An exact frame can load while the preview is stalled');
  f.player.dispose();
});

test('the first pose becomes ready before compressed preloading completes',async()=>{
  const f=fixture();await flush();assert.deepEqual(f.records.map(r=>r.index),[0,1]);
  await f.resolve(0);await f.player.ready;assert.equal(f.readyCalls,1);assert.equal(f.draws.at(-1).index,0);
  assert.equal(f.canvas.width,600);assert.equal(f.canvas.height,750);assert.ok(f.pending.size<=4);f.player.dispose();
});

function desktopIntro(options={}){
  const progress=[];
  return {progress,f:fixture({compact:false,lockProductSize:true,cacheLimit:9,onPreload:v=>progress.push(v),...options})};
}

test('desktop paints immediately but gates the intro on six consecutive decoded poses',async()=>{
  const {f,progress}=desktopIntro({deferDecode:true});await flush();
  assert.deepEqual(f.records.map(r=>r.index),[0,1]);
  await f.resolve(0);assert.deepEqual(progress,[0],'Compressed bytes are not ready to draw');
  f.decodes.get(0)();await f.settle();
  assert.deepEqual(f.readyStates,[{preloading:true}]);await f.player.ready;
  assert.equal(f.draws[0].index,0);assert.equal(f.pending.size,4);
  for(const index of [2,3,4,5]){
    await f.resolve(index);f.decodes.get(index)();await f.settle();
  }
  assert.deepEqual(progress,[0,1/6],'The missing second frame still blocks the prefix');
  await f.resolve(1);f.decodes.get(1)();await f.settle();
  assert.deepEqual(progress,[0,1/6,1]);assert.equal(f.readyCalls,1);
  assert.ok(f.images.every(image=>!image.closed&&!image.decodeOptions));
  f.player.dispose();
});

test('desktop intro respects the existing decoded window and makes no extra requests',async()=>{
  for(const [count,cacheLimit] of [[100,9],[100,4],[2,9]]){
    const {f,progress}=desktopIntro({manifest:manifestFor(count),cacheLimit});await flush();await f.drain();
    const goal=Math.min(6,count,cacheLimit);
    assert.deepEqual(progress,Array.from({length:goal+1},(_,i)=>i/goal));
    assert.equal(f.records.length,Math.min(25,count));
    assert.equal(f.images.filter(image=>!image.closed).length,Math.min(count,cacheLimit));
    f.player.dispose();
  }
});

test('a desktop seek or secondary image failure releases the intro without a second wait',async()=>{
  for(const mode of ['seek','network','decode']){
    const nativeDecoder=mode==='decode'?async blob=>{if(blob.index===1)throw new Error('decode');return blob;}:undefined;
    const {f,progress}=desktopIntro({nativeDecoder});await flush();await f.resolve(0);
    if(mode==='network')await f.fail(1);
    if(mode==='decode')await f.resolve(1);
    if(mode!=='seek')assert.equal(progress.at(-1),1);
    f.player.render(.7);await f.resolve(69);
    assert.equal(f.draws.at(-1).index,69);
    f.player.render(0);await f.drain();
    assert.deepEqual(progress,[0,1/6,1]);assert.deepEqual(f.errors,[]);
    f.player.dispose();
  }
});

test('a non-zero start, compact view, swipe profile and product dialog skip desktop preloading',async()=>{
  for(const options of [{start:.7},{compact:true},{swipe:true},{lockProductSize:false,fixedScale:true}]){
    const {f,progress}=desktopIntro(options);
    f.player.render(options.start??0);await flush();await f.resolve(options.start?69:0);
    assert.deepEqual(f.readyStates,[{preloading:false}]);assert.deepEqual(progress,[]);
    f.player.dispose();
  }
});

test('a large cold seek immediately cancels speculative requests and prioritises the latest pose',async()=>{
  const f=fixture();await flush();f.player.render(.7);await flush();
  assert.ok(f.pending.has(69),'Latest exact pose starts without waiting for old transfers');
  assert.ok(f.records.slice(0,2).every(record=>record.aborted));
  f.player.render(.2);await flush();assert.ok(f.pending.has(20));
  await f.resolve(20);assert.equal(f.draws.at(-1).index,20);
  for(const record of f.records.filter(r=>r.aborted))record.resolve();await f.settle();
  assert.equal(f.draws.at(-1).index,20);assert.ok(f.pending.size<=4);f.player.dispose();
});

test('compressed lookahead is independent of the small decoded window and reused after a cold seek',async()=>{
  const f=fixture();await flush();await f.drain();
  assert.equal(f.records.length,25,'Only the first pose and 24 compressed lookahead frames load');
  assert.equal(f.images.filter(image=>!image.closed).length,6);
  assert.ok(!f.images.some(image=>image.index===10),'A future compressed frame is not decoded early');
  f.player.render(10/99);await f.settle();
  assert.equal(f.draws.at(-1).index,10,'A compressed cached pose decodes without waiting for network');
  assert.equal(f.records.filter(r=>r.index===10).length,1);
  assert.ok(f.images.filter(image=>!image.closed).length<=6);f.player.dispose();
});

test('draws coalesce to one RAF, choose the final requested pose and stop when idle',async()=>{
  const f=fixture();await flush();await f.drain();const before=f.draws.length;
  f.player.render(1/99);f.player.render(2/99);f.player.render(3/99);
  assert.equal(f.rafs.size,1);assert.equal(f.draws.length,before);
  await f.frame();assert.equal(f.draws.at(-1).index,3);assert.equal(f.draws.length,before+1);
  await f.frame();assert.equal(f.rafs.size,0);assert.equal(f.draws.length,before+1);assert.equal(f.maxRAF,1);f.player.dispose();
});

test('hidden resize redraws the cleared buffer on returning to the same pose',async()=>{
  const f=fixture();await flush();await f.resolve(0);f.setHidden(true);const before=f.draws.length;
  f.resize({width:300,height:400});await f.settle();assert.equal(f.draws.length,before);
  f.setHidden(false);await f.settle();assert.equal(f.draws.length,before+1);assert.equal(f.draws.at(-1).index,0);f.player.dispose();
});

test('hidden and offscreen states stop draws and queued work, then resume the latest pose',async()=>{
  const f=fixture();await flush();await f.resolve(0);f.setVisible(false);f.player.render(.9);const before=f.draws.length;
  for(const index of [...f.pending.keys()])await f.resolve(index);
  assert.equal(f.draws.length,before);assert.equal(f.pending.size,0);assert.equal(f.rafs.size,0);
  f.setVisible(true);await flush();assert.ok(f.pending.has(89));await f.resolve(89);
  assert.equal(f.draws.at(-1).index,89);f.player.dispose();
});

test('a failed prefetch retries when selected and reports a second failure without looping',async()=>{
  const f=fixture();await flush();await f.resolve(0);await f.fail(1);assert.equal(f.errors.length,0);
  f.player.render(1/99);await flush();assert.ok(f.pending.has(1));await f.fail(1);
  assert.equal(f.errors.length,1);const count=f.records.length;f.player.render(.8);await f.settle();assert.equal(f.records.length,count);f.player.dispose();
});

test('dispose cancels RAF and requests, and releases bitmaps whose decode finishes later',async()=>{
  const f=fixture({deferDecode:true});await flush();await f.resolve(0);assert.ok(f.decodes.has(0));
  f.player.dispose();f.decodes.get(0)();await f.settle();
  assert.equal(f.draws.length,0);assert.equal(f.rafs.size,0);assert.equal(f.pending.size,0);
  assert.ok(f.images.every(image=>image.closed));await assert.rejects(f.player.ready,{name:'AbortError'});
});

test('timeline transitions keep apparent scale continuous and rotation requests wrap',async()=>{
  const f=fixture({manifest:manifestFor(275,{timeline})});await flush();
  assert.ok(f.records.some(record=>record.index===0));await f.resolve(0);
  f.player.render(.699999);await f.settle();const closed=f.draws.at(-1);
  f.player.render(.70);await flush();assert.ok(f.pending.has(180));await f.resolve(180);const open=f.draws.at(-1);
  assert.equal(closed.index,0);assert.equal(open.index,180);
  assert.ok(Math.abs(closed.args[2]-open.args[2]*.86)<1e-6,'Opening pixels were already rendered at 86% scale');
  f.player.dispose();
});

test('versioned compressed fetches use the browser cache while legacy URLs revalidate normally',async()=>{
  for(const revision of [undefined,'new-render-sha']){
    const f=fixture({manifest:manifestFor(100,{revision})});await flush();const record=f.records[0];
    assert.equal(record.options.cache,revision?'force-cache':undefined);
    assert.equal(new URL(record.url).searchParams.get('v'),revision||null);f.player.dispose();
  }
});

test('fixed detail size is drawn atomically without CSS compensation',async()=>{
  const f=fixture({manifest:manifestFor(275,{timeline}),fixedScale:true});await flush();await f.resolve(0);
  const original=f.draws.at(-1);f.player.render(.6999);await f.settle();
  assert.equal(f.draws.at(-1).args[2],original.args[2]);
  f.player.render(.70);await flush();await f.resolve(180);
  assert.ok(Math.abs(f.draws.at(-1).args[2]*.86-original.args[2])<1e-9);f.player.dispose();
});

const invert=value=>{let low=0,high=1;for(let i=0;i<40;i++){const t=(low+high)/2,s=t*t*t*(10+t*(-15+6*t));if(s<value)low=t;else high=t;}return (low+high)/2*.68;};
test('late prefetch completions cannot reverse a forward gesture, including the closed-loop wrap',async()=>{
  const f=fixture({manifest:manifestFor(275,{timeline})});await flush();await f.resolve(0);
  f.player.render(invert(170/360));await flush();await f.resolve(170);await f.drain();
  const start=f.draws.length;
  for(let angle=171;angle<=190;angle++){
    f.player.render(invert(angle/360));await f.settle();
    for(const record of [...f.pending.values()].reverse())record.resolve();await f.settle();
  }
  let previous=170;
  for(const draw of f.draws.slice(start)){
    const coordinate=draw.index+(draw.index<90?180:0);
    assert.ok(coordinate>=previous,'Late work cannot make the product move backwards');previous=coordinate;
  }
  assert.equal(previous,190);
  const reverseStart=f.draws.length;
  for(let angle=189;angle>=170;angle--){
    f.player.render(invert(angle/360));await f.settle();
    for(const record of [...f.pending.values()].reverse())record.resolve();await f.settle();
  }
  previous=190;
  for(const draw of f.draws.slice(reverseStart)){
    const coordinate=draw.index+(draw.index<90?180:0);
    assert.ok(coordinate<=previous,'A deliberate reversal remains responsive through the wrap');previous=coordinate;
  }
  assert.equal(previous,170);f.player.dispose();
});

test('40 ms transfers sustain forward movement without backwards visual steps',async testContext=>{
  const f=fixture({manifest:manifestFor(275,{timeline})});f.player.render(.2);await flush();
  for(let time=0;time<=400;time+=10)await f.time(time);
  await f.player.ready;const start=f.draws.length;
  for(let tick=1;tick<=150;tick++){
    f.player.render(.2+.25*tick/150);await f.time(400+tick*1000/60);
  }
  const changes=f.draws.slice(start).filter((draw,index,array)=>!index||draw.index!==array[index-1].index);
  let previous=55,maximumStep=0;
  for(const draw of changes){
    let coordinate=draw.index;while(coordinate<previous-90)coordinate+=180;
    assert.ok(coordinate>=previous,'Monotonic input produces monotonic rotation');maximumStep=Math.max(maximumStep,coordinate-previous);previous=coordinate;
  }
  assert.ok(changes.length>=75,'The slow-network gesture keeps at least 30 visible changes per second ('+changes.length+')');
  testContext.diagnostic(changes.length+' monotonic changes / 2.5 s, '+changes.length/2.5+' per second, max '+maximumStep*2+' degrees');f.player.dispose();
});

test('one turn reduces visible angular steps at 60 Hz with 40 ms transfers',async testContext=>{
  async function gesture(turns){
    const f=fixture({manifest:manifestFor(275,{timeline:{...timeline,turns}})});
    f.player.render(.2);await flush();
    for(let time=0;time<=400;time+=10)await f.time(time);
    await f.player.ready;const start=f.draws.length;let previous=f.draws.at(-1).index,maximumStep=0;
    for(let tick=1;tick<=150;tick++){
      f.player.render(.2+.25*tick/150);await f.time(400+tick*1000/60);
    }
    const changes=f.draws.slice(start).filter((draw,index,array)=>!index||draw.index!==array[index-1].index);
    for(const draw of changes){
      let coordinate=draw.index;while(coordinate<previous-90)coordinate+=180;
      assert.ok(coordinate>=previous,'Late transfers cannot reverse the '+turns+' turn gesture');
      maximumStep=Math.max(maximumStep,coordinate-previous);previous=coordinate;
    }
    assert.equal(f.errors.length,0);f.player.dispose();return {count:changes.length,maximumStep};
  }
  const two=await gesture(2),one=await gesture(1);
  assert.ok(one.maximumStep<=1,'One-turn playback advances at most one 2-degree image per visible change');
  assert.ok(one.maximumStep<two.maximumStep,'Fewer turns reduce angular jumps under the same input and latency');
  assert.ok(one.count>=75,'One-turn playback sustains at least 30 changes per second');
  testContext.diagnostic('one turn: '+one.count+' changes/2.5s, max '+one.maximumStep*2+' degrees; two turns: max '+two.maximumStep*2+' degrees; no backwards steps');
});

test('40–80 ms decoders keep forward progress after their six-frame window moves on',async context=>{
  for(const decodeMs of [40,80]){
    const f=fixture({manifest:manifestFor(275,{timeline:{...timeline,turns:1}}),decodeMs});
    f.player.render(.2);await flush();for(let tick=0;tick<=48;tick++)await f.time(tick*1000/60,0);
    await f.player.ready;const start=f.draws.length;
    for(let tick=1;tick<=150;tick++){
      f.player.render(.2+.25*tick/150);await f.time(800+tick*1000/60,0);
    }
    const changes=f.draws.slice(start).filter((draw,index,array)=>!index||draw.index!==array[index-1].index);
    assert.ok(changes.length>=20,'A slow decoder must produce visible progress during the gesture');
    assert.ok(changes.every((draw,index)=>!index||draw.index>=changes[index-1].index),'Late images stay monotonic');
    const inFlight=[...f.decodes.values()].filter(complete=>!complete.done).length;
    assert.ok(inFlight<=1);assert.ok(f.images.filter(image=>!image.closed).length<=6+inFlight,'Useful late frames keep six cached images plus the one decoding job');
    context.diagnostic(decodeMs+' ms decoder: '+changes.length+' changes during the 2.5 s gesture');f.player.dispose();
  }
});

test('a completed old-direction decode cannot overwrite a reversed gesture',async()=>{
  const f=fixture({manifest:manifestFor(275,{timeline:{...timeline,turns:1}}),deferDecode:true});
  f.player.render(invert(30/180));await flush();await f.resolve(30);f.decodes.get(30)();await f.settle();
  await f.resolve(31);assert.ok(f.decodes.has(31));
  f.player.render(invert(29/180));await flush();await f.resolve(29);
  f.decodes.get(31)();await f.settle();assert.notEqual(f.draws.at(-1).index,31);
  assert.equal(f.images.find(image=>image.index===31).closed,true);
  f.decodes.get(29)();await f.settle();assert.equal(f.draws.at(-1).index,29);f.player.dispose();
});

test('resize immediately restores the displayed frame while an ambiguous new target is pending',async()=>{
  const f=fixture({manifest:manifestFor(275,{timeline:{...timeline,turns:1}})});await flush();await f.resolve(0);
  const before=f.draws.length;f.player.render(.34);f.resize({width:390,height:480});
  assert.equal(f.draws.length,before+1,'The resized buffer is restored before the next RAF or decode');
  assert.equal(f.draws.at(-1).index,0,'The visible product stays present while its new pose downloads');f.player.dispose();
});

test('compact decoding requests the actual display density instead of full HD pixels',async()=>{
  const f=fixture();f.resize({width:390,height:500});await flush();await f.resolve(0);
  assert.deepEqual(f.images[0].decodeOptions,{resizeWidth:585,resizeHeight:695,resizeQuality:'high'});
  assert.equal(f.canvas.width,585);f.player.dispose();
  const desktop=fixture({compact:false});await flush();await desktop.resolve(0);
  assert.equal(desktop.images[0].decodeOptions,undefined,'Desktop rendering retains its original source resolution');desktop.player.dispose();
});

test('Safari rejecting ImageBitmap resize options retries the same image without them',async()=>{
  const calls=[];
  const f=fixture({nativeDecoder:async (blob,options)=>{
    calls.push(options);if(options)throw new TypeError('Resize options unsupported');return {index:blob.index,close(){}};
  }});
  f.resize({width:390,height:500});await flush();await f.resolve(0);await f.player.ready;
  assert.deepEqual(calls,[{resizeWidth:585,resizeHeight:695,resizeQuality:'high'},undefined]);
  assert.equal(f.draws.at(-1).index,0);assert.equal(f.errors.length,0);
  await f.resolve(1);assert.deepEqual(calls,[{resizeWidth:585,resizeHeight:695,resizeQuality:'high'},undefined,undefined],'Following frames skip already-rejected resize options');f.player.dispose();
});

test('a browser ignoring ImageBitmap resize options still draws the complete visible image',async()=>{
  let calls=0;
  const f=fixture({nativeDecoder:async blob=>{calls++;return {index:blob.index,width:800,height:950,close(){}};}});
  f.resize({width:390,height:500});await flush();await f.resolve(0);await f.player.ready;
  assert.equal(calls,1);assert.equal(f.readyCalls,1);assert.equal(f.errors.length,0);
  const draw=f.draws.at(-1);assert.equal(draw.index,0);assert.equal(draw.args[2],585);
  assert.ok(Math.abs(draw.args[3]-585*950/800)<1e-9,'Unresized Safari output keeps the full source proportions');f.player.dispose();
});

test('shared 5 Mbps transfers cannot starve cold, forward or reverse mobile gestures',async context=>{
  for(const mode of ['cold','forward','reverse']){
    const f=fixture({manifest:manifestFor(275,{timeline:{...timeline,turns:1},revision:'shared-pipe'}),decodeMs:80,bandwidthMbps:5,cacheResponses:true});
    f.player.render(.2);await flush();const origin=mode==='cold'?0:800;
    if(origin)for(let tick=0;tick<=48;tick++)await f.time(tick*1000/60,80);
    const start=f.draws.length;
    for(let tick=1;tick<=150;tick++){
      const p=mode==='reverse'?(tick<=75?.2+.25*tick/75:.45-.25*(tick-75)/75):.2+.25*tick/150;
      f.player.render(p);await f.time(origin+tick*1000/60,80);
    }
    const gesture=f.draws.slice(start).filter((draw,index,array)=>!index||draw.index!==array[index-1].index);
    // Clocked ImageBitmap jobs and shared body bytes both compete while input
    // keeps moving; cancelled bytes never return to the connection budget.
    assert.ok(gesture.length>=5,mode+' must keep displaying useful completed transfers');
    const stamps=[origin,...gesture.map(draw=>draw.time),origin+2500];
    const maximumGap=Math.max(...stamps.slice(1).map((time,index)=>time-stamps[index]));
    assert.ok(maximumGap<750,mode+' must not freeze for seconds while targets keep changing');
    if(mode==='cold')assert.ok(f.readyCalls>0&&f.draws[0].time<=600,'A moving cold target must not block first readiness');
    const beforeSettleReads=f.cacheReads,finalProgress=mode==='reverse'?.2:.45;f.player.render(finalProgress);
    for(let tick=1;tick<=120;tick++)await f.time(origin+2500+tick*1000/60,80);
    assert.equal(f.draws.at(-1).index,mode==='reverse'?28:141,'The held final target settles exactly');
    assert.ok(f.cacheReads-beforeSettleReads<=64,'A full warm compressed cache must settle with finite speculative work');
    assert.equal(f.errors.length,0);context.diagnostic(mode+': '+gesture.length+' visible changes over shared5Mbps');f.player.dispose();
  }
});

test('a fast swipe draws the closest compressed WebP on the way to an uncached target',async()=>{
  const f=fixture({directScroll:true,lockProductSize:true});
  await flush();await f.drain();
  // The target is beyond both the six decoded poses and the 17 compressed neighbours.
  f.player.render(70/99);await f.settle();
  assert.ok(f.pending.has(70));
  assert.equal(f.draws.at(-1).index,17,'Move immediately while the requested image downloads');
  await f.resolve(70);await f.drain();
  f.player.render(26/99);await f.settle();
  assert.equal(f.draws.at(-1).index,56,'Use the nearest cached pose on the return path without overshooting');
  await f.resolve(26);
  assert.equal(f.draws.at(-1).index,26);
  f.player.dispose();
});

test('a phone keeps only the displayed WebP offscreen, even when a pending decode finishes late',async()=>{
  const f=fixture({directScroll:true,lockProductSize:true,deferDecode:true});
  await flush();
  for(const index of [0,1,2]){
    await f.resolve(index);
    if(index!==2){f.decodes.get(index)();await f.settle();}
  }
  f.setVisible(false);
  f.decodes.get(2)();await f.settle();
  assert.deepEqual(f.images.filter(image=>!image.closed).map(image=>image.index),[0]);
  f.resize({width:370,height:600});
  f.player.render(2/99);f.setVisible(true);await f.settle();
  assert.equal(f.draws.at(-1).index,0,'The last frame still covers the resized canvas');
  f.decodes.get(2)();await f.settle();
  assert.equal(f.draws.at(-1).index,2);
  assert.equal(f.records.filter(record=>record.index===2).length,1,'Resume from the compressed cache');
  f.player.dispose();
});

test('the mobile WebP cache shrinks for the tall spoon poses when resize options are ignored',async()=>{
  const crops=Array.from({length:50},(_,i)=>i<20?[0,0,700,894]:[0,0,1400,2130]);
  const images=[];
  const f=fixture({manifest:manifestFor(50,{width:1560,height:2470,crops}),
    directScroll:true,cacheLimit:10,lockProductSize:true,nativeDecoder:async blob=>{
      const [,,width,height]=crops[blob.index];
      const image={index:blob.index,width,height,close(){this.closed=true;}};
      images.push(image);return image;
    }});
  await flush();await f.drain();
  assert.equal(images.filter(image=>!image.closed).length,10,'Compact rotations keep the configured window');
  f.player.render(30/49);await f.drain();
  assert.equal(f.draws.at(-1).index,30);
  const retained=images.filter(image=>!image.closed).reduce((sum,image)=>sum+image.width*image.height*4,0);
  assert.ok(retained<=36*1024*1024,'Tall WEBP frames retained '+Math.round(retained/1024/1024)+' MiB');
  f.player.render(29/49);await f.settle();
  assert.equal(f.draws.at(-1).index,29,'The previous pose is available for a small reversal');
  f.player.dispose();
});

test('a slow mobile link keeps showing new WebP poses on a fast swipe and reversal',async context=>{
  const framing={productLock:{uprightTurn:true,left:.5,right:.5,top:.8,bottom:.8,
    frames:Array.from({length:heroTurnFrames},()=>[400,476.5,500])}};
  const f=fixture({manifest:manifestFor(heroTurnFrames,{framing}),cacheLimit:10,
    lockProductSize:true,directScroll:true,bandwidthMbps:5,transferBytes:107000,decodeMs:24,cacheResponses:true});
  await flush();
  for(let tick=0;tick<=40;tick++)await f.time(tick*1000/60,50);
  const start=f.draws.length;
  for(let tick=1;tick<=120;tick++){
    f.player.render(3*Math.min(tick,120-tick)/(heroTurnFrames-1));
    await f.time((40+tick)*1000/60,50);
  }
  const draws=f.draws.slice(start);
  const times=[40*1000/60,...draws.map(draw=>draw.time),160*1000/60];
  const gap=Math.max(...times.slice(1).map((time,index)=>time-times[index]));
  context.diagnostic(draws.length+' visible poses on 5 Mbps, largest gap '+Math.round(gap)+' ms');
  assert.ok(gap<650,'A swipe must not stall while downloads share a limited connection');
  assert.equal(draws.at(-1).index,0);
  f.player.dispose();
});

test('phone hero keeps the upright WebP sequence moving during a cold gesture',async context=>{
  const end=heroTurnFrames-1;
  const framing={productLock:{uprightTurn:true,left:.5,right:.5,top:.8,bottom:.8,
    frames:Array.from({length:heroTurnFrames},()=>[400,476.5,500])}};
  const f=fixture({
    manifest:manifestFor(heroTurnFrames,{revision:'iphone-cadence',framing}),
    lockProductSize:true,directScroll:true,bandwidthMbps:24,transferBytes:66500,decodeMs:12,
    cacheResponses:true
  });
  f.player.render(25/end);
  await flush();
  assert.equal(f.pending.size,2,'Keep initial load small');
  for(let tick=0;tick<=36;tick++)await f.time(tick*1000/60,42);
  await f.player.ready;
  const start=f.draws.length;
  for(let tick=1;tick<=60;tick++){
    f.player.render((25+tick*2)/end);
    await f.time(600+tick*1000/60,42);
    assert.ok(f.pending.size<=4);
  }
  const draws=f.draws.slice(start);
  const worstGap=Math.max(...draws.slice(1).map((draw,index)=>draw.time-draws[index].time));
  context.diagnostic(draws.length+' visible poses, largest gap '+Math.round(worstGap)+' ms');
  assert.ok(draws.length>=28);
  assert.ok(worstGap<100);
  assert.ok(draws.every((draw,index)=>!index||draw.index>draws[index-1].index));
  for(let tick=61;tick<=90;tick++)await f.time(600+tick*1000/60,42);
  assert.equal(f.draws.at(-1).index,145);
  f.player.dispose();
});

test('Retina hero uses a larger drawing buffer without changing its CSS size',async()=>{
  const f=fixture({lockProductSize:true,pixelDensityLimit:2});
  await flush();
  f.resize({width:402,height:874});
  assert.equal(f.canvas.width,804);
  assert.equal(f.canvas.height,1748);
  await f.resolve(0);
  assert.equal(f.draws.at(-1).index,0);
  f.player.dispose();
});


test('cropped transparent frames draw at their original coordinates without rescaling the product',async()=>{
  const crop=[80,125,420,510];
  const full=fixture({manifest:manifestFor(3)});
  const cropped=fixture({manifest:manifestFor(3,{crops:[[0,0,800,950],crop,[0,0,800,950]]})});
  for(const f of [full,cropped]){await flush();await f.resolve(0);f.player.render(.5);await f.resolve(1);}
  const [x,y,w,h]=full.draws.at(-1).args;
  const [cx,cy,cw,ch]=cropped.draws.at(-1).args;
  const expected=[x+crop[0]*w/800,y+crop[1]*h/950,crop[2]*w/800,crop[3]*h/950];
  for(const [i,value] of [cx,cy,cw,ch].entries())assert.ok(Math.abs(value-expected[i])<1e-8);
  for(const f of [full,cropped])f.player.dispose();
});
