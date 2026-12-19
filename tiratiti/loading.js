import { createRenderedSequence } from './hero-dec01/sequence-playback.js?v=start-17';
import { createScrollPlayhead } from './hero-dec01/scroll-playhead.js?v=delivery-dec03';
import { createHeroDetail } from './hero-dec01/hero-detail.js?v=sharp-16';
import { heroFrameProgress, heroFrameCount, heroGestureAtFrame, heroGestureReveal } from './hero-dec01/hero-motion.js?v=gesture-rim';
import { placeProductFrame } from './hero-dec01/sequence-framing.js?v=delivery-dec03';

const stage=document.querySelector('#product-stage');
const scene=document.querySelector('#scene');
const gestureTitles=[...(scene?.querySelectorAll('[data-gesture-title]') ?? [])];
const poster=document.querySelector('#poster');
let canvas=document.querySelector('#pot');
const button=document.querySelector('#retry-3d');
const status=document.querySelector('#scene-status');
const compact=innerWidth<=760||(innerWidth<=1024&&matchMedia('(pointer: coarse)').matches);
// M4 (19/11) : en mouvement reduit, seule l'affiche est montree ; aucun lecteur n'est cree et rien n'est telecharge.
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const detailManifestUrl=compact?'assets/rendered-one-turn-mobile/manifest.json':'assets/rendered-one-turn/manifest.json';
const search = window.location?.search;
const dataSaver = window.navigator?.connection?.saveData === true;
const query = new URLSearchParams(search);
const forceHD = query.get('motion')==='hd';
const hdPreview = forceHD||(!dataSaver&&query.get('motion')!=='sd');
// Rendus HD du 18/11 : poses de 650 px de diametre ; profil 500 px pour l'economie de donnees et ?motion=sd.
// M5 (19/11) : sur ordinateur, le lecteur d'images limite la densite a 1,5 ; les poses 500 px suffisent tant que la
// canette affichee mesure au plus 520 px physiques (portables, ecrans 1080p). Les poses 650 px restent pour le
// mobile (densite x3, images d'arret, repli) et pour les grands ecrans a haute densite.
function needsHDPoses(){
  if(forceHD||compact)return true;
  const lock={uprightTurn:true,frames:[[0,0,1]],left:.502,right:.502,top:.795,bottom:.795};
  const fit=placeProductFrame({width:1,height:1,framing:{productLock:lock}},stage?.clientWidth||0,stage?.clientHeight||0,0,false);
  return (fit?.diameter||0)*Math.min(window.devicePixelRatio||1,1.5)>520;
}
const heroManifestUrl=hdPreview&&needsHDPoses()?'assets/hero-hd/manifest.json?v=sharp-16':'assets/hero-hd-sd/manifest.json?v=sharp-16';
const reader=query.get('lecteur');
const videoManifestUrl=compact&&hdPreview&&reader!=='images'&&reader!=='hd'
  ? `assets/hero-hd-video/manifest${reader==='video'?'':'-fluide'}.json?v=p1-1`
  : undefined;
// Cap the actual drawing surface, not the CSS size of the can. On small devices
// keep the lightweight video path even when memory limits the final resolution.
const memory=window.navigator?.deviceMemory;
const cores=window.navigator?.hardwareConcurrency;
const modest=(memory>0&&memory<=2)||(cores>0&&cores<=4);
const pixels=Math.max(1,(stage?.clientWidth||innerWidth)*(stage?.clientHeight||window.innerHeight||1));
const density=compact&&hdPreview
  ? Math.min(modest?2:3, Math.sqrt((modest?1150000:2600000)/pixels))
  : 1.5;
// The player inherits the original HD images. Only a data-saving request
// uses the smaller source. The sheet fills gaps during fast swipes.
const imageProfile=compact&&!forceHD&&reader!=='hd'&&reader!=='images'
  ? {swipe:true}
  : undefined;
