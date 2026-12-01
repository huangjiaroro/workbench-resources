import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const encode = promisify(execFile);
const dir = fileURLToPath(new URL('./assets/', import.meta.url));
const ui = fileURLToPath(new URL('../../extensions/plugins/pixel-studio/ui/', import.meta.url));
const dataUrl = (mime, bytes) => `data:${mime};base64,${bytes.toString('base64')}`;
const office = {};
for (const name of ['floor', 'wall', 'library', 'lounge', 'restroom', 'cafe', 'door']) {
  office[name] = dataUrl('image/webp', fs.readFileSync(path.join(dir, 'office', name + '.webp')));
}

const team = {};
const characters = path.join(dir, 'characters');
const clips = [];
for (const key of fs.readdirSync(characters).sort()) {
  const base = path.join(characters, key);
  const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
  for (const action of Object.values(manifest.actions)) {
    if (path.basename(action.path) !== action.path) throw Error('invalid action path');
    clips.push({ action, file: path.join(base, action.path) });
  }
  team[key] = manifest;
}

// Encode color and the original alpha channel side by side in the same VP9 frame.
const pack = '[0:v]split[c][a];[c]format=yuv420p[color];'
  + '[a]alphaextract,format=yuv420p[mask];[color][mask]hstack=inputs=2[packed]';
async function encodeClips() {
  while (clips.length) {
    const { action, file } = clips.shift();
    const { stdout } = await encode(process.env.FFMPEG || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-threads', '1', '-c:v', 'libvpx-vp9', '-i', file,
      '-filter_complex_threads', '1', '-filter_complex', pack, '-map', '[packed]', '-an',
      '-c:v', 'libvpx-vp9', '-threads', '1', '-b:v', '0', '-crf', '20',
      '-deadline', 'good', '-cpu-used', '4', '-f', 'webm', 'pipe:1',
    ], { encoding: 'buffer', maxBuffer: 8_000_000 });
    action.src = dataUrl('video/webm', stdout);
  }
}
await Promise.all(Array.from({ length: 4 }, encodeClips));

for (const [file, name, data] of [
  ['office-assets.js', 'PixelStudioOfficeArt', office],
  ['webm-assets.js', 'PixelStudioWebMAssets', team],
]) {
  fs.writeFileSync(path.join(ui, file), `window.${name}=${JSON.stringify(data)};\n`);
}
