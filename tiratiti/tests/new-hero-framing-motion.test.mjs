import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {test} from 'node:test';
import {heroFrameProgress,heroFrameCount,heroTurnFrames,heroTurnEnd,heroTurnAngles,heroTurnAngle,heroTurnIndex} from '../hero-dec01/hero-motion.js';
import {placeProductFrame} from '../hero-dec01/sequence-framing.js';

test('one turn precedes opening and both play in reverse with the same scroll positions',()=>{
  const pose=progress=>Math.round(heroFrameProgress(progress)*(heroFrameCount-1));
  const turn=heroTurnFrames-1;
  const positions=[0,.15625,.3125,.4,heroTurnEnd];
  assert.deepEqual(positions.map(pose),[0,45,90,115,turn]);
  assert.deepEqual([...positions].reverse().map(pose),[turn,115,90,45,0]);
  assert.equal(pose(1),heroFrameCount-1);
  assert.equal(pose(-.1),0);
  assert.equal(pose(1.1),heroFrameCount-1);
});

test('the quiet tail gives more scroll distance to each gesture, especially the final bite',()=>{
  const frames=Array.from({length:1001},(_,i)=>heroFrameProgress(i/1000)*(heroFrameCount-1));
  const atFrame=index=>frames.findIndex(frame=>frame>=index)/1000;
  const open=atFrame(187),plunge=atFrame(246),savor=atFrame(305),end=atFrame(336);
  assert.ok(open>.53&&open<.55,'Opening should start soon after the layers title');
  assert.ok(plunge-open>=.11,'The opening has time to read');
  assert.ok(savor-plunge>=.19,'The spoon has time to dip');
  assert.ok(end-savor>=.12,'The lifted bite gets the largest time increase');
  assert.ok(end>.97&&end<=.98,'The last pose fits in the same scene length');
});

test('P1: the turn slows down at its end and stops on the first image, never going back',()=>{
  assert.equal(heroTurnAngles.length,heroTurnFrames);
  assert.equal(heroTurnAngles[0],0);assert.equal(heroTurnAngles.at(-1),360);
  assert.ok(heroTurnAngles.every((angle,index)=>!index||(angle>heroTurnAngles[index-1]&&angle-heroTurnAngles[index-1]<=2)));
  // same speed as before over the first 85 %, continuous at the join, null on arrival
  for(const u of [0,.1,.4,.6,.85])assert.ok(Math.abs(heroTurnAngle(u)-360*u)<1e-9);
  const speed=u=>(heroTurnAngle(u+1e-5)-heroTurnAngle(u-1e-5))/2e-5;
  assert.ok(Math.abs(speed(.85-1e-4)-360)<.5&&Math.abs(speed(.85+1e-4)-360)<2);
  assert.ok(heroTurnAngle(1)===360&&(360-heroTurnAngle(1-1e-4))/1e-4<2,'No speed left when the can faces the logo');
  let previous=-1;
  for(let u=0;u<=1;u+=.0005){const index=heroTurnIndex(u);assert.ok(index>=previous&&index<=heroTurnFrames-1);previous=index;}
  assert.equal(heroTurnIndex(1),heroTurnFrames-1);
});

test('every upright pose stays centered and shares the same size across both players',()=>{
  const load=file=>JSON.parse(fs.readFileSync(new URL('../assets/'+file,import.meta.url)));
  const image=load('hero-hd/manifest.json');
  const video=load('hero-hd-video/manifest-fluide.json');
  for(const [width,height,compact] of [[375,640,true],[393,695,true],[430,932,true],[844,390,true],[1440,900,false]]){
    const fit=(manifest,index)=>placeProductFrame(manifest,width,height,index,compact);
    const reference=fit(image,0);
    const rest=fit(image,heroFrameCount-1);
    assert.ok(rest.y>reference.y);
    for(const manifest of [image,video]){
      const lock=manifest.framing.productLock;
      for(const [index,[x,y,diameter]] of lock.frames.entries()){
        const rect=fit(manifest,index);
        const scale=rect.width/manifest.width;
        const centerY=rect.y+y*scale;
        assert.equal(rect.diameter,reference.diameter);
        assert.ok(Math.abs(rect.x+x*scale-width/2)<1e-8);
        assert.ok(Math.abs(diameter*scale-reference.diameter)<1e-8);
        assert.ok(centerY-lock.top*rect.diameter>=-1e-8);
        assert.ok(centerY+lock.bottom*rect.diameter<=height+1e-8);
        if(index===heroFrameCount-1&&height>=width*1.25)
          assert.ok(centerY-lock.spoonTop*rect.diameter>=0);
      }
    }
  }
});

