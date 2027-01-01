import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionPorts} from '../public/js/core/ports.js';
import {newRack} from '../public/js/core/rack.js';
import {devices} from '../public/js/core/catalog.js';
import {indicatorLayout} from '../public/js/render/indicators.js';

const ports=type=>connectionPorts({...newRack(),items:[{type,u:1}]});

test('mixed optical and copper banks keep their printed numbers and top-first rows',()=>{
  for (const [type,count,bank,first] of [
    ['uswProAggregation',32,'SFP28',29],['usw48Poe',52,'SFP',49],
    ['uswPro24Poe',26,'SFP+',25],['udmPro',11,'SFP+',10]
  ]) {
    const data=ports(type).filter(p=>p.type!=='power');
    assert.deepEqual(data.map(p=>p.end.port),Array.from({length:count},(_,i)=>i+1));
    const [top,bottom]=data.slice(first-1);
    assert.equal(top.end.bank,bank);
    assert.ok(top.point[1]>bottom.point[1]);
    const lights=indicatorLayout(devices[type].geometry);
    assert.ok(lights.some(l=>l.bank===bank && l.port===first && l.kind==='link'));
  }
});
test('the recorder exposes both data ports and IEC input on the rear',()=>{
  const rear=ports('unvr');
  assert.deepEqual(rear.map(p=>p.end.bank),['SFP+','RJ45','C14']);
  assert.ok(rear.every(p=>p.rear && p.sign===-1));
});
