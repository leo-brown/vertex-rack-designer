import {cassettePair,fittedSlots} from './cassettes.js';
import {copperBlock,deviceFor,fullChassis,rearPanelZ} from './catalog.js';
import {managerLayout} from './manager.js';
import {centreY,mountZ,facing} from './mounting.js';
export {managerRows} from './manager.js';

// Keep the centres of LC pairs identical in the renderer and the patch list.
export function pairCentre(g,x,pair) {
  const offset=g.kind==='modular'?(pair<g.pairs/2?-9:9):0;
  return x+(pair-(g.pairs-1)/2)*(g.spacing??16)+offset;
}

// Bank names disambiguate ports numbered from one on the same device.
export const copperBanks=['MGMT','RJ45','LAN','front','rear'];
// An RJ45 module consumes the same cage as an optic, including for edits
// and conflict checks. Leave the bare cage optical until Ethernet is chosen.
const copperModules=['SFP+','SFP28'];
export const ethernetBanks=[...copperBanks,...copperModules];
export function withModule(port,type) {
  if (type!=='ethernet' || !copperModules.includes(port.end.bank)) return port;
  const suffix=' · RJ45 module';
  return {...port,type,linkLight:true,copperModule:true,bootLength:65,
    title:port.title+suffix,label:port.label+suffix};
}

export const opticalBanks=['QSFP28','QSFP+','SFP28','SFP+','SFP','PON','panel'];

// Bare bundle splices have no socket to click on the equipment.
export const isSocket=port=>port?.type==='fibre' || port?.type==='ethernet' || port?.type==='power';

// Compile a catalogue faceplate once. Drawing, port picking and LEDs all
// use the same socket centres and bank numbering, including split rows.
const layouts=new WeakMap();
export function networkLayout(g) {
  if (layouts.has(g)) return layouts.get(g);
  const counts=new Map();
  const rows=g.ports.map(bank=>{
    const {kind,y}=bank;
    const name=bank.interface??(opticalBanks.includes(kind)?kind:'RJ45');
    let n=bank.first??counts.get(name)??1;
    const sockets=[];
    function socket(x,y) {
      const stacked=kind==='stack' || (kind==='optic' && g.ports.some(other=>
        other!==bank && other.kind==='optic' && other.y===-y && other.x.includes(x)));
      // A named management jack (e.g. iDRAC) retains its MGMT address.
      // Printed numbers on data ports may omit the interface type.
      const numbered=bank.prefix?bank.prefix+n:undefined;
      const printed=bank.labels?.[sockets.length]??numbered;
      const title=name==='MGMT'?(printed??name):numbered??(bank.speed??name)+' '+n;
      sockets.push({x,y,n:n++,stacked,printed,title});
    }
    const copper=kind==='copper-bank'?copperBlock(bank):null;
    for (const start of bank.x) {
      if (copper) {
        for (let i=0;i<copper.columns;i++) {
          const x=start+i*copper.pitch;
          socket(x,-y);
          socket(x,y);
        }
      } else if (kind==='stack' || kind==='RJ45-pair') {
        const first=kind==='stack' && !bank.topFirst?-y:y;
        socket(start,first);
        socket(start,-first);
      } else socket(start,y);
    }
    counts.set(name,n);
    const strip=g.indicators?.find(light=>light.bank===name);
    return {bank,name,sockets,copper,strip};
  });
  layouts.set(g,rows);
  return rows;
}

export function networkPorts(g,add) {
  for (const {bank,name,sockets} of networkLayout(g)) {
    // The console is drawn, but is not a patchable network interface.
    if (name==='console') continue;
    for (const {x,y,n,stacked,title} of sockets) {
      // The lower half of a paired cage is upside down regardless of numbering.
      const inverted=stacked && y<0;
      add(name,n,title,x,y,0,{width:bank.width,inverted,linkLight:bank.linkLight,
        defaultEnd:name==='PON'?'SC/UPC':'LC/UPC'},bank);
    }
  }
}

