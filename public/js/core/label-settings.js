export const labelDefaults={
  origin:'full',destination:'full',prefixA:'A',prefixB:'B',rack:false,port:'compact',
  width:19.05,height:50.8,printable:9.53,copies:2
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
  for (const [key,min,max] of [['width',10,150],['height',6,300],['printable',6,100],['copies',1,20]]) {
    const value=source?.[key];
    if (Number.isFinite(value) && value>=min && value<=max) settings[key]=value;
  }
  if (settings.printable>settings.height) settings.printable=settings.height;
  if (!Number.isInteger(settings.copies)) settings.copies=labelDefaults.copies;
  return settings;
}

// Keep the final identifier, numeric segments and the original case.
export function initialise(name) {
  const parts=name.split('-');
  return parts.map((part,i)=>i===parts.length-1 || !/^\p{L}/u.test(part)
    ?part:[...part][0]).join('-');
}

function portName(label,format) {
  if (format==='none') return '';
  if (format==='full') return label;
  return label.replace(/\bBay (?=\d)/g,'B').replace(/\bOutlet (?=\d)/g,'Out')
    .replace(/ · /g,'/').replace(/ (?=\d)/g,'');
}

// The physical cable order defines A and B, including in a cropped rack view.
export function cableLabel(link,settings) {
  return link.ports.map((port,i)=>{
    const prefix=i?settings.prefixB:settings.prefixA;
    if (!port) return [prefix,'Disconnected'].filter(Boolean).join(' ');
    const format=i?settings.destination:settings.origin;
    const name=format==='initials'?initialise(port.deviceName):port.deviceName;
    const rack=settings.rack?(link.localName??port.rackName):'';
    const endpoint=[rack,name,portName(port.label,settings.port)].filter(Boolean).join(' ');
    return [prefix,endpoint].filter(Boolean).join(' ');
  });
}
