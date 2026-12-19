const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {heroFrameProgress,heroFrameCount,heroTurnFrames,heroTurnAngles,heroGestureAtFrame,heroGestureReveal}=require('../hero-dec01/hero-motion.js');
const {placeProductFrame}=require('../hero-dec01/sequence-framing.js');
const source=fs.readFileSync(require('node:path').resolve(__dirname,'../loading.js'),'utf8').replace(/^import .*?;\r?\n/gm,'');
function arrive(width=390,coarse=false,search='',dataSaver=false,reduce=false,{stageSize=[width*.68,700],dpr=2,profile={},intro,detail}={}){
  const calls=[],events={};
  const classes=new Set(),stage={clientWidth:stageSize[0],clientHeight:stageSize[1],dataset:{progress:'.3'},classList:{add:v=>classes.add(v),remove:v=>classes.delete(v),toggle(v,on){if(on)classes.add(v);else classes.delete(v);}},setAttribute(){}};
  const button={hidden:true,addEventListener(name,fn){events.retry=fn;}};
  const canvas={dataset:{},hidden:false,cloneNode(){return {dataset:{...this.dataset},hidden:this.hidden,cloneNode:this.cloneNode,replaceWith:this.replaceWith};},replaceWith(next){this.replacedBy=next;}};
  const headings=['open','plunge','savor'].map(gestureTitle=>{
    const values={};
    return {dataset:{gestureTitle},hidden:true,values,style:{setProperty(name,value){values[name]=value;}}};
  });
  const status={textContent:''},scene={dataset:{},style:{setProperty(){}},querySelectorAll:()=>headings};
  const host={children:[],classList:{toggle(){}},replaceChildren(){this.children=[];},append(node){this.children.push(node);}};
  const hint={};
  const document={body:intro?.body??{dataset:{}},createElement:tag=>({tag,style:{},listeners:{},setAttribute(){},addEventListener(name,fn){this.listeners[name]=fn;},setPointerCapture(){}}),querySelector:selector=>({'#scene':scene,'#hero-detail':detail?.image,'#product-stage':stage,'#poster':{src:'poster.webp'},'#pot':canvas,'#retry-3d':button,'#scene-status':status,'#dialog-visual':host,'.drag-hint':hint})[selector]};
  const createRenderedSequence=options=>{const record={...options,poses:[]};calls.push(record);return {ready:Promise.resolve(),render:p=>record.poses.push(p),dispose(){record.disposed=true;}};};
  const createScrollPlayhead=({onProgress})=>({set:onProgress,suspend(){},resume(){}});
  const media={matches:reduce,addEventListener(n,f){events['reduce:'+n]=f;}};
  new Function('document','window','addEventListener','matchMedia','innerWidth','createRenderedSequence','createDetailSequence','createScrollPlayhead','heroFrameProgress','heroFrameCount','heroGestureAtFrame','heroGestureReveal','placeProductFrame','createHeroDetail',source)(document,{location:{search},navigator:{connection:{saveData:dataSaver},...profile},devicePixelRatio:dpr,TiratitiLoading:intro?.controller},(n,f)=>events[n]=f,
    q=>q.includes('reduce')?media:{matches:coarse},width,createRenderedSequence,createRenderedSequence,createScrollPlayhead,heroFrameProgress,heroFrameCount,heroGestureAtFrame,heroGestureReveal,placeProductFrame,detail?.create);
  return {calls,events,canvas,stage,scene,headings,classes,button,status,host,hint,media};
}

function openIntro({hash='',reduce=false,type='navigate',time=0}={}){
  const html=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
  const script=html.match(/<script id="intro-controller">([\s\S]*?)<\/script>/)?.[1]??'';
  const timers=new Map(),events={},body={dataset:{}},window={};
  const listen=(name,fn)=>{events[name]=fn;};
  const bar={style:{setProperty(){}},setAttribute(key,value){this[key]=value;}};
  const panel={hidden:true,querySelector:key=>key==='[role="progressbar"]'?bar:null,addEventListener:listen};
  let id=0;
  const advance=ms=>{
    const end=time+ms;
    for(;;){
      const next=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next||next[1].at>end)break;
      timers.delete(next[0]);time=next[1].at;next[1].fn();
    }
    time=end;
  };
  require('node:vm').runInNewContext(script,{
    window,location:{hash},scrollY:0,matchMedia:()=>({matches:reduce}),Event,
    document:{body,getElementById:()=>panel,dispatchEvent:event=>{events[event.type]=(events[event.type]||0)+1;}},
    performance:{now:()=>time,getEntriesByType:()=>[{type}]},
    setTimeout(fn,delay){timers.set(++id,{fn,at:time+delay});return id;},clearTimeout:key=>timers.delete(key),
    addEventListener:listen,removeEventListener:name=>delete events[name]
  });
  return {advance,panel,bar,events,body,controller:window.TiratitiLoading};
}

