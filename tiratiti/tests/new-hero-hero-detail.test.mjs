import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHeroDetail} from '../hero-dec01/hero-detail.js';

const flush=async()=>{for(let tick=0;tick<10;tick++)await Promise.resolve();};
function fixture({failFirst=false}={}){
  let timer,delay,finishDecode,now=0;
  const frames=['face.webp','open.webp','spoon.webp'];
  const base={width:800,height:950,frames,crops:[[0,0,800,950],[10,20,700,900],[20,30,700,880]],
    framing:{productLock:{uprightTurn:true,left:.502,right:.502,top:.795,bottom:.795,
      frames:frames.map(()=>[400,476.5,500])}}};
  base.detailFrames={2:{file:'../sharp/spoon-sharp.webp',crop:base.crops[2]}};
  const requests=[],classes=new Set();
  const view={
    performance:{now:()=>now},
    fetch(url){
      requests.push(url.href);
      if(failFirst&&requests.length===1)return Promise.reject(new TypeError('Load failed'));
      return Promise.resolve({ok:true,json:()=>Promise.resolve(base)});
    },
    setTimeout(fn,ms){timer=fn;delay=ms;return 1;},
    clearTimeout(){timer=null;},
  };
  const stage={
    clientWidth:393,clientHeight:695,ownerDocument:{defaultView:view,baseURI:'https://test.example/'},
    classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},
  };
  const image={hidden:true,style:{},removeAttribute(name){delete this[name];},
    decode:()=>new Promise(resolve=>{finishDecode=resolve;})};
  const player=createHeroDetail({stage,image,manifestUrl:'poses/manifest.json',compact:true,firstIndex:1});
  return {player,image,requests,classes,get scheduled(){return Boolean(timer);},get delay(){return delay;},
    advance(ms){now+=ms;},
    async wait(){assert.ok(timer);timer();timer=null;await flush();},
    async decode(){finishDecode();await flush();}};
}

test('a settled matching video pose switches to the detailed image and hides on reverse',async()=>{
  const f=fixture();
  f.player.seek(2);f.player.present(1);
  assert.equal(f.scheduled,false);
  f.player.present(2);
  await f.wait();
  assert.equal(f.image.src,'https://test.example/sharp/spoon-sharp.webp');
  assert.deepEqual(f.requests,['https://test.example/poses/manifest.json']);
  assert.equal(f.image.hidden,true);
  await f.decode();
  assert.equal(f.image.hidden,false);
  assert.ok(f.classes.has('is-detail'));
  assert.ok(Number.parseFloat(f.image.style.width)>0);
  f.player.seek(1);
  assert.equal(f.image.hidden,true);
  assert.equal(f.classes.has('is-detail'),false);
});

test('a decoded image cannot replace a newer moving pose',async()=>{
  const f=fixture();
  f.player.seek(2);f.player.present(2);
  await f.wait();
  f.player.seek(1);f.player.present(1);
  assert.equal(f.image.src,undefined);
  await f.decode();
  assert.equal(f.image.hidden,true);
  assert.equal(f.classes.has('is-detail'),false);
});

test('a touch and sub-pose scrolling postpone the still until input has stopped',async()=>{
  const f=fixture();
  f.player.seek(2,.90);f.player.present(2);
  await f.wait();
  f.player.setTouching(true);
  f.player.seek(2,.91);
  await f.decode();
  assert.equal(f.image.hidden,true);
  assert.equal(f.scheduled,true);
  assert.equal(f.delay,180,'a moving finger postpones the still until it pauses');

  f.player.setTouching(false);
  assert.equal(f.scheduled,true);
  await f.wait();
  f.player.seek(2,.92);
  await f.decode();
  assert.equal(f.image.hidden,true);
  assert.equal(f.scheduled,true);
  assert.equal(f.delay,115);

  await f.wait();await f.decode();
  assert.equal(f.image.hidden,false);
});

test('a scene resumes a matching still after it becomes visible again',async()=>{
  const f=fixture();
  f.player.seek(2);f.player.present(2);
  await f.wait();await f.decode();
  f.player.setActive(false);
  assert.equal(f.image.hidden,true);
  assert.equal(f.scheduled,false);
  f.player.setActive(true);
  await f.wait();await f.decode();
  assert.equal(f.image.hidden,false);
});

test('M19: the pose manifest is read at the first drawn video frame, not before',async()=>{
  const f=fixture();
  await flush();assert.deepEqual(f.requests,[],'Nothing is fetched when the detail is created');
  f.player.seek(2);await flush();assert.deepEqual(f.requests,[],'Nor when the target only changes');
  f.player.present(0);await flush();
  assert.equal(f.requests.length,1,'The first drawn frame starts the manifest read');assert.equal(f.scheduled,false);
  f.player.seek(2);f.player.present(2);await f.wait();
  assert.equal(f.requests.length,1,'The first stop reuses the manifest already read');
  assert.equal(f.image.src,'https://test.example/sharp/spoon-sharp.webp');
});

test('M19: a failed early read is retried by the first stop',async()=>{
  const f=fixture({failFirst:true});
  f.player.present(0);await flush();assert.equal(f.requests.length,1);
  f.player.seek(2);f.player.present(2);await f.wait();
  assert.equal(f.requests.length,2,'The stop reads the manifest again');
  assert.equal(f.image.src,'https://test.example/sharp/spoon-sharp.webp');
  await f.decode();assert.equal(f.image.hidden,false);
});

test('a stationary finger can settle on a sharp pose and tiny movements keep the same image',async()=>{
  const f=fixture();
  f.player.setTouching(true);
  f.player.seek(1,.4);f.player.present(1);
  await f.wait();await f.decode();
  assert.equal(f.image.hidden,false);
  const src=f.image.src;
  f.player.seek(1,.401);
  f.player.setTouching(false);
  assert.equal(f.image.hidden,false);
  assert.equal(f.scheduled,false);
  assert.equal(f.image.src,src);
  f.player.seek(2,.8);
  assert.equal(f.image.hidden,true);
});

test('a late exact frame does not pay the stationary delay twice',async()=>{
  const f=fixture();
  f.player.seek(1,.4);
  f.advance(125);
  f.player.present(1);
  assert.equal(f.delay,0);
  await f.wait();await f.decode();
  assert.equal(f.image.hidden,false);
});

test('a full WebP frame uses its downloaded body without fetching a second copy',async()=>{
  const f=fixture();
  const dimensions={width:800,height:950,frames:['zero.webp','one.webp'],
    framing:{productLock:{uprightTurn:true,frames:[[400,476,500],[400,476,500]],left:.502,right:.502,top:.795,bottom:.795}}};
  f.player.seek(1);
  f.player.present(1,{dimensions,blob:null});
  assert.equal(f.scheduled,false,'wait for a real pose before replacing the sheet');
  f.player.present(1,{dimensions,blob:new Blob(['mock'],{type:'image/webp'})});
  await f.wait();
  assert.match(f.image.src,/^blob:/);
  await f.decode();
  assert.equal(f.image.hidden,false);
  assert.deepEqual(f.requests,[]);
});
