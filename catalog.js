// Source checkouts load individual files. A deployment can inline them into
// the same index so opening a rack needs just one catalogue request.
async function read(path) {
  const url=new URL('./models/'+path,import.meta.url);
  if (url.protocol==='file:') {
    const {readFile}=await import('node:fs/promises');
    return JSON.parse(await readFile(url,'utf8'));
  }
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error('Cannot load '+path);
  return response.json();
}

export function checkDevice(id,device) {
  const invalid=field=>{ throw Error('Invalid '+field+' in model '+id); };
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id) || !device) invalid('definition');
  for (const key of ['brand','model','name','type'])
    if (typeof device[key]!=='string' || !device[key].trim()) invalid(key);
  for (const key of ['width','depth','height'])
    if (!Number.isFinite(device[key]) || device[key]<=0) invalid(key);
  if (!Number.isInteger(device.units) || device.units<1) invalid('units');
  if (!Array.isArray(device.sockets) || !device.sockets.every(Number.isFinite)) invalid('sockets');
  for (const key of ['socketY','optionalSocket'])
    if (device[key]!==undefined && !Number.isFinite(device[key])) invalid(key);
  for (const key of ['source','moduleSource'])
    if (device[key]!==undefined && new URL(device[key]).protocol!=='https:') invalid(key);
  if (!device.geometry?.kind) invalid('geometry');
  if (device.geometry.kind==='network') {
    const {ports,labels,rear}=device.geometry;
    if (!Array.isArray(ports) || !Array.isArray(labels) || !rear?.supply) invalid('network layout');
    for (const bank of ports)
      if (!bank.kind || !Array.isArray(bank.x) || !bank.x.every(Number.isFinite) ||
          !Number.isFinite(bank.y) || !Number.isFinite(bank.width) || bank.width<=0) invalid('port bank');
  }
  if (device.status && !Object.hasOwn(device.status.modes,device.status.default)) invalid('status');
  const m=device.module;
  if ((device.geometry.kind==='modular')!==!!m) invalid('module');
  if (m && (!Array.isArray(m.bays) || !m.bays.length || !m.bays.every(b=>b.name && Number.isFinite(b.x) && Number.isFinite(b.y)) ||
      !Number.isInteger(m.labelLimit) || m.labelLimit<1)) invalid('module');
  return device;
}

async function load() {
  const {frame,devices}=await read('index.json');
  const entries=await Promise.all(Object.entries(devices).map(async ([id,source])=>{
    if (typeof source==='string' && !/^[a-z0-9-]+\/[a-z0-9-]+\.json$/.test(source))
      throw Error('Invalid model path for '+id);
    const device=typeof source==='string' ? await read(source) : source;
    return [id,checkDevice(id,device)];
  }));
  if (!entries.length) throw Error('Empty equipment catalogue');
  const catalogue=Object.fromEntries(entries);
  if (!Object.hasOwn(catalogue,frame.filler) || catalogue[frame.filler].units!==1)
    throw Error('Choose a 1U filler in the frame definition');
  return {frame,devices:catalogue};
}

export const {frame:frameSpec,devices}=await load().catch(error=>{
  if (typeof document!=='undefined') {
    document.getElementById('connect-message').textContent='Equipment library unavailable. Check the model files and reload. '+error.message;
  }
  throw error;
});
export const defaultDevice=Object.keys(devices)[0];

export function deviceFor(item) {
  const device=devices[item.type];
  if (!item.secondPsu || device.optionalSocket===undefined) return device;
  return {...device,sockets:[...device.sockets,device.optionalSocket]};
}

export const fullChassis=device=>Array(device.module.bays.length).fill('');
export function variantsFor(device) {
  if (!device.variantGroup) return [];
  return Object.keys(devices).filter(id=>devices[id].variantGroup===device.variantGroup);
}
