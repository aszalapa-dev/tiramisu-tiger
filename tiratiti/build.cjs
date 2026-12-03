const fs = require('node:fs');
const path = require('node:path');
const files = require('./public-files.json');

const root = fs.realpathSync(__dirname);
const output = path.resolve(root, 'dist');
// Only the generated dist directory may be cleared.
if (path.dirname(output) !== root || path.basename(output) !== 'dist') {
  throw new Error('Dossier de sortie non valide.');
}
if (fs.existsSync(output) && fs.lstatSync(output).isSymbolicLink()) {
  throw new Error('Le dossier dist ne doit pas être un lien symbolique.');
}

// Validate the delivered animation before preparing any output.
const heroFolders=['hero-hd','hero-hd-sd'];
for(const folder of heroFolders){
  const base='assets/'+folder+'/';
  const manifest=JSON.parse(fs.readFileSync(path.join(root,base,'manifest.json'),'utf8'));
  if(manifest.frames.length!==337||manifest.framing?.productLock?.frames.length!==337||manifest.crops?.length!==337||manifest.frames[0]!==manifest.frames[186]||!manifest.frames.every(file=>files.includes(path.posix.normalize(base+file))))throw new Error('Animation livrée incomplète : '+folder);
}
const videoIndexPath='assets/hero-hd-video/manifest-fluide.json';
const videoIndex=JSON.stringify(JSON.parse(fs.readFileSync(path.join(root,videoIndexPath),'utf8'))).replace(/</g,'\\u003c');
const videoIndexTag=/(<script type="application\/json" data-native-video-manifest="assets\/hero-hd-video\/manifest-fluide.json[^"]*">)<\/script>/;
const page=fs.readFileSync(path.join(root,'index.html'),'utf8');
if(!videoIndexTag.test(page))throw new Error('Index de la nouvelle animation absent.');
const indexHTML=page.replace(videoIndexTag,(_,opening)=>opening+videoIndex+'</script>');

let totalBytes = 0;
for (const file of files) {
  const source = path.resolve(root, file);
  if (!source.startsWith(root + path.sep) || source.startsWith(output + path.sep)) {
    throw new Error(`Chemin non valide : ${file}`);
  }
  const stat = fs.statSync(source);
  if (!stat.isFile()) throw new Error(`Fichier manquant : ${file}`);
  totalBytes += stat.size;
}

fs.rmSync(output, { recursive: true, force: true });
for (const file of files) {
  const destination = path.join(output, file);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if(file==='index.html')fs.writeFileSync(destination,indexHTML);
  else fs.copyFileSync(path.join(root, file), destination);
}
console.log(`Tiratiti : ${files.length} fichiers préparés dans dist (${(totalBytes / 1000000).toFixed(2)} Mo).`);

// Mapbox public browser token is configured in Vercel, never committed.
const localEnv = path.join(root, '.env.local');
const localToken = fs.existsSync(localEnv)
  ? fs.readFileSync(localEnv, 'utf8').match(/^MAPBOX_PUBLIC_TOKEN=(.+)$/m)?.[1].trim()
  : '';
const mapboxToken = (process.env.MAPBOX_PUBLIC_TOKEN || localToken || '').trim();
if (mapboxToken && !mapboxToken.startsWith('pk.')) {
  throw new Error('MAPBOX_PUBLIC_TOKEN doit être un jeton public pk.');
}
const mapboxConfig = `window.TIRATITI_MAPBOX_TOKEN = ${JSON.stringify(mapboxToken)};\n`;
fs.writeFileSync(path.join(output, 'mapbox-config.js'), mapboxConfig);
fs.writeFileSync(path.join(root, 'mapbox-config.js'), mapboxConfig);
if (!mapboxToken) console.warn('MAPBOX_PUBLIC_TOKEN absent : lien OpenStreetMap utilisé à la place de la carte.');