test('arrival waits for both the light transfer and a real first video frame, in either order',()=>{
  for(const first of ['frame','transfer']){
    const intro=openIntro(),player=arrive(390,true,'',false,false,{intro}).calls[0];
    assert.equal(intro.panel.hidden,false);
    player.onPreload?.(.4);
    assert.ok(Number(intro.bar['aria-valuenow'])>0&&Number(intro.bar['aria-valuenow'])<100);
    const frame=()=>player.onReady({backend:'video'}),transfer=()=>player.onPreload(1);
    (first==='frame'?frame:transfer)();intro.advance(1300);
    assert.equal(intro.body.dataset.loadingState,'intro');
    (first==='frame'?transfer:frame)();intro.advance(350);
    assert.equal(intro.panel.hidden,true);
    assert.equal(intro.body.dataset.loadingState,'ready');
  }
});

test('an almost instant first frame and buffer need no minimum wait, a visible intro keeps its short fade',()=>{
  for(const [time,elapsed,release] of [[0,120,120],[0,325,620],[400,120,120],[2300,210,450]]){
    const intro=openIntro({time}),player=arrive(390,true,'',false,false,{intro}).calls[0];
    intro.advance(elapsed);
    player.onPreload(1);player.onReady({backend:'video'});
    intro.advance(0);
    if(elapsed<release)assert.equal(intro.body.dataset.loadingState,'intro');
    intro.advance(release-elapsed);
    assert.equal(intro.body.dataset.loadingState,'ready');
    assert.equal(intro.panel.hidden,elapsed<180);
    intro.advance(250);
    assert.equal(intro.events['tiratiti-intro-end'],1);
  }
});

test('the intro is automatic, with a progress bar and no skip control',()=>{
  const html=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
  const panel=html.slice(html.indexOf('<div id="brand-intro"'),html.indexOf('<script id="intro-controller">'));
  assert.match(panel,/role="progressbar"/);
  assert.doesNotMatch(panel,/<button\b|<a\b|Passer/i);
  const intro=openIntro();
  intro.advance(400);
  assert.equal(intro.events.click,undefined);
  intro.events.keydown({key:'Escape'});
  assert.equal(intro.body.dataset.loadingState,'intro');
  intro.controller.progress(1);intro.controller.ready(true);
  intro.advance(600);
  assert.equal(intro.panel.hidden,true);
});

test('native scrolling and Tab never leave the page or keyboard focus hidden behind a slow intro',()=>{
  for(const key of ['scroll','Tab']){
    const intro=openIntro();
    intro.advance(225);
    if(key==='scroll')intro.events.scroll();else intro.events.keydown({key});
    assert.equal(intro.body.dataset.loadingState,'ready');
    intro.advance(250);
    assert.equal(intro.panel.hidden,true);
    intro.controller.ready(true);intro.controller.progress(1);intro.advance(3000);
    assert.equal(intro.events['tiratiti-intro-end'],1);
  }
});

test('the intro opens the page within three seconds even if application scripts never run',()=>{
  const intro=openIntro({time:600});
  assert.equal(intro.panel.hidden,false);
  intro.advance(2400);
  assert.equal(intro.panel.hidden,true);
  assert.equal(intro.body.dataset.loadingState,'ready');
  assert.equal(intro.events['tiratiti-intro-end'],1);
});

