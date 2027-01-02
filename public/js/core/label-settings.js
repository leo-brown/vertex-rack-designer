export const labelDefaults={
  origin:'full',destination:'full',prefixA:'A',prefixB:'B',rack:false,port:'compact',
  width:19.05,height:50.8,printable:9.53,copiesPerEnd:1
};

// Store only recognised fields. Older workspaces can omit the entire profile.
export function labelSettings(source={}) {
  const settings={...labelDefaults};
  for (const field of ['origin','destination'])
    if (['full','initials'].includes(source?.[field])) settings[field]=source[field];
  for (const field of ['prefixA','prefixB'])
    if (typeof source?.[field]==='string' && source[field].length<=8)
      settings[field]=source[field].trim();
  if (typeof source?.rack==='boolean') settings.rack=source.rack;
  if (['full','compact','none'].includes(source?.port)) settings.port=source.port;
  for (const [key,min,max] of [['width',10,150],['height',6,300],['printable',6,100]]) {
    const value=source?.[key];
    if (Number.isFinite(value) && value>=min && value<=max) settings[key]=value;
  }
  if (settings.printable>settings.height) settings.printable=settings.height;
  // Earlier versions counted both ends together.
  const copies=source?.copiesPerEnd??(Number.isInteger(source?.copies)?Math.ceil(source.copies/2):1);
  if (Number.isInteger(copies) && copies>=1 && copies<=20) settings.copiesPerEnd=copies;
  return settings;
}

// Keep the final identifier, numeric segments and the original case.
const keepWords=new Set(['bng','patch']);
export function initialise(name) {
  const parts=name.split('-');
  return parts.map((part,i)=>i===parts.length-1 || keepWords.has(part.toLowerCase()) || !/^\p{L}/u.test(part)
    ?part:[...part][0]).join('-');
}

// Match the module's printed identifier. Drop a repeated rack code only
// for a range like "X2 1 - 24" on patch-X2, preserving custom names.
function moduleName({item,moduleSlot,deviceName}) {
  const name=item.modules?.[moduleSlot-1]?.trim();
  if (!name) return 'M'+moduleSlot;
  const range=name.match(/^(\S+)\s+(\d+)\s*[-–—]\s*(\d+)$/u);
  if (range && deviceName.toLowerCase().endsWith('-'+range[1].toLowerCase()))
    return range[2]+'–'+range[3];
  return name;
}

function portName(port,format) {
  const {routeLabel,number,end}=port;
  let {label}=port;
  if (format==='none') return '';
  // Older QSFP28 ends omit the bank. The faceplate says 100G, which
  // describes speed and is not a socket name.
  if (end?.port && (end.bank==null || end.bank==='QSFP28')) return 'qsfp28-'+end.port;
  if (format==='full') return label;
  if (end?.port && /^(?:Q?SFP[+]?|SFP28)$/.test(end.bank)) {
    const range=label.match(/–[0-9]+/u)?.[0]??'';
    return end.bank.toLowerCase()+'-'+end.port+range;
  }
  // Avoid repeating circuit descriptions and fibre counts on a short wrap.
  if (routeLabel && (end?.bank==='trunk' || end?.bank==='panel')) {
    const module=port.moduleSlot?moduleName(port):routeLabel;
    const fibre=end.bank==='panel' && number?'/F'+(label.match(/\d+(?:–\d+)?$/)?.[0]??number):'';
    label=module+fibre;
    if (port.moduleSlot) return label;
  }
  return label.replace(/ · RJ45 module$/, '').replace(/Cassette /g,'C').replace(/Tray /g,'').replace(/\bBay (?=\d)/g,'B').replace(/\bOutlet (?=\d)/g,'Out')
    .replace(/ · /g,'/').replace(/(\d) (?=\d)/g,'$1/').replace(/ (?=\d)/g,'');
}

// The physical cable order defines A and B, including in a cropped rack view.
export function cableLabel(link,settings) {
  return link.ports.map((port,i)=>{
    const prefix=i?settings.prefixB:settings.prefixA;
    if (!port) return [prefix,'Disconnected'].filter(Boolean).join(' ');
    const format=i?settings.destination:settings.origin;
    const name=format==='initials'?initialise(port.deviceName):port.deviceName;
    const rack=settings.rack?(link.localName??port.rackName):'';
    const endpoint=[rack,name,portName(port,settings.port)].filter(Boolean).join(' ');
    return [prefix,endpoint].filter(Boolean).join(' ');
  });
}

// Distances run from each connector to the near edge of its holder, in mm.
// Keep the common case implicit so existing leads follow the workspace format.
const stockLength=settings=>Math.min(30,Math.ceil(settings.width));
export function placement(length,{holderLength=stockLength(labelDefaults),offsetA,offsetB}={}) {
  const free=length-2*holderLength;
  const available=offsetA==null && offsetB==null?free/2:free-(offsetA??offsetB);
  const auto=Math.max(50,Math.min(100,Math.floor(available)));
  return {holderLength,offsetA:offsetA??auto,offsetB:offsetB??auto};
}

