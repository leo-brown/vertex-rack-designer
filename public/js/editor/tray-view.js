import {$,button} from '../ui.js';
import {deviceFor} from '../core/catalog.js';
import {displayName} from '../core/rack.js';
import {trayRows,fibreColours,fibreLabel} from '../core/tray.js';
import {labelSettings} from '../core/label-settings.js';

// The editable legend belongs to the cassette. The generated text always
// follows the live connection so changing a patch cannot leave stale labels.
export function setupTrayView({context,save,connect,edit,trace}) {
  const dialog=$('tray-view'),form=$('tray-label-form'),board=$('tray-fibres');
  const slots=$('tray-slot'),banks=$('tray-bank'),message=$('tray-message');
  const code=$('tray-code'),service=$('tray-service'),colour=$('tray-colour');
  const format=$('tray-format'),override=$('fibre-label'),submit=$('tray-save');
  let id,item,slot,bank,number,rows,tag,settings,buttons,original;
  const selected=()=>rows[bank].fibres[number-1];
  const address=n=>bank*24+n-1;
  const legend=fibre=>tag.fibres[address(fibre.number)] || fibreLabel(fibre,tag,settings);

  function update() {
    const row=rows[bank];
    for (const [i,fibre] of row.fibres.entries()) {
      const el=buttons[i];
      el.lastChild.textContent=legend(fibre) || 'Free';
      el.setAttribute('aria-pressed',String(i===number-1));
      el.classList.toggle('patched',!!fibre.link);
      el.setAttribute('aria-label','Fibre '+fibre.number+' · '+(fibre.link?'Connected':'Free')+' · '+el.lastChild.textContent);
    }
    const fibre=selected(),link=fibre.link;
    $('fibre-title').textContent='Fibre '+number;
    $('fibre-termination').textContent=fibre.link?.ports[1-fibre.other]?.termination||fibre.port.defaultEnd;
    const remote=link?.ports[fibre.other];
    const peer=remote?.end.bank==='panel' && link.cable.mode==='duplex'
      ?remote.title.replace(/\d+–\d+$/,String(remote.number+fibre.offset)):remote?.title;
    $('fibre-connection').textContent=link
      ? (peer??'Disconnected')+' · '+(link.cable.mode==='duplex'?'Duplex':'Simplex')
      : 'Free · '+(number%2?number+1:number-1)+' shares this adaptor';
    $('fibre-connect').textContent=link?'Edit connection':'Connect';
    $('fibre-trace').hidden=!link;
    override.placeholder=fibreLabel(fibre,tag,settings)||'Optional';
    submit.disabled=JSON.stringify(tag)===original;
    $('fibre-connect').disabled=!submit.disabled;
    message.textContent=submit.disabled?'':'Save labels before editing a connection.';
  }

  function choose(n) {
    number=n;
    override.value=tag.fibres[address(n)];
    update();
  }

  function showBank(index) {
    bank=index;
    banks.value=String(bank);
    const row=rows[bank];
    const count=row.fibres.filter(f=>f.link).length;
    $('tray-count').textContent=count+' of 24 connected';
    buttons=row.fibres.map(fibre=>{
      const n=fibre.number,el=button('',()=>choose(n));
      const badge=document.createElement('b');
      badge.textContent=n;
      badge.style.backgroundColor=fibreColours[(n-1)%12];
      badge.style.color=[2,5,6,9,11,12].includes((n-1)%12+1)?'#102038':'white';
      const text=document.createElement('span');
      el.append(badge,text);
      el.title='Fibre '+n+' · '+(fibre.link?.ports[fibre.other]?.title??'Free');
      return el;
    });
    board.replaceChildren(...buttons);
    choose(number);
  }

  function load(index,keep=false) {
    slot=index;
    const data=context(id);
    const {rack,links}=data;
    item=rack.items.find(part=>part.u===item.u && part.side===item.side);
    if (!item?.cassettes?.[slot]) {dialog.close();return;}
    settings=labelSettings(data.settings);
    rows=trayRows(rack,id,item,slot,links);
    const device=deviceFor(item),saved=item.trayLabels?.[slot];
    tag={code:saved?.code??'',service:saved?.service??'',
      colour:saved?.colour??device.geometry.labels[item.cassettes[slot]],format:saved?.format??'remote',
      fibres:saved?.fibres?.slice()??Array(rows.length*24).fill('')};
    original=JSON.stringify(tag);
    $('tray-location').textContent=displayName(rack)+' · '+(item.label||device.name)+' · U'+item.u;
    slots.replaceChildren(...item.cassettes.flatMap((fit,i)=>fit?
      [new Option('Cassette '+(i+1)+(item.trayLabels?.[i]?.code?' · '+item.trayLabels[i].code:''),i)]:[]));
    slots.value=String(slot);
    banks.replaceChildren(...rows.map((row,i)=>new Option(row.suffix.slice(3)||'24F',i)));
    banks.hidden=rows.length<2;
    code.value=tag.code;
    service.value=tag.service;
    colour.value=tag.colour;
    format.value=tag.format;
    if (!keep) number=1;
    showBank(keep && rows[bank]?bank:0);
  }

  function canClose() {
    return submit.disabled||confirm('Discard unsaved tray labels?');
  }
  $('tray-view-close').onclick=()=>{if (canClose()) dialog.close();};
  dialog.oncancel=event=>{if (!canClose()) event.preventDefault();};
  slots.onchange=()=>{
    if (canClose()) load(Number(slots.value));
    else slots.value=String(slot);
  };
  banks.onchange=()=>showBank(Number(banks.value));
  form.oninput=()=>{
    tag.code=code.value;
    tag.service=service.value;
    tag.colour=colour.value;
    tag.format=format.value;
    tag.fibres[address(number)]=override.value;
    update();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const trayLabels=item.trayLabels?.slice()??Array(item.cassettes.length).fill(null);
    const updated={...tag,code:tag.code.trim(),service:tag.service.trim(),fibres:tag.fibres.map(s=>s.trim())};
    if (!updated.fibres.some(Boolean)) delete updated.fibres;
    if (updated.format==='remote') delete updated.format;
    trayLabels[slot]=updated;
    try {
      save(id,item,{...item,trayLabels});
      message.textContent='Labels saved.';
    } catch(error) {message.textContent=error.message;}
  };
  $('fibre-connect').onclick=()=>{
    const fibre=selected();
    if (fibre.link) edit(fibre.link);
    else connect(id,{...fibre.port,singleFibre:true});
  };
  $('fibre-trace').onclick=()=>{
    if (!canClose()) return;
    dialog.close();
    trace(selected().link);
  };
  $('tray-print').onclick=()=>{
    const card=document.createElement('div');
    card.className='tray-card';
    const title=document.createElement('h2');
    title.textContent=[$('tray-location').textContent,'Cassette '+(slot+1)+rows[bank].suffix,tag.code,tag.service]
      .filter(Boolean).join(' · ');
    card.append(title);
    for (const fibre of rows[bank].fibres) {
      const line=document.createElement('div'),badge=document.createElement('b');
      badge.textContent=fibre.number;
      badge.style.borderLeftColor=fibreColours[(fibre.number-1)%12];
      line.append(badge,legend(fibre));
      card.append(line);
    }
    $('label-pages').replaceChildren(card);
    document.body.classList.add('printing-labels');
    window.print();
  };
  return {
    open(target) {
      id=target.id;
      item=target.item;
      load(target.slot);
      dialog.showModal();
    },
    refresh() {
      if (dialog.open) load(slot,true);
    }
  };
}
