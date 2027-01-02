// Source checkouts load individual files. A deployment can inline them into
// the same index so opening a rack needs just one catalogue request.
async function read(path) {
  const url=new URL('../../models/'+path,import.meta.url);
  if (url.protocol==='file:') {
    const {readFile}=await import('node:fs/promises');
    return JSON.parse(await readFile(url,'utf8'));
  }
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error('Cannot load '+path);
  return response.json();
}

// The cable editor and catalogue must recognise the same fibre finishes.
export const terminations=['LC/UPC','LC/APC','SC/UPC','SC/APC'];

// Each copper block repeats a pair of sockets at the specified pitch.
export function copperBlock({columns=4,pitch=16.2}) {
  return {columns,pitch,span:(columns-1)*pitch};
}

// Depth includes projections such as PSU handles. Mount connectors on
// the chassis panel, independently of the depth of those projections.
export const rearPanelZ=device=>(device.geometry.rearPanelInset??0)-device.depth;

// Reject incomplete geometry or inconsistent equipment options at load time.
export function checkDevice(id,device) {
  // Include the model identifier so a bad catalogue entry can be located.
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
  if (device.iecInlet!==undefined && (!['C14','C20'].includes(device.iecInlet) || !device.sockets.length))
    invalid('IEC inlet');
  if (device.geometry.kind==='pdu' || device.geometry.outlets!==undefined) {
    const {outlets}=device.geometry;
    const xs=outlets?.x;
    if (!['C13','C19'].includes(outlets?.kind) || !Array.isArray(xs) || !xs.length ||
        xs.some((x,i)=>!Number.isFinite(x) || Math.abs(x)>=device.width/2 || (i && x<=xs[i-1])))
      invalid('outlet bank');
    if (outlets.y!==undefined && (!Array.isArray(outlets.y) || !outlets.y.length ||
        !outlets.y.every(Number.isFinite))) invalid('outlet rows');
  }
  if (device.geometry.kind==='pdu') {
    const {outlets,lead,switchX}=device.geometry;
    if (!device.iecInlet || device.sockets.length!==1 || (switchX!==undefined && !Number.isFinite(switchX)) ||
        (lead ? device.socketFace!=='rear' || !Number.isFinite(lead.exitX) ||
          !Number.isFinite(lead.relief) || lead.relief<=0 || lead.relief>=lead.projection ||
          !Number.isFinite(lead.projection) || lead.projection<100 :
          device.socketFace!=='front' || outlets.x.includes(device.sockets[0]))) invalid('PDU feed');
  }
  if (device.geometry.kind==='brush') {
    const {endPlate=19}=device.geometry;
    if (!Number.isFinite(endPlate) || endPlate<=0 || device.width-2*endPlate<=9 ||
        device.height<=16 || device.depth<=2) invalid('brush opening');
  }
  const {kind,ports,rearPorts,rearPanelInset=0}=device.geometry;
  if (kind==='server' && (rearPorts!==true || !Number.isFinite(rearPanelInset) ||
      rearPanelInset<0 || rearPanelInset>=device.depth)) invalid('rear panel');
  if ((kind==='network' || kind==='server') && !Array.isArray(ports)) invalid('port banks');
  if (kind==='network') {
    const {labels,rear,ledColumn,portLenses,labelDensity=4,verticalLabels=[]}=device.geometry;
    if (!Array.isArray(labels) || !rear?.supply) invalid('network layout');
    if (![4,8].includes(labelDensity) || !Array.isArray(verticalLabels) ||
        verticalLabels.some(row=>!Array.isArray(row) || typeof row[0]!=='string' ||
          ![row[1],row[2],row[3]].every(Number.isFinite) || row[3]<=0)) invalid('faceplate labels');
    for (const shape of [portLenses,...ports.map(bank=>bank.portLenses)])
      if (shape!==undefined && !['round','arrows','squares'].includes(shape)) invalid('port lenses');
    const plate=device.geometry.nameplate;
    if (plate!==undefined) {
      const {left,right,y,fraction=.4,wordmark}=plate??{};
      if (![left,right,y,fraction].every(Number.isFinite) || left>=right ||
          left< -device.width/2 || right>device.width/2 || Math.abs(y)+6>device.height/2 ||
          fraction<=0 || fraction>1 || (wordmark!==undefined &&
          (typeof wordmark!=='string' || !labels.some(([text])=>text===wordmark))))
        invalid('nameplate');
    }
    const supplies=ledColumn?.supplies;
    if (supplies && (!Array.isArray(supplies) || supplies.length!==ledColumn.labels.length ||
        supplies.some(n=>n!==null && (!Number.isInteger(n) || n<1 || n>device.sockets.length))))
      invalid('supply indicators');
  }
  if (kind==='network' || kind==='server') {
    for (const bank of ports) {
      if (bank.kind==='copper-bank') {
        const {columns,pitch,span}=copperBlock(bank);
        if (!Number.isSafeInteger(columns) || columns<1 || !Number.isFinite(pitch) ||
            pitch<bank.width || span+bank.width>device.width) invalid('copper block');
      }
      if ((bank.first!==undefined && (!Number.isSafeInteger(bank.first) || bank.first<1)) ||
          (bank.pairedActivity!==undefined && typeof bank.pairedActivity!=='boolean') ||
          (bank.topFirst!==undefined && typeof bank.topFirst!=='boolean') ||
          (bank.legend!==undefined && (typeof bank.legend!=='string' || !bank.legend.trim())) ||
          !bank.kind || !Array.isArray(bank.x) || !bank.x.length || !bank.x.every(Number.isFinite) ||
          !Number.isFinite(bank.y) || !Number.isFinite(bank.width) || bank.width<=0) invalid('port bank');
    }
  }
  if (device.geometry.kind==='cassette') {
    const {levels,guideLevels,hand,labels,patchEdge,pairs}=device.geometry;
    if (!(patchEdge?.offset>0 && patchEdge.offset<device.width/2 && patchEdge.pitch>0 &&
        patchEdge.firstZ<0 && patchEdge.firstZ-(pairs-1)*patchEdge.pitch>-device.depth)) invalid('patch edge');
    if (!Number.isInteger(pairs) || pairs<1 || !Number.isInteger(levels) || levels<1 ||
        !Number.isInteger(guideLevels) || guideLevels<2 ||
        !['left','right'].includes(hand) || !labels || !Object.keys(labels).length) invalid('cassette layout');
  }
  if (device.status && !Object.hasOwn(device.status.modes,device.status.default)) invalid('status');
  const m=device.module;
  if ((device.geometry.kind==='modular')!==!!m) invalid('module');
  if (m && (!Array.isArray(m.bays) || !m.bays.length || !m.bays.every(b=>b.name && Number.isFinite(b.x) && Number.isFinite(b.y)) ||
      !Number.isInteger(m.labelLimit) || m.labelLimit<1)) invalid('module');
  return device;
}

