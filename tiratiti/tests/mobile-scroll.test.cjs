const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const sourceRoot=process.env.TEST_SOURCE_ROOT||path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(sourceRoot,'interface.js'),'utf8').replace(/^import .*\n/gm,'').split('const dialog=')[0];
const {placeProductFrame}=require('../hero-dec01/sequence-framing.js');
const openingImage=fs.readFileSync(path.join(sourceRoot,'index.html'),'utf8').match(/<img id="poster"[^>]*>/)[0];
const posterAttribute=name=>openingImage.match(new RegExp(`${name}="([^"]+)"`))[1];

function page({width=390,height=700,reduced=false,coarse=true,ingredientList=false}={}){
  const events=new Map(),frames=new Map(),operations=[],observers=[],resizeObservers=[],scrollEvents=[],inputEvents=[];let frameId=0,time=0;
  const listen=(name,fn)=>{if(!events.has(name))events.set(name,[]);events.get(name).push(fn);};
  const classes=()=>({values:new Set(),add(name){this.values.add(name);},contains(name){return this.values.has(name);}});
  function element(id){
    const values={};
    return {id,dataset:{},classList:classes(),children:[],
      style:new Proxy({setProperty(name,value){values[name]=value;operations.push({type:'write',id,name,value});},removeProperty(name){delete values[name];}},
        {set(target,name,value){target[name]=value;operations.push({type:'write',id,name,value});return true;}}),
      values,querySelectorAll:()=>[],hasAttribute:()=>false,
      getBoundingClientRect(){operations.push({type:'read',id});return {top:-context.scrollY,height:700};}
    };
  }
  const journey=element('journey'),scene=element('scene'),stream=element('stream'),stage=element('stage'),decoration=element('decoration'),heroTitle=element('hero-title'),poster=element('poster');
  const gestureTitles=element('gesture-titles');
  gestureTitles.children=[element('plunge'),element('savor')];
  gestureTitles.children.forEach((title,index)=>{
    title.getBoundingClientRect=()=>({top:1550+220*index-context.scrollY,height:44});
  });
  stream.querySelectorAll=selector=>selector==="[data-gesture-title=\"plunge\"],[data-gesture-title=\"savor\"]"?gestureTitles.children:[];
  if(ingredientList){
    decoration.hasAttribute=name=>name==='data-ingredient-scroll';
    decoration.children=[element('mascarpone'),element('eggs'),element('biscuits')];
    decoration.children.forEach((row,index)=>{row.offsetTop=650+100*index;});
    decoration.getBoundingClientRect=()=>({top:650-context.scrollY,height:300,right:context.innerWidth*.95});
  }
  heroTitle.getBoundingClientRect=()=>({bottom:274-context.scrollY});
  poster.getAttribute=posterAttribute;poster.dataset.productLock=posterAttribute('data-product-lock');
  stage.clientWidth=width;stage.clientHeight=height;
  journey.nextElementSibling=element('story');journey.offsetHeight=3290;scene.clientHeight=700;scene.offsetHeight=700;
  const nodes={'.journey':journey,'.scene':scene,'.story-stream':stream,'#product-stage':stage,'#poster':poster,'.opening h1':heroTitle,'.gesture-titles':gestureTitles};
  const media={matches:reduced,addEventListener:(name,fn)=>listen('reduce:'+name,fn)};
  const document={hidden:false,body:element('body'),documentElement:{classList:classes()},fonts:{ready:new Promise(()=>{})},
    querySelector:selector=>nodes[selector],querySelectorAll:()=>[decoration],addEventListener:listen};
  class IntersectionObserver{constructor(fn){this.fn=fn;observers.push(this);}observe(){}unobserve(){}}
  class ResizeObserver{constructor(fn){resizeObservers.push(fn);}observe(){}}
  const context={document,innerWidth:width,innerHeight:height,scrollY:0,IntersectionObserver,ResizeObserver,placeProductFrame,
    matchMedia:query=>query.includes('reduced')?media:{matches:coarse},getComputedStyle:()=>({marginTop:'-700px'}),
    addEventListener:listen,dispatchEvent:event=>{if(event.type==='tiratiti-scroll')scrollEvents.push(event.detail);if(event.type==='tiratiti-input')inputEvents.push(event.detail);},CustomEvent:class{constructor(name,options){this.type=name;this.detail=options.detail;}},
    requestAnimationFrame:fn=>{frames.set(++frameId,fn);return frameId;},cancelAnimationFrame:id=>frames.delete(id)};
  vm.runInNewContext(source,context,{filename:'interface.js'});
  const p={context,stage,scene,poster,decoration,gestureTitles,scrollEvents,inputEvents,journey,stream,operations,frames,
    fire(name,detail){for(const fn of events.get(name)||[])fn({detail});},
    fireEvent(name,event){for(const fn of events.get(name)||[])fn(event);},
    step(){time+=16.67;const batch=[...frames.values()];frames.clear();for(const fn of batch)fn(time);},
    scroll(y){context.scrollY=y;p.fire('scroll');p.step();},
    settle(){for(let i=0;frames.size&&i<400;i++)p.step();},
    resize(height,width=context.innerWidth){context.innerHeight=height;context.innerWidth=width;p.fire('resize');p.step();},
    layoutChange(){resizeObservers[0]();},
    active(){observers[1].fn([{target:decoration,isIntersecting:true}]);},
    clear(){operations.length=0;},progress(){return Number(stage.dataset.progress);}
  };
  p.step();return p;
}

