// Optional asset compilation after replacing the Blender renders. Uses sharp
// 0.35.5 locally. Hosting and the normal build need only the committed WebP.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

// The same transparent preview serves both profiles. Keep its original
// crop in HD coordinates, as the transparent margins differ by a few pixels.
function sharePreview(sd) {
  const file=path.join(__dirname,'../assets/hero-hd/manifest.json');
  const hd=JSON.parse(fs.readFileSync(file,'utf8'));
  const scale=hd.width/sd.width;
  const crops={};
  for(const [index] of sd.swipe.tiles){
    if(sd.frames[index]!==hd.frames[index])throw new Error('Pose incompatible : '+index);
    crops[index]=sd.crops[index].map(value=>Number((value*scale).toFixed(4)));
  }
  hd.swipe={...sd.swipe,file:'../hero-hd-sd/'+sd.swipe.file,crops};
  fs.writeFileSync(file,JSON.stringify(hd)+'\n');
}

async function prepare() {
  const dir = path.join(__dirname, '../assets/hero-hd-sd');
  const file = 'swipe.webp';
  const manifestPath = path.join(dir,'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath));
  if(process.argv.includes('--reuse'))return sharePreview(manifest);
  const sharp = require('sharp');
  const tiles = [], layers = [];
  const width = 2048;
  let x = 2, y = 2, row = 0;
  // Sample the original poses, without interpolation. Leave a transparent gutter
  // between crops so the canvas never samples the neighbouring pose.
  const samples = manifest.crops.map((_,i)=>i).filter(i=>i%4===0)
    .sort((a,b)=>manifest.crops[b][3]-manifest.crops[a][3]);
  for (const frame of samples) {
    const [,,w,h] = manifest.crops[frame];
    const tw=Math.round(w*.25), th=Math.round(h*.25);
    if (x + tw + 2 > width) { x = 2; y += row + 4; row = 0; }
    const input=await sharp(path.join(dir,manifest.frames[frame]))
      .resize(tw,th,{fit:'fill'}).png().toBuffer();
    layers.push({input,left:x,top:y});
    tiles.push([frame,x,y,tw,th]);
    row=Math.max(row,th);
    x+=tw+4;
  }
  const height = y+row+2;
  const buffer = await sharp({create:{width,height,channels:4,background:'#00000000'}})
    .composite(layers).webp({quality:70,alphaQuality:80,effort:5}).toBuffer();
  const revision=createHash('sha256').update(buffer).digest('hex').slice(0,16);
  manifest.swipe={file,revision,width,height,bytes:buffer.length,tiles:tiles.sort((a,b)=>a[0]-b[0])};
  fs.writeFileSync(path.join(dir,file),buffer);
  fs.writeFileSync(manifestPath,JSON.stringify(manifest)+'\n');
  sharePreview(manifest);
  console.log(tiles.length, 'poses,',width,height,buffer.length,'bytes');
}
prepare().catch(error=>{console.error(error);process.exitCode=1;});
