// M6 (19/11) : meme URL que rendered-sequence.js : une seule requete et une seule instance du module.
import {createSequenceTimeline} from './sequence-timeline.js?v=delivery-dec03';
import {placeProductFrame} from './sequence-framing.js?v=delivery-dec03';

// Indexed Annex B AVC. Premultiplied RGB is on the left and alpha on the right.
export function createNativeVideoSequence({canvas,manifestUrl,onReady=()=>{},onError=()=>{},onLayout=()=>{},fixedScale=false,referenceElement,lockProductSize=false,productPoster,pixelDensityLimit=1.5,directScroll=false,largerPortrait=false,onProductLayout,onPresent,onPreload,trace},environment={}){
  const view=canvas.ownerDocument?.defaultView||globalThis,doc=canvas.ownerDocument;
  const fetchFile=environment.fetch||view.fetch.bind(view);
  const manifestURL=new URL(manifestUrl,environment.baseURL||doc?.baseURI||view.location?.href);
  const measure=environment.measure||(()=>lockProductSize&&canvas.clientWidth&&canvas.clientHeight
    ? {width:canvas.clientWidth,height:canvas.clientHeight} : canvas.getBoundingClientRect());
  const measureReference=environment.measureReference||(referenceElement?()=>referenceElement.getBoundingClientRect():null);
  const hidden=environment.isHidden||(()=>Boolean(doc?.hidden));
  const schedule=environment.schedule||view.requestAnimationFrame?.bind(view)||((callback)=>setTimeout(callback,0));
  const cancel=environment.cancel||view.cancelAnimationFrame?.bind(view)||clearTimeout;
  const compact=environment.compact??((view.innerWidth||1024)<=760||
    ((view.innerWidth||1024)<=1024&&view.matchMedia?.('(pointer: coarse)').matches));
  const pixelRatio=Math.min(environment.pixelRatio??view.devicePixelRatio??1,pixelDensityLimit);
  const manifestController=new AbortController();
  let manifest,video,groups,layout,timeline,pose,buffer,videoURL,decoder,renderer,streamJob,priorityJob,sections,configuredSection;
  let referenceWidth=1,referenceHeight=1,referenceX=0,referenceY=0;
  let progress=0,direction=1,epoch=0,sequence=0,raf=null,visible=true,disposed=false,failed=false,settled=false;
  let batch=null,pending=null,displayed=null,lastCoordinate=null,lastScale=1,resolveReady,rejectReady;
  let received=[],streamCompleted=false,rangeIgnored=false,versioned=false,needsRestore=false;
  let partsByFrame,traceRequestId=0,traceReadyTarget=-1;
  const partJobs=new Map();
  // F1 (30/11) : flux leger (toutes les poses, petites) charge en premier, HD a l'arret et en mouvement lent. proxy = manifeste
  // du flux (octets ranges a la suite de la HD dans le meme tampon), liteLayer = son decodeur, liteOff = abandonne sans casser la video.
  let proxy=null,liteLayer=null,liteOff=false,hdPreferred=true,liteStart,liteMbps=0;
  let preloadRatio=-1;
  function reportPreload(ratio){
    if(!onPreload||disposed||failed||ratio<=preloadRatio)return;
    preloadRatio=ratio;
    onPreload(ratio);
  }
  const liteJobs=new Map();const LITE_KEY=10000,LITE_JOBS=2,HD_FAST=90;
  // The two public bundles split the stream partway through the turn. A cold
  // start needs contiguous bytes for the first swipe, plus the original HD pose.
  const START_FRAMES=96;
  let startEnd=0,priorityTimer=null;
  function releasePriority(){
    if(priorityTimer!==null)clearTimer(priorityTimer);
    priorityTimer=null;
  }
  function prioritiseStart(){
    if(!compact||!directScroll||pose.index!==0||proxy.parts.length!==2||!setTimer||!clearTimer)return;
    const last=proxy.packets[START_FRAMES-1];
    if(!last||last.offset+last.size>proxy.parts[0].end)return;
    startEnd=last.offset+last.size;
    // Let both requests run if the first barely moves. Even on a progressing
    // transfer, reserve bandwidth for the beginning for at most one second.
    const resume=()=>{priorityTimer=null;pump();};
    priorityTimer=setTimer(()=>{
      if(contains(video.bytes,Math.min(startEnd,video.bytes+32768)))priorityTimer=setTimer(resume,650);
      else resume();
    },350);
  }
  const FRAME_MS=1000/60,STILL_MS=120;
  let hdDecodeLate=false;
  // Apres un mouvement, plus rien ne reveille pump() : il faut pourtant, doigt arrete, demander la HD et remplacer l'image legere.
  let settleTimer=null;
  function armSettle(){
    if(!setTimer||!proxy||liteOff)return;
    if(settleTimer!==null)clearTimer(settleTimer);
    settleTimer=setTimer(()=>{settleTimer=null;if(canWork())pump();},STILL_MS);
  }
  // The timer is authoritative even when the browser rounds fractional timestamps.
  function moving(){return settleTimer!==null&&now()<lastMotionTime+STILL_MS;}
  // M2 (19/11) : un fragment perdu (reseau coupe, 5xx, corps tronque) est redemande deux fois avant d'abandonner la video.
  const partRetries=new Map();let retryTimer=null;
  const transientError=error=>error instanceof TypeError||error?.name==='NetworkError'||error?.transient===true;
  const structuralError=message=>Object.assign(new Error(message),{structural:true});
  // M12 (audit C4) : hors ligne, un fragment en echec attend l'evenement online sans consommer ses tentatives.
  const offline=environment.isOffline??(()=>view.navigator?.onLine===false);let stopOnlineWait=null;
  let lookahead=0,velocity=0,lastMotionTime=0,rangeTransport,adaptiveRange=false,linkMbps;
  const now=environment.now??(()=>view.performance.now());
  const setTimer=environment.setTimer??view.setTimeout?.bind(view);
  const clearTimer=environment.clearTimer??view.clearTimeout?.bind(view);
  let reversibleCache=false,fineGesture=false,recentExpiry=null;
  let lastLocalReversal=-Infinity,reversalWindowEnds=-Infinity;
  const recentFrames=new Map();
  let incrementalDecode=false,decoderCursor=-1,decoderGop=-1,decodeWatchdog=null;
  // M1 (19/11) : le premier lot apres configure() peut etre lent (decodeur a froid, surfaces HD) ; seuls deux
  // retards consecutifs ensuite font passer durablement au mode avec vidage.
  let coldDecoder=true,lateBatches=0;
  const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});ready.catch(()=>{});
  const canWork=()=>!disposed&&!failed&&visible&&!hidden();
  const close=frame=>frame?.close();
  const isAbort=error=>error?.name==='AbortError';
  const requestOptions=()=>versioned?{cache:'force-cache'}:{};

  function cancelPaint(){if(raf!==null){cancel(raf);raf=null;}}
  function stopJob(job){
    if(job.traceId)trace('net:abort',job.traceId,(job.cursor??job.part.start)-job.part.start);
    job.cancelled=true;
    job.controller.abort();
    job.reader?.cancel()?.catch?.(()=>{});
  }
  function stopNetwork(){
    releasePriority();
    for(const job of [streamJob,priorityJob,...partJobs.values(),...liteJobs.values()])if(job)stopJob(job);
    streamJob=null;priorityJob=null;partJobs.clear();liteJobs.clear();
  }
  function cancelDecodeWatchdog(){if(decodeWatchdog!==null){clearTimer(decodeWatchdog);decodeWatchdog=null;}}
  function clearRecentTimer(){
    if(recentExpiry!==null){clearTimer(recentExpiry);recentExpiry=null;}
  }
  function releaseRecent(){
    clearRecentTimer();
    for(const item of recentFrames.values())close(item.frame);
    recentFrames.clear();
  }
  function remember(item,center){
    if(!item)return;
    if(item.lite){close(item.frame);return;}
    const remaining=fineGesture?reversalWindowEnds-now():0;
    if(remaining<=0||Math.abs(item.index-center)>3||recentFrames.has(item.index)){
      close(item.frame);return;
    }
    recentFrames.set(item.index,item);
    if(recentFrames.size>2){
      let victim=item.index,distance=-1;
      for(const index of recentFrames.keys()){
        const delta=Math.abs(index-center);
        if(delta>distance){victim=index;distance=delta;}
      }
      close(recentFrames.get(victim).frame);recentFrames.delete(victim);
    }
    clearRecentTimer();
    recentExpiry=setTimer(releaseRecent,remaining);
  }
  function cleanup(){
    releaseRecent();cancelDecodeWatchdog();cancelPaint();stopNetwork();manifestController.abort();
    if(retryTimer!==null){clearTimer(retryTimer);retryTimer=null;}
    if(settleTimer!==null){clearTimer(settleTimer);settleTimer=null;}
    stopOnlineWait?.();stopOnlineWait=null;
    if(decoder&&decoder.state!=='closed')decoder.close();
    if(liteLayer&&liteLayer.dec.state!=='closed')liteLayer.dec.close();
    close(pending?.frame);pending=null;close(displayed?.frame);displayed=null;
    renderer?.dispose();renderer=null;
  }
  function fail(error){
    if(disposed||failed)return;failed=true;cleanup();
    if(!settled){settled=true;rejectReady(error);}onError(error);
  }
  function travelDirection(){
    if(!directScroll||lastCoordinate===null)return direction;
    return Math.sign(timeline.frameCoordinate(pose.index,pose)-lastCoordinate)||direction;
  }
  function useful(index){
    const coordinate=timeline.frameCoordinate(index,pose),target=timeline.frameCoordinate(pose.index,pose);
    return travelDirection()>0?coordinate<=target&&(lastCoordinate===null||coordinate>=lastCoordinate):
      coordinate>=target&&(lastCoordinate===null||coordinate<=lastCoordinate);
  }
  function wantPaint(){if(canWork()&&pending&&raf===null)raf=schedule(()=>{raf=null;paint();});}
  function placement(dimensions,index){
    return lockProductSize&&placeProductFrame(dimensions,canvas.width,canvas.height,index,compact,{largerPortrait});
  }
  function alignProduct(){
    if(!lockProductSize||!manifest?.framing?.productLock)return;
    const dimensions=manifest.poster||manifest;
    const rect=placement(dimensions,0);
    if(!rect)return;
    const center=rect.y+dimensions.framing.productLock.frames[0][1]*rect.height/dimensions.height;
    onProductLayout?.({top:(center-.83*rect.diameter)/pixelRatio,bottom:(center+.83*rect.diameter)/pixelRatio});
    if(!productPoster?.style)return;
    productPoster.style.setProperty('--can-poster-width',rect.width/pixelRatio+'px');
    productPoster.style.setProperty('--can-poster-height',rect.height/pixelRatio+'px');
    productPoster.style.setProperty('--can-poster-left',rect.x/pixelRatio+'px');
    productPoster.style.setProperty('--can-poster-top',rect.y/pixelRatio+'px');
  }
  function drawProperties(index,relativeScale,lite){
    const section=(lite?proxy.byFrame:sections)[index];
    let productRect=placement(manifest,index);
    if(section.anchor){
      const [x,y]=manifest.framing.productLock.frames[index];
      const [sectionX,sectionY,diameter]=section.anchor;
      const baseScale=productRect.width/manifest.width,scale=productRect.diameter/diameter;
      productRect={x:productRect.x+x*baseScale-sectionX*scale,
        y:productRect.y+y*baseScale-sectionY*scale,width:section.width*scale,height:section.height*scale};
    }
    return {index,relativeScale,width:section.width,height:section.height,layout,referenceWidth,referenceHeight,
      referenceX,referenceY,codedWidth:section.codedWidth,codedHeight:section.codedHeight,productRect};
  }
  function draw(item){
    const relativeScale=(fixedScale?1:pose.scale)/timeline.frameScale(item.index);
    renderer.draw(item.frame,drawProperties(item.index,relativeScale,item.lite));
    lastScale=relativeScale;
  }
  function paint(){
    if(!canWork()||!pending)return;
    const item=pending;pending=null;
    if(item.epoch!==epoch||!useful(item.index)){close(item.frame);pump();return;}
    const started=trace?now():0;
    try{draw(item);}catch(error){close(item.frame);fail(error);return;}
    trace?.('video:draw',item.index,Math.round((now()-started)*10)/10);
    const again=displayed?.index===item.index; // F1 : la HD qui remplace la version legere de la meme pose ne relance pas le delai de l'image d'arret
    remember(displayed,item.index);displayed=item;lastCoordinate=timeline.frameCoordinate(item.index,pose);needsRestore=false;
    if(canvas.dataset){canvas.dataset.frame=String(item.index+1);canvas.dataset.renderBackend='video';if(proxy)canvas.dataset.layer=item.lite?'lite':'hd';}
    if(!again){environment.onPresent?.(item.index);onPresent?.(item.index);}
    if(!settled){settled=true;resolveReady({frameCount:manifest.frames.length,width:manifest.width,height:manifest.height});onReady();}
    pump();
  }
  function output(frame){
    const current=batch,index=current?.stamps.get(frame.timestamp);
    if(index!==undefined)trace?.('decode:output',index,frame.timestamp);
    // At a slower input cadence even a 25 ms decode can meet the finger's target.
    // Yield to the light stream only if HD fell behind a newer pose.
    if(current?.started!==undefined&&index===current.index&&index!==pose.index&&
       lastMotionTime>current.started&&now()-current.started>FRAME_MS)hdDecodeLate=true;
    const tracked=(current?.lite?liteLayer.incremental:incrementalDecode)&&current&&index!==undefined;
    if(tracked)current.stamps.delete(frame.timestamp);
    try{
      // A direction change invalidates approximations. Keep a decoded pose
      // if it already matches the new exact touch target.
      if(!canWork()||index===undefined||current.epoch!==epoch&&!(directScroll&&index===pose.index)){close(frame);return;}
      if(!useful(index)){
        if(fineGesture&&!current.lite&&index<pose.index&&travelDirection()<0)remember({frame,index},pose.index);
        else close(frame);
        return;
      }
      const lite=Boolean(current.lite);
      if(displayed?.index===index&&(lite||!displayed.lite)){close(frame);return;}
      if(pending){
        const old=timeline.frameCoordinate(pending.index,pose),next=timeline.frameCoordinate(index,pose);
        if(travelDirection()>0?next<old:next>old){close(frame);return;}
        if(next===old&&lite&&!pending.lite){close(frame);return;}close(pending.frame);
      }
      pending={frame,index,epoch,lite};wantPaint();
    }finally{
      if(tracked&&!current.stamps.size){
        cancelDecodeWatchdog();
        // Apres un vidage, WebCodecs exige une image cle : la suite repart du debut du groupe.
        if(current.lite){
          if(current.flushed)liteLayer.cursor=liteLayer.gop=-1;
          else{liteLayer.cursor=current.index;liteLayer.gop=current.gop;liteLayer.late=0;}
          liteLayer.cold=false;
        }else{
          if(current.flushed)decoderCursor=decoderGop=-1;
          else{decoderCursor=current.index;decoderGop=current.gop;lateBatches=0;}
          coldDecoder=false;
        }
        if(batch===current)batch=null;
        queueMicrotask(()=>{if(canWork())pump();});
      }
    }
  }
  function resize(){
    if(disposed)return;const rect=measure(),width=Math.max(1,Math.round(rect.width*pixelRatio)),height=Math.max(1,Math.round(rect.height*pixelRatio));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;renderer?.resize(width,height);needsRestore=true;}
    const reference=lockProductSize&&manifest?.framing?.productLock?null:measureReference?.();
    const xRatio=rect.width>0?width/rect.width:1,yRatio=rect.height>0?height/rect.height:1;
    const refWidth=reference?Math.max(1,reference.width*xRatio):width,refHeight=reference?Math.max(1,reference.height*yRatio):height;
    const refX=reference&&Number.isFinite(reference.left)?(reference.left+reference.width/2-(rect.left||0)-rect.width/2)*xRatio:0;
    const refY=reference&&Number.isFinite(reference.top)?(reference.top+reference.height/2-(rect.top||0)-rect.height/2)*yRatio:0;
    if(refWidth!==referenceWidth||refHeight!==referenceHeight||refX!==referenceX||refY!==referenceY)needsRestore=true;
    referenceWidth=refWidth;referenceHeight=refHeight;referenceX=refX;referenceY=refY;
    alignProduct();
    // A hidden resize clears the backing buffer too; restore on the next show,
    // even if its dimensions and requested pose are now unchanged.
    if(needsRestore&&displayed&&canWork()){
      try{renderer.draw(displayed.frame,drawProperties(displayed.index,lastScale,displayed.lite));needsRestore=false;}catch(error){fail(error);}
    }
    wantPaint();
  }
  function contains(start,end){return received.some(range=>range[0]<=start&&range[1]>=end);}
  function store(bytes,start){
    const end=start+bytes.byteLength;
    if(!Number.isSafeInteger(start)||start<0||end>buffer.length)throw new Error('Données vidéo hors limites.');
    buffer.set(bytes,start);received.push([start,end]);received.sort((a,b)=>a[0]-b[0]);
    const merged=[];for(const range of received){const previous=merged.at(-1);if(previous&&range[0]<=previous[1])previous[1]=Math.max(previous[1],range[1]);else merged.push([...range]);}received=merged;
    if(contains(0,video.bytes))streamCompleted=true;
    if(onPreload&&proxy&&!liteOff&&end>video.bytes&&preloadRatio<1){
      if(startEnd){
        // Only a prefix can be played from zero. The second half may finish first.
        const prefix=received.find(([a,b])=>a<=video.bytes&&b>video.bytes);
        if(prefix)reportPreload(Math.min(1,(prefix[1]-video.bytes)/(startEnd-video.bytes)));
      }else{
        // Other manifests still report distinct light bytes, including retries.
        const loaded=received.reduce((sum,[from,to])=>sum+Math.max(0,to-Math.max(from,video.bytes)),0);
        reportPreload(loaded/proxy.bytes);
      }
    }
    pump();
  }
  function group(index){return groups[index];}
  function groupPackets(packets){
    const groups=[];
    for(let first=0;first<packets.length;){
      let last=first;
      while(last+1<packets.length&&!packets[last+1].key)last++;
      const start=packets[first].offset,rangeEnd=packets[last].offset+packets[last].size;
      for(let index=first;index<=last;index++){
        groups[index]={first,index,start,end:packets[index].offset+packets[index].size,last,rangeEnd};
      }
      first=last+1;
    }
    return groups;
  }
  function downloadWindow(wanted){
    let last=wanted.last,end=wanted.rangeEnd,groups=1;
    // HTTP bytes arrive in ascending order. A backward window would postpone
    // the current missing pose behind the lookahead, so reverse stays one GOP.
    const maxBytes=adaptiveRange&&linkMbps!==undefined&&linkMbps<16?256*1024:512*1024;
    if(direction>0)while(groups<6&&last+1<video.packets.length){
      const next=group(last+1);
      if(next.rangeEnd-wanted.start>maxBytes)break;
      last=next.last;end=next.rangeEnd;groups++;
    }
    return {start:wanted.start,end,first:wanted.first,last};
  }
  async function readResponse(response,job,requestedStart,expectedEnd){
    if(job.traceId)trace('net:headers',job.traceId,response.status);
    if(!response.ok)throw Object.assign(new Error('Vidéo indisponible ('+response.status+').'),
      {transient:response.status>=500||response.status===408||response.status===429});
    let start=0,limit=video.bytes;
    if(job.part){
      if(response.status!==200)throw new Error('Fragment vidéo indisponible.');
      start=job.part.start;limit=job.part.end;
    }else if(response.status===206){
      const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers?.get('content-range')||'');
      if(!match||Number(match[1])!==requestedStart||Number(match[2])+1>video.bytes||Number(match[3])!==video.bytes||Number(match[2])<Number(match[1]))throw new Error('Plage vidéo invalide.');
      start=Number(match[1]);limit=Number(match[2])+1;
      if(limit<expectedEnd)throw new Error('Plage vidéo incomplète.');
    }else if(response.status!==200&&response.status!==undefined)throw new Error('Réponse vidéo invalide.');
    else if(response.status===200&&(requestedStart>0||expectedEnd<video.bytes))rangeIgnored=true;
    if(!job.part&&requestedStart>0&&response.status!==undefined){
      rangeTransport=response.status===206;
      if(canvas.dataset)canvas.dataset.rangeTransport=rangeTransport?'range':'stream';
      if(!rangeTransport&&priorityJob===job){
        // Some hosts ignore Range and return the full file. Keep that body
        // instead of repeatedly cancelling and restarting it on each gesture.
        priorityJob=null;streamJob=job;
      }
    }
    let cursor=start,firstByteAt,firstByteEnd,lastSampleAt;
    if(response.body?.getReader){
      const reader=job.reader=response.body.getReader();
      while(true){const item=await reader.read();if(job.cancelled||disposed||failed)return;
        if(item.done)break;
        const bytes=item.value;if(cursor+bytes.byteLength>limit)throw new Error('Flux vidéo trop long.');
        if(adaptiveRange&&!job.part){
          const stamp=now(),after=cursor+bytes.byteLength;
          if(firstByteAt===undefined){firstByteAt=lastSampleAt=stamp;firstByteEnd=after;}
          else if(stamp-lastSampleAt>=18&&after-firstByteEnd>=32768){
            const sample=(after-firstByteEnd)*.008/(stamp-firstByteAt);
            linkMbps=linkMbps===undefined?sample:.7*linkMbps+.3*sample;
            lastSampleAt=stamp;
          }
        }
        if(job.traceId&&cursor===start&&bytes.byteLength)trace('net:first-byte',job.traceId);
        if(job.part)job.cursor=cursor+bytes.byteLength;
        store(bytes,cursor);cursor+=bytes.byteLength;
      }
    }else{
      const bytes=new Uint8Array(await response.arrayBuffer());if(job.cancelled||disposed||failed)return;
      if(cursor+bytes.byteLength>limit)throw new Error('Flux vidéo trop long.');
      if(job.traceId)trace('net:buffer-ready',job.traceId,bytes.byteLength);
      store(bytes,cursor);cursor+=bytes.byteLength;
    }
    if(!job.cancelled&&cursor!==limit)throw Object.assign(new Error('Flux vidéo incomplet.'),{transient:true});
    if(job.traceId&&!job.cancelled)trace('net:complete',job.traceId,cursor-start);
  }
  // F1 : manifeste du flux leger. Un defaut le fait simplement ignorer (la HD suffit, comme avant).
  function readProxy(input,frameCount){
    const p=input.proxy;
    if(!p||!lockProductSize||input.framing?.productLock?.frames?.length!==frameCount||!Number.isSafeInteger(p.bytes)||p.bytes<=0||p.bytes>16*1024*1024||!Array.isArray(p.packets)||
      p.packets.length!==frameCount||!Array.isArray(p.parts)||!p.parts.length||!Array.isArray(p.sections)||!p.sections.length)return null;
    let end=0,key=-1;
    for(const [i,packet] of p.packets.entries()){
      if(!packet||!Number.isSafeInteger(packet.offset)||!Number.isSafeInteger(packet.size)||packet.size<=0||packet.offset!==end||typeof packet.key!=='boolean')return null;
      if(packet.key)key=i;if(key<0||i-key>=12)return null;
      end=packet.offset+packet.size;
    }
    if(end!==p.bytes)return null;
    const heads=new Set(p.packets.filter(packet=>packet.key).map(packet=>packet.offset));
    let cursor=0;
    for(const part of p.parts){
      if(part?.start!==cursor||!heads.has(part.start)||!Number.isSafeInteger(part.end)||part.end<=part.start||part.end>p.bytes||typeof part.url!=='string'||!part.url)return null;
      cursor=part.end;
    }
    if(cursor!==p.bytes)return null;
    let previous=-1;
    for(const section of p.sections){
      if(!section||!Number.isSafeInteger(section.start)||section.start<=previous||section.start>=frameCount||!p.packets[section.start].key||previous===-1&&section.start!==0||
        !(section.width>0&&section.height>0&&section.alphaWidth>0)||section.codedWidth!==section.width+section.alphaWidth||section.codedHeight!==section.height||
        typeof section.codec!=='string'||!section.codec.startsWith('avc1.')||!Array.isArray(section.anchor)||section.anchor.length!==3||
        !section.anchor.every(Number.isFinite)||section.anchor[2]<=0)return null;
      previous=section.start;
    }
    const shift=video.bytes,packets=p.packets.map(packet=>({...packet,offset:packet.offset+shift}));
    const byFrame=[];
    for(const [i,section] of p.sections.entries()){
      const config={codec:section.codec,codedWidth:section.codedWidth,codedHeight:section.codedHeight,optimizeForLatency:true,hardwareAcceleration:'prefer-hardware'};
      // un seul objet par section : le decodeur ne se reconfigure qu'au changement de section (defaut 1 du controle du 30/11)
      const shared={...section,config};
      for(let index=section.start;index<(p.sections[i+1]?.start??frameCount);index++)byFrame[index]=shared;
    }
    const parts=p.parts.map(part=>({...part,start:part.start+shift,end:part.end+shift})),partOf=[];
    for(let index=0,k=0;index<packets.length;index++){while(packets[index].offset>=parts[k].end)k++;partOf[index]=k;}
    return {revision:p.revision,bytes:p.bytes,end:shift+p.bytes,packets,parts,partOf,byFrame,groups:groupPackets(packets)};
  }
  const liteActive=()=>Boolean(proxy&&!liteOff&&liteLayer);
  const liteDone=()=>contains(video.bytes,proxy.end);
  function disableLite(error){
    if(liteOff)return;liteOff=true;trace?.('lite:off',String(error?.message??error));
    releasePriority();
    for(const job of liteJobs.values())stopJob(job);liteJobs.clear();
    if(batch?.lite){batch=null;cancelDecodeWatchdog();} // ne coupe pas le chien de garde d'un lot HD en vol
    if(pending?.lite){close(pending.frame);pending=null;}
    if(liteLayer&&liteLayer.dec.state!=='closed')liteLayer.dec.close();
    reportPreload(1);
    if(canWork())pump();
  }
  // M2/M11/M12 : meme politique de reprise pour un fragment HD ou leger ; `fatal` decide ce que vaut l'echec definitif.
  function failPart(key,error,fatal){
    const t=now(),old=partRetries.get(key);
    const retry=old&&t-(old.last??0)<10000?old:{attempts:0,until:0,last:0};
    if(transientError(error)&&offline()){
      partRetries.set(key,{attempts:retry.attempts,until:Infinity,last:retry.last??0,offline:true});
      trace?.('net:offline',key);waitOnline();return;
    }
    if(!transientError(error)||retry.attempts>=2||!setTimer){fatal(error);return;}
    retry.attempts++;retry.last=t;retry.until=t+(retry.attempts===1?250:1000);partRetries.set(key,retry);
    trace?.('net:retry',key,retry.attempts);
    armRetry();
  }
  function requestLite(){
    if(!proxy||liteOff||!buffer)return;
    if(liteStart===undefined)prioritiseStart();
    if(priorityTimer!==null&&(pose.index!==0||contains(video.bytes,startEnd)))releasePriority();
    const live=()=>[...liteJobs.values()].filter(job=>!job.done).length;
    const here=proxy.partOf[pose.index]??0,step=travelDirection();
    const order=[...proxy.parts.keys()].sort((a,b)=>Math.abs(a-here)-Math.abs(b-here)||(step>0?b-a:a-b));
    for(const i of order){
      if(live()>=(priorityTimer===null?LITE_JOBS:1))break;
      const part=proxy.parts[i],key=LITE_KEY+i;
      if(liteJobs.has(i)&&!liteJobs.get(i).done||contains(part.start,part.end))continue;
      if((partRetries.get(key)?.until??0)>now())continue;
      const url=new URL(part.url,manifestURL);if(typeof proxy.revision==='string'&&proxy.revision)url.searchParams.set('v',proxy.revision);
      const job={part,controller:new AbortController(),cancelled:false,done:false,bytes:part.end-part.start,at:now()};
      liteJobs.set(i,job);liteStart??=job.at;
      fetchFile(url.href,{signal:job.controller.signal,...(proxy.revision?{cache:'force-cache'}:{})})
        .then(response=>readResponse(response,job,part.start,part.end))
        .then(()=>{job.done=true;partRetries.delete(key);
          if(liteDone()){const ms=now()-liteStart;if(ms>0)liteMbps=proxy.bytes*8/ms/1000;trace?.('lite:done',Math.round(ms),Math.round(liteMbps));}})
        .catch(error=>{job.done=true;
          if(job.cancelled||disposed||failed||isAbort(error))return;
          releasePriority();failPart(key,error,disableLite);})
        .finally(()=>{if(liteJobs.get(i)===job)liteJobs.delete(i);pump();});
    }
  }
  // Combien de poses consecutives ont deja leur HD complete, de la pose demandee vers l'avant du mouvement.
  function hdCoverage(index,step,limit){
    let n=0;
    for(let i=index;i>=0&&i<groups.length&&n<limit;i+=step){const g=group(i);if(!contains(g.start,g.end))return n;n++;}
    return limit; // bord de la sequence (ou limite) atteint : rien d'autre a couvrir
  }
  // Nettete stable : la HD s'affiche a l'arret, ou en mouvement si elle couvre largement ce qui arrive. Deux seuils (hysteresis)
  // evitent d'alterner image nette et image douce a chaque groupe de poses.
  function updateHdPreference(index){
    if(!liteActive()){hdPreferred=true;return;}
    if(!moving()){hdDecodeLate=false;hdPreferred=true;return;}
    if(hdDecodeLate){hdPreferred=false;return;}
    const speed=Math.abs(velocity)*1000,need=Math.max(12,Math.min(60,Math.round(speed*.25)));
    const ahead=hdCoverage(index,travelDirection(),60);
    if(ahead>=need)hdPreferred=true;else if(ahead<Math.max(3,need/3))hdPreferred=false;
  }
  function requestParts(wanted){
    const lite=Boolean(proxy&&!liteOff);
    if(lite&&!liteDone())requestLite();
    if(streamCompleted)return;
    const current=partsByFrame[wanted.index],step=travelDirection();
    const lead=lookahead&&now()-lastMotionTime<60?Math.trunc(Math.max(-32,Math.min(32,velocity*lookahead))):0;
    const forecast=partsByFrame[Math.max(0,Math.min(video.packets.length-1,wanted.index+lead))];
    const next=current+step,previous=current-step;
    const candidates=lead?[forecast,current,next,previous]:[current,next,next+step,previous];
    // Both light requests can stall before their first byte while HD works. In that case
    // keep one HD slot for the current pose, with no speculation or cancellation on a swipe.
    // Light bytes live after the HD stream in the sorted, merged receive ranges.
    const liteLoading=lite&&!liteDone();
    const stalled=liteLoading&&compact&&directScroll&&settled&&now()-liteStart>=2000&&received.at(-1)?.[1]<=video.bytes;
    const waitForLite=lead&&settled&&!stalled;
    const fast=lite&&!liteLoading&&lead&&Math.abs(velocity)*1000>Math.max(HD_FAST,liteMbps*5.34*.7);
    const desired=new Set(liteLoading?(waitForLite||partJobs.size?partJobs.keys():[current]):fast?partJobs.keys():settled||lead?candidates:[current]);
    for(const [index,job] of partJobs){
      if(desired.has(index))continue;
      const cursor=job.cursor??job.part.start;
      // F1 : un fragment deja recu a plus du quart vaut mieux termine que jete (0,36 a 0,64 Mo perdus par essai).
      const nearCompletion=cursor>job.part.start&&(job.part.end-cursor<=65536||cursor-job.part.start>=(job.part.end-job.part.start)/4);
      // Let a small transfer finish its first round trip while the finger is
      // still moving. A discrete jump may replace an obsolete request.
      const keepSmall=Boolean(lead)&&job.part.end-job.part.start<=320*1024; // M8 : fragments HD d'un groupe d'images (136-312 Ko en CRF 21), annules en boucle sous 150 Ko ; garde M17
      if(!keepSmall&&!nearCompletion&&Math.abs(index-current)>1){partJobs.delete(index);stopJob(job);}
    }
    for(const index of desired){
      if(partJobs.size>=2){
        // M2 : un doigt arrete sur une pose dont le fragment manque (nouvelle tentative, saut) passe avant
        // l'anticipation ; un transfert presque termine est garde. M10 (audit C1) : seulement doigt arrete
        // (lead = 0 : plus de 60 ms sans changement de pose, saut ou inversion), sinon chaque fin de transfert
        // annulait les previsions et des fragments deja en partie recus, ensuite retelecharges en entier.
        const part=video.parts[index];
        if(lead||index!==current||!part||partJobs.has(index)||contains(part.start,part.end)||(partRetries.get(index)?.until??0)>now())break;
        const victim=[...partJobs].filter(([other,job])=>{const cursor=job.cursor??job.part.start;
          return other!==current&&!(cursor>job.part.start&&job.part.end-cursor<=65536);})
          .sort((a,b)=>Math.abs(b[0]-current)-Math.abs(a[0]-current))[0];
        if(!victim)break;
        partJobs.delete(victim[0]);stopJob(victim[1]);
      }
      const part=video.parts[index];
      if(!part||partJobs.has(index)||contains(part.start,part.end))continue;
      if((partRetries.get(index)?.until??0)>now())continue;
      const url=new URL(part.url,manifestURL);if(versioned)url.searchParams.set('v',manifest.revision);
      const job={part,controller:new AbortController(),cancelled:false};
      if(trace){
        job.traceId=++traceRequestId;
        trace('net:request',job.traceId,index,part.end-part.start,wanted.index);
      }
      partJobs.set(index,job);
      if(canvas.dataset)canvas.dataset.rangeTransport='parts';
      fetchFile(url.href,{signal:job.controller.signal,...requestOptions()})
        .then(response=>readResponse(response,job,part.start,part.end))
        .then(()=>{if(!job.cancelled)partRetries.delete(index);})
        .catch(error=>{
          if(job.cancelled||disposed||failed||isAbort(error))return;
          // M11 (audit C3) : budget de 2 tentatives renouvele apres 10 s ; minuteur unique arme sur l'echeance la plus proche.
          const t=now(),old=partRetries.get(index);
          const retry=old&&t-(old.last??0)<10000?old:{attempts:0,until:0,last:0};
          if(transientError(error)&&offline()){
            partRetries.set(index,{attempts:retry.attempts,until:Infinity,last:retry.last??0,offline:true});
            trace?.('net:offline',index);waitOnline();return;
          }
          if(!transientError(error)||retry.attempts>=2||!setTimer){fail(error);return;}
          retry.attempts++;retry.last=t;retry.until=t+(retry.attempts===1?250:1000);partRetries.set(index,retry);
          trace?.('net:retry',index,retry.attempts);
          armRetry();
        })
        .finally(()=>{if(partJobs.get(index)===job){partJobs.delete(index);pump();}});
    }
  }
  function waitOnline(){
    if(stopOnlineWait||disposed||failed)return;
    const resume=()=>{
      stopOnlineWait?.();stopOnlineWait=null;
      if(disposed||failed)return;
      for(const [i,r] of partRetries)if(r.offline)partRetries.delete(i);
      trace?.('net:online');pump();
    };
    stopOnlineWait=environment.onOnline?environment.onOnline(resume):
      (view.addEventListener?.('online',resume),()=>view.removeEventListener?.('online',resume));
  }
  function armRetry(){
    if(retryTimer!==null){clearTimer(retryTimer);retryTimer=null;}
    if(disposed||failed||!setTimer)return;
    const t=now();let due=Infinity;
    for(const r of partRetries.values())if(r.until>t&&r.until<due)due=r.until;
    if(due<Infinity)retryTimer=setTimer(()=>{retryTimer=null;pump();armRetry();},due-t);
  }
  function startStream(){
    if(!canWork()||!video||partsByFrame||streamJob||streamCompleted||priorityJob)return;
    const start=!rangeIgnored&&received[0]?.[0]===0?received[0][1]:0;
    if(start>=video.bytes)return;
    const job={controller:new AbortController(),cancelled:false};streamJob=job;
    fetchFile(videoURL,{signal:job.controller.signal,...requestOptions(),...(start&&rangeTransport!==false?{headers:{Range:`bytes=${start}-${video.bytes-1}`}}:{})})
      .then(response=>readResponse(response,job,start,video.bytes))
      .catch(error=>{if(!job.cancelled&&!disposed&&!failed&&!isAbort(error))fail(error);})
      .finally(()=>{if(streamJob===job)streamJob=null;});
  }
  function requestRange(wanted){
    // Reuse the full response when the CDN ignores Range.
    if(rangeIgnored)return;
    if(rangeTransport===false)return;
    // Predict only the bytes to fetch. The painted pose still tracks the actual
    // scroll target, with the same exact fallback for jumps or idle input.
    const lead=lookahead&&now()-lastMotionTime<60?Math.trunc(Math.max(-32,Math.min(32,velocity*lookahead))):0;
    let forecast=lead&&Math.sign(lead)===direction&&wanted.index===pose.index&&lastCoordinate!==null?
      group(Math.max(0,Math.min(video.packets.length-1,wanted.index+lead))):wanted;
    if(forecast!==wanted&&contains(forecast.start,forecast.rangeEnd))forecast=wanted;
    if(priorityJob&&contains(priorityJob.start,priorityJob.end)){priorityJob.cancelled=true;priorityJob.controller.abort();priorityJob=null;}
    if(contains(wanted.start,wanted.end))return;
    // The sequential stream is already delivering this GOP. Preserve its
    // partially received opening keyframe instead of paying another round trip.
    const prefix=received[0]?.[0]===0?received[0][1]:0;
    if(streamJob&&wanted.start<=prefix)return;
    if(priorityJob?.start===wanted.start&&priorityJob?.end===wanted.rangeEnd)return;
    if(priorityJob&&priorityJob.epoch===epoch){
      // Keep useful bytes already in flight when the gesture enters the next
      // covered GOP instead of restarting its network round trip.
      if(wanted.first>=priorityJob.first&&wanted.last<=priorityJob.last)return;
      if(forecast!==wanted&&forecast.first>=priorityJob.first&&forecast.first<=priorityJob.last)return;
      const near=direction>0?priorityJob.last:priorityJob.first;
      const coordinate=timeline.frameCoordinate(near,pose),target=timeline.frameCoordinate(pose.index,pose);
      if(direction>0?coordinate<=target+Math.max(6,lead)&&(lastCoordinate===null||coordinate>=lastCoordinate):
        coordinate>=target+Math.min(-6,lead)&&(lastCoordinate===null||coordinate<=lastCoordinate))return;
    }
    if(priorityJob){priorityJob.cancelled=true;priorityJob.controller.abort();priorityJob.reader?.cancel()?.catch?.(()=>{});}
    // Give the visible seek the bandwidth; its compressed bytes share the same
    // buffer. The prefix resumes from its received offset when no window needs it.
    if(streamJob){const stream=streamJob;streamJob=null;stream.cancelled=true;stream.controller.abort();stream.reader?.cancel()?.catch?.(()=>{});}
    let window=downloadWindow(forecast);
    if(direction<0&&forecast.first<wanted.first&&wanted.rangeEnd-window.start<=256*1024){
      window={...window,end:wanted.rangeEnd,last:wanted.last};
    }
    const job={...window,epoch,controller:new AbortController(),cancelled:false};priorityJob=job;
    fetchFile(videoURL,{signal:job.controller.signal,...requestOptions(),headers:{Range:`bytes=${job.start}-${job.end-1}`}})
      .then(response=>readResponse(response,job,job.start,job.end))
      .catch(error=>{if(!job.cancelled&&!disposed&&!failed&&!isAbort(error))fail(error);})
      .finally(()=>{if(priorityJob===job){priorityJob=null;pump();}else if(streamJob===job){streamJob=null;pump();}});
  }
  function prefetch(wanted){
    if(direction<0||priorityJob||streamCompleted||rangeIgnored||!contains(wanted.start,wanted.rangeEnd))return;
    // The prefix already has a stream. Only refill a detached seek window, up
    // to four cached GOPs before its tail, so the next RTT overlaps movement.
    const prefix=received[0]?.[0]===0?received[0][1]:0;
    if(wanted.start<prefix)return;
    let index=wanted.last+1;
    for(let groups=0;groups<4&&index<video.packets.length;groups++){
      const next=group(index);
      if(!contains(next.start,next.rangeEnd)){requestRange({...next,end:next.rangeEnd});return;}
      index=next.last+1;
    }
  }
  function pump(){
    if(!canWork()||!video||!buffer||!partsByFrame&&!videoURL)return; // M8 : rien avant l'initialisation (tampon, versions) ; sinon fragment 0 sans ?v= et TypeError dans store()
    const wanted=group(pose.index);
    if(trace&&traceReadyTarget!==pose.index&&contains(wanted.start,wanted.end)){
      traceReadyTarget=pose.index;
      trace('video:bytes-ready',pose.index);
    }
    if(partsByFrame)requestParts(wanted);
    else{
      if(!rangeIgnored&&priorityJob&&contains(priorityJob.start,priorityJob.end)){stopJob(priorityJob);priorityJob=null;}
      if(!contains(wanted.start,wanted.end))requestRange(wanted);else prefetch(wanted);
      // store() may clear a complete priority before its promise finally runs.
      // Decide the next priority first, then resume even when the pose is idle.
      if(!priorityJob)startStream();
    }
    if(!decoder||!sections)return; // F1 : le reseau peut partir avant la verification du codec, pas le decodage
    updateHdPreference(wanted.index);
    const lite=liteActive();
    const hdReady=contains(wanted.start,wanted.end),hdUsable=hdReady&&hdPreferred;
    const done=item=>item?.index===pose.index&&(!item.lite||!hdUsable); // une image legere restee affichee attend toujours sa HD, meme couche abandonnee
    if(done(pending)&&pending.epoch===epoch||done(displayed))return;
    const cached=recentFrames.get(pose.index);
    if(cached){
      close(pending?.frame);pending={...cached,epoch};
      recentFrames.delete(pose.index);
      if(!recentFrames.size)clearRecentTimer();
      wantPaint();return;
    }
    if(batch)return;
    let candidate=hdUsable?wanted:null,distance=Infinity,layer='hd';
    if(lite){
      // Pose exacte : HD si elle est prete et souhaitee, sinon la version legere, sinon la HD disponible sans attendre.
      // Avant la premiere image dessinee, l'affiche reste tant que rien n'a bouge : seule la HD la remplace.
      const early=settled||lastMotionTime>0;
      if(!candidate&&early){
        const g=proxy.groups[pose.index];
        if(contains(g.start,g.end)){candidate=g;layer='lite';}
        else if(hdReady)candidate=wanted;
      }else if(!candidate&&hdReady)candidate=wanted;
      if(!candidate&&early&&!timeline.loopFrames){
        // Ni la pose exacte : la plus proche deja arrivee, HD ou legere, entre la pose demandee et la derniere affichee.
        const travel=travelDirection(),edge=lastCoordinate??(travel>0?0:groups.length-1);
        const queued=pending?pending.index+travel:edge,boundary=travel>0?Math.max(edge,queued):Math.min(edge,queued);
        for(let index=wanted.index;travel>0?index>=boundary:index<=boundary;index-=travel){
          if(index===displayed?.index)continue;
          const l=proxy.groups[index],h=group(index);
          if(hdPreferred&&contains(h.start,h.end)){candidate=h;layer='hd';break;}
          if(contains(l.start,l.end)){candidate=l;layer='lite';break;}
          if(contains(h.start,h.end)){candidate=h;layer='hd';break;}
        }
      }
    }else if(!candidate&&!timeline.loopFrames){
      // On a linear timeline, start with the closest pose and stop at the
      // last displayed or queued pose. Closed rotation timelines can wrap.
      const travel=travelDirection();
      const edge=lastCoordinate??(travel>0?0:groups.length-1);
      const queued=pending?pending.index+travel:edge;
      const boundary=travel>0?Math.max(edge,queued):Math.min(edge,queued);
      for(let index=wanted.index;travel>0?index>=boundary:index<=boundary;index-=travel){
        if(index===displayed?.index)continue;
        const available=group(index);
        if(contains(available.start,available.end)){candidate=available;break;}
      }
    }else if(!candidate)for(let index=0;index<video.packets.length;index++){
      if(index===displayed?.index||index===pending?.index||!useful(index))continue;
      if(pending){const next=timeline.frameCoordinate(index,pose),waiting=timeline.frameCoordinate(pending.index,pose);if(travelDirection()>0?next<=waiting:next>=waiting)continue;}
      const available=group(index);if(!contains(available.start,available.end))continue;
      const delta=Math.abs(timeline.frameCoordinate(index,pose)-timeline.frameCoordinate(pose.index,pose));
      if(delta<distance){candidate=available;distance=delta;}
    }
    if(!candidate)return;
    if(layer==='lite'){submitLite(candidate);return;}
    const section=sections[candidate.index];
    const current=batch={epoch,index:candidate.index,gop:candidate.first,stamps:new Map()};
    if(compact&&directScroll&&settled&&lite&&moving())current.started=now();
    const first=incrementalDecode&&configuredSection===section&&decoderGop===candidate.first&&decoderCursor<candidate.index?decoderCursor+1:candidate.first;
    const finish=()=>{if(batch===current)batch=null;if(canWork())pump();};
    const flush=()=>Promise.resolve(decoder.flush()).then(finish).catch(error=>{if(!disposed&&!failed)fail(error);});
    try{
      if(configuredSection!==section){
        decoder.configure(section.config);
        configuredSection=section;decoderCursor=decoderGop=-1;coldDecoder=true;
      }
      trace?.('decode:submit',candidate.index,first,candidate.index-first+1,decoder.decodeQueueSize??null,(sequence+1)*33333);
      for(let index=first;index<=candidate.index;index++){
        const packet=video.packets[index],timestamp=++sequence*33333;current.stamps.set(timestamp,index);
        const init={type:packet.key?'key':'delta',timestamp,data:buffer.subarray(packet.offset,packet.offset+packet.size)};
        const chunk=environment.createChunk?environment.createChunk(init):new view.EncodedVideoChunk(init);decoder.decode(chunk);
      }
      if(!incrementalDecode){flush();return;}
      // Some decoders withhold output until a flush. Keep a bounded one-time
      // watchdog and fall back to the independent GOP seek in that browser.
      if(batch===current)decodeWatchdog=setTimer(()=>{
        decodeWatchdog=null;
        if(batch!==current||disposed||failed)return;
        current.flushed=true;decoderCursor=decoderGop=-1;
        if(!coldDecoder&&++lateBatches>=2){
          releaseRecent();fineGesture=false;
          incrementalDecode=false;
          if(canvas.dataset)canvas.dataset.decoderMode="flush-fallback";
          trace?.('decode:mode','flush-fallback');
        }else trace?.('decode:late',coldDecoder?'cold':lateBatches);
        coldDecoder=false;
        flush();
      },Math.max(42,18*(candidate.index-first+1)));
    }catch(error){batch=null;fail(error);}
  }
  // F1 : decodage d'une pose legere. Meme principe que la HD (groupe complet, suite incrementale, chien de garde), sur son propre
  // decodeur. Un defaut abandonne le flux leger, jamais la video.
  function submitLite(candidate){
    const L=liteLayer,section=proxy.byFrame[candidate.index];
    const current=batch={epoch,index:candidate.index,gop:candidate.first,stamps:new Map(),lite:true};
    const first=L.incremental&&L.configured===section&&L.gop===candidate.first&&L.cursor<candidate.index?L.cursor+1:candidate.first;
    const finish=()=>{if(batch===current)batch=null;if(canWork())pump();};
    const flush=()=>Promise.resolve(L.dec.flush()).then(finish).catch(error=>{if(!disposed&&!failed){if(batch===current)batch=null;disableLite(error);}});
    try{
      if(L.configured!==section){L.dec.configure(section.config);L.configured=section;L.cursor=L.gop=-1;L.cold=true;}
      trace?.('decode:lite',candidate.index,first,candidate.index-first+1);
      for(let index=first;index<=candidate.index;index++){
        const packet=proxy.packets[index],timestamp=++sequence*33333;current.stamps.set(timestamp,index);
        const init={type:packet.key?'key':'delta',timestamp,data:buffer.subarray(packet.offset,packet.offset+packet.size)};
        L.dec.decode(environment.createChunk?environment.createChunk(init):new view.EncodedVideoChunk(init));
      }
      if(!L.incremental){flush();return;}
      if(batch===current)decodeWatchdog=setTimer(()=>{
        decodeWatchdog=null;
        if(batch!==current||disposed||failed)return;
        current.flushed=true;L.cursor=L.gop=-1;
        if(!L.cold&&++L.late>=2){L.incremental=false;trace?.('decode:lite-mode','flush-fallback');}
        L.cold=false;
        flush();
      },Math.max(42,18*(candidate.index-first+1)));
    }catch(error){if(batch===current)batch=null;disableLite(error);}
  }
  function render(value){
    if(disposed||failed)return;
    const next=Math.min(1,Math.max(0,Number.isFinite(value)?value:0)),previous=progress,oldDirection=direction;
    progress=next;if(!timeline)return;const oldPose=pose;pose=timeline.pose(progress);
    // Small finger reversals inside one pose must keep its decode in flight.
    if(directScroll&&pose.segment==='linear'&&oldPose?.index===pose.index)return;
    traceReadyTarget=-1;
    if(next!==previous)direction=next>previous?1:-1;
    if((lookahead||reversibleCache)&&oldPose&&oldPose.index!==pose.index){
      const stamp=now(),elapsed=stamp-lastMotionTime,delta=pose.index-oldPose.index;
      velocity=direction===oldDirection&&elapsed>0&&elapsed<60&&Math.abs(delta)<=24?delta/elapsed:0;
      lastMotionTime=stamp;armSettle();
      if(reversibleCache){
        // Two quick changes of direction distinguish fingertip scrubbing
        // from a normal forward/back swipe. Keep the latter on the fast path.
        if(Math.abs(delta)>2){
          lastLocalReversal=reversalWindowEnds=-Infinity;
        }else if(direction!==oldDirection){
          if(stamp-lastLocalReversal<220)reversalWindowEnds=stamp+180;
          lastLocalReversal=stamp;
        }
        fineGesture=stamp<reversalWindowEnds;
        if(!fineGesture&&recentFrames.size)releaseRecent();
      }
    }
    // Rotation dialogs wrap progress at one turn; infer their actual short direction.
    if(oldPose?.segment==='rotation'&&pose.segment==='rotation'&&oldPose.index!==pose.index&&timeline.distance(oldPose.index,pose.index)<=timeline.loopFrames/4){
      let delta=pose.index-oldPose.index;if(Math.abs(delta)>timeline.loopFrames/2)delta-=Math.sign(delta)*timeline.loopFrames;direction=Math.sign(delta);
    }
    if(direction!==oldDirection||Math.abs(next-previous)>.10){
      epoch++;
      if(!directScroll)lastCoordinate=null;
      if(directScroll&&pending?.index===pose.index)pending.epoch=epoch;
      else{close(pending?.frame);pending=null;}
    }
    if(direction!==oldDirection&&priorityJob&&!rangeIgnored){
      const wanted=group(pose.index),obsolete=direction<0?priorityJob.first>wanted.last:priorityJob.last<wanted.first;
      if(obsolete){const job=priorityJob;priorityJob=null;job.cancelled=true;job.controller.abort();job.reader?.cancel()?.catch?.(()=>{});}
    }
    if(displayed?.index===pose.index&&canWork()){
      const scale=(fixedScale?1:pose.scale)/timeline.frameScale(displayed.index);
      if(scale!==lastScale){try{draw(displayed);}catch(error){fail(error);}}
    }
    pump();wantPaint();
  }
  function visibilityChanged(){
    if(!canWork()){
      releaseRecent();fineGesture=false;lastLocalReversal=reversalWindowEnds=-Infinity;
      cancelPaint();stopNetwork();return;
    }
    resize();pump();wantPaint();
  }
  function validate(input){
    const v=input.video,frames=input.frames;
    const alphaWidth=v?.alphaWidth??input.width;
    const scaledHeight=lockProductSize&&input.framing?.productLock&&Number.isSafeInteger(v?.codedHeight)&&
      v.codedHeight>0&&v.codedHeight<=input.height;
    if(!(input.width>0&&input.height>0&&input.width<=4096&&input.height<=4096)||!Array.isArray(frames)||!frames.length||!v||
      v.parts===undefined&&(typeof v.url!=='string'||!v.url)||typeof v.codec!=='string'||!v.codec.startsWith('avc1.')||!Number.isSafeInteger(v.bytes)||v.bytes<=0||v.bytes>64*1024*1024||
      !Number.isSafeInteger(alphaWidth)||alphaWidth<1||alphaWidth>input.width||
      v.codedWidth!==input.width+alphaWidth||v.codedHeight!==input.height&&!scaledHeight||
      !Array.isArray(v.packets)||v.packets.length!==frames.length)
      throw new Error('Manifeste vidéo invalide.');
    const logical=input.layout;
    if(logical!==undefined&&(!logical||!Number.isSafeInteger(logical.width)||!Number.isSafeInteger(logical.height)||!Number.isSafeInteger(logical.top)||
      logical.width!==input.width||logical.height<=0||logical.top<0||logical.top+logical.height!==input.height))throw new Error('Cadrage vidéo invalide.');
    let previousEnd=0,key=-1;
    v.packets.forEach((packet,index)=>{
      if(!Number.isSafeInteger(packet.offset)||!Number.isSafeInteger(packet.size)||packet.offset<previousEnd||packet.size<=0||packet.offset+packet.size>v.bytes||
        typeof packet.key!=='boolean'||!Number.isSafeInteger(packet.timestamp)||packet.timestamp<0)throw new Error('Index vidéo invalide.');
      if(packet.key)key=index;if(key<0||index-key>=6)throw new Error('Groupe vidéo trop long.');previousEnd=packet.offset+packet.size;
    });
    if(v.parts!==undefined){
      if(!Array.isArray(v.parts)||!v.parts.length||v.parts.length>v.packets.length)throw new Error('Fragments vidéo invalides.');
      const heads=new Set(v.packets.filter(packet=>packet.key).map(packet=>packet.offset));
      let end=0;
      for(const part of v.parts){
        if(part?.start!==end||!heads.has(part.start)||!Number.isSafeInteger(part.end)||
          part.end<=part.start||part.end>v.bytes||typeof part.url!=='string'||!part.url)
          throw new Error('Fragment vidéo invalide.');
        end=part.end;
      }
      if(end!==v.bytes)throw new Error('Fragments vidéo incomplets.');
    }
    if(v.sections!==undefined){
      if(!lockProductSize||!Array.isArray(v.sections)||v.sections.length<2||v.sections.length>4||
        input.framing?.productLock?.frames?.length!==frames.length)throw new Error('Sections vidéo invalides.');
      let previous=-1;
      for(const section of v.sections){
        if(!Number.isSafeInteger(section.start)||section.start<=previous||section.start>=frames.length||
          !v.packets[section.start]?.key||previous===-1&&section.start!==0||
          !Number.isSafeInteger(section.width)||section.width<=0||section.width>4096||
          !Number.isSafeInteger(section.height)||section.height<=0||section.height>4096||
          !Number.isSafeInteger(section.alphaWidth)||section.alphaWidth<1||section.alphaWidth>section.width||
          section.codedWidth!==section.width+section.alphaWidth||
          !Number.isSafeInteger(section.codedHeight)||section.codedHeight<1||section.codedHeight>section.height||
          typeof section.codec!=='string'||!section.codec.startsWith('avc1.')||
          !Array.isArray(section.anchor)||section.anchor.length!==3||!section.anchor.every(Number.isFinite)||section.anchor[2]<=0)
          throw new Error('Section vidéo invalide.');
        previous=section.start;
      }
    }
    return input;
  }
  const unresize=environment.observeResize?environment.observeResize(resize):observeResize();
  const unvisible=environment.observeVisibility?environment.observeVisibility(value=>{visible=value;visibilityChanged();}):observeVisibility();
  const undocument=environment.onDocumentVisibility?environment.onDocumentVisibility(visibilityChanged):listenDocument();
  resize();
  const fetchManifest=()=>fetchFile(manifestURL.href,{signal:manifestController.signal})
    .then(response=>{if(!response.ok)throw new Error('Manifeste vidéo indisponible.');return response.json();});
  const embedded=doc?.querySelector?.('script[data-native-video-manifest]');
  const useEmbedded=embedded?.textContent?.trim()&&
    new URL(embedded.dataset.nativeVideoManifest,doc.baseURI).href===manifestURL.href;
  const manifestRequest=useEmbedded
    ? Promise.resolve().then(()=>JSON.parse(embedded.textContent)).catch(fetchManifest)
    : fetchManifest();
  manifestRequest.then(async input=>{
      if(disposed)return;
      try{manifest=validate(input);}catch(error){error.structural=true;throw error;}
      video=manifest.video;groups=groupPackets(video.packets);
      proxy=readProxy(manifest,video.packets.length);
      if(manifest.proxy&&!proxy)trace?.('lite:off','manifeste');
      trace?.('video:manifest',Boolean(useEmbedded));
      if(video.parts){
        let index=0;
        partsByFrame=video.packets.map(packet=>{
          while(packet.offset>=video.parts[index].end)index++;
          return index;
        });
      }
      lookahead=Number.isFinite(manifest.lookahead)?Math.max(0,Math.min(180,manifest.lookahead)):0;
      adaptiveRange=manifest.adaptiveRange===true;
      incrementalDecode=directScroll&&manifest.incrementalDecode===true&&Boolean(setTimer&&clearTimer);
      if(canvas.dataset)canvas.dataset.decoderMode=incrementalDecode?"incremental":"flush";
      layout=manifest.layout||{width:manifest.width,height:manifest.height,top:0};timeline=createSequenceTimeline(manifest);pose=timeline.pose(progress);
      // Keep at most two recently decoded mobile surfaces during small reversals.
      // HD 18/11 : surfaces du geste de ~4,9 Mpx (2 x 7,4 Mo en NV12) ; plafond releve de 4 a 5,5 Mpx.
      reversibleCache=directScroll&&Boolean(setTimer&&clearTimer)&&compact&&!timeline.loopFrames&&manifest.reversibleCache===true&&video.codedWidth*video.codedHeight<=5_500_000;
      onLayout(lockProductSize&&manifest.framing?.productLock?null:manifest.layout);if(disposed)return;resize();
      // F1 : le reseau part avant la verification du codec (environ 0,17 s gagnees) ; rien n'est decode avant configure().
      buffer=new Uint8Array(video.bytes+(proxy?proxy.bytes:0));versioned=typeof manifest.revision==='string'&&manifest.revision.length>0;
      reportPreload(proxy&&partsByFrame?0:1);
      if(disposed)return;
      if(partsByFrame&&canWork())requestParts(group(pose.index));
      const support=environment.isConfigSupported||(view.VideoDecoder?.isConfigSupported?.bind(view.VideoDecoder));
      if(!support)throw structuralError('Décodage vidéo natif indisponible.');
      const chapters=(video.sections??[{...video,start:0,width:manifest.width,height:manifest.height}]).map(section=>{
        const {codec,codedWidth,codedHeight}=section;
        return {...section,config:{codec,codedWidth,codedHeight,optimizeForLatency:true,hardwareAcceleration:'prefer-hardware'}};
      });
      trace?.('codec:probe',chapters.length);
      const supported=await Promise.all(chapters.map(section=>support(section.config)));
      if(disposed)return;
      trace?.('codec:result',supported.every(result=>result.supported));
      if(supported.some(result=>!result.supported))throw structuralError('Format vidéo natif indisponible.');
      sections=[];
      for(const [i,section] of chapters.entries()){
        const end=chapters[i+1]?.start??video.packets.length;
        for(let index=section.start;index<end;index++)sections[index]=section;
      }
      renderer=environment.createRenderer?environment.createRenderer(canvas,{onContextLost:fail}):createPackedRenderer(canvas,fail);
      renderer.resize(canvas.width,canvas.height);
      decoder=environment.createDecoder?environment.createDecoder({output,error:fail}):new view.VideoDecoder({output,error:fail});
      configuredSection=sections[pose.index];decoder.configure(configuredSection.config);
      if(proxy&&!liteOff){
        const known=await Promise.all([...new Set(proxy.byFrame)].map(section=>support(section.config).catch(()=>({supported:false}))));
        if(disposed)return;
        if(known.some(result=>!result.supported))disableLite(new Error('Format leger indisponible.'));
        else if(!liteOff){
          const dec=environment.createDecoder?environment.createDecoder({output,error:disableLite}):new view.VideoDecoder({output,error:disableLite});
          liteLayer={dec,configured:null,cursor:-1,gop:-1,cold:true,late:0,incremental:incrementalDecode};
        }
      }
      trace?.('decode:mode',incrementalDecode?'incremental':'flush');
      if(!partsByFrame){
        const url=new URL(video.url,manifestURL);if(versioned)url.searchParams.set('v',manifest.revision);videoURL=url.href;
      }
      startStream();pump();
      renderer?.warmup?.();
    }).catch(error=>{if(!disposed&&!isAbort(error))fail(error);});
  function dispose(){
    if(disposed)return;disposed=true;cleanup();unresize?.();unvisible?.();undocument?.();buffer=null;received=[];
    if(!settled){settled=true;rejectReady(new DOMException('Animation fermée.','AbortError'));}
  }
  function observeResize(){if(view.ResizeObserver){const observer=new view.ResizeObserver(resize);observer.observe(canvas);if(referenceElement&&referenceElement!==canvas)observer.observe(referenceElement);return()=>observer.disconnect();}view.addEventListener?.('resize',resize);return()=>view.removeEventListener?.('resize',resize);}
  function observeVisibility(){if(!view.IntersectionObserver)return()=>{};const observer=new view.IntersectionObserver(entries=>{visible=entries.some(entry=>entry.isIntersecting);visibilityChanged();},{rootMargin:'80px'});observer.observe(canvas);return()=>observer.disconnect();}
  function listenDocument(){doc?.addEventListener('visibilitychange',visibilityChanged);return()=>doc?.removeEventListener('visibilitychange',visibilityChanged);}
  return {ready,render,dispose};
}

