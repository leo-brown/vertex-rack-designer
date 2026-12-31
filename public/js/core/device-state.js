import {deviceFor} from './catalog.js';

// Saved equipment has a GUID. A newly inserted device can be shown before
// its first save, so use the item itself until a persistent ID is available.
export const deviceKey=item=>item.guid??item;

// Each source publishes complete snapshots. Replacing a snapshot drops any
// stale ports, without changing the layout, undo history or saved revision.
export function deviceStore() {
  const states=new Map(),listeners=new Set();
  return {
    read:key=>states.get(key),
    ingest(key,state) {
      states.set(key,state);
      for (const listener of listeners) listener(key,state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return ()=>listeners.delete(listener);
    }
  };
}

// A full flash has two samples, one lit and one dark.
export const trafficHz=12;

// A source receives the visible inventory and resolved links, independent
// of cable filters. A polling adapter can publish to the same store and
// return a close function to cancel its requests when the view changes.
export function simulatedDevices(store,items,links,random=Math.random) {
  const snapshots=new Map(),steady=new Map();
  for (const item of items) {
    const device=deviceFor(item);
    if (device.geometry.kind!=='network') continue;
    const fixed=device.geometry.indicators?.filter(row=>row.activity===false);
    if (fixed?.length) steady.set(deviceKey(item),new Set(fixed.map(row=>row.bank)));
    snapshots.set(deviceKey(item),{supplies:device.sockets.map(()=>true),ports:[]});
  }
  for (const link of links) {
    if (link.error) continue;
    for (const port of link.ports??[]) {
      if (port?.type!=='fibre') continue;
      const state=snapshots.get(deviceKey(port.item));
      if (!state) continue;
      const {bank='QSFP28',port:number}=port.end;
      state.ports.push({bank,port:number,link:true,activity:false});
    }
  }

  const active=[];
  for (const [key,state] of snapshots) {
    store.ingest(key,state);
    // Link-only banks have no traffic source, even on mixed devices.
    const fixed=steady.get(key);
    if (state.ports.some(p=>!fixed?.has(p.bank))) active.push({key,fixed});
  }

  // A flash lasts one sample. Stagger traffic independently per port
  // and avoid notifying the renderer when all ports stay quiet.
  function tick() {
    for (const {key,fixed} of active) {
      const state=store.read(key);
      const ports=state.ports.map(p=>{
        if (fixed?.has(p.bank)) return p;
        const activity=p.link && !p.activity && random()<.9;
        return activity===p.activity?p:{...p,activity};
      });
      if (ports.some((p,i)=>p!==state.ports[i])) store.ingest(key,{...state,ports});
    }
  }
  return {tick:active.length?tick:null,interval:1000/(trafficHz*2)};
}