test('native mobile momentum reaches the matching animation pose on the next frame',()=>{
  const p=page();p.scroll(1400);
  assert.ok(Math.abs(p.progress()-1400/1890)<1e-9,'A fast touch swipe must not leave the can catching up for seconds');
  assert.equal(p.frames.size,0,'No artificial catch-up frames after native scrolling');
  p.scroll(300);assert.ok(Math.abs(p.progress()-300/1890)<1e-9,'Reversing a swipe follows the same timeline');
});

test('stable mobile scroll delivers reversible input before the layout frame',()=>{
  const p=page();p.clear();
  p.context.scrollY=500;p.fire('scroll');
  assert.equal(p.inputEvents.at(-1)?.inputProgress,500/1890);
  assert.equal(p.progress(),0);
  assert.equal(p.operations.length,0);
  p.fire('scroll');assert.equal(p.inputEvents.length,1);
  p.context.scrollY=0;p.fire('scroll');
  assert.equal(p.inputEvents.at(-1).inputProgress,0);
  assert.equal(p.inputEvents.length,2);
  p.step();assert.equal(p.progress(),0);
});

test('unmeasured geometry and desktop or reduced motion wait for the layout frame',()=>{
  const mobile=page();
  mobile.journey.offsetHeight=3790;mobile.layoutChange();
  mobile.context.scrollY=500;mobile.fire('scroll');
  assert.equal(mobile.inputEvents.length,0);
  mobile.step();assert.equal(mobile.scrollEvents.at(-1).inputProgress,500/2390);
  const desktop=page({width:1440,coarse:false});desktop.scroll(500);
  assert.equal(desktop.inputEvents.length,0);
  const reduced=page({reduced:true});reduced.scroll(500);
  assert.equal(reduced.inputEvents.length,0);
});