function createPackedRenderer(canvas,onContextLost){
  const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});
  if(!gl)throw new Error('Affichage vidéo GPU indisponible.');
  let disposed=false,firstDraw=true,uploadedFrame=null,previousGeometry;
  function shader(type,source){const value=gl.createShader(type);gl.shaderSource(value,source);gl.compileShader(value);if(!gl.getShaderParameter(value,gl.COMPILE_STATUS)){const message=gl.getShaderInfoLog(value);gl.deleteShader(value);throw new Error(message||'Shader vidéo invalide.');}return value;}
  const precision=gl.getShaderPrecisionFormat?.(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT)?.precision>0?'highp':'mediump';
  const vertex=shader(gl.VERTEX_SHADER,`attribute vec2 a;uniform vec2 fit;uniform vec2 offset;varying ${precision} vec2 uv;void main(){uv=vec2((a.x+1.0)*0.5,(1.0-a.y)*0.5);gl_Position=vec4(a*fit+offset,0.0,1.0);}`);
  const fragment=shader(gl.FRAGMENT_SHADER,`
    precision ${precision} float;
    varying ${precision} vec2 uv;
    uniform sampler2D image;
    uniform vec2 texel;
    uniform float colorFraction;
    void main(){
      float y=clamp(uv.y,texel.y,1.0-texel.y);
      float colorX=clamp(uv.x*colorFraction,texel.x,colorFraction-texel.x);
      float alphaX=clamp(mix(colorFraction,1.0,uv.x),colorFraction+texel.x,1.0-texel.x);
      vec3 rgb=texture2D(image,vec2(colorX,y)).rgb;
      float alpha=texture2D(image,vec2(alphaX,y)).r;
      alpha=alpha<0.008?0.0:alpha;
      gl_FragColor=vec4(min(rgb,vec3(alpha)),alpha);
    }
  `);
  const program=gl.createProgram();gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);gl.deleteShader(vertex);gl.deleteShader(fragment);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){gl.deleteProgram(program);throw new Error('Programme vidéo GPU invalide.');}
  const vertices=gl.createBuffer(),texture=gl.createTexture();gl.bindBuffer(gl.ARRAY_BUFFER,vertices);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  gl.useProgram(program);const attribute=gl.getAttribLocation(program,'a');gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,2,gl.FLOAT,false,0,0);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  const fit=gl.getUniformLocation(program,'fit'),offset=gl.getUniformLocation(program,'offset'),texel=gl.getUniformLocation(program,'texel');gl.uniform1i(gl.getUniformLocation(program,'image'),0);
  const colorFraction=gl.getUniformLocation(program,'colorFraction');
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.clearColor(0,0,0,0);
  function lost(event){event.preventDefault();onContextLost(new Error('Affichage vidéo interrompu.'));}canvas.addEventListener('webglcontextlost',lost);
  return {
    resize(width,height){gl.viewport(0,0,width,height);},
    draw(frame,{width,height,layout,referenceWidth,referenceHeight,referenceX,referenceY,relativeScale,codedWidth,codedHeight,productRect}){
      if(disposed||gl.isContextLost())throw new Error('Affichage vidéo interrompu.');
      if(frame!==uploadedFrame){
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,frame);
        uploadedFrame=frame;
      }
      const scale=Math.min(referenceWidth/layout.width,referenceHeight/layout.height)*relativeScale;
      if(productRect){
        const {x,y,width:drawWidth,height:drawHeight}=productRect;
        gl.uniform2f(fit,drawWidth/canvas.width,drawHeight/canvas.height);
        gl.uniform2f(offset,(2*x+drawWidth)/canvas.width-1,1-(2*y+drawHeight)/canvas.height);
      }else{
        gl.uniform2f(fit,width*scale/canvas.width,height*scale/canvas.height);
        gl.uniform2f(offset,2*referenceX/canvas.width,(layout.top*scale-2*referenceY)/canvas.height);
      }
      const geometry=width+':'+codedWidth+':'+codedHeight;
      if(geometry!==previousGeometry){
        gl.uniform1f(colorFraction,width/codedWidth);
        gl.uniform2f(texel,.5/codedWidth,.5/codedHeight);
        previousGeometry=geometry;
      }
      gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      if(firstDraw){
        // Validate the browser's VideoFrame upload path once. Context loss is
        // reported separately, without synchronizing with the GPU each frame.
        const error=gl.getError();if(error!==gl.NO_ERROR)throw new Error('Image vidéo GPU illisible ('+error+').');
        firstDraw=false;
      }
    },
    // F3 (30/11) : l'envoi de la premiere texture video et le premier dessin bloquent le fil principal 0,17 s sur iPhone. On les paie
    // pendant l'attente du reseau, avec une image noire de 64 x 64 (alpha 0 : rien ne s'affiche). Sans VideoFrame, rien ne change.
    warmup(){
      if(disposed||gl.isContextLost()||typeof VideoFrame!=='function'||!firstDraw)return;
      let frame;
      try{
        frame=new VideoFrame(new Uint8Array(64*64*3/2),{format:'NV12',codedWidth:64,codedHeight:64,timestamp:0});
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,frame);
        gl.uniform2f(fit,1,1);gl.uniform2f(offset,0,0);gl.uniform1f(colorFraction,.5);gl.uniform2f(texel,1/128,1/128);
        gl.clear(gl.COLOR_BUFFER_BIT);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);gl.getError();
        previousGeometry=undefined;uploadedFrame=null;
      }catch{}finally{frame?.close();}
    },
    dispose(){if(disposed)return;disposed=true;canvas.removeEventListener('webglcontextlost',lost);gl.deleteTexture(texture);gl.deleteBuffer(vertices);gl.deleteProgram(program);}
  };
}
