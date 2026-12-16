const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');

const root = path.join(__dirname, '..');
const videoDir = 'assets/hero-hd-video';
const manifestPath = path.join(videoDir, 'manifest-fluide.json');

// Build the actual public site away from any active preview and local configuration.
function project(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'tiratiti-build-'));
  t.after(() => fs.rmSync(cwd, {recursive:true, force:true}));
  for (const file of ['build.cjs', 'public-files.json', ...require('../public-files.json')]) {
    const target = path.resolve(cwd, file);
    assert.ok(target.startsWith(cwd + path.sep), 'Each test input must stay inside the temporary site');
    fs.mkdirSync(path.dirname(target), {recursive:true});
    fs.copyFileSync(path.join(root, file), target, fs.constants.COPYFILE_FICLONE);
  }
  return {
    cwd,
    build: () => execFileSync(process.execPath, ['build.cjs'], {
      cwd, stdio: 'pipe', env: {...process.env, MAPBOX_PUBLIC_TOKEN:''}
    })
  };
}

test('the mobile preload fits in two parallel requests without losing a frame or moving the can', t => {
  const {cwd,build} = project(t);
  const original = JSON.parse(fs.readFileSync(path.join(cwd, manifestPath)));
  build();
  const dist = path.join(cwd,'dist');
  const manifest = JSON.parse(fs.readFileSync(path.join(dist, manifestPath)));
  const html = fs.readFileSync(path.join(dist,'index.html'),'utf8');
  const embedded = html.match(/<script [^>]*data-native-video-manifest=[^>]*>([^<]+)<\/script>/);
  assert.ok(embedded, 'The mobile video index must be available before the first fetch');
  assert.deepEqual(JSON.parse(embedded[1]), manifest);
  const {parts,packets,bytes} = manifest.proxy;
  assert.equal(parts.length, 2, 'The two mobile request slots must cover the entire light stream');
  assert.deepEqual(manifest, {...original, proxy:{...original.proxy, parts}});
  const source = Buffer.concat(original.proxy.parts.map(({url}) => {
    const data = fs.readFileSync(path.join(cwd,videoDir,url));
    assert.ok(fs.readFileSync(path.join(dist,videoDir,url)).equals(data), 'Previously published fragments stay available');
    return data;
  }));
  let cursor = 0;
  for (const {start,end,url} of parts) {
    assert.equal(start, cursor);
    assert.ok(packets.some(packet => packet.key && packet.offset === start));
    const data = fs.readFileSync(path.join(dist,videoDir,url));
    assert.ok(data.length <= bytes * .55, 'Each request carries close to half the stream');
    assert.ok(data.equals(source.subarray(start,end)));
    assert.ok(url.includes(createHash('sha256').update(data).digest('hex').slice(0,16)), 'URLs must change with the bytes');
    cursor = end;
  }
  assert.equal(cursor, bytes);
});

test('an altered light fragment fails the build before replacing the current output', t => {
  const {cwd,build} = project(t);
  const {proxy} = JSON.parse(fs.readFileSync(path.join(cwd, manifestPath)));
  const first = path.join(cwd, videoDir, proxy.parts[0].url);
  const bytes = fs.readFileSync(first);
  bytes[0] ^= 1;
  fs.writeFileSync(first,bytes);
  fs.mkdirSync(path.join(cwd,'dist'));
  const current = path.join(cwd,'dist','index.html');
  fs.writeFileSync(current,'previous');
  assert.throws(build, /flux léger/i);
  assert.equal(fs.readFileSync(current,'utf8'),'previous');
});
