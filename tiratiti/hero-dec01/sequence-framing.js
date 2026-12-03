// Fit the actual rendered silhouette, including a held frame during a cold seek.
export function fitSequenceFrame({width,height,framing},canvasWidth,canvasHeight,progress,index){
  if(!framing)return Math.min(canvasWidth/width,canvasHeight/height);
  const bounds=framing.envelopes,count=bounds?.length;
  if(!count)throw new Error('Cadrage de la séquence absent.');
  const position=Math.max(0,Math.min(1,progress))*(count-1),lo=Math.floor(position),hi=Math.min(count-1,lo+1),mix=position-lo;
  const held=bounds[Math.max(0,Math.min(count-1,index))];
  const x=Math.max(bounds[lo][0]+(bounds[hi][0]-bounds[lo][0])*mix+2,held[0]);
  const y=Math.max(bounds[lo][1]+(bounds[hi][1]-bounds[lo][1])*mix+2,held[1]);
  if(!(x>0&&y>0))throw new Error('Cadrage de la séquence invalide.');
  const padding=framing.padding||0;
  return Math.min(Math.max(1,canvasWidth-padding)/(2*x),Math.max(1,canvasHeight-padding)/(2*y));
}

const easeRange = (value, start, end) => {
  const t = Math.max(0, Math.min(1, (value-start)/(end-start)));
  return t*t*(3-2*t);
};

// The PET shell defines size. Lowering its center before the spoon enters
// lets the can keep its diameter as the spoon rises.
export function placeProductFrame({width,height,framing,frames}, canvasWidth, canvasHeight, index, compact, {largerPortrait=false}={}) {
  const lock = framing?.productLock;
  const frame = lock?.frames[index];
  if (!frame) return null;
  const [anchorX, anchorY, sourceDiameter] = frame;
  const margin = Math.min(canvasWidth,canvasHeight)*.025;
  if(lock.uprightTurn){
    const portrait=compact&&canvasHeight>=canvasWidth*1.25;
    const diameter=Math.min(
      canvasWidth*(portrait?.574:compact?.50:.45),
      canvasHeight*(compact?.38:.32),
      (canvasWidth-2*margin)/(2*Math.max(lock.left,lock.right)),
      (canvasHeight-2*margin)/(lock.top+lock.bottom),
    );
    let centerY=Math.min(canvasHeight-margin-lock.bottom*diameter,
      Math.max(margin+lock.top*diameter,canvasHeight*.60));
    if(lock.spoonSettle>lock.spoonStart&&index>lock.spoonStart){
      // Lower the body inside the drawing surface so its top edge cannot cut the spoon.
      const edge=margin*.8;
      const spoonY=Math.min(canvasHeight-edge-lock.bottom*diameter,
        Math.max(canvasHeight*.68,edge+lock.spoonTop*diameter));
      centerY+=Math.max(0,spoonY-centerY)*easeRange(index,lock.spoonStart,lock.spoonSettle);
    }
    const scale=diameter/sourceDiameter;
    return {x:canvasWidth/2-anchorX*scale,y:centerY-anchorY*scale,width:width*scale,height:height*scale,diameter};
  }
  const portrait = largerPortrait&&compact&&canvasHeight>=canvasWidth*1.25;
  const top = portrait ? Math.min(lock.top,2.425) : lock.top;
  const bottom = portrait ? Math.min(lock.bottom,1.235) : lock.bottom;
  const limit = Math.min(
    canvasWidth*(compact ? .68 : .45),
    canvasHeight*(compact ? .37 : .39),
    (canvasWidth - 2*margin)/(2*Math.max(lock.left,lock.right)),
  );
  let diameter = Math.min(limit,(canvasHeight-2*margin)/(top+bottom));
  let centerY = Math.min(
    canvasHeight - margin - bottom*diameter,
    Math.max(margin + top*diameter,canvasHeight*.67),
  );
  let openingDiameter;
  if(portrait){
    // Preserve the existing opening width. The solid lift occupies 2.38 can
    // diameters above the anchor and .84 below; its soft shadow can fade offscreen.
    openingDiameter = diameter*1.22;
    const edge = Math.min(canvasWidth,canvasHeight)*.0065;
    const spoonTop = 2.40, canBottom = .85;
    diameter = Math.min(limit,(canvasHeight-2*edge)/(spoonTop+canBottom));
    const turnY = Math.min(centerY,canvasHeight-edge-1.18*diameter);
    const liftY = Math.min(canvasHeight-edge-canBottom*diameter,
      Math.max(edge+spoonTop*diameter,canvasHeight*.67));
    const sourceFrame = Number(/(?:^|\/)frame-(\d+)\.webp(?:[?#].*)?$/.exec(frames?.[index]??'')?.[1])||0;
    centerY = turnY+(liftY-turnY)*easeRange(sourceFrame,75,123);

    // Raise the scoop while the spoon is diagonal, then ease off as its
    // handle reaches the top edge. Keep the body diameter fixed throughout.
    const scoopRaise = Math.min(canvasHeight*.028,canvasWidth*.046);
    const restRaise = Math.min(scoopRaise,diameter*.025);
    centerY -= (scoopRaise+(restRaise-scoopRaise)*easeRange(sourceFrame,206,220))
      *easeRange(sourceFrame,172,191);
  }
  const scale = diameter/sourceDiameter;
  return {
    x:canvasWidth/2 - anchorX*scale,
    y:centerY - anchorY*scale,
    width:width*scale,
    height:height*scale,
    diameter,
    ...(portrait?{openingDiameter}:{}),
  };
}
