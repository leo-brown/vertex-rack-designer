import {button} from '../ui.js';
import {cableSpec,powerLead,powerPair,socketNumbers} from '../core/cables.js';
import {samePort,isSocket} from '../core/ports.js';

// Canvas picks may precede device ID assignment. Group by mounted item,
// then use the same physical socket numbers as the saved cable inventory.
const socketKey=(port,n=port.end.port)=>port.end.bank+'/'+n;

// Optical and Ethernet ports are peers within their own medium. IEC leads always run from an outlet to an input.
function pair(first,second) {
  if (second && first.type!==second.type) return;
  return first.type==='power'?powerPair(first,second):[first,second];
}

// Each editable canvas owns one draft. Selection stays out of history and
// storage until the normal connection form validates and saves the lead.
export function portLinker(workspace,trace,prepare) {
  let first,open,inspect;
  const occupied=new Map();
  const panel=document.createElement('aside'),caption=document.createElement('strong');
  const status=document.createElement('span');
  panel.className='port-link';
  panel.hidden=true;
  status.setAttribute('role','status');
  const list=button('Choose from list',()=>finish(pair(first)));
  panel.append(caption,status,list,button('Cancel',cancel));
  workspace.append(panel);

  // Clear highlights on navigation, layout changes or explicit cancellation.
  function cancel() {
    if (!first) return false;
    first=null;
    panel.hidden=true;
    api.changed?.();
    return true;
  }

  // Either half of a duplex panel adaptor must trace the same connection.
  function reset(links,edit,show) {
    cancel();
    open=edit;
    inspect=show;
    occupied.clear();
    for (const link of links) for (const p of link.ports) {
      if (!isSocket(p)) continue;
      if (!occupied.has(p.item)) occupied.set(p.item,new Map());
      const mode=p.type==='fibre'?cableSpec(link.cable).mode:undefined;
      for (const n of socketNumbers(p.end,mode)) occupied.get(p.item).set(socketKey(p,n),link);
    }
  }

  const connection=p=>occupied.get(p.item)?.get(socketKey(p));
  // Close the canvas prompt before opening a modal so cancelling leaves no draft.
  function finish(picks) {
    cancel();
    open(picks);
  }

  // A mismatch leaves the first selection intact so an imprecise tap
  // never rewires an existing device.
  function pick(port) {
    prepare?.();
    const link=connection(port);
    if (link) {
      if (first) status.textContent='That port is occupied. Choose a free highlighted port.';
      else inspect(link);
      return;
    }
    trace.close();
    if (first) {
      if (samePort(first,port)) return cancel();
      const picks=pair(first,port);
      if (picks) return finish(picks);
      status.textContent='Incompatible port. Choose a highlighted port.';
      return;
    }
    first=port;
    caption.textContent=port.title;
    let target=port.type==='ethernet'?'RJ45 port':'fibre port';
    if (port.type==='power') {
      const [out,load]=powerPair(port);
      const profile=powerLead([out?.end,load?.end]);
      target=out?profile.inlet+' input':profile.outlet+' outlet';
    }
    status.textContent='Click a green '+target+' or choose from the list.';
    panel.hidden=false;
    api.changed?.();
  }

  // The canvas and the editor apply the same compatibility rules.
  function state(p) {
    if (connection(p)) return 'occupied';
    if (!first) return 'free';
    if (samePort(first,p)) return 'selected';
    return pair(first,p)?'compatible':'invalid';
  }

  const api={pick,state,reset,cancel,get active(){return !!first;}};
  return api;
}
