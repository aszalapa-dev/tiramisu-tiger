import {createRenderedSequence as createImageSequence} from './rendered-sequence.js?v=start-17';
import {createNativeVideoSequence} from './native-video-sequence.js?v=start-17';

// Use the original Blender images when a decoder or renderer is unavailable.
export function createRenderedSequence(options,environment={}){
  const {videoManifestUrl,imageProfile,onPreload,onCanvas=()=>{},onFallback=()=>{},onReady=()=>{},onError=()=>{},...base}=options;
  const view=base.canvas.ownerDocument?.defaultView||globalThis;
  const native=environment.supportsVideo??Boolean(videoManifestUrl&&view.VideoDecoder&&view.EncodedVideoChunk);
  const players={
    video:environment.createVideo||createNativeVideoSequence,
    images:environment.createImages||createImageSequence,
  };
  let canvas=base.canvas,player,progress=0,generation=0,disposed=false,settled=false;
  // M2 (19/11) : apres un incident, la derniere pose reste visible (ancien canvas garde dessous) jusqu'a la premiere
  // image du remplacant, et la video est relancee une fois sur un canvas neuf avant le repli sur les images.
  // M13 (audit C10) : si la relance echoue avant sa premiere image, l'ancien canvas reste dessous (pas d'affiche fermee).
  let videoRetried=false,stale=null;
  function dropStale(){if(stale){stale.remove?.();stale=null;}}
  let resolve,reject;const ready=new Promise((yes,no)=>{resolve=yes;reject=no;});ready.catch(()=>{});
  function start(backend){
    if(disposed)return;
    const token=++generation;
    const failed=error=>queueMicrotask(()=>{
      if(disposed||token!==generation)return;
      if(backend!=='images'){
        generation++;
        const shown=canvas.dataset?.frame!==undefined&&typeof canvas.after==='function';
        const keptFrame=shown||Boolean(stale);
        player?.dispose();player=null;
        const retry=backend==='video'&&!videoRetried&&!error?.structural;
        if(retry)videoRetried=true;else onFallback({keptFrame});
        // A WebGL canvas cannot become a 2D canvas after a failed decode.
        const replacement=canvas.cloneNode(false);
        delete replacement.dataset.renderBackend;
        delete replacement.dataset.frame;
        if(shown){canvas.after(replacement);dropStale();stale=canvas;}
        else canvas.replaceWith(replacement);
        canvas=replacement;
        onCanvas(canvas);start(retry?'video':'images');
      }else{
        generation++;dropStale();if(!settled){settled=true;reject(error);}onError(error);
      }
    });
    try{
      const profile=backend==='video'?{manifestUrl:videoManifestUrl}:imageProfile;
      player=players[backend]({...base,...profile,canvas,
        onPreload(ratio){if(!disposed&&token===generation)onPreload?.(ratio);},
        onPresent(index,source){
          if(disposed||token!==generation)return;
          dropStale();
          base.onPresent?.(index,source);
        },
        onReady({preloading=false}={}){
          if(disposed||token!==generation)return;
          canvas.dataset.renderBackend=backend;
          if(!settled){settled=true;resolve({backend});}
          onReady({canvas,backend,preloading});
        },onError:failed});
      player.ready.catch(failed);player.render(progress);
    }catch(error){failed(error);}
  }
  queueMicrotask(()=>start(native&&videoManifestUrl?'video':'images'));
  return {ready,
    render(value){progress=Math.max(0,Math.min(1,Number.isFinite(value)?value:0));if(!disposed)player?.render(progress);},
    dispose(){if(disposed)return;disposed=true;generation++;player?.dispose();dropStale();
      if(!settled){settled=true;reject(new DOMException('Animation fermée.','AbortError'));}}
  };
}