// Accept inline models and relative catalogue references.
function definition(source) {
  if (typeof source!=='string') return source;
  if (!/^[a-z0-9-]+\/[a-z0-9-]+\.json$/.test(source)) throw Error('Invalid model path');
  return read(source);
}

// Resolve frame accessories in parallel with equipment. Plain frame
// properties such as the filler device ID are already values.
async function loadFrame(frame) {
  const {distributionFrames=[],...properties}=frame;
  const [frames,entries]=await Promise.all([
    Promise.all(distributionFrames.map(definition)),
    Promise.all(Object.entries(properties).map(async ([key,value])=>[
      key,typeof value==='string' && value.endsWith('.json') ? await definition(value) : value
    ]))
  ]);
  const model=Object.fromEntries(entries);
  model.distributionFrames=frames;
  checkFrames(model.distributionFrames,model.pitch);
  for (const key of ['supportPitch','supportStep','bracketHeight','bracketOverhang','jointHeight','jointOverhang']) {
    if (!Number.isFinite(model.runway[key]) || model.runway[key]<=0)
      throw Error('Invalid runway '+key);
  }
  const {bracketHeight,bracketOverhang,jointHeight,jointOverhang}=model.runway;
  if (bracketHeight<=10 || bracketHeight<jointHeight || bracketOverhang<30 || bracketOverhang<jointOverhang)
    throw Error('Runway supports must clear the couplings and ceiling plates');
  const {sizes,defaults}=model.managers;
  const widths=new Set(sizes.map(size=>size.width));
  if (!sizes.length || widths.size!==sizes.length ||
      sizes.some(s=>!s.name || !Number.isInteger(s.width) || s.width<100 || typeof s.covered!=='boolean' ||
        (s.clipCover!==undefined && (typeof s.clipCover!=='boolean' || (s.clipCover && s.covered)))) ||
      ['start','between','end'].some(k=>defaults[k]!==0 && !widths.has(defaults[k])) ||
      !Number.isInteger(defaults.depth) || defaults.depth<60 || defaults.depth>1500)
    throw Error('Invalid cable manager profiles');
  return model;
}