function panelPorts(model,item,add) {
  const g=model.geometry;
  // Expand one physical row into a splice feed and numbered patch sockets.
  function row(index,title,x,y,z,{defaultEnd=g.termination,fixed=g.termination,tag,routeLabel=title}={}) {
    const moduleSlot=g.kind==='modular' && !g.cablelink?index+1:undefined;
    // The bare feed and patch sockets enter opposite edges of a tray.
    // Rack splice modules still take their trunk through the rear panel.
    if (g.pairs===12 && g.kind==='cassette' && g.spliceEntry) {
      const {x:edge,z:inset,relief}=g.spliceEntry;
      const sign=g.hand==='right'?1:-1;
      add('trunk',index+1,title+' · 24F',sign*edge,y,inset,{role:g.kind,tag,routeLabel,lateral:sign,bootLength:relief});
    } else if (g.pairs===12 && g.kind==='modular') {
      add('trunk',index+1,title+' · 24F',x,y,-model.depth,{rear:true,role:g.kind,tag,routeLabel,moduleSlot});
    }
    const dx=g.termination?.startsWith('SC/')?6.2:g.kind==='patch'?3.4:3.2;
    for (let i=0;i<g.pairs;i++) {
      const pair=g.kind==='cassette'?cassettePair(g,i):{x:pairCentre(g,x,i),z};
      for (let side=0;side<2;side++) {
        const n=2*i+side+1;
        const delta=side?-dx:dx;
        const port=index*g.pairs*2+n;
        // A street cable keeps one sequence across its removable modules.
        const number=g.cablelink?port:n;
        add('panel',port,title+' · '+number,
          pair.sign?pair.x:pair.x-delta,y,pair.sign?pair.z+delta:pair.z,
          {fixed,defaultEnd,lateral:pair.sign,pairX:pair.x,pairZ:pair.z,number,tag,routeLabel,moduleSlot});
      }
    }
  }
  if (g.kind==='modular') {
    (item.modules??fullChassis(model)).forEach((label,i)=>{
      if (label===null) return;
      const {name,x,y}=model.module.bays[i];
      row(i,name+(label?' · '+label:''),x,y,15,{routeLabel:name});
    });
  } else if (g.kind==='patch') {
    for (let i=0;i<g.rows;i++) for (let j=0;j<g.bays;j++) {
      const index=i*g.bays+j;
      row(index,'Bay '+(index+1),(j-(g.bays-1)/2)*108,((g.rows-1)/2-i)*13.8,10);
    }
  } else if (g.kind==='cassette') {
    for (const {slot,rows,termination,fixed} of fittedSlots(model,item.cassettes)) {
      const tag=item.trayLabels?.[slot];
      const title=['Cassette '+(slot+1),tag?.code,tag?.service].filter(Boolean).join(' · ');
      const side=g.hand==='right'?'Right':'Left';
      for (const {index,y,suffix} of rows) {
        const routeLabel=side+' Cassette '+(slot+1)+suffix;
        row(index,title+suffix,0,y,0,{defaultEnd:termination,fixed,tag,routeLabel});
      }
    }
  }
}

// Bank IDs identify the installed IEC receptacle, independent of the lead.
// Only numbered outputs supply equipment. A captive cord is a separate feed.
export const powerBanks=['C13','C19','C14','C20','32A'];

// Room-mounted outlets have their own address space. Their position is local
// to the perforated backplate, so they travel with the manager on rotation.
export const supplyId=p=>'@power-'+p.powerId;
export function supplyPorts(p) {
  if (!p.powerId) return [];
  const rackId=supplyId(p),rackName='Zone '+p.powerId,device='32A Commando';
  // Centre each coupled plug on the lowest oval. The downward-facing
  // socket sits above its plug, leaving room for the return bend.
  const {step,outer}=managerLayout(p),y=step/2;
  return ['Inverter supply','Grid supply'].map((source,i)=>{
    const circuit=i?'B':'A',label=circuit+' · '+source;
    const side=(i?1:-1)*(p.reverseFeeds?-1:1);
    const point=[side*outer,y+54,-p.depth/2-48];
    return {type:'power',item:p,point,sign:-1,down:true,bootLength:78,
      end:{rack:rackId,device:'commando',bank:'32A',port:i+1},
      rackId,rackName,device,deviceName:device,deviceKey:JSON.stringify([rackId,'commando']),
      circuit,source,label,title:[rackName,device,label].join(' · '),colour:i?'#3275cd':'#db283e'};
  });
}