const trace=window.TiratitiTrace?.record;
const detailImage=document.querySelector('#hero-detail');
const heroDetail=compact&&hdPreview&&detailImage?createHeroDetail({
  stage,image:detailImage,manifestUrl:heroManifestUrl,trace,
  compact,firstIndex:1,
}):null;
const seekDetail=progress=>heroDetail?.seek(Math.round(progress*(heroFrameCount-1)),progress);
if(heroDetail||trace){
  const trackTouch=event=>{
    trace?.('touch',event.type,event.touches.length);
    heroDetail?.setTouching(event.touches.length>0);
  };
  for(const type of ['touchstart','touchend','touchcancel'])addEventListener(type,trackTouch,{passive:true});
}
let hero,attempt=0,dialogPlayer,dialogToken=0;
// M14 (audit C11) : chaque nouveau demarrage du hero recoit un canvas neuf (un canvas deja lie en 2D par le lecteur
// d'images ferait echouer le lecteur video a coup sur et consommerait sa relance unique).
let canvasUsed=false;
let renderedProgress=Number(stage.dataset.inputProgress??stage.dataset.progress??0);
let sceneVisible=true,eventPaused=false,resumeFrame=null;
const playhead=createScrollPlayhead({initialProgress:renderedProgress,onProgress:progress=>{
  renderedProgress=progress;
  const frameProgress=heroFrameProgress(progress);
  trace?.('input',Math.round(frameProgress*(heroFrameCount-1)));
  seekDetail(frameProgress);
  hero?.render(frameProgress);
}});
const canAnimate=()=>!document.hidden&&sceneVisible&&!eventPaused;
function cancelResume(){
  if(resumeFrame!==null)window.cancelAnimationFrame(resumeFrame);
  resumeFrame=null;
}
document.addEventListener?.('visibilitychange',()=>{
  cancelResume();
  const active=canAnimate();
  heroDetail?.setActive(active);
  if(!active){playhead.suspend();return;}
  // The page measures its restored scroll position first. Resume at that fresh
  // target instead of playing a hidden interval or showing the old pose.
  if(window.requestAnimationFrame)resumeFrame=window.requestAnimationFrame(()=>{
    resumeFrame=null;if(canAnimate())playhead.resume();
  });
  else playhead.resume();
});
if(window.IntersectionObserver){
  new window.IntersectionObserver(entries=>{
    const entry=entries.find(item=>item.target===stage);
    if(!entry||entry.isIntersecting===sceneVisible)return;
    sceneVisible=entry.isIntersecting;
    const active=canAnimate();
    heroDetail?.setActive(active);
    if(!active){cancelResume();playhead.suspend();}
    else if(resumeFrame===null)playhead.resume();
  },{rootMargin:'80px'}).observe(stage);
}
if(!canAnimate())playhead.suspend();
const intro=window.TiratitiLoading;
// Keep the first render visible if the cover photo is missing or still on the wire.
if(stage&&poster&&!(poster.complete&&poster.naturalWidth)){
  stage.classList.add('poster-pending');
  poster.addEventListener?.('load',()=>stage.classList.remove('poster-pending'),{once:true});
}

function showGestureTitle(index = -1) {
  if (!scene) return;
  const gesture = heroGestureAtFrame(index);
  if (gesture !== scene.dataset.gesture) {
    if (gesture) scene.dataset.gesture = gesture;
    else delete scene.dataset.gesture;
  }

  const reveal = heroGestureReveal(index);
  scene.style.setProperty('--layers-title-fade', reveal.layersFade);
  const hidden = index < 0;
  for (const title of gestureTitles) {
    if (title.hidden !== hidden) title.hidden = hidden;
    if (!hidden && title.dataset.gestureTitle === 'open') title.style.setProperty('--gesture-reveal', reveal.open);
  }
}

function startHero(){
  showGestureTitle();
  const token=++attempt;
  trace?.('player:start',token);
  stage.classList.remove('is-moving');
  heroDetail?.reset();
  hero?.dispose();
  if(canvasUsed&&typeof canvas.cloneNode==='function'&&typeof canvas.replaceWith==='function'){
    const fresh=canvas.cloneNode(false);
    delete fresh.dataset.frame;delete fresh.dataset.renderBackend;delete fresh.dataset.renderMode;delete fresh.dataset.decoderMode;
    canvas.replaceWith(fresh);canvas=fresh;
  }
  canvasUsed=true;
  button.hidden=true;canvas.hidden=false;
  stage.setAttribute('aria-busy','true');
  status.textContent='Préparation de l’animation de la canette.';
  hero=createRenderedSequence({canvas,manifestUrl:heroManifestUrl,videoManifestUrl,trace,cacheLimit:compact?10:9,
    directScroll:compact,productPoster:poster,lockProductSize:true,pixelDensityLimit:density,imageProfile,
    onPreload(ratio){if(token===attempt)intro?.progress(ratio);},
    onCanvas(next){canvas=next;},
    onFallback({keptFrame=false}={}){
      if(token!==attempt)return;
      trace?.('player:fallback',keptFrame);
      heroDetail?.reset();
      // M2 : si la derniere pose reste affichee pendant le chargement des images, l'affiche (canette fermee) ne revient pas.
      if(!keptFrame){showGestureTitle();stage.classList.remove('loaded');stage.classList.remove('is-moving');}
      stage.setAttribute('aria-busy','true');
    },
    onPresent(index,source){
      if(token!==attempt)return;
      trace?.('pose:drawn',index);
      showGestureTitle(index);
      stage.classList.toggle('is-moving',index>0);
      if(canAnimate())heroDetail?.present(index,source);
    },
    onReady({backend,preloading}={}){
      if(token!==attempt)return;
      intro?.ready(backend==='video'||preloading);
      stage.classList.add('loaded');stage.setAttribute('aria-busy','false');
      canvas.dataset.renderMode='blender';
      trace?.('player:ready',canvas.dataset.renderBackend);
      status.textContent='Faites défiler pour faire tourner la canette, l’ouvrir et plonger la cuillère.';
    },
    onError(){
      if(token!==attempt)return;
      trace?.('player:error');
      intro?.finish();
      showGestureTitle();
      heroDetail?.reset();
      stage.classList.remove('loaded');stage.classList.remove('is-moving');stage.setAttribute('aria-busy','false');
      button.hidden=false;button.textContent='Relancer l’animation ↻';
      status.textContent='La photo reste disponible. Vous pouvez relancer l’animation.';
    }
  });
  hero.ready.catch(()=>{});
  const frameProgress=heroFrameProgress(renderedProgress);
  seekDetail(frameProgress);
  hero.render(frameProgress);
}
function holdPoster(){
  intro?.finish();
  showGestureTitle();
  attempt++;trace?.('player:hold');
  hero?.dispose();hero=null;heroDetail?.reset();
  stage.classList.remove('loaded');stage.classList.remove('is-moving');stage.setAttribute('aria-busy','false');
  canvas.hidden=true;button.hidden=true;status.textContent='';
}
button.addEventListener('click',startHero);
addEventListener('tiratiti-input',event=>{
  const next=event.detail.inputProgress;
  if(compact&&canAnimate()&&next!==renderedProgress)playhead.set(next,{immediate:true});
});
addEventListener('tiratiti-scroll',event=>{
  const detail=event.detail,wasPaused=eventPaused;
  eventPaused=Boolean(detail.paused&&!detail.reduced);
  const active=canAnimate();
  heroDetail?.setActive(active);
  if(!active){cancelResume();playhead.suspend();}
  const next=detail.reduced?0:(detail.inputProgress??detail.progress);
  if(!compact||!active||wasPaused||next!==renderedProgress){
    playhead.set(next,{immediate:compact||Boolean(detail.reduced)});
  }
  if(wasPaused&&!eventPaused&&canAnimate()&&resumeFrame===null)playhead.resume();
});
addEventListener('online',()=>{if(!button.hidden&&!reduceMotion.matches)startHero();});