// Frame definitions are optional. Saved placements reference stable part IDs.
export function checkFrames(frames,pitch) {
  const ids=new Set();
  for (const f of frames) {
    if (!/^[a-z0-9_-]+$/i.test(f.id??'') || ids.has(f.id) || !f.brand || !f.name || !f.part ||
        new URL(f.source).protocol!=='https:') throw Error('Invalid distribution frame model');
    ids.add(f.id);
    if (!f.bay || !f.spools || !f.bundleGuide || !Array.isArray(f.doors) ||
        !(f.width>2*f.bay.width && f.depth>=f.bay.depth && f.height>=f.baseHeight+f.bay.units*pitch) ||
        f.doors.reduce((sum,door)=>sum+door.width,0)!==f.width)
      throw Error('Invalid distribution frame dimensions');
    const {wall,projection,rear,front,pitch:spacing}=f.bundleGuide;
    if (![wall,projection,rear,front,spacing].every(Number.isFinite) ||
        wall<=0 || projection<=0 || wall+projection>=f.bay.width/2 || spacing<=0 ||
        rear>=front || rear<=-f.bay.depth/2 || front>=f.bay.depth/2)
      throw Error('Invalid distribution frame bundle guide');
  }
}

// Positions are counted from the bottom, including unoccupied slots.
// The upper and lower lips each take 5 mm from the available height.
export const cassettePitch=({height,geometry})=>(height-10)/geometry.levels;

// A slot can expose several trays, each with the same number of pairs.
// Validate only options offered by this chassis, including their vertical fit.
export function checkAdaptors(device,profiles) {
  const {labels}=device.geometry;
  const halfPitch=cassettePitch(device)/2;
  const hex=/^#[a-f0-9]{6}$/i;
  for (const [id,insert] of Object.entries(labels)) {
    const profile=profiles?.[id],rows=profile?.offsets;
    if (!terminations.includes(profile?.termination) ||
        (profile.fixed!==undefined && typeof profile.fixed!=='boolean') ||
        !hex.test(profile.colour) || !hex.test(insert) ||
        !Array.isArray(rows) || !rows.length || rows.some((dy,i)=>
          !Number.isFinite(dy) || Math.abs(dy)+4>halfPitch || (i>0 && dy-rows[i-1]<8)))
      throw Error('Invalid cassette adaptor '+id+' in '+device.model);
  }
}

// Validate cross-references after loading frame and device definitions together.
async function load() {
  const index=await read('index.json');
  const [frame,entries]=await Promise.all([
    loadFrame(index.frame),
    Promise.all(Object.entries(index.devices).map(async ([id,source])=>[id,checkDevice(id,await definition(source))]))
  ]);
  if (!entries.length) throw Error('Empty equipment catalogue');
  const catalogue=Object.fromEntries(entries);
  for (const device of Object.values(catalogue))
    if (device.geometry.kind==='cassette') checkAdaptors(device,frame.cassetteAdaptors);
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
// Prefer the stored ID. A standalone bay without an ID can be matched
// against its fixed dimensions, independent of catalogue ordering.
export const frameById=id=>frameSpec.distributionFrames.find(f=>f.id===id);
export const bayModel=rack=>rack.frameId!==undefined ? frameById(rack.frameId) :
  frameSpec.distributionFrames.find(f=>Object.entries(f.bay).every(([key,value])=>rack[key]===value));

// Saved rooms identify a manager by width, independent of display order.
export const managerFor=width=>frameSpec.managers.sizes.find(s=>s.width===width);
export const defaultDevice=Object.keys(devices)[0];

// Include the extra inlet only for instances with the supply fitted.
export function deviceFor(item) {
  const device=devices[item.type];
  if (!item.secondPsu || device.optionalSocket===undefined) return device;
  return {...device,sockets:[...device.sockets,device.optionalSocket]};
}

// Empty strings represent installed modules without user labels.
export const fullChassis=device=>Array(device.module.bays.length).fill('');
// Offer only the alternatives declared in the same device family.
export function variantsFor(device) {
  if (!device.variantGroup) return [];
  return Object.keys(devices).filter(id=>devices[id].variantGroup===device.variantGroup);
}
