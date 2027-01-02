import {readPrintLabel} from './label-settings.js';
import {frameSpec,terminations} from './catalog.js';
import {ethernetBanks,opticalBanks,powerBanks} from './ports.js';

export const fibre=frameSpec.fibre;
// Socket centres on a twin LC insert, relative to the module centreline.
export const lcHalfPitch=3.2;
export {terminations};
// Toolbar categories group connector variants and bare fibre trunks together.
export const cableFamilies=['Fibre','Copper','Power'];
export function cableFamily(link) {
  if (link.battery || link.cable.type==='power') return 'Power';
  return link.cable.type==='ethernet' || isDac(link.cable.type)?'Copper':'Fibre';
}

// Fixed transceivers own their cages directly. Only a copper breakout owns four tails.
export const supportsManager=type=>['fibre','ethernet','aoc','dac10'].includes(type);
export const isDac=type=>type==='dac10' || type==='dac' || type==='breakout';
export const assemblyBanks={aoc:[['SFP28'],['SFP28']],dac10:[['SFP+'],['SFP+']],dac:[['QSFP+'],['QSFP+']],breakout:[['QSFP+'],['SFP+','SFP28']]};
// Share the same jacket offsets between routed centrelines and the plug boots.
export function dacOffset(i,count,diameter) {
  return (i-(count-1)/2)*Math.min(4.2,diameter+.6);
}

export function dacExit(port,i,count,diameter) {
  const [x,y,z]=port.boot,[nx,nz]=port.normal;
  const d=dacOffset(i,count,diameter);
  return [x+d*nz,y,z-d*nx];
}

export const defaults={
  aoc:{diameter:3,jacket:'#66d9eb'},
  dac10:{length:1000,diameter:4.5,jacket:'#23262c'},
  dac:{length:1000,diameter:6,jacket:'#23262c'},
  breakout:{length:1500,diameter:3,jacket:'#23262c'},
  fibre:{mode:'duplex',diameter:3.2,jacket:fibre.jacket},
  power:{diameter:8,jacket:'#23262c',length:3000},
  ethernet:{diameter:6,jacket:'#3275cd'},
  bundle:{diameter:6,jacket:'#ffd324'}
};

// A plug mates with the outlet at A and a female connector with the inlet
// at B. Use the same combinations for selection, validation and inspection.
export const powerLeads=[
  {outlet:'C13',inlet:'C14',name:'C14 → C13'},
  {outlet:'C19',inlet:'C20',name:'C20 → C19',jacket:defaults.power.jacket},
  {outlet:'32A',inlet:'C20',name:'32A Commando → C19'}
];

// Accept one missing end while picking. Saved cables always have both ends
// and must match the supply-to-equipment order validated by readCables.
export function powerLead([source,load]) {
  if (!source && !load) return;
  return powerLeads.find(l=>(!source || l.outlet===source.bank) && (!load || l.inlet===load.bank));
}

// Clicking either socket first should produce the same ordered form fields.
export function powerPair(first,second) {
  if (first.item===second?.item) return;
  if (powerLead([first.end,second?.end])) return [first,second];
  if (powerLead([second?.end,first.end])) return [second,first];
}

// The first release wrote only the type, length and two QSFP28 port numbers.
export function cableSpec(cable) {
  const legacy=cable.type===fibre.id;
  const type=legacy?'fibre':cable.type;
  return {...defaults[type],...cable,type,...(type==='breakout'?{mode:'breakout'}:{}),ends:legacy?
    cable.ends.map(end=>({...end,termination:'LC/UPC'})):cable.ends};
}

// Sizes refer to each jacket. A duplex lead has two bonded jackets, while
// a multi-fibre trunk has one round outer sheath. Never scale the 2 mm STLs.
const holders=[
  {jackets:1,diameter:2,length:30,project:'simple-cable-label-genki'},
  {jackets:2,diameter:2,length:30,project:'lc-duplex-cable-label-2mm'}
];
export function cableHolder(cable,length) {
  const {diameter,type,mode}=cableSpec(cable);
  const jackets=type==='fibre' && mode==='duplex'?2:1;
  const design=holders.find(h=>h.jackets===jackets && h.diameter===diameter && h.length===length);
  const size=(jackets===2?'Duplex · 2 × ':'Round · Ø ')+diameter+' mm';
  // Interpolate between tape-retained clips and the original slides.
  // The jacket diameter itself must never scale with holder length.
  const t=Math.max(0,Math.min(1,(length-21)/9));
  const section=(compact,standard)=>compact*(1-t)+standard*t;
  const width=jackets*diameter+section(4.2,7.6),depth=diameter+section(2.8,5.2);
  return {size,jackets,diameter,length,width,depth,project:design?.project};
}

// Cosmetic and connector changes must never change socket identity.
export const portKey=end=>JSON.stringify([end.rack,end.device,end.bank,end.port]);

// One optical transceiver takes one lead. Panel duplexes use two adjacent fibres.
export function socketNumbers(end,mode) {
  if (mode==='breakout' && assemblyBanks.breakout[1].includes(end.bank))
    return [end.port,end.port+1,end.port+2,end.port+3];
  return mode==='duplex' && end.bank==='panel'?[end.port,end.port+1]:[end.port];
}

export function socketKeys(end,mode) {
  return socketNumbers(end,mode).map(port=>portKey({...end,port}));
}

// Duplex panel addresses always start at the odd socket of the pair.
// A transceiver has just one address regardless of fibre count.
export function pairStart(end) {
  return end.bank==='panel' && end.port%2===0?{...end,port:end.port-1}:end;
}