test('direct links, history restoration and reduced motion skip the intro entirely',()=>{
  for(const options of [{hash:'#parfums'},{hash:'#nous-contacter'},{type:'back_forward'},{reduce:true},{time:3100}]){
    const intro=openIntro(options);
    assert.equal(intro.panel.hidden,true);assert.equal(intro.body.dataset.loadingState,'ready');
  }
});

test('error, image fallback and reduced motion release the page without a complete video transfer',()=>{
  for(const action of ['error','images','reduce']){
    const intro=openIntro(),f=arrive(390,true,'',false,false,{intro}),player=f.calls[0];
    assert.equal(intro.panel.hidden,false);
    if(action==='error')player.onError();
    if(action==='images'){player.onFallback();player.onReady({backend:'images'});}
    if(action==='reduce'){f.media.matches=true;f.events['reduce:change']();}
    intro.advance(1100);
    assert.equal(intro.panel.hidden,true,action);
    player.onPreload(1);player.onReady({backend:'video'});
    assert.equal(intro.body.dataset.loadingState,'ready');
  }
});

test('weak phones and large high-density displays avoid excessive canvas buffers',()=>{
  const low=arrive(390,true,'',false,false,{profile:{deviceMemory:2},dpr:3}).calls[0];
  assert.ok(low.pixelDensityLimit<=2);
  assert.ok(low.videoManifestUrl,'Keep the lightweight video path on modest phones');
  const tablet=arrive(1024,true,'',false,false,{stageSize:[1024,1366],dpr:3}).calls[0];
  assert.ok(1024*1366*tablet.pixelDensityLimit**2<2800000);
});

test('a phone using the WebP preview also waits for its transfer and first pose',()=>{
  const intro=openIntro(),f=arrive(390,true,'',false,false,{intro}),player=f.calls[0];
  assert.equal(player.imageProfile.swipe,true);
  player.onPreload(0);player.onReady({backend:'images',preloading:true});
  intro.advance(1000);assert.equal(intro.panel.hidden,false);
  player.onPreload(1);intro.advance(350);assert.equal(intro.panel.hidden,true);
});

test('switching from an unsupported video to WebP waits for the new transfer',()=>{
  const intro=openIntro(),f=arrive(390,true,'',false,false,{intro}),player=f.calls[0];
  player.onPreload(1);player.onFallback();player.onPreload(0);
  player.onReady({backend:'images',preloading:true});
  intro.advance(900);
  assert.equal(intro.panel.hidden,false);
  player.onPreload(1);intro.advance(350);
  assert.equal(intro.panel.hidden,true);
});

