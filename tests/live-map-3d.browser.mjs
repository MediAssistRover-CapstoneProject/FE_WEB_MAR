import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { localToWorld, rectangle } from '../src/features/facility/mapPresentation.js';

const base=process.env.TEST_BASE_URL||'http://localhost:5173';
const id=n=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const source={mapId:id(1),assetHash:'a'.repeat(64),widthM:10,heightM:6,widthPx:200,heightPx:120,resolutionMPerPixel:.05,originXM:-2,originYM:3,originYawRad:.4,frameId:'map'};
const r=.05,c=Math.cos(.4),s=Math.sin(.4),h=120;
const metadata={map_id:id(1),asset_hash:source.assetHash,width_m:10,height_m:6,width_px:200,height_px:120,resolution_m_per_pixel:r,origin_x_m:-2,origin_y_m:3,origin_yaw_rad:.4,frame_id:'map',pixel_center_to_map:[[r*c,r*s,-2+r*c*.5-r*s*(h-.5)],[r*s,-r*c,3+r*s*.5+r*c*(h-.5)],[0,0,1]]};
let published={source:structuredClone(source),revision:3,document:{schemaVersion:1,backgroundColor:'#fff',rotationDegrees:-37.6,features:[]}},presentationStatus=200;
const drawnRoom = { id: 'drawn-room', type: 'ROOM', label: 'Phòng đã vẽ', color: '#0d9488',
  points: [{ x: 3.3, y: 2.7 }, { x: 6.1, y: 2.7 }, { x: 6.1, y: 4.1 }, { x: 3.3, y: 4.1 }],
  lineWidthM: .04, fontSizeM: .18 };
const drawnWall = { id: 'drawn-wall', type: 'WALL', label: '', color: '#db2777',
  points: [{ x: 3.3, y: 2.7 }, { x: 3.3, y: 4.1 }, { x: 6.1, y: 4.1 }], lineWidthM: .12, fontSizeM: .18 };
const robot={robotId:id(2),currentMapId:id(1),mapAssetHash:source.assetHash,robotName:'MAR-01',status:'BUSY'};
const robotStart = localToWorld({ x: 5.15, y: 2.5 }, source);
let robotYaw = source.originYawRad;
const job={jobId:id(3),robotId:id(2),status:'RUNNING',jobCode:'3D-TEST',schemaVersion:3,beOrchestrated:true,inputJson:{endpointId:id(5)}};
const endpoint={endpointId:id(5),mapId:id(1),endpointName:'Phòng khám',active:true,...localToWorld({x:6,y:2},source)};
const charger={...endpoint,endpointId:id(10),endpointName:'Trạm sạc',endpointType:'CHARGER',...localToWorld({x:5,y:3},source)};
const spareCharger = { ...charger, endpointId: id(11), endpointName: 'Trạm sạc dự phòng', ...localToWorld({ x: 6, y: 3.5 }, source) };
const drawnCharger = { ...drawnRoom, id: 'charger-' + id(12), type: 'LANDMARK', label: 'Điểm sạc đã vẽ', color: '#047857',
  endpointId: spareCharger.endpointId, points: [{ x: 6, y: 3.5 }] };
let endpoints = [endpoint, charger, spareCharger];
const editedMapId = id(20), editedMapHash = 'c'.repeat(64);
const editedRoom = { ...drawnRoom, label: 'Phòng X quang' };
let editedMapStatus = 'ACTIVE';

