import {connectionPorts,forMode} from '../public/js/core/ports.js';
import {cableHolder,readCables} from '../public/js/core/cables.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {labelLayout,labelRuns,labelParts,labelDefaults,labelSettings,cableLabel,initialise,printedLabel,labelEligible,readPrintLabel,placement,placementFits} from '../public/js/core/label-settings.js';
import {validateWorkspace} from '../public/js/workspace.js';
import {newRack} from '../public/js/core/rack.js';

test('initials preserve the final identifier and numeric segments',()=>{
  assert.equal(initialise('border-X'),'b-X');
  assert.equal(initialise('bng-X2'),'bng-X2');
  assert.equal(initialise('patch-X1'),'patch-X1');
  assert.equal(initialise('patch-Y3 (7–8)'),'patch-Y3 (7–8)');
  assert.equal(initialise('BNG-Y1'),'BNG-Y1');
  assert.equal(initialise('core-switch-02'),'c-s-02');
  assert.equal(initialise('Core-12-edge-A1'),'C-12-e-A1');
  assert.equal(initialise('Router'),'Router');
});

test('the compact port name uses the actual socket even on legacy 100G ends',()=>{
  const link={ports:[
    {deviceName:'border-X',label:'100G 2',end:{port:2}},
    {deviceName:'border-Y',label:'100G 2',end:{bank:'QSFP28',port:2}}
  ]};
  const settings={...labelDefaults,origin:'initials',destination:'initials'};
  const lines=cableLabel(link,settings);
  assert.deepEqual(lines,['A b-X qsfp28-2','B b-Y qsfp28-2']);
  assert.deepEqual(labelRuns(lines[0],0,settings),['A ','b-X ','qsfp28-2']);
  link.ports[1]={deviceName:'bng-X2',label:'SFP28 9–12',end:{bank:'SFP28',port:9}};
  assert.equal(cableLabel(link,settings)[1],'B bng-X2 sfp28-9–12');
});

test('the two ends can use different formats without changing the underlying names',()=>{
  const link={ports:[
    {deviceName:'border-X',rackName:'R01',label:'SFP+ 1'},
    {deviceName:'core-switch-02',rackName:'R03',label:'Bay 1 · 3–4'}
  ]};
  const settings={...labelDefaults,origin:'initials',rack:true};
  assert.deepEqual(cableLabel(link,settings),['A R01 b-X SFP+1','B R03 core-switch-02 B1/3–4']);
  assert.deepEqual(cableLabel(link,{...settings,rack:false,port:'none',destination:'initials'}),
    ['A b-X','B c-s-02']);
  assert.equal(link.ports[0].deviceName,'border-X');
});

test('label settings survive workspace validation and invalid dimensions are bounded',()=>{
  const workspace={racks:[newRack()],rackIds:['a'],rooms:[],labelSettings:{
    ...labelDefaults,origin:'initials',prefixB:'To',width:25.4,printable:12.7,copiesPerEnd:1
  }};
  assert.deepEqual(validateWorkspace(workspace),workspace);
  assert.equal(validateWorkspace(workspace,true).labelSettings,undefined);
  assert.equal(labelSettings({width:'bad',copies:-1}).width,labelDefaults.width);
  assert.equal(labelSettings({height:10,printable:12.7}).printable,10);
});

test('print text stays live per line and legacy copies count both ends',()=>{
  const link={cable:{length:500,printLabel:{lineA:'Custom A'}},ports:[
    {deviceName:'edge',label:'RJ45 11'}, {deviceName:'core',label:'SFP28 10 · RJ45 module'}
  ]};
  assert.deepEqual(printedLabel(link,labelDefaults).lines,['Custom A','B core SFP28/10']);
  link.ports[1].deviceName='switch';
  assert.deepEqual(printedLabel(link,labelDefaults).lines,['Custom A','B switch SFP28/10']);
  delete link.cable.printLabel;
  assert.equal(printedLabel(link,labelDefaults).lines[0],'A edge RJ45/11');
  assert.equal(labelSettings({copies:2}).copiesPerEnd,1);
  assert.equal(labelSettings({copies:4}).copiesPerEnd,2);
});

test('internal ODF patches and missing ports are omitted while rack trunks remain',()=>{
  const bay={frame:{rack:{style:'odf'}}},rack={frame:{rack:{style:'two-post'}}};
  const eligible=(a,b)=>labelEligible({ports:[a,b],cable:{}});
  assert.equal(eligible(bay,bay),false);
  assert.equal(eligible(bay,rack),true);
  assert.equal(eligible(rack,rack),true);
  assert.equal(eligible(null,rack),false);
  assert.equal(labelEligible({ports:[rack,rack]}),false);
});

test('holder designs match the actual jacket count, diameter and length',()=>{
  const fibre={type:'fibre',diameter:2,mode:'simplex'};
  assert.equal(cableHolder(fibre,30).project,'simple-cable-label-genki');
  fibre.mode='duplex';
  assert.equal(cableHolder(fibre,30).project,'lc-duplex-cable-label-2mm');
  assert.equal(cableHolder(fibre,35).project,undefined);
  fibre.diameter=3.2;
  assert.equal(cableHolder(fibre,30).size,'Duplex · 2 × 3.2 mm');
  assert.equal(cableHolder(fibre,30).project,undefined);
  assert.equal(cableHolder({type:'power',diameter:10},30).size,'Round · Ø 10 mm');
});