export function placementFits(length,profile) {
  const {holderLength,offsetA,offsetB}=placement(length,profile);
  return offsetA+offsetB+2*holderLength<=length;
}

// Only overrides travel with the cable. Clearing a field restores inheritance.
export function readPrintLabel(value,length) {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw Error('Invalid cable label.');
  const result={};
  for (const key of ['lineA','lineB']) {
    const text=value[key];
    if (text===undefined) continue;
    if (typeof text!=='string' || text.length>120 || /[\r\n\t]/.test(text))
      throw Error('Use up to 120 characters on each printed line.');
    if (text.trim()) result[key]=text.trim();
  }
  for (const key of ['holderLength','offsetA','offsetB']) {
    const n=value[key];
    if (n===undefined) continue;
    if (!Number.isSafeInteger(n) || (key==='holderLength'?n<1:n<50 || n>300))
      throw Error('Use a positive holder length and distances of 5–30 cm.');
    result[key]=n;
  }
  if (value.enabled===false) result.enabled=false;
  if (!placementFits(length,result) && result.enabled!==false &&
      ['offsetA','offsetB','holderLength'].some(key=>key in result))
    throw Error('Both holders and their offsets must fit on the cable.');
  return Object.keys(result).length?result:undefined;
}

export function labelEligible(link) {
  if (!link.cable || link.ports.length!==2 || !link.ports.every(Boolean)) return false;
  // A trunk leaving the ODF for a rack still gets labels. Use the underlying
  // bays, so this is independent of rack names and of the current camera.
  return !link.ports.every(p=>p.frame?.rack?.style==='odf');
}

export function printedLabel(link,settings,profile=link.cable?.printLabel) {
  const generated=cableLabel(link,settings);
  // Balance the two-line wrap. Keep typed lines verbatim, including when
  // the operator has already printed the reference in a custom position.
  const custom=[profile?.lineA,profile?.lineB];
  for (const id of link.serviceIds??[]) {
    const tag='#'+id;
    if (custom.some(line=>line?.split(/\s+/).includes(tag))) continue;
    const available=[0,1].filter(i=>!custom[i]);
    if (!available.length) break;
    const i=available.length===2 && generated[1].length<generated[0].length?1:available[0];
    generated[i]+=' '+tag;
  }
  const length=link.cable.length;
  // Fit the stock to the next whole millimetre. Keep the original 30 mm
  // slide as the upper limit, and honour any physically specified length.
  const fit={holderLength:stockLength(settings),...profile};
  return {
    generated,lines:[profile?.lineA || generated[0],profile?.lineB || generated[1]],
    ...placement(length,fit),
    enabled:profile?.enabled!==false && placementFits(length,fit)
  };
}

// Split only an actual endpoint prefix. Never insert or remove text in
// an override, even when the user has chosen to omit prefixes entirely.
export function labelParts(line,index,settings) {
  const prefix=index?settings.prefixB:settings.prefixA;
  return prefix && line.startsWith(prefix+' ')?[prefix+' ',line.slice(prefix.length+1)]:['',line];
}

const portSuffix=/ ((?:q?sfp(?:28|\+)?)-\d+(?:–\d+)?(?: #\d+)*)$/;
export function labelRuns(line,index,settings) {
  const [prefix,value]=labelParts(line,index,settings);
  const port=value.match(portSuffix)?.[1]??'';
  return [prefix,value.slice(0,value.length-port.length),port];
}
const fonts=['bold 100px Arial','100px Arial','100px monospace'];

// Measure once for both lines. The preview, print sheet and texture all
// use these proportions, regardless of the length of the clear tape tail.
export function labelLayout(lines,ctx,settings,holder) {
  const width=Math.min(settings.width,holder.length);
  const height=Math.min(settings.printable,holder.width);
  const inset=Math.min(1,width/4);
  let longest=0;
  const runs=[];
  lines.forEach((line,i)=>{
    let x=0;
    labelRuns(line,i,settings).forEach((text,j)=>{
      if (!text) return;
      ctx.font=fonts[j];
      runs.push({text,font:ctx.font,x,y:(i-.5)*120});
      x+=ctx.measureText(text).width;
    });
    longest=Math.max(longest,x);
  });
  const size=Math.min(Math.max(height-1,height*.5)/2.4,(width-2*inset)*100/longest);
  // Leave 1 mm at each wrap edge and enough plastic around every jacket.
  // The font is measured before trimming, so long lines stay legible.
  const section=Math.min(holder.width,Math.max(holder.jackets*holder.diameter+2,2.4*size+2));
  return {width,height:Math.min(height,section),inset,size,runs,section};
}
