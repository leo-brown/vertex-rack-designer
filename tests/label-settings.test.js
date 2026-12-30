import test from 'node:test';
import assert from 'node:assert/strict';
import {labelDefaults,labelSettings,cableLabel,initialise} from '../public/js/core/label-settings.js';
import {validateWorkspace} from '../public/js/workspace.js';
import {newRack} from '../public/js/core/rack.js';

test('initials preserve the final identifier and numeric segments',()=>{
  assert.equal(initialise('border-X'),'b-X');
  assert.equal(initialise('core-switch-02'),'c-s-02');
  assert.equal(initialise('Core-12-edge-A1'),'C-12-e-A1');
  assert.equal(initialise('Router'),'Router');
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
    ...labelDefaults,origin:'initials',prefixB:'To',width:25.4,printable:12.7,copies:1
  }};
  assert.deepEqual(validateWorkspace(workspace),workspace);
  assert.equal(validateWorkspace(workspace,true).labelSettings,undefined);
  assert.equal(labelSettings({width:'bad',copies:-1}).width,labelDefaults.width);
  assert.equal(labelSettings({height:10,printable:12.7}).printable,10);
});