test('offsets adapt to short leads, validating both holders and explicit distances',()=>{
  assert.deepEqual(placement(250),{holderLength:20,offsetA:100,offsetB:100});
  assert.equal(placement(250,{offsetA:120}).offsetB,90);
  assert.equal(placementFits(139),false);
  assert.equal(placementFits(140),true);
  assert.equal(readPrintLabel({lineA:'  '},1000),undefined);
  for (const value of [{offsetA:49},{offsetB:301},{holderLength:0},{lineA:'A\nB'},{offsetA:120,offsetB:91}])
    assert.throws(()=>readPrintLabel(value,250));
});

test('cable label properties survive rack and inter-rack validation',()=>{
  const printLabel={lineB:'MANAGEMENT',offsetA:125,offsetB:90,holderLength:40};
  const cable={type:'ethernet',diameter:6,length:500,jacket:'#112233',printLabel,
    ends:['a','b'].map(device=>({device,bank:'RJ45',port:1}))};
  assert.deepEqual(readCables([cable])[0].printLabel,printLabel);
  cable.ends.forEach(e=>e.rack=e.device);
  assert.deepEqual(readCables([cable],id=>id)[0].printLabel,printLabel);
  assert.throws(()=>readCables([{...cable,length:200}],id=>id));
});

test('label suppression is stored per cable and leaves generated text and placement intact',()=>{
  const profile={enabled:false,holderLength:21,offsetA:80,lineB:'Manual'};
  for (const [type,item,bank] of [['dac','switch','QSFP+'],['ethernet','router','MGMT'],['fibre','olt4','PON']]) {
    const link={cable:{type,length:250},ports:['left','right'].map(deviceName=>({deviceName,item:{type:item},end:{bank},label:bank}))};
    assert.ok(labelEligible(link));
    assert.ok(printedLabel(link,labelDefaults).enabled);
    const hidden=printedLabel(link,labelDefaults,profile);
    assert.equal(hidden.enabled,false);
    assert.equal(hidden.lines[1],'Manual');
    assert.equal(hidden.offsetA,80);
  }
});

test('only the matching prefix is bold, without changing custom lines',()=>{
  assert.deepEqual(labelParts('A left',0,labelDefaults),['A ','left']);
  assert.deepEqual(labelParts('B right',1,labelDefaults),['B ','right']);
  assert.deepEqual(labelParts('Backbone',1,labelDefaults),['','Backbone']);
  assert.deepEqual(labelParts('From X',0,{prefixA:'From'}),['From ','X']);
  assert.deepEqual(labelParts('X',1,{prefixB:''}),['','X']);
});

test('measured text fits the tape and the clip on both jacket sizes',()=>{
  const ctx={measureText:text=>({width:text.length*55})};
  for (const mode of ['simplex','duplex']) {
    const holder=cableHolder({type:'fibre',diameter:2,mode},21);
    const lines=['A b-X qsfp28-2','B bng-Y2 sfp28-9–12'];
    const {width,height,inset,size,runs}=labelLayout(lines,ctx,labelDefaults,holder);
    assert.ok(height<=holder.width && width<=labelDefaults.width);
    assert.ok(size*2.4<=height-1+1e-8);
    for (const r of runs) assert.ok((r.x+ctx.measureText(r.text).width)*size/100<=width-2*inset+1e-8);
    assert.equal(runs.map(r=>r.text).join(''),lines.join(''));
  }
});

test('compact tags match module markings and keep socket numbers local',()=>{
  const item={type:'ianos',u:27,label:'patch-X2',deviceId:'panel',
    modules:['X2 1 - 24','X2 25 - 48',null,'','Y3 - 7',null]};
  const ports=connectionPorts({...newRack(),items:[item]});
  const get=(n,bank='panel')=>ports.find(p=>p.end.bank===bank && p.end.port===n);
  const settings={...labelDefaults,origin:'initials',destination:'initials'};
  const link={ports:[{deviceName:'switch-X1',label:'SFP+ 2',end:{bank:'SFP+',port:2}},get(2)]};
  assert.deepEqual(cableLabel(link,settings),['A s-X1 sfp+-2','B patch-X2 1–24/F2']);
  assert.equal(cableLabel(link,{...settings,port:'full'})[1],'B patch-X2 Top left · X2 1 - 24 · 2');
  assert.equal(cableLabel(link,{...settings,port:'none'})[1],'B patch-X2');
  assert.deepEqual(cableLabel({ports:[get(26),forMode(get(25),'duplex')]},settings),
    ['A patch-X2 25–48/F2','B patch-X2 25–48/F1–2']);
  assert.deepEqual(cableLabel({ports:[get(73),get(97)]},settings),
    ['A patch-X2 M4/F1','B patch-X2 Y3 - 7/F1']);
  assert.deepEqual(cableLabel({ports:[get(2,'trunk'),get(4,'trunk')]},settings),
    ['A patch-X2 25–48','B patch-X2 M4']);
});

test('automatic clips follow the tape, measured lines and jacket without shrinking the type',()=>{
  const ctx={measureText:text=>({width:text.length*55})};
  const link={cable:{type:'aoc',length:1000},ports:['bng-Y1','b-X'].map(deviceName=>({deviceName,label:'SFP28 3'}))};
  const {holderLength}=printedLabel(link,labelDefaults);
  assert.equal(holderLength,20);
  assert.equal(printedLabel(link,labelDefaults,{holderLength:30}).holderLength,30);
  const holder=cableHolder(link.cable,holderLength);
  const fit=lines=>labelLayout(lines,ctx,labelDefaults,holder);
  const slim=fit(['A bng-Y1 sfp28-3','B b-X sfp28-5']);
  assert.ok(slim.section<holder.width && slim.section>=holder.diameter+2);
  assert.ok(slim.size>=1.8);
  assert.ok(fit(['A bng','B b-X']).section>slim.section);
});
