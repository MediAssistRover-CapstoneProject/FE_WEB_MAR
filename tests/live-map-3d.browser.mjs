import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { localToWorld } from '../src/features/facility/mapPresentation.js';

const base=process.env.TEST_BASE_URL||'http://localhost:5173';
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const source={mapId:id(1),assetHash:'a'.repeat(64),widthM:10,heightM:6,widthPx:200,heightPx:120,resolutionMPerPixel:.05,originXM:-2,originYM:3,originYawRad:.4,frameId:'map'};
const r=.05,c=Math.cos(.4),s=Math.sin(.4),h=120;
const metadata={map_id:id(1),asset_hash:source.assetHash,width_m:10,height_m:6,width_px:200,height_px:120,resolution_m_per_pixel:r,origin_x_m:-2,origin_y_m:3,origin_yaw_rad:.4,frame_id:'map',pixel_center_to_map:[[r*c,r*s,-2+r*c*.5-r*s*(h-.5)],[r*s,-r*c,3+r*s*.5+r*c*(h-.5)],[0,0,1]]};
let published={source:structuredClone(source),revision:3,document:{schemaVersion:1,backgroundColor:'#fff',rotationDegrees:-37.6,features:[]}},presentationStatus=200;
const robot={robotId:id(2),currentMapId:id(1),mapAssetHash:source.assetHash,robotName:'MAR-01',status:'BUSY'};
const job={jobId:id(3),robotId:id(2),status:'RUNNING',jobCode:'3D-TEST',schemaVersion:3,beOrchestrated:true,inputJson:{endpointId:id(5)}};
const endpoint={endpointId:id(5),mapId:id(1),endpointName:'Phòng khám',active:true,...localToWorld({x:6,y:2},source)};
const charger={...endpoint,endpointId:id(10),endpointName:'Trạm sạc',endpointType:'CHARGER',...localToWorld({x:5,y:3},source)};
const writes=[],errors=[];
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],executablePath:process.env.CHROME_EXECUTABLE||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1500,height:1050}});
page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>localStorage.setItem('mediassist-rover.session',JSON.stringify({account:{username:'admin',role:'ADMIN'},tokens:{accessToken:'test-only'}})));
const png=Buffer.from(await page.evaluate(()=>{
  const c=document.createElement('canvas');c.width=200;c.height=120;const x=c.getContext('2d');
  x.fillStyle='#cdcdcd';x.fillRect(0,0,200,120);x.translate(100,60);x.rotate(37.6*Math.PI/180);
  x.fillStyle='#fefefe';x.fillRect(-48,-30,96,60);x.strokeStyle='#000';x.lineWidth=2;x.strokeRect(-48,-30,96,60);
  x.beginPath();x.moveTo(-10,-30);x.lineTo(-10,5);x.moveTo(20,30);x.lineTo(20,-5);x.stroke();
  return c.toDataURL().split(',')[1];
}),'base64');
await page.route('**/api/v1/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  const reply=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
  const list=rows=>reply({content:rows,last:true,totalPages:1,totalElements:rows.length});
  if(request.method()!=='GET'){writes.push(path);return reply({});}
  if(path.endsWith('/stream'))return route.fulfill({contentType:'text/event-stream',body:': fixture\n\n'});
  if(path.endsWith('/image-metadata'))return reply(metadata);
  if(path.endsWith('/image.png'))return route.fulfill({contentType:'image/png',body:png});
  if(path.endsWith('/presentation/published'))return reply(presentationStatus===200?published:{message:'No published presentation'},presentationStatus);
  if(path==='/api/v1/maps')return list([{mapId:id(1),assetHash:metadata.asset_hash,mapName:'Map quét nghiêng',versionNo:metadata.asset_hash[0]==='a'?1:2,status:'ACTIVE'}]);
  if(path==='/api/v1/robots')return list([robot]);
  if(path.endsWith('/battery-policy'))return reply({robotId:robot.robotId,state:'RETURNING',chargerEndpointId:charger.endpointId,eligibleChargers:[charger]});
  if(path.endsWith('/snapshot'))return reply({observedAt:new Date().toISOString(),robot,mqttConnected:true,heartbeatFresh:true,activeJobId:job.jobId,selectedJobStepId:id(4),navigationSession:{sessionId:id(6)},latestPose:{...localToWorld({x:4,y:2},source),mapId:id(1),jobId:job.jobId,yawRad:.4,frameId:'map',fresh:true,capturedAt:new Date().toISOString(),locationId:id(7)},navigationPlan:{mapId:id(1),mapAssetHash:metadata.asset_hash,frameId:'map',jobId:job.jobId,jobStepId:id(4),sessionId:id(6),endpointId:id(5),points:[localToWorld({x:4,y:2},source),endpoint]}});
  if(path==='/api/v1/jobs')return list([job]);
  if(path===`/api/v1/jobs/${job.jobId}`)return reply({job,steps:[]});
  if(path==='/api/v1/endpoints')return list([endpoint,charger]);
  if(path==='/api/v1/zones')return list([{mapId:id(1),zoneType:'KEEP_OUT',active:true,polygonJson:{points:[[4,2],[5,2],[5,3],[4,3]].map(([x,y])=>{const p=localToWorld({x,y},source);return[p.xM,p.yM];})}}]);
  if(path==='/api/v1/workflows/published')return reply([]);
  return list([]);
});
await mkdir('.workstation-build/live-map-3d',{recursive:true});
try{
  await page.goto(base+'/admin/live-operations');
  const map=page.locator('.rm-map-canvas'),view=map.locator('.rm-map-3d'),canvas=map.locator('canvas');
  await expect(map).toHaveAttribute('data-map-view','published');
  await page.getByRole('button',{name:'3D',exact:true}).click();
  await expect(canvas).toBeVisible({timeout:20000});await expect(map.getByRole('status')).toHaveCount(0);
  await expect(view).toHaveAttribute('data-map-rotation','-37.6');await expect(view).toHaveAttribute('data-map-projection','orthographic');
  const screenshot=await canvas.screenshot({path:'.workstation-build/live-map-3d/aligned-desktop.png'});
  const grayPixels=await page.evaluate(async encoded=>{
    const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
    const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const d=ctx.getImageData(0,0,c.width,c.height).data;let count=0,chargerPixels=0;
    for(let i=0;i<d.length;i+=4){
      if(Math.abs(d[i]-205)<2&&Math.abs(d[i+1]-205)<2&&Math.abs(d[i+2]-205)<2)count++;
      if(Math.abs(d[i]-109)<8&&Math.abs(d[i+1]-40)<8&&Math.abs(d[i+2]-217)<8)chargerPixels++;
    }
    return {count,total:c.width*c.height,chargerPixels};
  },screenshot.toString('base64'));
  // Lit wall edges can contain isolated grey pixels; a padding plane covers a
  // substantial connected area rather than this small antialiasing allowance.
  assert.ok(grayPixels.count<grayPixels.total*.01,`Exterior grey sheet remains: ${grayPixels.count}/${grayPixels.total} pixels`);
  assert.ok(grayPixels.chargerPixels>0,'The target charger is highlighted inside the rendered 3D scene');
  await expect(page.locator('.rm-legend')).toContainText('Điểm sạc · Trạm sạc');
  for(const name of ['Điểm đích','Vùng']){const button=page.getByRole('button',{name,exact:true});await button.click();await expect(button).toHaveAttribute('aria-pressed','false');await button.click();}
  const original=await canvas.elementHandle();
  published.document.rotationDegrees=52.4;await page.getByRole('button',{name:'Làm mới',exact:true}).click();
  await expect(view).toHaveAttribute('data-map-rotation','52.4');
  assert.ok(await original.evaluate(el=>el.isConnected),'Published rotation must update the same scene');
  await page.getByRole('button',{name:'Căn thẳng',exact:true}).click();await expect(view).toHaveAttribute('data-map-rotation','52.4');
  metadata.asset_hash='b'.repeat(64);published.source.assetHash=metadata.asset_hash;robot.mapAssetHash=metadata.asset_hash;
  await page.getByRole('button',{name:'Làm mới',exact:true}).click();
  await expect.poll(()=>original.evaluate(el=>el.isConnected)).toBe(false);
  await expect(canvas).toBeVisible();await expect(map.getByRole('status')).toHaveCount(0);
  presentationStatus=404;await page.getByRole('button',{name:'Làm mới',exact:true}).click();
  await expect.poll(async()=>Math.abs(Number(await view.getAttribute('data-map-rotation'))+37.6)).toBeLessThan(1);
  await page.setViewportSize({width:390,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await canvas.screenshot({path:'.workstation-build/live-map-3d/aligned-mobile.png'});
  await page.getByRole('button',{name:'2D',exact:true}).click();await expect(map.locator('svg image')).toBeVisible();
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS: WebGL 3D has no exterior grey plane, published/fallback orientation, orthographic view, reset, point/zone toggles, asset replacement, mobile and 2D return. No server writes.');
}finally{await browser.close();}
