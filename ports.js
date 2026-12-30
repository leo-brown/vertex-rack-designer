import {devices,fullChassis} from './catalog.js';
import {centreY,mountZ,facing} from './mounting.js';

// Keep the centres of LC pairs identical in the renderer and the patch list.
export function pairCentre(g,x,pair) {
  if (g.kind==='cassette') return x+((pair+.5)/g.pairs-.5)*162;
  const offset=g.kind==='modular'?(pair<g.pairs/2?-9:9):0;
  return x+(pair-(g.pairs-1)/2)*(g.spacing??16)+offset;
}

// Bank names disambiguate ports numbered from one on the same device.
export const copperBanks=['MGMT','RJ45','LAN','front','rear'];
export const opticalBanks=['QSFP28','QSFP+','SFP28','SFP+','PON','panel'];

// Expand the same rows and numbering conventions used on the faceplate.
function networkPorts(g,add) {
  const counts=new Map();
  for (const bank of g.ports) {
    const {kind,y}=bank;
    const name=bank.interface??(kind==='SFP+'?kind:'RJ45');
    if (name==='console') continue;
    // Some models split a numbered pair over two separate banks.
    function socket(x,y) {
      const n=(counts.get(name)??0)+1;
      counts.set(name,n);
      const title=name==='MGMT'?'MGMT':(bank.speed??name)+' '+n;
      add(name,n,title,x,y,0,{width:bank.width,defaultEnd:name==='PON'?'SC/UPC':'LC/UPC'});
    }
    for (const x of bank.x) {
      if (kind==='copper-bank') {
        for (let i=0;i<4;i++) for (const sign of [-1,1]) socket(x+i*16.2,sign*y);
      } else if (kind==='RJ45-pair') {
        socket(x,y); socket(x,-y);
      } else if (kind==='stack') {
        socket(x,-y); socket(x,y);
      } else socket(x,y);
    }
  }
}

// Lay out individual fibres even when a duplex lead occupies two sockets.
// Leave stable gaps for empty bays so removing one cannot shift another.
function panelPorts(model,item,add) {
  const g=model.geometry;
  function row(index,title,x,y,z,defaultEnd=g.termination,fixed=g.termination) {
    const tag=item.trayLabels?.[index%g.levels];
    // A side feed and the front patch sockets belong to the same tray.
    // Rack splice modules still take their trunk through the rear panel.
    if (g.pairs===12 && g.kind==='cassette' && g.spliceEntry) {
      const {x:edge,z:inset,relief}=g.spliceEntry;
      add('trunk',index+1,title+' · 24F',edge,y,inset,{role:g.kind,tag,lateral:true,bootLength:relief});
    } else if (g.pairs===12 && g.kind==='modular') {
      add('trunk',index+1,title+' · 24F',x,y,-model.depth,{rear:true,role:g.kind,tag});
    }
    const dx=g.kind==='patch'?3.4:3.2;
    for (let i=0;i<g.pairs;i++) {
      const centre=pairCentre(g,x,i);
      for (let side=0;side<2;side++) {
        const n=2*i+side+1;
        add('panel',index*g.pairs*2+n,title+' · '+n,centre+(side?dx:-dx),y,z,
          {fixed,defaultEnd,pairX:centre,number:n,tag});
      }
    }
  }
  if (g.kind==='modular') {
    (item.modules??fullChassis(model)).forEach((label,i)=>{
      if (label===null) return;
      const {name,x,y}=model.module.bays[i];
      row(i,name+(label?' · '+label:''),x,y,15);
    });
  } else if (g.kind==='patch') {
    for (let i=0;i<g.rows;i++) for (let j=0;j<g.bays;j++) {
      const index=i*g.bays+j;
      row(index,'Bay '+(index+1),(j-(g.bays-1)/2)*108,((g.rows-1)/2-i)*13.8,10);
    }
  } else if (g.kind==='cassette') {
    const step=(model.height-10)/g.levels;
    item.cassettes?.forEach((fitted,i)=>{
      if (!fitted) return;
      const tag=item.trayLabels?.[i];
      const title=['Cassette '+(i+1),tag?.code,tag?.service].filter(Boolean).join(' · ');
      const x=g.hand==='right'?-52:52,y=5-model.height/2+(i+.5)*step;
      // Tray A retains the original socket addresses. B occupies a second
      // bank beyond every slot so empty positions never renumber a patch.
      if (fitted===g.paired) {
        row(i,title+' · Tray A',x,y-4.5,-5,'LC/APC','LC/APC');
        row(i+g.levels,title+' · Tray B',x,y+4.5,-5,'LC/APC','LC/APC');
      } else row(i,title,x,y,-5,fitted==='green'?'LC/APC':'LC/UPC');
    });
  }
}

// Work in rack coordinates, reversing rear jacks independently of the mount.
// QSFP28 keeps the original unqualified address for existing 100G leads.
export function connectionPorts(rack,id) {
  const ports=[];
  for (const item of rack.items) {
    const model=devices[item.type],g=model.geometry,face=facing(item);
    const device=(item.label||model.name)+' · U'+item.u;
    function add(bank,port,label,x,y,z,options={}) {
      const end={device:item.deviceId,port};
      if (bank!=='QSFP28') end.bank=bank;
      if (id!==undefined) end.rack=id;
      const point=[face*x,centreY(item)+y,mountZ(rack,item)+face*z];
      const sign=options.rear?-face:face;
      const type=bank==='trunk'?'bundle':copperBanks.includes(bank)?'ethernet':'fibre';
      ports.push({...options,type,end,item,sign,point,device,label,
        pairX:options.pairX===undefined?undefined:face*options.pairX,
        title:(id===undefined?'':rack.name+' · ')+device+' · '+label});
    }
    if (g.kind==='network') networkPorts(g,add);
    if (g.kind==='storage') g.networkPorts.forEach((x,i)=>add('LAN',i+1,'Rear LAN '+(i+1),x,-9,-model.depth,{rear:true}));
    if (g.kind==='coupler') for (let i=0;i<g.count;i++) {
      const x=(i-(g.count-1)/2)*g.spacing;
      add('front',i+1,'Front RJ45 '+(i+1),x,0,0);
      add('rear',i+1,'Rear RJ45 '+(i+1),x,0,-model.depth,{rear:true});
    }
    if (g.pairs) panelPorts(model,item,add);
  }
  return ports;
}

// Resolve a paired adaptor to its centre and include both numbers in labels.
export function forMode(p,mode) {
  if (!p || mode!=='duplex' || p.end.bank!=='panel') return p;
  if (p.number%2===0) return null;
  const suffix='–'+(p.number+1);
  return {...p,title:p.title+suffix,label:p.label+suffix,point:[p.pairX,...p.point.slice(1)]};
}