test('Safari toolbar height changes do not retime a scene sized with svh',()=>{
  const p=page();p.scroll(1000);p.settle();const before=p.progress(),transform=p.stream.style.transform;
  p.clear();p.resize(780);p.settle();
  assert.equal(p.progress(),before);assert.equal(p.stream.style.transform,transform);
  assert.equal(p.operations.some(op=>op.type==='read'&&op.id==='journey'),false);
  p.context.innerHeight=770;p.fire('resize');
  p.context.scrollY=1050;p.fire('scroll');
  assert.equal(p.inputEvents.at(-1).inputProgress,1050/1890);
  p.context.scrollY=1000;p.fire('scroll');p.step();
  p.scene.clientHeight=800;p.scene.offsetHeight=800;p.journey.offsetHeight=3760;p.resize(800,844);p.settle();
  assert.ok(Math.abs(p.progress()-1000/2260)<1e-9,'Real layout/orientation changes still remeasure the timeline');
});

test('scroll geometry is read before hero and decorative style mutations',()=>{
  const p=page();p.active();p.step();p.clear();p.scroll(500);
  const firstWrite=p.operations.findIndex(op=>op.type==='write');
  assert.ok(firstWrite>=1);assert.ok(p.operations.slice(firstWrite).every(op=>op.type==='write'));
  assert.ok(p.stage.values['--can-turn-offset']!==undefined,'Can position uses a compositor transform offset');
});