function clinicFixture() {
  const angle = -37.6 * Math.PI / 180;
  const local = ({ x, y }) => ({
    x: 5 + x * Math.cos(angle) - y * Math.sin(angle),
    y: 3 + x * Math.sin(angle) + y * Math.cos(angle),
  });
  const rooms = [
    ['Cấp cứu', -2.35, .65], ['Phòng 03', -1.40, .65], ['Phòng 02', -.45, .65], ['Phòng 01', .5, .65], ['Điện tim', 1.45, .65],
    ['Quầy thuốc', -1.75, -.35], ['Phòng nhi khoa', .9, -.35],
    ['Nhà vệ sinh', -2.35, -1.45], ['Chấn thương chỉnh hình', -1.40, -1.45], ['Phòng xét nghiệm', -.45, -1.45], ['Phòng siêu âm', .5, -1.45],
  ];
  const features = [], points = [];
  rooms.forEach(([name, x, y], i) => {
    const polygon = rectangle({ x, y }, { x: x + .88, y: y + .74 }).map(local);
    const pointId = id(40 + i);
    features.push({ ...drawnRoom, id: 'clinic-room-' + i, label: name, points: polygon, endpointId: i % 2 ? pointId : null });
    features.push({ ...drawnWall, id: 'clinic-wall-' + i, color: '#334155', lineWidthM: .04, points: polygon });
    const endpointName = i === 0 ? 'Phòng cấp cứu' : name;
    points.push({ ...endpoint, endpointId: pointId, endpointName, ...localToWorld(local({ x: x + .44, y: y + .37 }), source) });
  });
  return { features, endpoints: [endpoint, charger, spareCharger, ...points] };
}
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

