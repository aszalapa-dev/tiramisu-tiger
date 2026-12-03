import {poseURL} from './sequence-assets.js?v=delivery-dec03';
import {placeProductFrame} from './sequence-framing.js?v=delivery-dec03';

const stillDelay=140;

export function createHeroDetail({stage,image,manifestUrl,compact,firstIndex,trace}){
  const document=stage.ownerDocument,view=document.defaultView;
  const base=new URL(manifestUrl,document.baseURI);
  let target=-1,painted=-1,position=-1,generation=0,timer,visibleFrame=null;
  let active=true,touching=false,loadingStill=false;
  let manifest;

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
  async function show(token,index){
    try{
      const dimensions=await loadManifest();
      if(token!==generation||document.hidden)return;
      const exact=dimensions.detailFrames?.[index];
      const url=exact?new URL(exact.file,base):poseURL(dimensions,index,base);
      const crop=exact?.crop??dimensions.crops?.[index]??[0,0,dimensions.width,dimensions.height];
      loadingStill=true;
      trace?.('hd:request',index,Boolean(exact));
      image.src=url.href;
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
      if(token===generation)loadingStill=false;
    }
  }
  function schedule(){
    if(!active||touching||target<firstIndex||painted!==target||visibleFrame)return;
    view.clearTimeout(timer);
    const token=++generation,index=target;
    timer=view.setTimeout(()=>show(token,index),stillDelay);
  }
  if(view.ResizeObserver)new view.ResizeObserver(()=>{if(visibleFrame)place(visibleFrame);}).observe(stage);

  return {
    seek(index,nextPosition=index){
      if(index===target&&nextPosition===position)return;
      target=index;
      position=nextPosition;
      // A slow finger can move within the same decoded pose.
      invalidate();
      schedule();
    },
    setTouching(value){
      if(touching===value)return;
      touching=value;
      if(touching)cancelPending();
      else schedule();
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
    present(index){
      if(index>=0)loadManifest();
      if(index!==painted)invalidate();
      painted=index;
      schedule();
    },
    reset(){
      painted=-1;
      invalidate();
    },
  };
}