test('mobile ingredients slide within the available margin and reveal at each row',()=>{
  const p=page({ingredientList:true});p.active();p.scroll(230);
  const rows=p.decoration.children;
  const opacity=()=>rows.map(row=>Number(row.style.opacity));
  const offsets=()=>rows.map(row=>parseFloat(row.style.transform.slice('translate3d('.length)));
  const initial=offsets();
  assert.ok(initial[0]<initial[1]&&initial[1]<initial[2]&&initial[2]<=15.6);
  const [first,second,third]=opacity();
  assert.ok(first>second&&second>third);
  p.scroll(700);assert.deepEqual(opacity(),[1,1,1]);
  assert.deepEqual(offsets(),[0,0,0]);
  p.scroll(230);assert.deepEqual(opacity(),[first,second,third]);assert.deepEqual(offsets(),initial);
  p.resize(390,844);
  assert.deepEqual(offsets(),[16,16,16]);
  p.decoration.getBoundingClientRect=()=>({top:500,right:841,height:300});
  p.scroll(0);assert.ok(offsets().every(x=>x<=3));
  const desktop=page({ingredientList:true,width:1440,coarse:false});desktop.active();desktop.scroll(0);
  assert.match(desktop.decoration.children[0].style.transform,/^translate3d\(80\.00px,/);
});

test('each stacked workshop photo fades in on entry and reverses with scroll',()=>{
  for(const index of [0,1,2]){
    const p=page(),card=p.decoration;
    card.classList.add('craft-card');
    const children=[0,1,2].map(i=>({offsetTop:800+350*i}));
    card.offsetTop=children[index].offsetTop;children[index]=card;
    card.parentElement={children,getBoundingClientRect:()=>({top:800-p.context.scrollY,height:1000})};
    const opacity=()=>Number(card.values['--photo-opacity']);
    const top=card.offsetTop;
    p.active();p.scroll(top-700);assert.equal(opacity(),0);
    p.scroll(top-540);const partial=opacity();assert.ok(partial>0&&partial<1);
    p.scroll(top-390);assert.equal(opacity(),1);
    p.scroll(top-540);assert.equal(opacity(),partial);
    p.resize(700,1440);p.scroll(260);
    assert.equal(opacity(),index===0?.8017:0,'desktop retains its staggered group timing');
  }
});


test('the gesture titles share the layers title scroll movement in both directions',()=>{
  const html=fs.readFileSync(path.join(sourceRoot,'index.html'),'utf8');
  assert.match(html,/<div class="story-stream">[\s\S]*?class="scroll-panel chapter angle"[\s\S]*?<div class="gesture-titles">[\s\S]*?<\/div>\s*<\/div>\s*<div class="product-stage/);
  const css=fs.readFileSync(path.join(sourceRoot,'loading.css'),'utf8');
  const gestureLayout=css.match(/\.gesture-titles\s*{([^}]+)}/)?.[1];
  assert.match(gestureLayout,/position:\s*absolute/);
  assert.doesNotMatch(gestureLayout,/\b(transform|transition|animation):/);
  const p=page();
  for(const y of [0,440,650,900,950,1000,1200,1000,950,650,0]){
    p.scroll(y);
    assert.equal(p.stream.style.transform,'translate3d(0,'+(-y).toFixed(2)+'px,0)');
    assert.equal(p.gestureTitles.values['--gesture-y'],undefined,'The stack has no separate scroll movement');
  }
});

test('plunge and savor turn fully white at rim height on the same reversible scroll',()=>{
  const p=page();
  const white=()=>p.gestureTitles.children.map(title=>Number(title.values['--gesture-reveal']));
  p.scroll(1100);assert.deepEqual(white(),[0,0]);
  p.scroll(1200);const opening=white();
  assert.ok(opening[0]>0&&opening[0]<1);assert.equal(opening[1],0);
  p.scroll(1280);assert.deepEqual(white(),[1,0]);
  p.scroll(1450);const bite=white();
  assert.equal(bite[0],1);assert.ok(bite[1]>0&&bite[1]<1);
  p.scroll(1500);assert.deepEqual(white(),[1,1]);
  p.scroll(1200);assert.deepEqual(white(),opening);
});

test('unchanged native scroll positions do not rewrite hero transforms',()=>{
  const p=page();p.scroll(500);p.clear();p.scroll(500);
  assert.equal(p.operations.filter(op=>op.type==='write'&&['stream','stage'].includes(op.id)).length,0);
});

test('desktop wheel easing and reduced motion remain supported',()=>{
  const desktop=page({width:1440,height:700,coarse:false});desktop.scroll(1000);
  assert.ok(desktop.progress()>0&&desktop.progress()<1000/1890);desktop.settle();
  assert.ok(Math.abs(desktop.progress()-1000/1890)<.00002);
  const reduced=page({reduced:true});reduced.scroll(1000);
  assert.equal(reduced.progress(),0);assert.equal(reduced.stream.style.transform,'none');assert.equal(reduced.frames.size,0);
});


test('the can receives the raw scroll target without inheriting desktop text easing',()=>{
  const p=page({width:1440,height:700,coarse:false});p.scroll(1000);
  const detail=p.scrollEvents.at(-1);
  assert.equal(detail.inputProgress,1000/1890);
  assert.equal(Number(p.stage.dataset.inputProgress),detail.inputProgress);
  assert.ok(detail.progress<detail.inputProgress,'The existing text timing remains independently eased');
});


test('the opening clears the title and holds the same scale through the turn',()=>{
  const p=page();
  const dimensions=require('../assets/hero-hd/manifest.json').poster;
  const fitted=placeProductFrame(dimensions,390,700,0,true,{largerPortrait:true});
  const {top,bottom}=dimensions.framing.productLock;
  const scale=Number(p.stage.values['--can-turn-scale']);
  const shift=Number.parseFloat(p.stage.values['--can-turn-offset']);
  const center=Number.parseFloat(p.stage.values['--can-turn-origin']);
  assert.ok(scale>0&&scale<=1);
  assert.ok(Math.abs(center+shift-top*fitted.diameter*scale-296)<.02);
  assert.ok(center+shift+bottom*fitted.diameter*scale<700);
  for(const position of [190,400,1890,400,0]){
    p.scroll(position);
    assert.equal(Number(p.stage.values['--can-turn-scale']),scale);
  }
  assert.equal(Number.parseFloat(p.stage.values['--can-turn-offset']),shift);
});

test('the opening poster has the same centered geometry before any media manifest loads',()=>{
  const dimensions=require('../assets/hero-hd/manifest.json').poster;
  const css=fs.readFileSync(path.join(sourceRoot,'loading.css'),'utf8');
  assert.match(css,/\.product-stage\.stable-can \.poster\s*\{[^}]*max-width:\s*none\s*;/);
  for(const [width,height] of [[375,640],[393,695],[430,790],[844,390],[1440,850]]){
    const compact=width<=760||width<=1024;
    const p=page({width,height});
    const fit=placeProductFrame(dimensions,width,height,0,compact,{largerPortrait:compact});
    for(const [key,number] of [['width',fit.width],['height',fit.height],['left',fit.x],['top',fit.y]]){
      assert.ok(Math.abs(Number.parseFloat(p.poster.values[`--can-poster-${key}`])-number)<.001,`${width}×${height}: ${key}`);
    }
    const center=fit.x+dimensions.framing.productLock.frames[0][0]*fit.width/dimensions.width;
    assert.ok(Math.abs(center-width/2)<.001);
    assert.ok(p.poster.classList.contains('poster-framed'));
  }
});

test('returning from the page cache waits for the restored scroll instead of replaying the opening',()=>{
  // M3 (19/11) : base-back-return.json montrait la progression 0 (pose fermee, texte d'ouverture) pendant ~3 images.
  const p=page();p.scroll(1400);const at=p.progress();
  p.fireEvent('pagehide',{persisted:true});
  const before=p.scrollEvents.length,inputs=p.inputEvents.length;
  p.context.scrollY=0;p.fire('visibilitychange');p.fire('scroll');p.step();p.step();p.step();
  assert.equal(p.progress(),at,'The transient top-of-page position is ignored');
  assert.ok(p.scrollEvents.slice(before).every(detail=>detail.progress>0),'No zero progress reaches the player');
  assert.equal(p.inputEvents.length,inputs);
  p.scroll(1400);assert.equal(p.progress(),at);
  p.scroll(900);assert.ok(Math.abs(p.progress()-900/1890)<1e-9,'Normal scrolling resumes once the position is restored');
});

test('a page restored at another scroll position follows it after half a second',()=>{
  const p=page();p.scroll(1400);
  p.fireEvent('pagehide',{persisted:true});
  p.context.scrollY=200;p.fire('visibilitychange');
  for(let i=0;i<40;i++)p.step();
  assert.ok(Math.abs(p.progress()-200/1890)<1e-9);
});

test('M15: a scroll started before Safari restores the page is followed on the next frame',()=>{
  const p=page();p.scroll(1400);
  p.fireEvent('pagehide',{persisted:true});
  p.context.scrollY=0;p.fire('visibilitychange');p.step();
  p.scroll(1500);
  assert.ok(Math.abs(p.progress()-1500/1890)<1e-9,'The finger is followed without waiting for the restore window');
});

test('M15: a page restored at another position is followed at once',()=>{
  const p=page();p.scroll(1400);
  p.fireEvent('pagehide',{persisted:true});
  p.context.scrollY=900;p.fire('visibilitychange');p.step();
  assert.ok(Math.abs(p.progress()-900/1890)<1e-9);
});

test('M15: a position restored a few pixels away from the saved one does not wait',()=>{
  const p=page();p.scroll(1214);
  p.fireEvent('pagehide',{persisted:true});
  p.context.scrollY=1210;p.fire('visibilitychange');p.step();
  assert.ok(Math.abs(p.progress()-1210/1890)<1e-9);
});

test('the finished can shrinks only while the next panel covers it and restores on reverse',()=>{
  const p=page();
  p.scroll(1890);assert.equal(Number(p.stage.values['--stage-exit-scale']),1);
  p.scroll(1890+700*.2);assert.equal(Number(p.stage.values['--stage-exit-scale']),1);
  p.scroll(1890+700*.52);assert.equal(Number(p.stage.values['--stage-exit-scale']),.8);
  p.scroll(1890);assert.equal(Number(p.stage.values['--stage-exit-scale']),1);
  const reduced=page({reduced:true});reduced.scroll(2590);assert.equal(Number(reduced.stage.values['--stage-exit-scale']),1);
});
