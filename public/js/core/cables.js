import {frameSpec,terminations} from './catalog.js';
import {copperBanks,opticalBanks,powerBanks} from './ports.js';

export const fibre=frameSpec.fibre;
export {terminations};
// Toolbar categories group connector variants and bare fibre trunks together.
export const cableFamilies=['Fibre','Copper','Power'];
export function cableFamily(link) {
  if (link.battery || link.cable.type==='power') return 'Power';
  return link.cable.type==='ethernet'?'Copper':'Fibre';
}

export const defaults={
  fibre:{mode:'duplex',diameter:3.2,jacket:fibre.jacket},
  power:{diameter:8,jacket:'#23262c',length:3000},
  ethernet:{diameter:6,jacket:'#3275cd'},
  bundle:{diameter:6,jacket:'#ffd324'}
};

// A plug mates with the outlet at A and a female connector with the inlet
// at B. Use the same combinations for selection, validation and inspection.
export const powerLeads=[
  {outlet:'C13',inlet:'C14',name:'C14 → C13'},
  {outlet:'C19',inlet:'C20',name:'C20 → C19',jacket:defaults.power.jacket}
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
  return {...defaults[type],...cable,type,ends:legacy?
    cable.ends.map(end=>({...end,termination:'LC/UPC'})):cable.ends};
}

// Cosmetic and connector changes must never change socket identity.
export const portKey=end=>JSON.stringify([end.rack,end.device,end.bank,end.port]);

// One optical transceiver takes one lead. Panel duplexes use two adjacent fibres.
export function socketNumbers(end,mode) {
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
    if (c.managerSide!==undefined) {
      const managed=resolve?c.type==='bundle':c.type==='fibre';
      if (!managed || !['left','right'].includes(c.managerSide))
        throw Error('Choose a left or right rack manager for a local fibre patch or room bundle.');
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
    result.ends=c.ends.map(e=>{
      if (typeof e?.device!=='string' || !/^[\w-]{1,100}$/.test(e.device) ||
          !Number.isSafeInteger(e.port) || e.port<1 || (resolve?typeof e.rack!=='string':e.rack!==undefined))
        throw Error('Invalid cable endpoint.');
      const end={device:e.device,port:e.port};
      const bank=e.bank===undefined?'QSFP28':e.bank;
      const banks=c.type==='power'?powerBanks:c.type==='bundle'?['trunk']:optical?opticalBanks:copperBanks;
      if (!banks.includes(bank) || (legacy && e.bank!==undefined))
        throw Error('Choose two ports of the same cable type.');
      if (bank!=='QSFP28') end.bank=bank;
      if (optical && !legacy) {
        if (!terminations.includes(e.termination)) throw Error('Choose both fibre ends.');
        if (bank==='panel' && c.mode==='duplex' && !(end.port%2))
          throw Error('Choose the first fibre of a duplex pair.');
        end.termination=e.termination;
      }
      if (resolve) end.rack=resolve(e.rack);
      return end;
    });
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