// Use the same socket positions as the model, including optional AC supplies.
function powerPorts(model,add) {
  const {geometry:g,iecInlet,sockets,depth}=model;
  if (g.lead && iecInlet) {
    // A captive cord can be picked at its loose plug. Measure from the
    // strain relief on the chassis, which stays fixed when it is connected.
    const {exitX,projection,relief}=g.lead;
    add(iecInlet,1,'Captive lead · '+iecInlet,exitX,0,-depth,
      {rear:true,captive:true,bootLength:relief,loose:[sockets[0],0,-depth-projection]});
  } else if (iecInlet) sockets.forEach((x,i)=>{
    const front=model.socketFace==='front';
    const label=(sockets.length>1?'PSU '+(i+1):front?'Left input':'Power input')+' · '+iecInlet;
    add(iecInlet,i+1,label,x,model.socketY??0,front?5:rearPanelZ(model)-5,
      {rear:!front,vertical:g.kind==='storage',bootLength:55});
  });
  if (!g.outlets) return;
  const {kind,x,y=[0]}=g.outlets;
  const rear=g.kind==='power',z=rear?-depth-5:5;
  let n=0;
  for (const dy of y) for (const dx of x) {
    n++;
    add(kind,n,'Outlet '+n+' · '+kind,dx,dy,z,
      {rear,vertical:!rear && kind==='C13',bootLength:55});
  }
  if (g.largeOutletX!==undefined)
    add('C19',1,'Outlet '+(n+1)+' · C19',g.largeOutletX,0,z,{rear,bootLength:55});
}

// Work in rack coordinates, reversing rear jacks independently of the mount.
// QSFP28 keeps the original unqualified address for existing 100G leads.
export function connectionPorts(rack,id) {
  if (rack.manager) return supplyPorts(rack);
  const ports=[];
  for (const item of rack.items) {
    const model=deviceFor(item),g=model.geometry,face=facing(item);
    const deviceName=item.label||model.name;
    const device=deviceName+' · U'+item.u;
    // Apply the same mount transform to all clickable parts of a port.
    const at=(x,y,z)=>[face*x,centreY(item)+y,mountZ(rack,item)+face*z];
    function add(bank,port,label,x,y,z,options={}) {
      const end={device:item.deviceId,port};
      if (bank!=='QSFP28') end.bank=bank;
      if (id!==undefined) end.rack=id;
      const point=at(x,y,z);
      if (options.loose) options.loose=at(...options.loose);
      const sign=face*(options.rear?-1:options.lateral??1);
      const type=powerBanks.includes(bank)?'power':bank==='trunk'?'bundle':copperBanks.includes(bank)?'ethernet':'fibre';
      const handoff=g.ports && type==='fibre'?item.fibreNotes?.[bank+' '+port]:undefined;
      ports.push({...options,type,end,item,sign,point,device,deviceName,label,handoff,
        pairX:options.pairX===undefined?undefined:face*options.pairX,
        pairZ:options.pairZ===undefined?undefined:mountZ(rack,item)+face*options.pairZ,
        title:(id===undefined?'':rack.name+' · ')+device+' · '+label});
    }
    if (g.ports) networkPorts(g,g.rearPorts?
      (bank,n,title,x,y,z,options)=>add(bank,n,title,x,y,rearPanelZ(model)-z,{...options,rear:true}):add);
    if (item.managementCard && g.management)
      add('MGMT',1,'Rear MGMT',g.management.x,g.management.y,-model.depth,{rear:true});
    if (g.kind==='storage') g.networkPorts.forEach((x,i)=>add('LAN',i+1,'Rear LAN '+(i+1),x,-9,-model.depth,{rear:true}));
    if (g.kind==='coupler') for (let i=0;i<g.count;i++) {
      const x=(i-(g.count-1)/2)*g.spacing;
      add('front',i+1,'Front RJ45 '+(i+1),x,0,0);
      add('rear',i+1,'Rear RJ45 '+(i+1),x,0,-model.depth,{rear:true});
    }
    if (g.pairs) panelPorts(model,item,add);
    powerPorts(model,add);
  }
  return ports;
}

// Match a canvas pick to its inventory entry before the device has a saved ID.
// A bank and port number are unique only within the same mounted item.
export const samePort=(a,b)=>a.item===b.item && a.end.bank===b.end.bank && a.end.port===b.end.port;

// Resolve a paired adaptor to its centre and include both numbers in labels.
export function forMode(p,mode) {
  if (p && mode==='breakout' && ['SFP+','SFP28'].includes(p.end.bank)) {
    const suffix='–'+(p.end.port+3);
    return {...p,title:p.title+suffix,label:p.label+suffix};
  }
  if (!p || mode!=='duplex' || p.end.bank!=='panel') return p;
  if (p.number%2===0) return null;
  const suffix='–'+(p.number+1);
  return {...p,title:p.title+suffix,label:p.label+suffix,point:[p.pairX,p.point[1],p.pairZ]};
}
