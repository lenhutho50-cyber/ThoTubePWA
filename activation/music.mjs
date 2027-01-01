// Public-domain recordings, U.S. Air Force. Check the pinned files before deploy.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
const tracks = JSON.parse(await readFile(new URL('music.json',import.meta.url),'utf8'));
const dir = new URL('.app/music/',import.meta.url);
await mkdir(dir,{recursive:true});
let fetched = false;
for (const {name,url,bytes,sha256} of tracks) {
  const dest = new URL(name,dir);
  const valid = data => data?.length === bytes && createHash('sha256').update(data).digest('hex') === sha256;
  if (valid(await readFile(dest).catch(()=>null))) continue;
  if (fetched) await delay(6000);
  const res = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(90000),
    headers:{'User-Agent':'ThoTubeMusic/4.4 (https://github.com/lenhutho50-cyber/ThoTubePWA)'}});
  fetched = true;
  if (!res.ok) throw Error(name+' HTTP '+res.status);
  const data = Buffer.from(await res.arrayBuffer());
  if (!valid(data)) throw Error(name+' failed integrity check');
  await writeFile(dest,data);
}
console.log('Verified '+tracks.length+' music files');
