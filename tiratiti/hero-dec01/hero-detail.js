import {poseURL} from './sequence-assets.js?v=delivery-dec03';
import {placeProductFrame} from './sequence-framing.js?v=delivery-dec03';

const stillDelay=115, heldDelay=180;

export function createHeroDetail({stage,image,manifestUrl,compact,firstIndex,trace}){
  const document=stage.ownerDocument,view=document.defaultView;
  const base=new URL(manifestUrl,document.baseURI);
  const now=()=>view.performance.now();
  let lastInput=now();
  let target=-1,painted=-1,position=-1,generation=0,timer,visibleFrame=null;
  let active=true,touching=false,loadingStill=false;
  let manifest,source;

  function hide(){
    if(!visibleFrame)return;
    image.hidden=true;
    stage.classList.remove('is-detail');
    trace?.('hd:hide',visibleFrame.index);
    visibleFrame=null;
  }
  function cancelPending(){
    generation++;
    view.clearTimeout(timer);
    timer=undefined;
    if(loadingStill){
      loadingStill=false;
      trace?.('hd:cancel');
      image.removeAttribute('src');
    }
  }
  function invalidate(){
    cancelPending();
    hide();
  }
  function place({dimensions,index,crop}){
    const rect=placeProductFrame(dimensions,stage.clientWidth,stage.clientHeight,index,compact);
    if(!rect)return false;
    const [x,y,width,height]=crop,scale=rect.width/dimensions.width;
    Object.assign(image.style,{
      left:(rect.x+x*scale)+'px',
      top:(rect.y+y*scale)+'px',
      width:width*scale+'px',
      height:height*scale+'px',
    });
    return true;
  }
  // M19 (audit C18) : manifeste lu des la premiere image video dessinee (et plus par un preload statique au
  // demarrage) ; la premiere image d'arret n'attend plus un aller-retour. Une lecture echouee est relancee.
  function loadManifest(){
    if(!manifest){manifest=read(base).catch(error=>{manifest=null;throw error;});manifest.catch(()=>{});}
    return manifest;
  }
  function read(url){
    return view.fetch(url).then(response=>{
      if(!response.ok)throw new Error('Image détaillée indisponible.');
      return response.json();
    });
  }
  async function show(token,index,frameSource){
    let objectURL;
    try{
      const dimensions=frameSource?.dimensions??await loadManifest();
      if(token!==generation||document.hidden||!active)return;
      const exact=dimensions.detailFrames?.[index];
      const crop=exact?.crop??dimensions.crops?.[index]??[0,0,dimensions.width,dimensions.height];
      // Reuse the compressed original, bypassing both a second download and
      // the smaller canvas of a memory-limited phone. The spoon has a dedicated still.
      if(!exact&&frameSource?.blob)objectURL=URL.createObjectURL(frameSource.blob);
      loadingStill=true;
      trace?.('hd:request',index,Boolean(exact));
      image.src=objectURL??(exact?new URL(exact.file,base):poseURL(dimensions,index,base)).href;
      await image.decode();
      if(token!==generation||document.hidden)return;
      const frame={dimensions,index,crop};
      if(!place(frame))return;
      visibleFrame=frame;
      image.hidden=false;
      stage.classList.add('is-detail');
      trace?.('hd:visible',index,image.naturalWidth,image.naturalHeight);
    }catch{
      // The moving frame remains visible if a separate still is unavailable.
    }finally{
      if(objectURL)URL.revokeObjectURL(objectURL);
      if(token===generation)loadingStill=false;
    }
  }
  function schedule(){
    if(!active||target<firstIndex||painted!==target||visibleFrame||loadingStill||
       timer!==undefined||source?.blob===null)return;
    const token=++generation,index=target;
    // Count the time spent fetching and decoding toward the pause.
    const remaining=Math.max(0,lastInput+(touching?heldDelay:stillDelay)-now());
    timer=view.setTimeout(()=>{
      timer=undefined;
      show(token,index,source);
    },remaining);
  }
  if(view.ResizeObserver)new view.ResizeObserver(()=>{if(visibleFrame)place(visibleFrame);}).observe(stage);

  return {
    seek(index,nextPosition=index){
      if(index===target&&nextPosition===position)return;
      target=index;
      position=nextPosition;
      lastInput=now();
      // Keep a finished still through sub-pixel scroll changes at the same angle.
      if(visibleFrame?.index===index)return;
      invalidate();
      schedule();
    },
    setTouching(value){
      if(touching===value)return;
      touching=value;
      if(touching){
        lastInput=now();
        cancelPending();
      }else if(timer!==undefined)cancelPending();
      schedule();
    },
    setActive(value){
      if(active===value)return;
      active=value;
      if(active)schedule();
      else{
        touching=false;
        invalidate();
      }
    },
    present(index,frameSource){
      if(index>=0&&!frameSource?.dimensions)loadManifest();
      if(index!==painted)invalidate();
      painted=index;
      source=frameSource;
      schedule();
    },
    reset(){
      painted=-1;
      source=undefined;
      invalidate();
    },
  };
}
