import test from 'node:test';
import assert from 'node:assert/strict';
import {checkDemo,duration,sample,shot} from '../public/js/core/demo.js';

function tour() {
  const a=shot({position:[1,0,-10],target:[0,0,0]},0);
  const b=shot({position:[3,2,-10],target:[4,2,0]},4);
  b.pan=2;
  return {title:'Tour',shots:[a,b],hold:1};
}

test('Hold until the pan starts, follow the short arc across north and land exactly',()=>{
  const {shots}=checkDemo(tour());
  assert.equal(sample(shots,2),shots[0]);
  const middle=sample(shots,3);
  assert.deepEqual(middle.target,[2,1,0]);
  assert.ok(Math.abs(middle.position[0]-2)<1e-8);
  assert.ok(middle.position[2]<-10);
  assert.equal(sample(shots,4),shots[1]);
  assert.equal(sample(shots,5),shots[1]);
});

test('A zero-second pan cuts on arrival and narration can extend the final hold',()=>{
  const demo=tour();
  demo.shots[1].pan=0;
  assert.equal(sample(demo.shots,3.99),demo.shots[0]);
  assert.equal(sample(demo.shots,4),demo.shots[1]);
  assert.equal(duration(demo),5);
  assert.equal(duration({...demo,voice:'YQ==',seconds:7}),7);
  assert.equal(duration({...demo,voice:'YQ==',seconds:2}),5);
});

test('Reject overlapping or unordered pans, invalid coordinates and excessive duration',()=>{
  for (const change of [{at:0},{pan:5},{pan:-1},{position:[4,2,0]},{target:[NaN,2,3]},{at:600}]) {
    const demo=tour();
    Object.assign(demo.shots[1],change);
    assert.throws(()=>checkDemo(demo));
  }
});

test('Only shared traces persist during a pan, with endpoint text on arrival',()=>{
  const demo=tour();
  const a={id:'a',label:'First',end:0};
  demo.shots[0].highlights=[a,{...a,id:'b'}];
  demo.shots[1].highlights=[{...a,label:'Last',end:1}];
  checkDemo(demo);
  assert.deepEqual(sample(demo.shots,3).highlights,[{...a,label:''}]);
  assert.equal(sample(demo.shots,4).highlights[0].label,'Last');
  demo.shots[0].highlights[0].end=2;
  assert.throws(()=>checkDemo(demo));
});
