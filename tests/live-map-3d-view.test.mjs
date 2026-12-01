import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { localPoint3D, mapRotation3D, mapPoint3D, visibleFloorBounds } from '../src/features/operations/liveMap3dView.js';
import { maskExteriorUnknown } from '../src/features/facility/mapDisplayImage.js';
import { localToWorld } from '../src/features/facility/mapPresentation.js';
import { imagePoint } from '../src/features/operations/monitorGeometry.js';

const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
test('valid published orientation including zero wins; missing orientation falls back to scanned walls',()=>{
  assert.equal(mapRotation3D(0,-37.6),0);assert.equal(mapRotation3D(-127.6,12),-127.6);
  assert.equal(mapRotation3D(null,-37.6),-37.6);assert.equal(mapRotation3D(NaN,null),0);
  assert.equal(mapRotation3D(270,0),-90);
});
test('one Three.js rotation keeps robot, destination, route, zone and wall in the same coordinate frame',()=>{
  const yaw=.4,r=.05,c=Math.cos(yaw),s=Math.sin(yaw),h=120;
  const meta={width_px:200,height_px:h,resolution_m_per_pixel:r,pixel_center_to_map:[[r*c,r*s,-2+r*c*.5-r*s*(h-.5)],[r*s,-r*c,3+r*s*.5+r*c*(h-.5)],[0,0,1]]};
  const positions=[{xM:1,yM:5},{xM:2,yM:6},{xM:3,yM:7}].map(p=>imagePoint(p,meta));
  const original=structuredClone(positions);
  for(const angle of [-127.6,-37.6,0,90]){
    const group=new Group();group.rotation.y=-angle*Math.PI/180;group.updateMatrixWorld(true);
    const transformed=positions.map(p=>new Vector3((p.x-100)*r,0,(p.y-60)*r).applyMatrix4(group.matrixWorld));
    transformed.forEach((p,i)=>{const expected=mapPoint3D(positions[i],meta,angle);near(p.x,expected.x);near(p.z,expected.z);});
    const a=positions[0],b=positions[1];near(transformed[0].distanceTo(transformed[1]),Math.hypot(a.x-b.x,a.y-b.y)*r);
    const robot=transformed[0],zoneVertex=mapPoint3D(positions[0],meta,angle);near(robot.x,zoneVertex.x);near(robot.z,zoneVertex.z);
  }
  assert.deepEqual(positions,original);
});
test('an edited corner and a robot pose at that location share the same 3D coordinates', () => {
  const source = { widthM: 10, heightM: 6, originXM: -2, originYM: 3, originYawRad: .4 };
  const r = .05, c = Math.cos(source.originYawRad), s = Math.sin(source.originYawRad), height = 120;
  const meta = { width_px: 200, height_px: height, resolution_m_per_pixel: r,
    pixel_center_to_map: [[r * c, r * s, -2 + r * c * .5 - r * s * (height - .5)],
      [r * s, -r * c, 3 + r * s * .5 + r * c * (height - .5)], [0, 0, 1]] };
  const corner = { x: 3.3, y: 4.1 };
  const edited = localPoint3D(corner, source);
  const pose = mapPoint3D(imagePoint(localToWorld(corner, source), meta), meta);
  near(edited.x, pose.x);
  near(edited.z, pose.z);
});
test('3D camera fitting ignores exterior padding but retains the full visible floor and wall cells',()=>{
  const width=10,height=10,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const shade=x>=3&&x<7&&y>=2&&y<8?254:205,i=(y*width+x)*4;data[i]=data[i+1]=data[i+2]=shade;data[i+3]=255;
  }
  const before=data.slice(),cleaned=maskExteriorUnknown({data,width,height});
  assert.deepEqual(visibleFloorBounds(cleaned,1,0),{minX:-2,maxX:2,minZ:-3,maxZ:3});
  const turned=visibleFloorBounds(cleaned,1,90);near(turned.minX,-3);near(turned.maxX,3);near(turned.minZ,-2);near(turned.maxZ,2);
  assert.deepEqual(data,before);
});