// Use a common rack-qualified address when checking rack and room links together.
export function cableSockets(cable,rack) {
  const {mode,ends}=cableSpec(cable);
  return ends.flatMap(end=>socketKeys({...end,rack:rack??end.rack},mode));
}

// A layout must have exclusive use of every physical socket on both ends.
export function reserve(occupied,cable,rack) {
  for (const key of cableSockets(cable,rack)) {
    if (occupied.has(key)) throw Error('A port can only carry one cable.');
    occupied.add(key);
  }
}

// Validate imported and edited links with the same rules. Preserve the exact
// old shape until an existing lead is edited, including in portable backups.
export function readCables(input,resolve) {
  if (!Array.isArray(input)) throw Error('Invalid cable list.');
  const occupied=new Set();
  return input.map(c=>{
    const legacy=c?.type===fibre.id;
    if ((!legacy && !Object.hasOwn(defaults,c?.type)) ||
        !Number.isSafeInteger(c.length) || c.length<=0 || !Array.isArray(c.ends) || c.ends.length!==2)
      throw Error(legacy?'Invalid duplex fibre.':'Invalid cable.');
    const optical=legacy || c.type==='fibre';
    const result={type:c.type,length:c.length};
    if (c.speedMbps!==undefined) {
      if (!optical || !Number.isSafeInteger(c.speedMbps) || c.speedMbps<=0)
        throw Error('Invalid optical link rate.');
      result.speedMbps=c.speedMbps;
    }
    if (c.printLabel!==undefined) {
      const profile=readPrintLabel(c.printLabel,c.length);
      if (profile) result.printLabel=profile;
    }
    if (c.powerRoute!==undefined) {
      if (!resolve || c.type!=='power' || !['between','overhead','underfloor'].includes(c.powerRoute) ||
          c.ends[0]?.bank==='32A' || (c.powerRoute==='underfloor' && c.ends[0]?.bank!=='C19'))
        throw Error('Choose a supported route for an inter-rack IEC lead.');
      result.powerRoute=c.powerRoute;
    }
    if (c.pullTabs!==undefined) {
      if (c.type!=='aoc' || typeof c.pullTabs!=='boolean') throw Error('Pull tabs are an AOC option.');
      result.pullTabs=c.pullTabs;
    }
    if (c.managerSide!==undefined) {
      const managed=resolve?['bundle','aoc'].includes(c.type):supportsManager(c.type);
      if (!managed || !['left','right'].includes(c.managerSide))
        throw Error('Choose a left or right rack manager for a local patch, AOC or room bundle.');
      result.managerSide=c.managerSide;
    }
    if (!legacy) {
      if (!Number.isFinite(c.diameter) || c.diameter<0.1 || c.diameter>30 ||
          typeof c.jacket!=='string' || !/^#[0-9a-f]{6}$/i.test(c.jacket))
        throw Error('Choose a jacket colour and a diameter of 0.1–30 mm.');
      Object.assign(result,{diameter:c.diameter,jacket:c.jacket});
      if (optical) {
        if (!['simplex','duplex'].includes(c.mode)) throw Error('Choose simplex or duplex.');
        result.mode=c.mode;
      }
    }
    result.ends=c.ends.map((e,index)=>{
      if (typeof e?.device!=='string' || !/^[\w-]{1,100}$/.test(e.device) ||
          !Number.isSafeInteger(e.port) || e.port<1 || (resolve?typeof e.rack!=='string':e.rack!==undefined))
        throw Error('Invalid cable endpoint.');
      const end={device:e.device,port:e.port};
      // Across racks each drop can have a different aisle-relative side.
      if (e.managerSide!==undefined) {
        if (!resolve || c.type!=='fibre' || !['left','right'].includes(e.managerSide))
          throw Error('Choose a left or right manager for an inter-rack fibre end.');
        end.managerSide=e.managerSide;
      }
      const bank=e.bank===undefined?'QSFP28':e.bank;
      const banks=Object.hasOwn(assemblyBanks,c.type)?assemblyBanks[c.type][index]:c.type==='power'?powerBanks:c.type==='bundle'?['trunk']:optical?opticalBanks:ethernetBanks;
      if (!banks.includes(bank) || (c.type==='ethernet' && e.termination!==undefined) || (legacy && e.bank!==undefined))
        throw Error('Choose two ports of the same cable type.');
      if (bank!=='QSFP28') end.bank=bank;
      if (optical && !legacy) {
        if (!terminations.includes(e.termination)) throw Error('Choose both fibre ends.');
        if (bank==='panel' && c.mode==='duplex' && !(end.port%2))
          throw Error('Choose the first fibre of a duplex pair.');
        end.termination=e.termination;
      }
      if (bank==='32A') {
        if (!resolve || e.device!=='commando' || e.port>2) throw Error('Choose a room supply outlet.');
        end.rack=e.rack;
      } else if (resolve) end.rack=resolve(e.rack);
      return end;
    });
    if (Object.hasOwn(assemblyBanks,result.type) && result.ends[0].device===result.ends[1].device && result.ends[0].rack===result.ends[1].rack)
      throw Error('Choose two separate devices for this assembly.');
    if (result.type==='power') {
      const lead=powerLead(result.ends),[a,b]=result.ends;
      if (!lead || (a.device===b.device && a.rack===b.rack))
        throw Error('Choose a compatible IEC outlet and a separate device input.');
      if (lead.jacket && lead.jacket!==result.jacket.toLowerCase())
        throw Error(lead.name+' is available in black only.');
    }
    if (resolve && result.ends[0].rack===result.ends[1].rack)
      throw Error('Connect devices in the same rack from rack view.');
    reserve(occupied,result);
    return result;
  });
}
