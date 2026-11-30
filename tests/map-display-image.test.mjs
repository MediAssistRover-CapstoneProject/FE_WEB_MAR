import test from 'node:test';
import assert from 'node:assert/strict';
import { maskExteriorUnknown } from '../src/features/facility/mapDisplayImage.js';

test('exterior unknown padding becomes transparent without altering walls, free cells or enclosed unknown cells', () => {
  const width=12,height=10,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const inside=x>=3&&x<=8&&y>=2&&y<=7;
    const wall=inside&&(x===3||x===8||y===2||y===7);
    const shade=wall?0:inside?254:205,i=(y*width+x)*4;
    data[i]=data[i+1]=data[i+2]=shade;data[i+3]=255;
  }
  const enclosed=(4*width+5)*4;data[enclosed]=data[enclosed+1]=data[enclosed+2]=205;
  const before=data.slice(),result=maskExteriorUnknown({data,width,height});
  assert.equal(result.width,width);assert.equal(result.height,height);
  assert.equal(result.removed,84);
  assert.equal(result.data[3],0);
  assert.equal(result.data[enclosed+3],255,'Unexplored cells inside closed walls remain visible');
  for(let i=0;i<data.length;i+=4){
    assert.deepEqual(result.data.slice(i,i+3),data.slice(i,i+3),'RGB values are never repainted');
    if(data[i]===0||data[i]===254)assert.equal(result.data[i+3],255);
  }
  assert.deepEqual(data,before,'The navigation image remains untouched');
});

test('maps without standard exterior unknown padding keep their original pixels', () => {
  for(const shade of [0,127,254,255]){
    const data=new Uint8ClampedArray([shade,shade,shade,255]);
    const result=maskExteriorUnknown({data,width:1,height:1});
    assert.equal(result.removed,0);assert.deepEqual(result.data,data);
  }
});
