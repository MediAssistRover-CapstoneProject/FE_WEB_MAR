import { openMapPanel } from './fixtures/map-presentation-controls.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { chromium, expect } from '@playwright/test';
import { localToWorld } from '../src/features/facility/mapPresentation.js';
import { snapMapPoint } from '../src/features/facility/mapCoordinates.js';
import { endpointRadius } from '../src/features/facility/mapMarkerSize.js';

const base = process.env.MAP_TEST_URL || 'http://127.0.0.1:5181';
const mapId = '11111111-1111-4111-8111-111111111111';
const source = { mapId, assetHash: 'a'.repeat(64), widthPx:400, heightPx:300, widthM:8, heightM:6, resolutionMPerPixel:.02, originXM:-2, originYM:3, originYawRad:.4, frameId:'map' };
const map = { ...source, floorId:'floor', mapName:'Map quét nghiêng', versionNo:1, status:'ACTIVE' };
const metadata = { map_id:mapId, asset_hash:source.assetHash, width_px:400, height_px:300, width_m:8, height_m:6, resolution_m_per_pixel:.02, origin_x_m:-2, origin_y_m:3, origin_yaw_rad:.4, frame_id:'map', navigation_reload_safe:true };
const world = (x,y) => localToWorld({x,y}, source);
const endpoints = Array.from({length:8}, (_,i) => ({endpointId:`point-${i}`,mapId,endpointName:`Phòng khám ${i+1}`,endpointCode:`POINT_${i+1}`,endpointType:'WAYPOINT',...world(4+(i%3)*.3,3+Math.floor(i/3)*.3),yawRad:.2,active:true,accessible:true}));
Object.assign(endpoints[7], world(5.65, 1.73), { endpointName: 'Điểm sát mép phòng khám' });
const wall = {id:'wall',type:'WALL',label:'',color:'#334155',lineWidthM:.03,fontSizeM:.15,points:[{x:3,y:3},{x:5,y:3-2*Math.tan(37.6*Math.PI/180)}]};
let entry = {source,revision:1,draft:{schemaVersion:1,rotationDegrees:-37.6,backgroundColor:'#fff',features:[wall]},published:null,sourceChanged:false};
const writes=[],errors=[];

