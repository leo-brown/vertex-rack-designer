import {button} from '../ui.js';
import {powerLeads} from '../core/cables.js';

// Temporary picks must also work for devices that have never been cabled.
export const samePort=(a,b)=>a?.item===b.item && a.end.bank===b.end.bank && a.end.port===b.end.port;

// Normalise either click order to supply first, equipment second.
export function powerPair(first,second) {
  if (first.item===second?.item) return;
  for (const {outlet,inlet} of powerLeads) {
    if (first.end.bank===outlet && (!second || second.end.bank===inlet)) return [first,second];
    if (first.end.bank===inlet && (!second || second.end.bank===outlet)) return [second,first];
  }
}

// Each editable canvas owns one draft. Selection stays out of history and
// storage until the normal connection form validates and saves the lead.
export function powerLinker(workspace,trace,prepare) {
  let first,open,inspect,occupied=new Map();
  const panel=document.createElement('aside'),caption=document.createElement('strong');
  const status=document.createElement('span');
  panel.className='power-link';
  panel.hidden=true;
  status.setAttribute('role','status');
  const list=button('Choose from list',()=>finish(powerPair(first)));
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

  // A picked port may already belong to a rack or a room cable.
  function reset(links,edit,show) {
    cancel();
    open=edit;
    inspect=show;
    occupied=new Map();
    for (const link of links) for (const p of link.ports) {
      if (p?.type!=='power') continue;
      if (!occupied.has(p.item)) occupied.set(p.item,new Map());
      occupied.get(p.item).set(p.end.bank+'/'+p.end.port,link);
    }
  }

  const connection=p=>occupied.get(p.item)?.get(p.end.bank+'/'+p.end.port);
  // Finish a draft before opening a modal, so Cancel cannot leave it armed.
  function finish(pair) {
    cancel();
    open(pair);
  }

  // Clicking an in-use port traces its lead. A mismatch leaves the first
  // selection intact so an imprecise tap never rewires an existing device.
  function pick(port) {
    prepare?.();
    const link=connection(port);
    if (link) {
      if (first) status.textContent='That socket is occupied. Choose a free highlighted socket.';
      else inspect(link);
      return;
    }
    trace.close();
    if (first) {
      if (samePort(first,port)) return cancel();
      const pair=powerPair(first,port);
      if (pair) return finish(pair);
      status.textContent='Incompatible socket. Choose a highlighted socket on another device.';
      return;
    }
    first=port;
    const [out]=powerPair(first);
    const profile=powerLeads.find(p=>out?p.outlet===port.end.bank:p.inlet===port.end.bank);
    caption.textContent=port.title;
    status.textContent='Click a green '+(out?profile.inlet+' input':profile.outlet+' outlet')+' or choose from the list.';
    panel.hidden=false;
    api.changed?.();
  }

  // The canvas and the editor apply the same compatibility rules.
  function state(p) {
    if (connection(p)) return 'occupied';
    if (!first) return 'free';
    if (samePort(first,p)) return 'selected';
    return powerPair(first,p)?'compatible':'invalid';
  }

  const api={pick,state,reset,cancel,get active(){return !!first;}};
  return api;
}