function assertAlphaWebP(bytes,width,height){
  assert.equal(bytes.toString('ascii',12,16),'VP8X');
  assert.ok(bytes[20]&16,'Transparent edges are required');
  assert.equal(bytes.readUIntLE(24,3)+1,width);
  assert.equal(bytes.readUIntLE(27,3)+1,height);
}

test('both players ship the complete turn, opening and spoon',()=>{
  const root=new URL('../',import.meta.url);
  const publicFiles=new Set(JSON.parse(fs.readFileSync(new URL('public-files.json',root))));
  const folder='assets/hero-hd/';
  const hero=JSON.parse(fs.readFileSync(new URL(folder+'manifest.json',root)));
  assert.ok(publicFiles.has(folder+'manifest.json'));
  assert.equal(hero.frames.length,heroFrameCount);
  assert.equal(hero.framing.productLock.frames.length,heroFrameCount);
  assert.equal(hero.framing.productLock.uprightTurn,true);
  const turn=heroTurnAngles.slice(0,-1).map(angle=>(
    't'+(angle%2?String(angle).replace('.',''):String(angle/2).padStart(3,'0'))+'.webp'
  ));
  assert.deepEqual(hero.frames.slice(0,heroTurnFrames),[...turn,turn[0]]);
  for(const [index,frame] of hero.frames.entries()){
    const name=path.posix.normalize(folder+frame);
    const [x,y,width,height]=hero.crops[index];
    assert.ok(x>=0&&y>=0&&x+width<=hero.width&&y+height<=hero.height);
    assert.ok(publicFiles.has(name));
    assertAlphaWebP(fs.readFileSync(new URL(name,root)),width,height);
  }

  assert.ok(hero.detailFrames[heroFrameCount-1]);
  for(const [index,{file,crop}] of Object.entries(hero.detailFrames)){
    assert.deepEqual(crop,hero.crops[index]);
    const asset=path.posix.normalize(folder+file);
    assert.ok(publicFiles.has(asset));
    const image=fs.readFileSync(new URL(asset,root));
    const width=image.readUIntLE(24,3)+1,height=image.readUIntLE(27,3)+1;
    // HD 18/11 : l'image d'arret est au moins aussi definie que la pose, dans les memes proportions.
    const scale=width/crop[2];
    assert.ok(scale>=1&&Math.abs(height-crop[3]*scale)<=1);
    assertAlphaWebP(image,width,height);
  }

  const videoFolder='assets/hero-hd-video/';
  for(const file of ['manifest.json','manifest-fluide.json']){
    assert.ok(publicFiles.has(videoFolder+file));
    const {frames,video,poster,revision,framing}=JSON.parse(fs.readFileSync(new URL(videoFolder+file,root)));
    assert.deepEqual(frames,hero.frames);
    // Audit du 18/11 : le lecteur vidéo place et abaisse la canette avec exactement les paramètres des images
    // (sans spoonStart/spoonSettle, la canette ne descendait plus pendant le geste en lecture vidéo).
    const {frames:videoAnchors,...videoLock}=framing.productLock;
    const {frames:heroAnchors,...heroLock}=hero.framing.productLock;
    assert.deepEqual(videoLock,heroLock);
    assert.equal(videoAnchors.length,heroAnchors.length);
    assert.ok(videoLock.spoonSettle>videoLock.spoonStart);
    const {frames:posterAnchors,...posterLock}=poster.framing.productLock;
    const {spoonStart,spoonSettle,...heroStill}=heroLock;
    assert.deepEqual(posterLock,heroStill);
    assert.equal(posterAnchors.length,1);
    assert.equal(video.packets.length,heroFrameCount);
    assert.ok(video.packets[0].key&&video.packets[heroTurnFrames-1].key);
    assert.deepEqual(video.sections.map(section=>section.start),[0,heroTurnFrames]);
    assert.ok(video.packets[heroTurnFrames].key);
    assert.equal(poster.framing.productLock.frames[0][2],hero.framing.productLock.frames[0][2]);
    const digest=createHash('sha256');
    const keyOffsets=new Set(video.packets.filter(packet=>packet.key).map(packet=>packet.offset));
    let offset=0;
    for(const part of video.parts){
      // M17 (19/11) : le seuil keepSmall du lecteur (native-video-sequence.js) suppose des fragments de 320 Kio au plus.
      assert.ok(part.end-part.start<=320*1024,`${file} : ${part.url} (${part.end-part.start} o) depasse le seuil keepSmall du lecteur`);
      assert.equal(part.start,offset);
      assert.ok(keyOffsets.has(part.start));
      assert.ok(publicFiles.has(videoFolder+part.url));
      const bytes=fs.readFileSync(new URL(videoFolder+part.url,root));
      assert.equal(bytes.length,part.end-part.start);
      digest.update(bytes);
      offset=part.end;
    }
    assert.equal(offset,video.bytes);
    assert.equal(digest.digest('hex').slice(0,revision.length),revision);
  }
});