// Portable PNG fixture: a tilted scanned room with occupied walls/free floor.
function chunk(name, bytes) {
  const type=Buffer.from(name), body=Buffer.concat([type,bytes]); let crc=0xffffffff;
  for(const value of body){crc^=value;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}
  const header=Buffer.alloc(4),tail=Buffer.alloc(4);header.writeUInt32BE(bytes.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([header,body,tail]);
}
function fixturePng() {
  const width=400,height=300,raw=Buffer.alloc((width*4+1)*height),a=37.6*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const dx=x-200,dy=y-150,u=c*dx+s*dy,v=-s*dx+c*dy,inside=Math.abs(u)<110&&Math.abs(v)<70;
    const black=inside&&(Math.abs(u)>106||Math.abs(v)>66||Math.abs(u-30)<2&&v<15);
    const shade=black?0:inside?254:205,i=y*(width*4+1)+1+x*4;
    raw[i]=raw[i+1]=raw[i+2]=shade;raw[i+3]=255;
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const png=fixturePng();
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1600,height:1100}});
page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>localStorage.setItem('mediassist-rover.session',JSON.stringify({account:{role:'ADMIN',accountId:'map-test'},tokens:{accessToken:'test'}})));
await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;
  if(!path.startsWith('/api/'))return url.origin===new URL(base).origin?route.continue():route.abort();
  const reply=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(req.method()!=='GET'){writes.push({path,body:req.postDataJSON()});return reply({message:'Unexpected write'},400);}
  if(path.endsWith('/image-metadata'))return reply(metadata);
  if(path.endsWith('/image.png'))return route.fulfill({contentType:'image/png',body:png});
  if(path.endsWith('/presentation'))return entry?reply(entry):reply({message:'No presentation'},404);
  if(path==='/api/v1/maps')return reply({content:[map],last:true,totalPages:1});
  if(path==='/api/v1/endpoints')return reply({content:endpoints,last:true,totalPages:1});
  if(path==='/api/v1/floors')return reply({content:[{floorId:'floor',floorName:'Tầng 1'}],last:true,totalPages:1});
  return reply({content:[],last:true,totalPages:1});
});
const output='.workstation-build/map-display-alignment';await mkdir(output,{recursive:true});
const content=page.locator('.fgp-map-content');
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
async function screen(x,y){return content.evaluate((el,p)=>{const s=new DOMPoint(p.xM,-p.yM).matrixTransform(el.getScreenCTM());return{x:s.x,y:s.y};},world(x,y));}
async function ready(angle=-37.6){await expect(content).toHaveAttribute('data-rotation',String(angle));await expect(content.locator('image')).toHaveCount(1);await expect(page.locator('.fgp-preview')).toHaveAttribute('aria-busy','false');}
async function assertCleanImage(selector){
  const pixels=await page.locator(selector).evaluate(async el=>{
    const image=new Image();image.src=el.getAttribute('href');await image.decode();
    const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const d=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    return{width:canvas.width,height:canvas.height,corners:[d[3],d[(canvas.width-1)*4+3],d[((canvas.height-1)*canvas.width)*4+3],d[d.length-1]],centerAlpha:d[(150*canvas.width+200)*4+3]};
  });
  assert.deepEqual(pixels.corners,[0,0,0,0],'No rotated grey image padding remains');
  assert.equal(pixels.width,400);assert.equal(pixels.height,300);assert.equal(pixels.centerAlpha,255);
  const gain = await page.locator(selector).evaluate(el => {
    const raw = el.getBoundingClientRect(), viewport = el.ownerSVGElement.getBoundingClientRect();
    return Math.max(raw.width / viewport.width, raw.height / viewport.height);
  });
  assert.ok(gain > 1.6, `Default floor scale on this padded scan should increase by at least 60%, got ${gain}`);
}
try{
  await page.goto(base+'/admin/map');await ready();
  await assertCleanImage('.fgp-map-content image');
  await page.locator('.sml-canvas').screenshot({path:output+'/library.png'});
  await page.goto(`${base}/admin/map?mapId=${mapId}&stage=zone`);await ready();
  await assertCleanImage('.fgp-map-content image');
  assert.equal(await content.locator(':scope>polygon').count(),0,'No rotated source-grid border remains');
  const matrices=await content.locator('image').evaluate(el=>{const m=el.getScreenCTM();return{a:m.a,b:m.b,c:m.c,d:m.d};});
  near(Math.hypot(matrices.a,matrices.b),Math.hypot(matrices.c,matrices.d),1e-8);
  const labelMatrix=await content.locator('text').first().evaluate(el=>{const m=el.getScreenCTM();return{b:m.b,c:m.c};});near(labelMatrix.b,0);near(labelMatrix.c,0);
  await expect(content.locator('.fgp-endpoint-label.is-hidden')).toHaveCount(8);
  await page.getByLabel('Hiện tên điểm',{exact:true}).check();await expect(content.locator('.fgp-endpoint-label.is-hidden')).toHaveCount(0);
  const desktop = page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  await assertCleanImage('.fgp-map-content image');
  const edgeLabel = content.locator('.fgp-marker').filter({has:page.locator('title').filter({hasText:endpoints[7].endpointName})}).locator('.fgp-endpoint-label rect');
  await expect.poll(() => edgeLabel.evaluate(el => {
    const label = el.getBoundingClientRect(), frame = el.ownerSVGElement.getBoundingClientRect();
    return label.left >= frame.left && label.right <= frame.right && label.top >= frame.top && label.bottom <= frame.bottom;
  })).toBe(true);
  await page.setViewportSize(desktop);
  await page.getByLabel('Hiện tên điểm',{exact:true}).uncheck();
  await page.getByRole('button',{name:'Xoay bản đồ trái 90 độ',exact:true}).click();await ready(-127.6);
  assert.equal(writes.length,0,'View rotation never changes navigation/presentation data');
  await page.locator('.zm-map-panel').screenshot({path:output+'/zone.png'});
  await page.getByRole('button',{name:'Tạo vùng',exact:true}).click();
  await page.locator('.zm-map-panel svg[role="img"]').scrollIntoViewIfNeeded();
  const triangle=[[3.4,2.6],[3.8,2.6],[3.8,3.2]];
  for(const [x,y]of triangle){const p=await screen(x,y);await page.mouse.click(p.x,p.y);}
  const vertices=await content.locator('g:not([data-zone-id])>polygon').last().getAttribute('points');
  assert.ok(vertices,'Draft polygon is rendered');
  const draft=await page.getByLabel('Tọa độ vùng (mét)',{exact:true}).inputValue();
  const actual=JSON.parse(draft).points;
  triangle.forEach(([x,y],i)=>{const p=world(x,y),expected=snapMapPoint(source,p.xM,p.yM);near(actual[i][0],expected.xM,.03);near(actual[i][1],expected.yM,.03);});
  await page.goto(`${base}/admin/map?mapId=${mapId}&stage=endpoint`);await ready();
  await assertCleanImage('.fgp-map-content image');
  await page.getByRole('button',{name:/Phòng khám 1/}).click();
  await page.locator('.ep-map-panel svg[role="img"]').scrollIntoViewIfNeeded();
  const start=await screen(4,3),end=await screen(4.6,3.4);
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:8});await page.mouse.up();
  const p=world(4.6,3.4),expected=snapMapPoint(source,p.xM,p.yM);
  near(Number(await page.getByLabel('X (m)',{exact:true}).inputValue()),expected.xM,.03);
  near(Number(await page.getByLabel('Y (m)',{exact:true}).inputValue()),expected.yM,.03);
  await page.locator('.ep-map-panel').screenshot({path:output+'/endpoint.png'});
  await page.goto(`${base}/admin/map?mapId=${mapId}&stage=presentation`);
  const angle=page.getByLabel('Góc xoay bản đồ',{exact:true});await expect(angle).toHaveValue('-37.6');
  await expect(page.locator('.mp-map-content image')).toHaveCount(1);await assertCleanImage('.mp-map-content image');
  const dot = page.locator('.mp-map-content [data-endpoint-id="point-0"] circle');
  const fitSpan = await dot.evaluate(el => Math.max(el.ownerSVGElement.viewBox.baseVal.width, el.ownerSVGElement.viewBox.baseVal.height));
  const radius = endpointRadius(Math.min(fitSpan, Math.max(source.widthM, source.heightM)));
  near(Number(await dot.getAttribute('r')), radius);
  await page.getByRole('button', {name:'Mở rộng vùng vẽ', exact:true}).click();
  await page.getByRole('button', {name:'Phóng to bản đồ', exact:true}).click();
  near(Number(await dot.getAttribute('r')), radius);
  await page.getByRole('button', {name:'Vừa khung', exact:true}).click();
  await page.getByRole('button', {name:'Thu gọn vùng vẽ', exact:true}).click();
  const paper=await page.locator('.mp-map-paper').evaluate(el=>{const m=el.getScreenCTM();return{b:m.b,c:m.c};});near(paper.b,0);near(paper.c,0);
  await openMapPanel(page, 'Căn chỉnh');
  await angle.fill('0');await angle.press('Enter');await page.getByRole('button',{name:'Căn thẳng tự động',exact:true}).click();await expect(angle).toHaveValue('-37.6');
  await page.locator('.mp-stage').screenshot({path:output+'/presentation.png'});
  assert.equal(writes.length,0,'Auto alignment is local until explicit save');
  // No saved drawing: a new scan is still straightened from the occupied/free boundaries.
  entry=null;await page.goto(`${base}/admin/map?mapId=${mapId}&stage=zone`);
  await expect.poll(async()=>Math.abs(Number(await content.getAttribute('data-rotation'))+37.6)).toBeLessThan(.7);
  for(const width of [390,1024]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
  entry={source,revision:0,draft:{schemaVersion:1,rotationDegrees:0,backgroundColor:'#fff',features:[]},published:null,sourceChanged:false};
  await page.goto(`${base}/admin/map?mapId=${mapId}&stage=presentation`);
  await expect.poll(async()=>Math.abs(Number(await angle.inputValue())+37.6)).toBeLessThan(.7);
  assert.equal(entry.draft.rotationDegrees,0,'New scan alignment remains a local draft until saved');
  assert.deepEqual(errors,[]);assert.equal(writes.length,0);
  console.log('PASS: library/zone/endpoint/presentation orientation, new raw scan auto alignment, isotropic scale, upright/compact labels, rotated drawing and dragging with ROS yaw, no server writes, mobile/tablet layouts.');
}finally{await browser.close();}
