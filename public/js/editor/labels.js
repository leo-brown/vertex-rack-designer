import {cableHolder,holderSection} from '../core/cables.js';
import {$,button,quantity} from '../ui.js';
import {labelRuns,labelArea,labelFontSize,labelDefaults,labelSettings,labelEligible,printedLabel,readPrintLabel} from '../core/label-settings.js';

const example={cable:{length:1000},ports:[
  {deviceName:'border-X',rackName:'R01',label:'SFP+ 1'},
  {deviceName:'core-switch-02',rackName:'R03',label:'SFP+ 4'}
]};
const fields=['lineA','lineB','offsetA','offsetB','holderLength'];
const field=key=>$('label-'+key);
const scale=key=>key.startsWith('offset')?10:1;

export function setupLabels(initial,store,currentLinks) {
  const dialog=$('label-settings'),form=$('label-form');
  const preview=$('label-preview'),status=$('label-status'),list=$('label-list');
  const print=$('label-print'),save=$('label-save'),all=$('label-all');
  const enabled=$('label-enabled'),search=$('label-search'),format=$('label-format');
  let saved=labelSettings(initial),rows,active,batch,settings,visible;
  const changes=new Map(),holder=$('label-holder');
  const measure=document.createElement('canvas').getContext('2d');

  function fill(profile) {
    for (const [key,value] of Object.entries(profile)) {
      const input=form.elements.namedItem(key);
      if (input.type==='checkbox') input.checked=value;
      else input.value=value;
    }
  }

  function read() {
    const profile={};
    for (const key of Object.keys(labelDefaults)) {
      const input=form.elements.namedItem(key);
      profile[key]=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
    }
    form.elements.printable.setCustomValidity(profile.printable>profile.height
      ?'Print height must fit within the total height.':'');
    return labelSettings(profile);
  }

  // Keep the two lines at the same point size. Only build DOM for the
  // current preview and the final print job, even in a large room.
  function lineText(line,i) {
    const span=document.createElement('span');
    const [prefix,value,port]=labelRuns(line,i,settings);
    if (prefix) {
      const bold=document.createElement('b');
      bold.textContent=prefix;
      span.append(bold);
    }
    span.append(value);
    if (port) {
      const code=document.createElement('code');
      code.textContent=port;
      span.append(code);
    }
    return span;
  }
  function sizeFor(label,design) {
    const area=labelArea(settings,label.holderLength,holderSection(design).width);
    return labelFontSize(label.lines,measure,{...settings,...area});
  }
  function face(lines,fontSize) {
    const el=document.createElement('div');
    el.className='label-face';
    el.style.width=settings.width+'mm';
    el.style.height=settings.printable+'mm';
    el.style.fontSize=fontSize+'mm';
    el.append(...lines.map(lineText));
    return el;
  }

  function select(row) {
    active?.show.setAttribute('aria-pressed','false');
    active=row;
    row?.show.setAttribute('aria-pressed','true');
    $('label-editor').hidden=$('label-auto').hidden=!row;
    if (row) $('label-connection').textContent=row.title;
    enabled.checked=row?.profile.enabled!==false;
    for (const key of fields) {
      const value=row?.profile[key];
      field(key).value=value==null?'':key.startsWith('line')?value:value/scale(key);
    }
  }

  function edit() {
    const value={};
    if (!enabled.checked) value.enabled=false;
    for (const key of fields) {
      const input=field(key);
      if (input.value!=='') value[key]=input.type==='number'?Math.round(input.valueAsNumber*scale(key)):input.value;
    }
    const {cable}=active.link;
    const profile=readPrintLabel(value,cable.length)??{};
    if (JSON.stringify(active.profile)===JSON.stringify(profile)) return;
    active.profile=profile;
    if (JSON.stringify(active.profile)===JSON.stringify(cable.printLabel??{})) changes.delete(cable);
    else changes.set(cable,active.profile);
    refreshRow(active);
  }

  function refreshRow(row) {
    const {link,profile,checks,show}=row;
    const label=printedLabel(link,settings,profile);
    row.label=label;
    row.design=cableHolder(link.cable,label.holderLength);
    for (const check of checks) check.disabled=!label.enabled;
    row.text=[row.title,...label.lines].join(' ').toLowerCase();
    show.replaceChildren(lineText(label.lines[0],0),'\n',lineText(label.lines[1],1));
    const note=document.createElement('span');
    note.textContent=!label.enabled?(profile.enabled===false?'No labels':'Too short for both holders'):
      [row.design.size,
        profile.lineA||profile.lineB?'Custom':'Auto',label.offsetA/10+' / '+label.offsetB/10+' cm',label.holderLength+' mm'].join(' · ');
    show.append(note);
    row.fontSize=sizeFor(label,row.design);
  }

  function update(event) {
    const before=settings;
    settings=read();
    const reformat=JSON.stringify(before)!==JSON.stringify(settings);
    let error='';
    try {
      if (active) edit();
    } catch (err) { error=err.message; }
    const invalid=$('label-editor').querySelector('input:invalid');
    if (invalid) error=invalid.validationMessage;

    $('label-error').textContent=error;
    const valid=!error && form.checkValidity();
    const words=search.value.trim().toLowerCase().split(/\s+/);
    visible=[];
    batch=[];
    for (const row of rows) {
      if (reformat) refreshRow(row);
      if (row.show.disabled!==!!error) row.show.disabled=!!error;
      const hidden=!!(holder.value && holder.value!==row.design.size) || !words.every(word=>row.text.includes(word));
      if (row.el.hidden!==hidden) row.el.hidden=hidden;
      if (row.el.hidden || !row.label.enabled) continue;
      visible.push(...row.checks);
      const ends=row.checks.filter(input=>input.checked).length;
      if (ends) batch.push({row,copies:ends*settings.copiesPerEnd});
    }
    if (!error && active?.el.hidden && (event?.target===search || event?.target===holder)) {
      const first=rows.find(row=>!row.el.hidden);
      if (first) select(first);
    }
    all.disabled=!visible.length;
    all.textContent=visible.every(input=>input.checked)?'Clear all':'Select all';
    const count=batch.reduce((n,b)=>n+b.copies,0);
    $('label-count').textContent=quantity(visible.length/2,'cable')+' available · '+quantity(count,'label')+' to print';
    save.disabled=!valid || (!changes.size && JSON.stringify(settings)===JSON.stringify(saved));
    print.disabled=!valid || !count;
    print.textContent=count?'Print '+quantity(count,'label'):'Print labels';
    previewLabel();
  }

  function previewLabel() {
    const label=active?.label??printedLabel(example,settings);
    if (active) {
      const design=$('label-design'),{size,project}=active.design;
      design.textContent=size+' · ';
      if (project) {
        const a=document.createElement('a');
        a.href='https://build.leobrown.co.uk/?project='+project;
        a.target='_blank';
        a.rel='noopener noreferrer';
        a.textContent='View '+label.holderLength+' mm holder';
        design.append(a);
      } else design.append('Matching holder design needed');
      field('lineA').placeholder=label.generated[0];
      field('lineB').placeholder=label.generated[1];
      for (const key of fields.slice(2)) field(key).placeholder=label[key]/scale(key);
    }
    const fontSize=active?.fontSize??sizeFor(label,cableHolder(example.cable,label.holderLength)),el=face(label.lines,fontSize);
    preview.replaceChildren(el);
    const zoom=Math.min(4,(preview.clientWidth-24)/el.offsetWidth,106/el.offsetHeight);
    el.style.transform='scale('+zoom+')';
    preview.style.height=el.offsetHeight*zoom+24+'px';
    const warnings=[];
    if (!active) warnings.push('Example connection. No eligible cables in this view.');
    else if (enabled.checked && !label.enabled) warnings.push('Too short for two holders. Excluded from printing.');
    if (format.querySelector('input:invalid')) warnings.push('Check label stock dimensions and copies.');
    if (fontSize<1.6 || batch.some(b=>b.row.fontSize<1.6)) warnings.push('Small text. Try initials or wider stock.');
    if (settings.width>label.holderLength || batch.some(b=>settings.width>b.row.label.holderLength))
      warnings.push('Label width exceeds the holder length.');
    if (new Set(batch.map(b=>b.row.label.lines.join('\n'))).size<batch.length)
      warnings.push('Different cables have identical labels. Include rack or port details.');
    status.textContent=warnings.join(' ');
  }

  function openLabels(links,selectAll=true) {
    settings=saved;
    fill(saved);
    changes.clear();
    search.value='';
    list.replaceChildren();
    rows=links.filter(labelEligible).map(link=>{
      const el=document.createElement('div');
      const title=(link.localName?link.localName+' · ':'')+link.ports.map(port=>port.title).join(' ↔ ');
      const show=button('',()=>{select(row);update();});
      show.title='Preview '+title;
      const checks=['A','B'].map(end=>{
        const label=document.createElement('label'),check=document.createElement('input');
        check.type='checkbox';
        check.checked=selectAll;
        check.setAttribute('aria-label','Print end '+end+' · '+title);
        label.append(end,check);
        el.append(label);
        return check;
      });
      el.append(show);
      list.append(el);
      const row={link,el,checks,show,title,profile:link.cable.printLabel??{}};
      refreshRow(row);
      return row;
    });
    holder.replaceChildren(new Option('All holder sizes',''));
    const sizes=new Map();
    for (const {design} of rows) sizes.set(design.size,(sizes.get(design.size)??0)+1);
    for (const [name,n] of sizes) holder.add(new Option(name+' · '+quantity(n,'cable'),name));
    select(rows[0]);
    format.open=!rows.length;
    $('label-selection').hidden=print.hidden=!rows.length;
    list.scrollTop=0;
    $('label-heading').textContent=selectAll?'Cable labels':'Settings';
    dialog.showModal();
    dialog.scrollTop=0;
    update();
  }

  $('workspace-settings').onclick=()=>openLabels(currentLinks(),false);
  const canClose=()=>!changes.size && JSON.stringify(settings)===JSON.stringify(saved) || confirm('Discard unsaved label changes?');
  $('label-close').onclick=()=>{if (canClose()) dialog.close();};
  dialog.oncancel=e=>{if (!canClose()) e.preventDefault();};
  $('label-reset').onclick=()=>{fill(labelDefaults);format.open=true;update();};
  $('label-auto').onclick=()=>{
    for (const key of fields) field(key).value='';
    enabled.checked=true;
    update();
  };
  form.oninput=update;
  all.onclick=()=>{
    const select=visible.some(input=>!input.checked);
    for (const input of visible) input.checked=select;
    update();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if (save.disabled) return;
    store(settings,changes);
    saved=settings;
    changes.clear();
    save.disabled=true;
    status.textContent='Saved. '+status.textContent;
  };
  print.onclick=()=>{
    const pages=$('label-pages');
    $('label-page').textContent='@page { size: '+settings.width+'mm '+settings.height+'mm; margin: 0 }';
    pages.replaceChildren();
    for (const {row,copies} of batch) {
      for (let i=0;i<copies;i++) {
        const page=document.createElement('div');
        page.style.height=settings.height+'mm';
        page.append(face(row.label.lines,row.fontSize));
        pages.append(page);
      }
    }
    document.body.classList.add('printing-labels');
    window.print();
  };
  window.addEventListener('resize',()=>{if (dialog.open) update();});
  window.addEventListener('afterprint',()=>{
    document.body.classList.remove('printing-labels');
    $('label-pages').replaceChildren();
    $('label-page').textContent='';
  });
  return openLabels;
}