test('the animation keeps its initial canvas visible while the poster image is missing',()=>{
  const {calls,classes}=arrive();
  calls[0].onReady({backend:'video'});
  assert.ok(classes.has('poster-pending'));
});
test('phone arrival automatically uses the sharp rendered animation, without importing real-time 3D',()=>{
  const f=arrive();assert.equal(f.calls.length,1);assert.equal(f.calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=sharp-16');
  assert.equal(f.calls[0].pixelDensityLimit,3);
  assert.deepEqual(f.calls[0].poses,[heroFrameProgress(.3,true)]);assert.doesNotMatch(source,/import\(.*scene\.js/);
  f.calls[0].onReady();assert.ok(f.classes.has('loaded'));assert.equal(f.button.hidden,true);
});

test('the canvas is fixed to the poster and uses a bounded mobile decode cache',()=>{
  const phone=arrive(844,true),desktop=arrive(844,false);
  assert.equal(phone.calls[0].productPoster.src,'poster.webp');
  assert.equal(phone.calls[0].lockProductSize,true);
  assert.equal(phone.calls[0].directScroll,true);
  assert.equal(phone.calls[0].videoManifestUrl,'assets/hero-hd-video/manifest-fluide.json?v=p1-1');
  assert.equal(desktop.calls[0].videoManifestUrl,undefined);
  assert.equal(phone.calls[0].cacheLimit,10);assert.equal(desktop.calls[0].cacheLimit,9);
  // M5 : the desktop image player shows at most 1.5 physical pixels per CSS pixel ; 500 px poses are enough up to
  // 520 physical pixels across the can, 650 px poses beyond (and always on phones).
  assert.equal(phone.calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=sharp-16');
  assert.equal(desktop.calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=sharp-16');
  assert.equal(arrive(1440,false,'',false,false,{stageSize:[979,684],dpr:2}).calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=sharp-16');
  assert.equal(arrive(2560,false,'',false,false,{stageSize:[1741,1094],dpr:2}).calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=sharp-16');
  assert.equal(arrive(844,false,'?motion=hd').calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=sharp-16');
  assert.equal(arrive(2560,false,'?motion=sd',false,false,{stageSize:[1741,1094],dpr:2}).calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=sharp-16');
  assert.equal(arrive(390,true,'?motion=sd').calls[0].pixelDensityLimit,1.5);
  assert.equal(arrive(390,true,'',true).calls[0].pixelDensityLimit,1.5);
  phone.events['tiratiti-flavor']({detail:{flavor:'classique'}});
  assert.equal(phone.calls[1].manifestUrl,'assets/rendered-one-turn-mobile/manifest.json');
});

test('the shared detail sequence ships every reachable angle with its alpha channel',()=>{
  const root=path.resolve(__dirname,'..'),folder='assets/rendered-one-turn/';
  const detail=JSON.parse(fs.readFileSync(path.join(root,folder,'manifest.json')));
  const published=JSON.parse(fs.readFileSync(path.join(root,'public-files.json')));
  assert.equal(detail.closureRotationDegrees,180);
  for(const frame of detail.frames.slice(0,detail.timeline.rotationFrames)){
    assert.ok(published.includes(folder+frame));
    const bytes=fs.readFileSync(path.join(root,folder,frame));
    assert.equal(bytes.toString('ascii',12,16),'VP8X');assert.ok(bytes[20]&16);
  }
});
test('scroll seeks both ways and reduced motion holds the closed pose',()=>{
  const f=arrive(1500);assert.equal(f.calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=sharp-16');
  f.events['tiratiti-scroll']({detail:{progress:.95,reduced:false}});
  f.events['tiratiti-scroll']({detail:{progress:.1,reduced:false}});
  f.events['tiratiti-scroll']({detail:{progress:.7,reduced:true}});
  assert.deepEqual(f.calls[0].poses,[.3,.95,.1,0].map(heroFrameProgress));
});
test('a failed animation preserves the poster and retry starts a new player',()=>{
  const f=arrive();f.calls[0].onReady();f.calls[0].onError(new Error('offline'));
  assert.equal(f.classes.has('loaded'),false);assert.equal(f.button.hidden,false);
  f.events.retry();assert.equal(f.calls.length,2);assert.equal(f.calls[0].disposed,true);
});
test('the detail rotates immediately in both directions and wraps while staying closed',()=>{
  const f=arrive();f.events['tiratiti-flavor']({detail:{flavor:'classique'}});
  const detail=f.host.children[1],poses=f.calls[1].poses;
  detail.listeners.keydown({key:'ArrowLeft',preventDefault(){}});
  assert.ok(poses.at(-1)>0&&poses.at(-1)<=.68,'Left must turn from the initial pose');
  detail.listeners.keydown({key:'ArrowRight',preventDefault(){}});
  assert.ok(Math.abs(poses.at(-1))<1e-5,'Opposite arrow returns to initial pose');
  for(let i=0;i<44;i++)detail.listeners.keydown({key:'ArrowRight',preventDefault(){}});
  assert.ok(poses.every(p=>p>=0&&p<=.68),'Opening is never selected');
  assert.ok(poses.at(-1)<.68,'Multiple turns do not stick at the end');
});

test('a 150 pixel drag covers a quarter of the one-turn detail loop',()=>{
  const f=arrive();f.events['tiratiti-flavor']({detail:{flavor:'classique'}});
  const detail=f.host.children[1],poses=f.calls[1].poses;
  detail.listeners.pointerdown({clientX:0,pointerId:1});
  detail.listeners.pointermove({clientX:150});
  const t=poses.at(-1)/.68,turn=t*t*t*(10+t*(-15+6*t));
  assert.ok(Math.abs(turn-.25)<1e-6,'The one-turn detail uses 600 pixels per full turn');
  detail.listeners.pointerup();
});


test('the opening poster returns only at the start, with the lifted spoon held at the end',()=>{
  const f=arrive(),player=f.calls[0];
  player.onPresent(0);player.onReady();assert.equal(f.classes.has('is-moving'),false);
  player.onPresent(1);assert.equal(f.classes.has('is-moving'),true);
  player.onPresent(heroFrameCount-1);assert.equal(f.classes.has('is-moving'),true);
  player.onPresent(heroFrameCount-2);assert.equal(f.classes.has('is-moving'),true);
  player.onPresent(0);assert.equal(f.classes.has('is-moving'),false);
});

test('gesture visibility and Décapsule follow the presented frames without overriding scroll gradients',()=>{
  const {scene,headings,calls}=arrive(), player=calls[0];
  const visible=()=>headings.filter(heading=>!heading.hidden).map(heading=>heading.dataset.gestureTitle);
  const frames=require('../assets/hero-hd/manifest.json').frames;
  const present=(name,expected)=>{
    const index=frames.indexOf(name);
    assert.ok(index>=0);
    player.onPresent(index);
    assert.equal(scene.dataset.gesture,expected);
  };
  const all=['open','plunge','savor'];
  const white=title=>headings[title].values['--gesture-reveal'];
  assert.deepEqual(visible(),[]);
  present('t000.webp',undefined);
  assert.equal(white(0),0);
  assert.deepEqual(visible(),all);
  present('g076.webp','open');
  present('g087.webp','open');
  assert.ok(white(0)>0&&white(0)<1);
  headings[1].values['--gesture-reveal']=.5;
  headings[2].values['--gesture-reveal']=.2;
  present('g135.webp','plunge');
  present('g145.webp','plunge');
  assert.deepEqual(visible(),all);
  assert.equal(white(0),1);
  assert.equal(white(1),.5);
  assert.ok(headings.every(heading=>!Object.hasOwn(heading.values,'--gesture-leave')));
  present('g160.webp','plunge');
  assert.deepEqual(visible(),all);
  present('g185.webp','plunge');
  assert.equal(white(2),.2);
  present('g194.webp','savor');
  assert.equal(white(2),.2);
  assert.deepEqual(visible(),all);
  present('g200.webp','savor');
  assert.deepEqual(visible(),all);
  assert.equal(white(0),1);
  present('g193.webp','plunge');
  assert.deepEqual(visible(),all);
  present('g134.webp','open');
  assert.equal(white(0),1);
  assert.deepEqual([white(1),white(2)],[.5,.2]);
  player.onFallback({keptFrame:true});assert.equal(scene.dataset.gesture,'open');
  player.onFallback();assert.equal(scene.dataset.gesture,undefined);assert.deepEqual(visible(),[]);
  present('g194.webp','savor');
  player.onError();assert.equal(scene.dataset.gesture,undefined);assert.deepEqual(visible(),[]);
});

test('iPhone prefers the indexed AVC with the exact rendered images as a fallback',()=>{
  const trial=arrive(),player=trial.calls[0];
  assert.equal(player.videoManifestUrl,'assets/hero-hd-video/manifest-fluide.json?v=p1-1');
  assert.equal(player.manifestUrl,'assets/hero-hd/manifest.json?v=sharp-16');
  assert.equal(arrive(393,true,'?lecteur=video').calls[0].videoManifestUrl,'assets/hero-hd-video/manifest.json?v=p1-1');
  assert.equal(arrive(393,true,'?lecteur=images').calls[0].videoManifestUrl,undefined);
  assert.equal(arrive(393,true,'?lecteur=hd').calls[0].videoManifestUrl,undefined);
  assert.equal(arrive(393,true,'?motion=sd').calls[0].videoManifestUrl,undefined);
  player.onPresent(10);player.onReady();assert.ok(trial.classes.has('is-moving'));
  player.onFallback();assert.equal(trial.classes.has('loaded'),false);assert.equal(trial.classes.has('is-moving'),false);
  const replacement={dataset:{}};
  player.onCanvas(replacement);player.onPresent(10);player.onReady();
  assert.equal(replacement.dataset.renderMode,'blender');assert.ok(trial.classes.has('is-moving'));
});

test('the HD hero turns once upright, returns to the first image, then plays the gesture to its final pose',()=>{
  const root=path.resolve(__dirname,'..');
  const published=JSON.parse(fs.readFileSync(path.join(root,'public-files.json')));
  for(const folder of ['assets/hero-hd/','assets/hero-hd-sd/']){
    const manifest=JSON.parse(fs.readFileSync(path.join(root,folder+'manifest.json')));
    assert.equal(manifest.frames.length,heroFrameCount);
    // P1 (01/12) : poses tous les 2 degres (t000..t179), plus 6 poses de fin de tour nommees par leur angle (t351, t353, ... t35925)
    const turn=heroTurnAngles.slice(0,-1).map(angle=>'t'+(angle%2?String(angle).replace('.',''):String(angle/2).padStart(3,'0'))+'.webp');
    assert.equal(turn.length,heroTurnFrames-1);
    assert.deepEqual(manifest.frames.slice(0,heroTurnFrames),[...turn,turn[0]]);
    const gesture=Array.from({length:heroFrameCount-heroTurnFrames},(_,i)=>'g'+String(76+i).padStart(3,'0')+'.webp');
    assert.deepEqual(manifest.frames.slice(heroTurnFrames),gesture,'Blender frames 76 to 225, without gaps');
    assert.equal(manifest.sharedPrefix,undefined);
    assert.equal(manifest.timeline,undefined);
    assert.equal(manifest.framing.productLock.uprightTurn,true);
    assert.equal(manifest.framing.productLock.frames.length,heroFrameCount);
    const [x,y,d]=manifest.framing.productLock.frames[0];
    assert.ok(manifest.framing.productLock.frames.every(frame=>frame[0]===x&&frame[1]===y&&frame[2]===d),
      'Every pose is normalised on one exact can anchor');
    assert.ok(published.includes(folder+'manifest.json'));
  }
  // The product detail dialog keeps its own turn.
  assert.ok(published.includes('assets/rendered-one-turn/manifest.json'));
});

test('reduced motion keeps the poster without creating a player, and follows a later change of the setting',()=>{
  // M4 (19/11) : base-reduced.json montrait le lecteur video cree et 3 fragments (0,26 Mo) charges pour une affiche statique.
  const f=arrive(390,true,'',false,true);
  assert.equal(f.calls.length,0,'No player and no download in reduced motion');
  assert.equal(f.canvas.hidden,true);assert.equal(f.status.textContent,'');assert.equal(f.button.hidden,true);
  f.events.online();assert.equal(f.calls.length,0);
  f.media.matches=false;f.events['reduce:change']();
  assert.equal(f.calls.length,1,'Motion allowed again starts the animation');assert.equal(f.canvas.hidden,false);
  f.calls[0].onReady();assert.ok(f.classes.has('loaded'));
  f.media.matches=true;f.events['reduce:change']();
  assert.ok(f.calls[0].disposed);assert.equal(f.classes.has('loaded'),false);assert.equal(f.canvas.hidden,true);
  f.calls[0].onReady();assert.equal(f.classes.has('loaded'),false,'A late callback of the stopped player is ignored');
});

test('M14: every new start of the hero gets a fresh canvas (retry button, back online)',()=>{
  const f=arrive();const first=f.calls[0];
  assert.equal(first.canvas,f.canvas,'The first start uses the page canvas');
  const c2d=f.canvas.cloneNode();c2d.dataset={};first.onCanvas(c2d);
  first.onError();assert.equal(f.button.hidden,false);
  f.events.retry();
  assert.notEqual(f.calls[1].canvas,c2d,'The retry does not reuse the 2D canvas of the image player');
  assert.equal(c2d.replacedBy,f.calls[1].canvas);assert.equal(f.calls[1].canvas.dataset.frame,undefined);
  f.calls[1].onError();f.events.online();
  assert.notEqual(f.calls[2].canvas,f.calls[1].canvas);
});

test('the compact published sequence preserves every authored pose and transparent product edge',()=>{
  const root=path.resolve(__dirname,'..'),folder='assets/rendered-one-turn-mobile/';
  const hd=JSON.parse(fs.readFileSync(path.join(root,'assets/rendered-one-turn/manifest.json')));
  const mobile=JSON.parse(fs.readFileSync(path.join(root,folder,'manifest.json')));
  const published=JSON.parse(fs.readFileSync(path.join(root,'public-files.json')));
  assert.equal(mobile.width,640);assert.equal(mobile.height,760);
  assert.deepEqual(mobile.frames,hd.frames);assert.deepEqual(mobile.timeline,hd.timeline);
  assert.equal(mobile.closureRotationDegrees,180);assert.notEqual(mobile.revision,hd.revision);
  let mobileBytes=0,hdBytes=0;
  for(const frame of mobile.frames){
    assert.ok(published.includes(folder+frame),'Every mobile pose is included in the deployment');
    const bytes=fs.readFileSync(path.join(root,folder,frame));mobileBytes+=bytes.length;
    hdBytes+=fs.statSync(path.join(root,'assets/rendered-one-turn',frame)).size;
    assert.equal(bytes.toString('ascii',12,16),'VP8X');assert.ok(bytes[20]&16,'Alpha stays present');
    assert.equal(bytes.readUIntLE(24,3)+1,640);assert.equal(bytes.readUIntLE(27,3)+1,760);
  }
  assert.ok(mobileBytes<hdBytes*.8,'The mobile profile must reduce actual transfer bytes by at least 20%');
});

test('the full-screen intro uses the same opaque chocolate as the scene and Safari theme',()=>{
  const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
  assert.match(read('index.html'),/name="theme-color" content="#2b1611"/);
  assert.match(read('redesign.css'),/--chocolate:\s*#2b1611/);
  const css=read('loading.css').match(/#brand-intro:not\(\[hidden\]\)\s*\{([^}]+)\}/)[1];
  assert.match(css,/background:\s*var\(--chocolate\)\s*;/);
  assert.match(css,/color:\s*var\(--ivory\)/);
  assert.match(read('loading.css'),/#brand-intro \.intro-track::after\s*\{[^}]*background:\s*var\(--blue\)/);
  assert.doesNotMatch(css,/gradient|#741820|#922a24/);
});

test('both mobile players can display an original HD still during the turn, including on modest phones',()=>{
  const presentations=[];
  const detail={image:{},create(config){
    detail.options=config;
    return {reset(){},seek(){},present(...args){presentations.push(args);}};
  }};
  const f=arrive(402,true,'',false,false,{dpr:3,stageSize:[402,714],profile:{hardwareConcurrency:4},detail});
  const player=f.calls[0];
  assert.equal(detail.options.firstIndex,1,'pose 0 already uses the original poster');
  assert.match(detail.options.manifestUrl,/assets\/hero-hd\//);
  assert.match(player.imageProfile.manifestUrl??player.manifestUrl,/assets\/hero-hd\//);
  assert.equal(player.imageProfile.swipe,true);
  f.canvas.dataset.renderBackend='video';
  player.onPresent(30);
  player.onFallback();
  player.onCanvas({dataset:{renderBackend:'images'}});
  const source={blob:{},dimensions:{}};
  player.onPresent(42,source);
  assert.deepEqual(presentations.map(row=>row[0]),[30,42]);
  assert.equal(presentations[1][1],source);
});

test('a request to save data does not silently download HD images',()=>{
  const detail={image:{},create(){assert.fail('HD requested in data saver mode')}};
  for(const [search,save] of [['',true],['?motion=sd',false]]){
    const player=arrive(390,true,search,save,false,{detail}).calls[0];
    assert.match(player.imageProfile.manifestUrl??player.manifestUrl,/assets\/hero-hd-sd\//);
  }
});

test('the HD fallback reuses the compact sheet at its own physical crop, with no change in diameter',()=>{
  const hd=require('../assets/hero-hd/manifest.json'),sd=require('../assets/hero-hd-sd/manifest.json');
  assert.equal(hd.swipe?.file,'../hero-hd-sd/swipe.webp');
  assert.deepEqual(hd.swipe.tiles,sd.swipe.tiles);
  assert.equal(hd.swipe.revision,sd.swipe.revision);
  for(const [index] of hd.swipe.tiles){
    const scale=hd.framing.productLock.frames[index][2]/sd.framing.productLock.frames[index][2];
    assert.deepEqual(hd.swipe.crops[index],sd.crops[index].map(value=>Number((value*scale).toFixed(4))));
  }
});
