import {cableSpec,socketNumbers} from './cables.js';
import {connectionPorts} from './ports.js';
import {fittedSlots} from './cassettes.js';
import {deviceFor} from './catalog.js';
import {cableLabel} from './label-settings.js';

// TIA fibre order repeats after 12. The tray number remains local to its row.
export const fibreColours=['#2267bb','#f48a25','#23864e','#935a37','#969da3','#fff',
  '#d13848','#252933','#f4cf21','#9252a7','#ed9ca4','#3bbac6'];
// Map by device and physical port, rather than the caption or the cable order.
// A duplex lead covers two fibres. Each still has its own label and number.
export function trayRows(rack,id,item,slot,links) {
  const fitted=[...fittedSlots(deviceFor(item),item.cassettes)].find(s=>s.slot===slot);
  if (!fitted) return [];
  const sockets=connectionPorts(rack,id).filter(p=>p.item===item && p.type==='fibre');
  const occupied=new Map();
  for (const link of links) {
    const spec=cableSpec(link.cable);
    if (spec.type!=='fibre') continue;
    for (const [i,port] of link.ports.entries()) {
      if (port?.item!==item || port.end.bank!=='panel') continue;
      for (const [offset,n] of socketNumbers(port.end,spec.mode).entries())
        occupied.set(n,{link,other:1-i,offset});
    }
  }
  return fitted.rows.map(({index,suffix})=>({
    index,suffix,termination:fitted.termination,
    fibres:sockets.filter(p=>Math.floor((p.end.port-1)/24)===index).map(port=>({
      port,number:port.number,...occupied.get(port.end.port)
    }))
  }));
}

export function fibreLabel(fibre,tag,settings) {
  const {number,link,other,offset}=fibre;
  const format=tag.format??'remote';
  if (format==='number') return String(number);
  if (format==='code' || format==='service') return [tag[format],number].filter(Boolean).join(' · ');
  if (!link) return '';
  const remote=link.ports[other];
  if (!remote) return 'Disconnected';
  // Resolve the far fibre within a duplex panel pair, keeping the real port
  // address on the saved connection and using the tray-local number on paper.
  if (remote.item?.cassettes && settings.port==='compact') {
    const {cassettes,u}=remote.item;
    const row=Math.floor((remote.end.port-1)/24);
    const slot=row%cassettes.length;
    const code=remote.tag?.code.trim().replace(/\s*-\s*/g,'-');
    const bank=cassettes[slot]==='pairedApc'?(row<cassettes.length?'A':'B'):'';
    const rack=settings.rack?(link.localName??remote.rackName):'';
    const name=code||'U'+u+' C'+(slot+1);
    return [rack,name,bank].filter(Boolean).join(' ')+'/'+(remote.number+offset);
  }
  const port=remote.end.bank==='panel' && remote.number
    ?{...remote,label:remote.label.replace(/\d+(?:–\d+)?$/,String(remote.number+offset))}
    :remote;
  const ports=[...link.ports];
  ports[other]=port;
  return cableLabel({...link,ports},{...settings,prefixA:'',prefixB:''})[other];
}
