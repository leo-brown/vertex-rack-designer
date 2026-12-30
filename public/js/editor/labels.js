import {$,button,quantity} from '../ui.js';
import {labelDefaults,labelSettings,cableLabel} from '../core/label-settings.js';

const example={ports:[
  {deviceName:'border-X',rackName:'R01',label:'SFP+ 1'},
  {deviceName:'core-switch-02',rackName:'R03',label:'SFP+ 4'}
]};
export function setupLabels(initial,store,currentLinks) {
  const dialog=$('label-settings'),form=$('label-form');
  const preview=$('label-preview'),status=$('label-status'),list=$('label-list');
  const print=$('label-print'),save=$('label-save'),all=$('label-all');
  let saved,rows,active;
  const measure=document.createElement('canvas').getContext('2d');
  measure.font='bold 100px Arial';

  function fill(settings) {
    for (const [name,value] of Object.entries(settings)) {
      const input=form.elements.namedItem(name);
      if (input.type==='checkbox') input.checked=value;
      else input.value=value;
    }
  }

  function read() {
    const settings={};
    for (const key of Object.keys(labelDefaults)) {
      const input=form.elements.namedItem(key);
      settings[key]=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
    }
    form.elements.printable.setCustomValidity(settings.printable>settings.height
      ?'Print height must fit within the total height.':'');
    return form.checkValidity()?labelSettings(settings):null;
  }

  // Measure both lines together so the two ends always have the same type size.
  function layout(link,settings) {
    const lines=cableLabel(link,settings);
    const width=Math.max(...lines.map(line=>measure.measureText(line).width));
    const size=Math.min(2.8,(settings.printable-1)/2.4,(settings.width-1.6)*100/width);
    const face=document.createElement('div');
    face.className='label-face';
    face.style.width=settings.width+'mm';
    face.style.height=settings.printable+'mm';
    face.style.fontSize=size+'mm';
    for (const line of lines) {
      const text=document.createElement('span');
      text.textContent=line;
      face.append(text);
    }
    return {face,size,lines};
  }

  function update() {
    const settings=read();
    const selected=rows.filter(row=>row.check.checked);
    all.textContent=selected.length===rows.length?'Clear all':'Select all';
    save.disabled=!settings || JSON.stringify(settings)===JSON.stringify(saved);
    print.disabled=!settings || !selected.length;
    preview.replaceChildren();
    print.textContent='Print labels';
    if (!settings) {
      status.textContent='Check the label dimensions and copies.';
      return;
    }
    const {face,size}=layout(active,settings);
    preview.append(face);
    const scale=Math.min(4,(preview.clientWidth-24)/face.offsetWidth,180/face.offsetHeight);
    face.style.transform='scale('+scale+')';
    preview.style.height=(face.offsetHeight*scale+32)+'px';
    for (const row of rows) row.show.setAttribute('aria-pressed',String(row.link===active));
    const batch=selected.map(row=>layout(row.link,settings));
    const count=batch.length*settings.copies;
    const warnings=[];
    if (size<1.6 || batch.some(label=>label.size<1.6)) warnings.push('Small text. Try initials or wider stock.');
    if (new Set(batch.map(label=>label.lines.join('\n'))).size<batch.length)
      warnings.push('Some labels are identical. Include rack or port details.');
    status.textContent=[rows.length?quantity(count,'label')+' selected':'Example connection',...warnings].join(' · ');
    print.textContent=count?'Print '+quantity(count,'label'):'Print labels';
    print.onclick=()=>{
      const pages=$('label-pages');
      $('label-page').textContent='@page { size: '+settings.width+'mm '+settings.height+'mm; margin: 0 }';
      pages.replaceChildren();
      for (const {face} of batch) {
        for (let i=0;i<settings.copies;i++) {
          const page=document.createElement('div');
          page.style.height=settings.height+'mm';
          page.append(face.cloneNode(true));
          pages.append(page);
        }
      }
      document.body.classList.add('printing-labels');
      window.print();
    };
  }

  function openLabels(links,selectAll=true) {
    fill(saved);
    list.replaceChildren();
    rows=links.filter(link=>link.ports.every(Boolean)).map(link=>{
      const row=document.createElement('div'),check=document.createElement('input');
      check.type='checkbox';
      check.checked=selectAll;
      const title=link.ports.map(port=>port.title).join(' ↔ ');
      check.setAttribute('aria-label','Print '+title);
      const show=button(title,()=>{
        active=link;
        update();
      });
      show.title='Preview '+title;
      row.append(check,show);
      list.append(row);
      return {link,check,show};
    });
    active=rows[0]?.link??example;
    $('label-selection').hidden=!rows.length;
    list.scrollTop=0;
    print.hidden=!rows.length;
    dialog.showModal();
    update();
  }

  saved=labelSettings(initial);
  $('workspace-settings').onclick=()=>openLabels(currentLinks(),false);
  $('label-close').onclick=()=>dialog.close();
  $('label-reset').onclick=()=>{fill(labelDefaults); update();};
  form.oninput=update;
  all.onclick=()=>{
    const select=rows.some(row=>!row.check.checked);
    for (const row of rows) row.check.checked=select;
    update();
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const settings=read();
    if (!settings) return;
    saved=settings;
    store(saved);
    save.disabled=true;
    status.textContent='Settings saved. '+status.textContent;
  };
  window.addEventListener('resize',()=>{if (dialog.open) update();});
  window.addEventListener('afterprint',()=>{
    document.body.classList.remove('printing-labels');
    $('label-pages').replaceChildren();
    $('label-page').textContent='';
  });
  return openLabels;
}