const mapPixels = screenshot => page.evaluate(async encoded => {
  const image = new Image();
  image.src = 'data:image/png;base64,' + encoded;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let grayPixels = 0, chargerPixels = 0, editedWallPixels = 0, editedRoomPixels = 0, inkAtFrameEdge = 0;
  let zoneBorderPixels = 0, zoneFillPixels = 0;
  let cargoX = 0, cargoY = 0, cargoPixels = 0;
  for (let index = 0; index < data.length; index += 4) {
    const red = data[index], green = data[index + 1], blue = data[index + 2];
    const pixel = index / 4, x = pixel % canvas.width, y = Math.floor(pixel / canvas.width);
    // Fractional layout can include one pixel of the surrounding card border in a screenshot.
    if (x >= 2 && y >= 2 && x <= canvas.width - 3 && y <= canvas.height - 3
      && (x === 2 || y === 2 || x === canvas.width - 3 || y === canvas.height - 3)) {
      const ref = (2 * canvas.width + 2) * 4;
      if (Math.max(Math.abs(red - data[ref]), Math.abs(green - data[ref + 1]), Math.abs(blue - data[ref + 2])) > 3) inkAtFrameEdge++;
    }
    if ([red, green, blue].every(value => Math.abs(value - 205) < 2)) grayPixels++;
    if (Math.abs(red - 109) < 8 && Math.abs(green - 40) < 8 && Math.abs(blue - 217) < 8) chargerPixels++;
    if (red > 135 && red > green * 1.5 && blue > green * 1.3) editedWallPixels++;
    if (red > 195 && green > red + 5 && blue > red + 5 && green >= blue && green - blue < 5) editedRoomPixels++;
    if (red > 170 && green < 85 && blue < 115) zoneBorderPixels++;
    if (red > 225 && green > 180 && green < 235 && blue > green && red - blue > 10) zoneFillPixels++;
    if (red > 115 && red > 2.5 * green && red > 2 * blue) {
      cargoX += x; cargoY += y; cargoPixels++;
    }
  }
  return { grayPixels, chargerPixels, editedWallPixels, editedRoomPixels, inkAtFrameEdge, zoneBorderPixels, zoneFillPixels,
    cargoX: cargoX / cargoPixels, cargoY: cargoY / cargoPixels, cargoPixels, total: canvas.width * canvas.height };
}, screenshot.toString('base64'));
await page.route('**/api/v1/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  const reply=(value,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
  const list=rows=>reply({content:rows,last:true,totalPages:1,totalElements:rows.length});
  if(request.method()!=='GET'){writes.push(path);return reply({});}
  if(path.endsWith('/stream'))return route.fulfill({contentType:'text/event-stream',body:': fixture\n\n'});
  if(path===`/api/v1/maps/${editedMapId}/image-metadata`)return reply({ ...metadata, map_id: editedMapId, asset_hash: editedMapHash });
  if(path===`/api/v1/maps/${editedMapId}/presentation/published`)return reply({
    source: { ...source, mapId: editedMapId, assetHash: editedMapHash }, revision: 1,
    document: { schemaVersion: 1, backgroundColor: '#fff', rotationDegrees: 52.4, features: [editedRoom, drawnWall] },
  });
  if(path.endsWith('/image-metadata'))return reply(metadata);
  if(path.endsWith('/image.png'))return route.fulfill({contentType:'image/png',body:png});
  if(path.endsWith('/presentation/published'))return reply(presentationStatus===200?published:{message:'No published presentation'},presentationStatus);
  if(path==='/api/v1/maps')return list([
    {mapId:id(1),assetHash:metadata.asset_hash,mapName:'Map quét nghiêng',versionNo:metadata.asset_hash[0]==='a'?1:2,status:'ACTIVE'},
    {mapId:editedMapId,assetHash:editedMapHash,mapName:'Map trong Map Studio',versionNo:1,status:editedMapStatus},
  ]);
  if(path==='/api/v1/robots')return list([robot]);
  if(path.endsWith('/battery-policy'))return reply({robotId:robot.robotId,state:'RETURNING',chargerEndpointId:charger.endpointId,eligibleChargers:[charger]});
  if(path.endsWith('/snapshot'))return reply({observedAt:new Date().toISOString(),robot,mqttConnected:true,heartbeatFresh:true,activeJobId:job.jobId,selectedJobStepId:id(4),navigationSession:{sessionId:id(6)},latestPose:{...robotStart,mapId:id(1),jobId:job.jobId,yawRad:robotYaw,frameId:'map',fresh:true,capturedAt:new Date().toISOString(),locationId:id(7)},navigationPlan:{mapId:id(1),mapAssetHash:metadata.asset_hash,frameId:'map',jobId:job.jobId,jobStepId:id(4),sessionId:id(6),endpointId:id(5),points:[robotStart,endpoint]}});
  if(path==='/api/v1/jobs')return list([job]);
  if(path===`/api/v1/jobs/${job.jobId}`)return reply({job,steps:[]});
  if(path==='/api/v1/endpoints')return list(endpoints);
  if(path==='/api/v1/zones')return list([{mapId:id(1),zoneType:'KEEP_OUT',active:true,polygonJson:{points:[[4,2],[5,2],[5,3],[4,3]].map(([x,y])=>{const p=localToWorld({x,y},source);return[p.xM,p.yM];})}}]);
  if(path==='/api/v1/workflows/published')return reply([]);
  return list([]);
});
await mkdir('.workstation-build/live-map-3d',{recursive:true});
try{
  const notifyFacilityUpdate = () => page.evaluate(() => window.dispatchEvent(new Event('mediassist-facility-updated')));
  await page.goto(base+'/admin/live-operations');
  const map=page.locator('.rm-map-canvas'),view=map.locator('.rm-map-3d'),canvas=map.locator('canvas');
  await expect(map).toHaveAttribute('data-map-view','published');
  await page.getByRole('button',{name:'3D',exact:true}).click();
  await expect(canvas).toBeVisible({timeout:20000});await expect(map.getByRole('status')).toHaveCount(0);
  await expect(view).toHaveAttribute('data-map-rotation','-37.6');await expect(view).toHaveAttribute('data-map-projection','orthographic');
  await expect(view.getByRole('img', { name: spareCharger.endpointName, exact: true })).toBeVisible();
  const screenshot=await canvas.screenshot({path:'.workstation-build/live-map-3d/aligned-desktop.png'});
  const scanned = await mapPixels(screenshot);
  // Lit wall edges can contain isolated grey pixels; a padding plane covers a
  // substantial connected area rather than this small antialiasing allowance.
  assert.ok(scanned.grayPixels < scanned.total * .01, 'Exterior scan padding is hidden');
  assert.ok(scanned.chargerPixels > 0, 'The target charger is highlighted inside the rendered 3D scene');
  await expect(page.locator('.rm-legend')).toContainText('Điểm sạc robot đang hướng tới · Trạm sạc');
  const pointsToggle = page.getByRole('button', { name: 'Điểm đích', exact: true });
  const zonesToggle = page.getByRole('button', { name: 'Vùng', exact: true });
  await pointsToggle.click();
  await expect(view.getByRole('img', { name: spareCharger.endpointName, exact: true })).toHaveCount(0);
  await expect(view.getByRole('img', { name: charger.endpointName, exact: true })).toBeVisible();
  await pointsToggle.click();
  await zonesToggle.click();
  const withoutZone = await mapPixels(await canvas.screenshot());
  assert.ok(scanned.zoneBorderPixels > withoutZone.zoneBorderPixels + 20, 'Zone has a visible red boundary');
  assert.ok(scanned.zoneFillPixels > withoutZone.zoneFillPixels + 100, 'Zone has a tinted interior');
  assert.ok(withoutZone.cargoPixels > 20, 'The rear red cargo bin is visible at map scale');
  robotYaw += Math.PI;
  await page.getByRole('button',{name:'Làm mới',exact:true}).click();
  await expect.poll(async () => {
    const turned = await mapPixels(await canvas.screenshot());
    return Math.hypot(turned.cargoX - withoutZone.cargoX, turned.cargoY - withoutZone.cargoY);
  }, { message: 'A heading update rotates the cargo bin around the robot pose' }).toBeGreaterThan(8);
  await zonesToggle.click();
  const original=await canvas.elementHandle();
  published.document.rotationDegrees = 52.4;
  published.document.features = [drawnRoom, drawnWall, drawnCharger];
  published.revision++;
  await notifyFacilityUpdate();
  await expect(view).toHaveAttribute('data-map-rotation','52.4');
  const edited = await mapPixels(await canvas.screenshot({ path: '.workstation-build/live-map-3d/published-desktop.png' }));
  assert.ok(edited.editedWallPixels > scanned.editedWallPixels + 100, 'The published wall is visible in 3D');
  assert.ok(edited.editedRoomPixels > scanned.editedRoomPixels + 100,
    `The published room is visible in 3D (${edited.editedRoomPixels} colored pixels after editing, ${scanned.editedRoomPixels} before)`);
  assert.ok(edited.chargerPixels > 0, 'The target charger stays on the edited map');
  await expect(view.getByRole('img', { name: drawnCharger.label, exact: true })).toBeVisible();
  await expect(view.getByRole('img', { name: spareCharger.endpointName, exact: true })).toHaveCount(0);
  await expect(view).toHaveAttribute('data-map-source', 'published');
  assert.ok(await original.evaluate(el=>el.isConnected),'Published drawing updates the same scene');
  await page.getByRole('button',{name:'Căn thẳng',exact:true}).click();await expect(view).toHaveAttribute('data-map-rotation','52.4');

  const roomCaption = view.getByText(drawnRoom.label, { exact: true });
  const previousCaption = await roomCaption.boundingBox();
  assert.ok(previousCaption, 'The published room name is visible');
  published.document.features = [{ ...drawnRoom, labelPosition: { x: 5.85, y: 3.85 } }, drawnWall];
  published.revision++;
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect.poll(async () => {
    const box = await roomCaption.boundingBox();
    return box && Math.hypot(box.x - previousCaption.x, box.y - previousCaption.y);
  }).toBeGreaterThan(15);

  const clinic = clinicFixture();
  endpoints = clinic.endpoints;
  published.document.features = clinic.features;
  published.document.rotationDegrees = -37.6;
  published.revision++;
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(view).toHaveAttribute('data-map-rotation', '-37.6');
  const labels = view.locator('.rm-3d-label:visible');
  async function assertLegible(minimumCount) {
    await expect.poll(() => labels.count()).toBeGreaterThanOrEqual(minimumCount);
    const { boxes, frame } = await view.evaluate(node => {
      const bounds = el => {
        const { left, top, right, bottom } = el.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      return { frame: bounds(node), boxes: Array.from(node.querySelectorAll('.rm-3d-label'))
        .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
        .map(el => ({ ...bounds(el), name: el.textContent, size: parseFloat(getComputedStyle(el).fontSize) })) };
    });
    assert.equal(new Set(boxes.map(box => box.name)).size, boxes.length, 'Room and endpoint at the same location share a caption');
    for (const [i, box] of boxes.entries()) {
      assert.ok(box.size >= 12, box.name + ' is legible at normal zoom');
      assert.ok(box.left >= frame.left - 1 && box.top >= frame.top - 1 &&
        box.right <= frame.right + 1 && box.bottom <= frame.bottom + 1, box.name + ' fits inside the map');
      for (const other of boxes.slice(i + 1)) {
        assert.ok(box.right <= other.left + .5 || other.right <= box.left + .5 ||
          box.bottom <= other.top + .5 || other.bottom <= box.top + .5, box.name + ' overlaps ' + other.name);
      }
    }
  }
  await assertLegible(4);
  await expect(labels.filter({ hasText: /^(Phòng cấp cứu|Cấp cứu)$/i })).toHaveCount(1);
  for (const name of ['Phòng 03', 'Phòng 02', 'Phòng 01', 'Điện tim']) {
    await expect(labels.filter({ hasText: name })).toHaveCount(1);
  }
  const desktopClinic = await view.screenshot({ path: '.workstation-build/live-map-3d/clinic-desktop.png' });
  assert.equal((await mapPixels(desktopClinic)).inkAtFrameEdge, 0, 'The complete floor fits the desktop frame');
  const firstLabel = await labels.first().textContent();
  const anchor = view.getByText(firstLabel, { exact: true }).filter({ visible: true }).first();
  const originalX = (await anchor.boundingBox()).x;
  const bounds = await canvas.boundingBox();
  await page.mouse.move(bounds.x + bounds.width * .5, bounds.y + bounds.height * .5);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * .6, bounds.y + bounds.height * .53, { steps: 4 });
  await page.mouse.up();
  // Orbiting changes the projected anchors (or hides a caption in the new viewpoint).
  await expect.poll(() => anchor.evaluateAll((nodes, x) => !nodes.length || Math.abs(nodes[0].getBoundingClientRect().x - x) > 1, originalX)).toBe(true);
  await assertLegible(2);
  await page.getByRole('button', { name: 'Căn thẳng', exact: true }).click();
  const labelsToggle = page.getByRole('button', { name: 'Nhãn', exact: true });
  await labelsToggle.click();
  await expect(labelsToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(labels).toHaveCount(0);
  await expect(view.getByRole('img', { name: spareCharger.endpointName, exact: true })).toBeVisible();
  await labelsToggle.click();
  await page.setViewportSize({ width: 390, height: 850 });
  // ResizeObserver fits the camera and repositions labels for the new canvas size.
  await expect.poll(() => canvas.evaluate(el => parseFloat(el.style.width) === el.parentElement.clientWidth)).toBe(true);
  await assertLegible(2);
  const mobileClinic = await view.screenshot({ path: '.workstation-build/live-map-3d/clinic-mobile.png' });
  assert.equal((await mapPixels(mobileClinic)).inkAtFrameEdge, 0, 'The complete floor fits the mobile frame');
  const zoomIn = page.getByRole('button', { name: 'Phóng to bản đồ', exact: true });
  const positions = () => labels.evaluateAll(nodes => nodes.map(node => [node.textContent, node.style.transform]));
  const atFit = await positions();
  await zoomIn.focus();
  await page.keyboard.press('Enter');
  await expect.poll(positions).not.toEqual(atFit);
  await assertLegible(2);
  await page.getByRole('button', { name: 'Thu nhỏ bản đồ', exact: true }).click();
  await page.getByRole('button', { name: 'Căn thẳng', exact: true }).click();
  await page.setViewportSize({ width: 1500, height: 1050 });
  metadata.asset_hash='b'.repeat(64);published.source.assetHash=metadata.asset_hash;robot.mapAssetHash=metadata.asset_hash;
  await page.getByRole('button',{name:'Làm mới',exact:true}).click();
  await expect.poll(()=>original.evaluate(el=>el.isConnected)).toBe(false);
  await expect(canvas).toBeVisible();await expect(map.getByRole('status')).toHaveCount(0);
  await expect(view).toHaveAttribute('data-map-source', 'published');
  published.source.assetHash = source.assetHash;
  await page.getByRole('button',{name:'Làm mới',exact:true}).click();
  await expect(view).toHaveAttribute('data-map-source', 'original');
  published.source.assetHash = metadata.asset_hash;
  await notifyFacilityUpdate();
  await expect(view).toHaveAttribute('data-map-source', 'published');
  presentationStatus = 404;
  await notifyFacilityUpdate();
  await expect(view).toHaveAttribute('data-map-source', 'original');
  await expect.poll(async()=>Math.abs(Number(await view.getAttribute('data-map-rotation'))+37.6)).toBeLessThan(1);
  await page.setViewportSize({width:390,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await canvas.screenshot({path:'.workstation-build/live-map-3d/aligned-mobile.png'});
  await page.getByRole('button',{name:'2D',exact:true}).click();await expect(map.locator('svg image')).toBeVisible();

  await page.goto(`${base}/admin/live-operations?mapId=${editedMapId}#live-map`);
  await expect(page.getByLabel('Bản đồ đang hoạt động')).toHaveValue(editedMapId);
  await expect(map).toHaveAttribute('data-map-view', 'published');
  await expect(map.getByText(editedRoom.label, { exact: true })).toBeVisible();
  await expect(map.locator('svg image')).toHaveCount(0);
  await expect(map.locator('.rm-position, .rm-position-stale, .rm-plan')).toHaveCount(0);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(view).toHaveAttribute('data-map-rotation', '52.4');
  await expect(view).toHaveAttribute('data-map-source', 'published');
  await expect(view.getByText(editedRoom.label, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Bản đồ đang hoạt động')).toHaveValue(editedMapId);
  await page.getByLabel('Bản đồ đang hoạt động').selectOption(id(1));
  await expect(view).toHaveAttribute('data-map-source', 'original');

  editedMapStatus = 'INACTIVE';
  await page.goto(`${base}/admin/live-operations?mapId=${editedMapId}#live-map`);
  await expect(map).toContainText('Bản đồ trong liên kết chưa có trong danh sách đang hoạt động.');
  await expect(map.getByRole('link', { name: 'Mở thư viện bản đồ →' })).toBeVisible();
  await expect(map.locator('svg image')).toHaveCount(0);
  await page.getByLabel('Bản đồ đang hoạt động').selectOption(id(1));
  await expect(map.locator('svg image')).toBeVisible();

  await page.route(/\/LiveMap3D(?:\.jsx|-[^/]+\.js)(?:\?|$)/, route => route.fulfill({
    status: 504, contentType: 'text/plain', body: 'Outdated Optimize Dep',
  }));
  await page.reload();
  await expect(map.locator('svg image')).toBeVisible();
  await page.getByRole('button',{name:'3D',exact:true}).click();
  await expect(map.getByRole('alert')).toHaveText('Không tải được trình xem 3D. Tải lại trang để thử lại hoặc chọn 2D.');
  await page.getByRole('button',{name:'2D',exact:true}).click();
  await expect(map.locator('svg image')).toBeVisible();

  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS: 3D station symbols, zone styling, room labels, linked map selection, applied drawing refresh, orbit, and scan/2D fallbacks. No server writes.');
}finally{await browser.close();}