// The product detail reuses the same native Blender materials and rotation.
addEventListener('tiratiti-flavor',event=>{
  const flavor=event.detail.flavor;
  if(!['classique','speculoos','special'].includes(flavor))return;
  const token=++dialogToken;
  dialogPlayer?.dispose();dialogPlayer=null;
  const host=document.querySelector('#dialog-visual');
  const hint=document.querySelector('.drag-hint');
  if(!host||!hint)return;
  host.replaceChildren();
  const photo=document.createElement('img');
  photo.src=flavor==='classique'?'assets/classique.webp?v=opposite-tab-27':flavor==='speculoos'?'assets/photos/packshot-speculoos.webp':'assets/photos/packshot-special.webp';
  photo.alt='Pot Tiratiti '+(flavor==='classique'?'Le Classique':flavor==='speculoos'?'Le Spéculos':'Le Spécial');
  host.classList.toggle('has-product-photo',flavor!=='classique');
  hint.hidden=flavor!=='classique';
  if(flavor!=='classique')photo.className='dialog-packshot';
  host.append(photo);
  if(flavor!=='classique')return;
  const detailCanvas=document.createElement('canvas');
  detailCanvas.setAttribute('role','img');detailCanvas.setAttribute('aria-label','Canette à 360 degrés. Glissez ou utilisez les flèches gauche et droite.');
  detailCanvas.tabIndex=0;host.append(detailCanvas);
  hint.textContent='↔ Glisse sur le pot ou utilise les flèches du clavier';
  let position=0,dragging=false,lastX=0;
  const move=delta=>{
    position=((position+delta)%1+1)%1;
    if(position<1e-9||1-position<1e-9)position=0;
    // Invert the authored easing so a finger moves the can at a steady rate.
    let low=0,high=1;
    for(let i=0;i<24;i++){
      const t=(low+high)/2,eased=t*t*t*(10+t*(-15+6*t));
      if(eased<position)low=t;else high=t;
    }
    const progress=position===0?0:(low+high)/2*.68;
    dialogPlayer?.render(progress);
  };
  detailCanvas.addEventListener('pointerdown',e=>{dragging=true;lastX=e.clientX;detailCanvas.setPointerCapture(e.pointerId);});
  detailCanvas.addEventListener('pointermove',e=>{if(dragging){move((e.clientX-lastX)/600);lastX=e.clientX;}});
  detailCanvas.addEventListener('pointerup',()=>{dragging=false;});
  detailCanvas.addEventListener('pointercancel',()=>{dragging=false;});
  detailCanvas.addEventListener('keydown',e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-.025:.025);}
  });
  dialogPlayer=createRenderedSequence({canvas:detailCanvas,manifestUrl:detailManifestUrl,fixedScale:true,
    onReady(){if(token===dialogToken)photo.hidden=true;},
    onError(){if(token===dialogToken){photo.hidden=false;detailCanvas.hidden=true;hint.textContent='La photo du produit reste disponible.';}}
  });
  dialogPlayer.ready.catch(()=>{});
});
addEventListener('tiratiti-dialog-close',()=>{dialogToken++;dialogPlayer?.dispose();dialogPlayer=null;});
if(stage&&poster){
  if(reduceMotion.matches)holdPoster();else startHero();
  reduceMotion.addEventListener?.('change',()=>{if(reduceMotion.matches)holdPoster();else if(!hero)startHero();});
}else intro?.finish();
