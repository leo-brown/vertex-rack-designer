// Aggregate parallel strands only where they pass through the same physical
// trays and modules. Names alone collide across ODFs and rack positions.
const order=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const deviceKey=p=>[p.end.rack,p.end.device,p.item.u];
export const moduleName=p=>p.label.split(' · ')[0];
const stationKey=p=>[...deviceKey(p),p.tray||moduleName(p)];
const compare=(a,b)=>order.compare(a,b);

export function metroRoutes(entries) {
  const routes=new Map(),spares=new Map();
  for (const entry of entries) {
    const {row,group}=entry,{via,destination,status}=row;
    if (status==='Unpatched') {
      if (!spares.has(group)) spares.set(group,[]);
      spares.get(group).push(entry);
      continue;
    }
    const key=JSON.stringify(via.map(stationKey));
    if (!routes.has(key)) routes.set(key,{via,stops:new Map(),lines:new Set()});
    const {stops,lines}=routes.get(key);
    lines.add(group);
    // A port number is only meaningful in its own device and bank.
    const end=destination?JSON.stringify([...deviceKey(destination),destination.end.bank]):status;
    if (!stops.has(end)) stops.set(end,{destination,status,entries:[]});
    stops.get(end).entries.push(entry);
  }
  const paths=[...routes.values()];
  for (const path of paths) {
    path.stops=[...path.stops.values()].sort((a,b)=>compare(a.destination?.deviceName,b.destination?.deviceName));
    for (const stop of path.stops)
      stop.entries.sort((a,b)=>compare(a.row.destination?.label,b.row.destination?.label)||a.row.number-b.row.number);
  }
  const name=p=>p.via.map(s=>s.tag?.code||s.tray||s.rackName).join(' ');
  return {paths:paths.sort((a,b)=>compare(name(a),name(b))),spares};
}
