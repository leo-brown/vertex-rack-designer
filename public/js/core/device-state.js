import {networkLayout} from './ports.js';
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

// Fast traffic can flash once every two samples.
export const trafficHz=12;
export const trafficSamples=2*trafficHz;
export const flashChance={normal:.9,intermittent:.13,reverse:.85};

// One second per cycle, staggered by port so neighbours blink independently.
// Use the same clock in the editor and when seeking through a recorded path.
export const slowActivity=(sample,port)=>
  (sample+(port-1)*7)%trafficSamples<trafficSamples/2;

// The simulator and seekable demo use the same bank behaviour. Cache the
// static profile per geometry, never the signal state of a mounted device.
const modesByGeometry=new WeakMap();
export function activityModes(g) {
  if (modesByGeometry.has(g)) return modesByGeometry.get(g);
  const modes=new Map();
  for (const {bank,name,strip} of networkLayout(g)) {
    if (strip?.activity===false) modes.set(name,'fixed');
    else if (bank.linkLight) modes.set(name,bank.linkLight.activityDx==null?'fixed':'intermittent');
    else if (bank.activity==='slow') modes.set(name,'slow');
    else if (bank.pairedActivity) modes.set(name,'paired');
  }
  modesByGeometry.set(g,modes);
  return modes;
}

// A source receives the visible inventory and resolved links, independent
// of cable filters. A polling adapter can publish to the same store and
// return a close function to cancel its requests when the view changes.
export function simulatedDevices(store,items,links,random=Math.random) {
  const snapshots=new Map(),profiles=new Map();
  for (const item of items) {
    const device=deviceFor(item);
    if (device.geometry.kind!=='network') continue;
    profiles.set(deviceKey(item),activityModes(device.geometry));
    snapshots.set(deviceKey(item),{supplies:device.sockets.map(()=>true),ports:[]});
  }
  for (const link of links) {
    if (link.error) continue;
    for (const port of link.sockets??link.ports??[]) {
      if (port?.type!=='fibre' && !port?.linkLight) continue;
      // A dangling jumper to an empty coupler is not an Ethernet link.
      if (port.type==='ethernet' && !link.through &&
          link.ports.some(p=>p && ['front','rear'].includes(p.end.bank))) continue;
      const state=snapshots.get(deviceKey(port.item));
      if (!state) continue;
      const {bank='QSFP28',port:number}=port.end;
      // A local PON lead alone only reaches the passive rack panel.
      if (bank==='PON' && !link.splices?.some(splice=>splice.streetPatched)) continue;
      const status={bank,port:number,link:true,activity:false};
      // Simulate a 10G uplink unless the peer is a 1G SFP socket.
      // A monitoring source can supply the negotiated rate directly.
      if (bank==='SFP+') status.speedMbps=link.ports?.some(p=>p?.end.bank==='SFP')?1000:10000;
      if (bank==='SFP28') {
        // A passive panel alone tells us nothing about negotiated speed.
        const rate=link.cable?.speedMbps ?? (link.cable?.type==='aoc'?25000:
          link.cable?.type==='breakout'||link.ports?.some(p=>p?.end.bank==='SFP+')?10000:undefined);
        if (rate) status.speedMbps=rate;
      }
      state.ports.push(status);
    }
  }

  const active=[];
  for (const [key,state] of snapshots) {
    store.ingest(key,state);
    // Link-only banks have no traffic source, even on mixed devices.
    const modes=profiles.get(key);
    if (state.ports.some(p=>modes.get(p.bank)!=='fixed')) active.push({key,modes});
  }

  // Avoid notifying the renderer while all lamps hold their state.
  let sample=0;
  function tick() {
    for (const {key,modes} of active) {
      const state=store.read(key);
      const ports=state.ports.map(p=>{
        const mode=modes.get(p.bank);
        if (mode==='fixed') return p;
        const activity=p.link && (mode==='slow'
          ? slowActivity(sample,p.port)
          : !p.activity && random()<(flashChance[mode]??flashChance.normal));
        if (mode==='paired') {
          // Independent missed beats let each arrow drift out of phase.
          const reverseActivity=p.link && !p.reverseActivity && random()<flashChance.reverse;
          if (reverseActivity!==!!p.reverseActivity) return {...p,activity,reverseActivity};
        }
        return activity===p.activity?p:{...p,activity};
      });
      if (ports.some((p,i)=>p!==state.ports[i])) store.ingest(key,{...state,ports});
    }
    sample++;
  }
  return {tick:active.length?tick:null,interval:1000/trafficSamples};
}
