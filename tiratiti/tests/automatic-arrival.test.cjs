const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {heroFrameProgress,heroFrameCount,heroTurnFrames,heroTurnAngles,heroGestureAtFrame,heroGestureReveal}=require('../hero-dec01/hero-motion.js');
const {placeProductFrame}=require('../hero-dec01/sequence-framing.js');
const source=fs.readFileSync(require('node:path').resolve(__dirname,'../loading.js'),'utf8').replace(/^import .*?;\r?\n/gm,'');
function arrive(width=390,coarse=false,search='',dataSaver=false,reduce=false,{stageSize=[width*.68,700],dpr=2}={}){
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
  const document={body:{dataset:{}},createElement:tag=>({tag,style:{},listeners:{},setAttribute(){},addEventListener(name,fn){this.listeners[name]=fn;},setPointerCapture(){}}),querySelector:selector=>({'#scene':scene,'#product-stage':stage,'#poster':{src:'poster.webp'},'#pot':canvas,'#retry-3d':button,'#scene-status':status,'#dialog-visual':host,'.drag-hint':hint})[selector]};
  const createRenderedSequence=options=>{const record={...options,poses:[]};calls.push(record);return {ready:Promise.resolve(),render:p=>record.poses.push(p),dispose(){record.disposed=true;}};};
  const createScrollPlayhead=({onProgress})=>({set:onProgress,suspend(){},resume(){}});
  const media={matches:reduce,addEventListener(n,f){events['reduce:'+n]=f;}};
  new Function('document','window','addEventListener','matchMedia','innerWidth','createRenderedSequence','createDetailSequence','createScrollPlayhead','heroFrameProgress','heroFrameCount','heroGestureAtFrame','heroGestureReveal','placeProductFrame',source)(document,{location:{search},navigator:{connection:{saveData:dataSaver}},devicePixelRatio:dpr},(n,f)=>events[n]=f,
    q=>q.includes('reduce')?media:{matches:coarse},width,createRenderedSequence,createRenderedSequence,createScrollPlayhead,heroFrameProgress,heroFrameCount,heroGestureAtFrame,heroGestureReveal,placeProductFrame);
  return {calls,events,canvas,stage,scene,headings,classes,button,status,host,hint,media};
}
test('phone arrival automatically uses the sharp rendered animation, without importing real-time 3D',()=>{
  const f=arrive();assert.equal(f.calls.length,1);assert.equal(f.calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=hd-1');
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
  assert.equal(phone.calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=hd-1');
  assert.equal(desktop.calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=hd-1');
  assert.equal(arrive(1440,false,'',false,false,{stageSize:[979,684],dpr:2}).calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=hd-1');
  assert.equal(arrive(2560,false,'',false,false,{stageSize:[1741,1094],dpr:2}).calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=hd-1');
  assert.equal(arrive(844,false,'?motion=hd').calls[0].manifestUrl,'assets/hero-hd/manifest.json?v=hd-1');
  assert.equal(arrive(2560,false,'?motion=sd',false,false,{stageSize:[1741,1094],dpr:2}).calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=hd-1');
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
  const f=arrive(1500);assert.equal(f.calls[0].manifestUrl,'assets/hero-hd-sd/manifest.json?v=hd-1');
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

test('gesture titles follow the displayed frames, including a reverse scroll and a failed player',()=>{
  const {scene,headings,calls}=arrive(), player=calls[0];
  const visible=()=>headings.filter(heading=>!heading.hidden).map(heading=>heading.dataset.gestureTitle);
  const frames=require('../assets/hero-hd/manifest.json').frames;
  const present=(name,expected)=>{
    const index=frames.indexOf(name);
    assert.ok(index>=0);
    player.onPresent(index);
    assert.equal(scene.dataset.gesture,expected);
  };
  const preview=(frame,gesture,title,expected)=>{
    present(frame,gesture);
    assert.deepEqual(visible(),expected);
    const arrival=headings[title].values['--gesture-arrival'];
    assert.ok(arrival>0&&arrival<1);
    assert.equal(headings[title].values['--gesture-reveal'],0);
    if(title>0)assert.equal(headings[title-1].values['--gesture-leave'],0);
    return arrival;
  };
  present('t000.webp',undefined);
  assert.deepEqual(visible(),[]);
  const nearBottom=preview('t135.webp',undefined,0,['open']);
  assert.ok(nearBottom<.25);
  const furtherUp=preview('t179.webp',undefined,0,['open']);
  assert.ok(furtherUp>nearBottom);
  assert.equal(preview('t135.webp',undefined,0,['open']),nearBottom);
  present('g076.webp','open');
  assert.equal(headings[0].values['--gesture-arrival'],1);
  present('g087.webp','open');
  assert.deepEqual(visible(),['open']);
  const partial=headings[0].values['--gesture-reveal'];
  assert.ok(partial>0&&partial<1);
  const plungeEnters=preview('g103.webp','open',1,['open','plunge']);
  assert.ok(preview('g126.webp','open',1,['open','plunge'])>plungeEnters);
  present('g134.webp','open');
  present('g135.webp','plunge');
  present('g145.webp','plunge');
  assert.deepEqual(visible(),['open','plunge']);
  assert.equal(headings[0].values['--gesture-leave'],headings[1].values['--gesture-reveal']);
  present('g160.webp','plunge');
  assert.deepEqual(visible(),['plunge']);
  const savorEnters=preview('g166.webp','plunge',2,['plunge','savor']);
  assert.ok(preview('g185.webp','plunge',2,['plunge','savor'])>savorEnters);
  present('g193.webp','plunge');
  present('g194.webp','savor');
  assert.deepEqual(visible(),['plunge','savor']);
  present('g206.webp','savor');
  assert.deepEqual(visible(),['savor']);
  assert.equal(headings[2].values['--gesture-reveal'],1);
  present('g193.webp','plunge');
  assert.deepEqual(visible(),['plunge','savor']);
  present('g134.webp','open');
  player.onFallback({keptFrame:true});assert.equal(scene.dataset.gesture,'open');
  player.onFallback();assert.equal(scene.dataset.gesture,undefined);assert.deepEqual(visible(),[]);
  present('g194.webp','savor');
  player.onError();assert.equal(scene.dataset.gesture,undefined);assert.deepEqual(visible(),[]);
});

test('iPhone prefers the indexed AVC with the exact rendered images as a fallback',()=>{
  const trial=arrive(),player=trial.calls[0];
  assert.equal(player.videoManifestUrl,'assets/hero-hd-video/manifest-fluide.json?v=p1-1');
  assert.equal(player.manifestUrl,'assets/hero-hd/manifest.json?v=hd-1');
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
