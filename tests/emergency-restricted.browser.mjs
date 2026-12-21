import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { sdk } from './fixtures/emergencyCamera.mjs';
import { restrictedAlertType as type, restrictedAlertsUrl } from '../src/features/monitoring/monitoringModel.js';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5173';
const output = '.workstation-build/emergency-restricted';
await mkdir(output, { recursive: true });
const id = n => `12345678-1111-4111-8111-${String(n).padStart(12, '0')}`;
const account = { accountId: id(1), role: 'ADMIN', fullName: 'MediAssist Admin' };
const robotId = id(10), mapId = id(20), zoneId = id(30), assetHash = 'a'.repeat(64);
const at = minutes => new Date(Date.now() - 60000 * minutes).toISOString();
const zone = n => ({
  alertId: id(n), notificationType: type, severity: 'WARNING', status: 'OPEN', rowVersion: 1,
  message: 'Phát hiện người trong vùng cấm Kho thuốc', createdAt: at(1), requireAck: true, zoneId,
  recipients: [], dataJson: { zone_id: zoneId, zone_name: 'Kho thuốc', robot_id: robotId, map_id: mapId,
    detection_event_id: id(10 + n), detected_at: at(1), camera_review_mode: 'MONITOR',
    routing_status: 'NO_ACTIVE_SHIFT', location_basis: 'OBJECT', person_location: { xM: .5, yM: 1.6, mapId, mapAssetHash: assetHash } },
});
const first = zone(28), second = zone(29);
second.dataJson.zone_name = 'Phòng xét nghiệm';
second.dataJson.person_location.mapAssetHash = 'b'.repeat(64);
second.dataJson.routing_status = 'ASSIGNED';
second.recipients = [{ accountId: id(2), channel: 'WEB' }];
const generic = { ...zone(40), dataJson: {} };
const alerts = [first, second, generic];
const incidents = ['SOS', 'AI_SUSPECTED_FALL'].map((incidentType, i) => ({
  incidentType, incidentId: id(60+i), status: 'OPEN', severity: i ? 'WARNING' : 'CRITICAL',
  robotId: id(11+i), mapId, endpointId: id(71+i), occurredAt: at(i ? 3 : 7), rowVersion: 1,
}));
const area = (label,x,y,w,h,color) => ({ id: label, type: 'ROOM', label, color,
  points: [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}], fontSizeM:.3, lineWidthM:.04 });
const source = { mapId, assetHash, widthM: 10, heightM: 6, widthPx: 200, heightPx: 120,
  resolutionMPerPixel:.05, originXM:-5, originYM:-3, originYawRad:0, frameId:'map' };
const metadata = { map_id:mapId, asset_hash:assetHash, width_m:10, height_m:6, width_px:200, height_px:120,
  resolution_m_per_pixel:.05, origin_x_m:-5, origin_y_m:-3, origin_yaw_rad:0, frame_id:'map',
  pixel_center_to_map:[[.05,0,-4.975],[0,-.05,2.975],[0,0,1]] };
const features = [area('Phòng khám 1',.3,4.1,3.4,1.6,'#87a7cf'),
  {...area('Kho thuốc',3.9,4.1,3.2,1.6,'#e7aa71'),labelPosition:{x:5.5,y:5.32}},
  area('Phòng trực',7.3,4.1,2.4,1.6,'#5ea5ab'),area('Lễ tân',.3,.3,3,1.6,'#809fcc'),
  area('Siêu âm',3.5,.3,3,1.6,'#9176cf'),area('X-quang',6.7,.3,3,1.6,'#71a3c5')];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');
const browser = await chromium.launch({ headless:true, executablePath:process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport:{ width:1440, height:980 }, serviceWorkers:'block' });
const errors = [], requests = [], changes = [];
let session = null, failZones = false;
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(8500);
await page.addInitScript(account => {
  localStorage.setItem('mediassist-rover.session', JSON.stringify({ account,tokens:{ accessToken:'fixture' } }));
  window.fakeRooms = []; window.microphoneChanges = []; window.captureRequests = 0;
  navigator.mediaDevices.getUserMedia = async () => { window.captureRequests++; throw Error('Unexpected capture'); };
}, account);
await page.route('**/*', async route => {
  const request=route.request(), url=new URL(request.url()), path=url.pathname;
  if (path.endsWith('/deps/livekit-client.js')) return route.fulfill({ contentType:'application/javascript', body:sdk });
  if (!path.startsWith('/api/')) return url.origin === new URL(base).origin ? route.continue() : route.abort();
  const json=(value,status=200)=>route.fulfill({json:value,status});
  const post=request.method()==='POST', body=request.postData() ? request.postDataJSON() : null;
  const params=Object.fromEntries(url.searchParams);
  const list=content=>json({ content, totalElements:content.length, totalPages:content.length ? 1 : 0, last:true });
  requests.push(path);
  if (path.endsWith('/auth/me')) return json(account);
  if (path==='/api/v1/alerts') {
    if (failZones && params.type===type) return json({message:'Tạm mất kết nối'},503);
    return list(alerts.filter(a=>(!params.status || a.status===params.status) && (!params.type || a.notificationType===params.type)));
  }
  const item=alerts.find(a=>path.startsWith('/api/v1/alerts/'+a.alertId));
  if(item) {
    if (!post) return json(item);
    const action=path.split('/').at(-1);
    changes.push({ action, body });
    item.rowVersion++;
    if (action==='acknowledge') {
      item.status='ACKNOWLEDGED';
      item.recipients=[{accountId:account.accountId,channel:'WEB',acknowledgedAt:at(0)}];
    } else if(action==='resolve') item.status='RESOLVED';
    else if(action==='false-alarm') {
      item.status='RESOLVED';
      Object.assign(item.dataJson,{review_outcome:'FALSE_ALARM',review_reason:body.reason,reviewed_by:account.accountId});
    } else throw Error(action);
    return json(item);
  }
  if(path==='/api/v1/media/configuration') return json({enabled:true});
  if(path==='/api/v1/media-sessions') {
    if(!post) return json(session ? [session] : []);
    assert.deepEqual(body,{robotId,mode:'MONITOR'});
    session={...body,sessionId:id(325),state:'ACTIVE',staffAccountId:account.accountId,expiresAt:at(-5)};
    return json(session);
  }
  if(path.endsWith('/observer-token')) return json({session,url:'wss://camera.example.test',room:'mar-'+session.sessionId,
    identity:'observer',token:'fixture-'+robotId,expiresAt:session.expiresAt});
  if(path.endsWith('/end')) { session=null; return json({state:'ENDED'}); }
  if(path.endsWith('/media-sessions/'+id(325))) return json(session);
  if(path==='/api/v1/emergency-incidents') {
    assert.notEqual(params.type,type);
    return list(incidents.filter(i=>(!params.status || i.status===params.status) && (!params.type || i.incidentType===params.type)));
  }
  const incident=incidents.find(i=>path==='/api/v1/emergency-incidents/'+i.incidentId);
  if(incident && !post) return json(incident);
  if(path.endsWith('/zones/'+zoneId)) return json({zoneId,mapId,zoneType:'KEEP_OUT',active:true,polygonJson:[[-1.1,1.1],[2.1,1.1],[2.1,2.7],[-1.1,2.7]]});
  if(path.endsWith('/image-metadata')) return json(metadata);
  if(path.endsWith('/presentation/published')) return json({source,document:{schemaVersion:1,rotationDegrees:0,backgroundColor:'#fff',features}});
  if(path.endsWith('/image.png')) return route.fulfill({contentType:'image/png',body:png});
  if(path.endsWith('/robots/'+robotId+'/snapshot')) return json({robot:{robotId,currentMapId:mapId,mapAssetHash:assetHash},
    mqttConnected:true,heartbeatFresh:true,latestPose:{robotId,mapId,frameId:'map',fresh:true,capturedAt:at(0),xM:.5,yM:0,yawRad:1}});
  if(path.endsWith('/robots/'+id(11)+'/snapshot')) return json({robot:{robotId:id(11),robotName:'MAR-02'}});
  if(path.endsWith('/robots')) return list([1,2,3].map(n=>({robotId:id(n+9),robotName:'MAR-0'+n})));
  if(path.endsWith('/maps')) return list([{mapId,mapName:'Khu khám bệnh',floorName:'Tầng 1'}]);
  if(path.endsWith('/endpoints')) return list([{endpointId:id(71),endpointName:'Sảnh chính'},{endpointId:id(72),endpointName:'Hành lang A'}]);
  if(path.endsWith('/admin/staff')) return list([{account:{accountId:id(2),fullName:'Nhân viên trực'}}]);
  if(path.endsWith('/floors')) return list([]);
  errors.push(request.method()+' '+path);
  return json({},404);
});
const detail=page.locator('.ec-zone-detail');
const button=(area,name)=>area.getByRole('button',{name,exact:true});
const confirm=async()=>{
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await button(dialog,'Xác nhận').click();
  await expect(dialog).toHaveCount(0);
};
const shot=name=>page.screenshot({path:output+'/'+name+'.png',fullPage:true});
const live=()=>expect(detail.locator('.ec-camera-robot')).toContainText('Trực tiếp');
const noPhoto=async()=>{
  await expect(detail.locator('.ec-snapshot, img')).toHaveCount(0);
  await expect(detail).not.toContainText('Ảnh lúc phát hiện');
  assert(!requests.some(url=>url.includes('/emergency-incidents/') && url.endsWith('/snapshot')));
};
try {
  await page.goto(base+'/admin/emergency-center');
  await expect(page.locator('.ec-incident')).toHaveCount(4);
  await page.locator('[data-incident-id="zone:'+first.alertId+'"]').click();
  await live(); await noPhoto();
  await expect(detail.locator('.ec-zone-person')).toBeVisible();
  await expect(detail.locator('.ec-zone-robot')).toBeVisible();
  await expect(detail.locator('.ec-zone-boundary')).toBeVisible();
  await shot('desktop');
  for(const width of [1280,1024,768,390,320,1440]){
    await page.setViewportSize({width,height:900});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'overflow '+width);
    if(width===390) await shot('mobile');
  }
  await button(detail,'Phóng to camera').click(); await live(); await page.keyboard.press('Escape');
  await button(detail,'Ngắt camera').click(); await expect(detail.locator('video')).toHaveCount(0);
  await button(detail,'Mở camera').click(); await live();
  await button(detail,'Tiếp nhận').click(); await confirm();
  await expect(detail.locator('.ec-badge')).toContainText('Đang xử lý');
  await button(detail,'Xử lý xong').click(); await confirm();
  await expect(page.locator('.ec-tabs [aria-current]')).toHaveText('Lịch sử');
  await expect(detail.locator('video')).toHaveCount(0); await noPhoto();
  await expect(page.locator('.ec-incident')).toHaveCount(1);
  await expect(page.locator('.mar-toast-success')).toHaveCount(0, {timeout:9000});
  const inlineMap = detail.locator('.ec-map-card > .ec-zone-map');
  await expect(button(detail,'Vị trí ghi nhận')).toHaveCount(0);
  await expect(inlineMap.locator('.ec-zone-person')).toBeVisible();
  await expect(inlineMap.locator('.ec-zone-boundary')).toBeVisible();
  await expect(detail.locator('.ec-zone-robot')).toHaveCount(0);
  await shot('history');
  await button(detail,'Phóng to bản đồ sự cố').click();
  const expanded = page.getByRole('dialog',{name:'Bản đồ sự cố'});
  await expect(expanded.locator('.ec-zone-person')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(expanded).toHaveCount(0);
  await expect(inlineMap).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  const prior = requests.length;
  await page.goto(base+restrictedAlertsUrl('RESOLVED',first.alertId));
  await expect(inlineMap.locator('.ec-zone-person')).toBeVisible();
  await expect(inlineMap.locator('.ec-zone-boundary')).toBeVisible();
  await expect(detail.locator('video, .ec-zone-robot')).toHaveCount(0);
  await noPhoto();
  assert(!requests.slice(prior).some(path=>path.endsWith('/media/configuration') || path.endsWith('/robots/'+robotId+'/snapshot')));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot('history-mobile');
  await page.goto(base+restrictedAlertsUrl('ALL',second.alertId)); await live();
  await expect(detail).toContainText('Đã phân công cho Nhân viên trực');
  await expect(button(detail,'Tiếp nhận')).toHaveCount(0);
  await expect(detail).toContainText('chưa khớp phiên bản bản đồ');
  await expect(detail.locator('.ec-zone-person')).toHaveCount(0);
  await button(detail,'Danh sách sự cố').click();
  await expect(page.locator('.ec-list-panel')).toBeVisible();
  await page.locator('.ec-incident').first().click(); await live();
  await button(detail,'Báo nhầm').click();
  const dialog=page.getByRole('dialog');
  await dialog.locator('textarea').fill('abc');
  await dialog.getByRole('checkbox').check();
  await expect(button(dialog,'Xác nhận')).toBeDisabled();
  const reason='Nhân viên có quyền vào phòng đang làm nhiệm vụ.';
  await dialog.locator('textarea').fill(reason);
  await confirm();
  await expect(detail.locator('.ec-next-step')).toContainText(reason);
  await expect(inlineMap.locator('.ec-zone-boundary')).toBeVisible();
  await expect(detail).toContainText('chưa khớp phiên bản bản đồ');
  await expect(detail.locator('.ec-zone-person, .ec-zone-robot')).toHaveCount(0);
  await expect(detail.locator('video')).toHaveCount(0); await noPhoto();
  assert.deepEqual(changes.map(c=>c.action),['acknowledge','resolve','false-alarm']);
  assert.deepEqual(changes.at(-1).body,{reason});
  assert.equal(await page.evaluate(()=>window.captureRequests+window.microphoneChanges.length),0);
  failZones=true;
  await page.goto(base+'/admin/emergency-center');
  await expect(page.locator('.ec-incident')).toHaveCount(2);
  await expect(page.locator('.ec-inline-warning').first()).toContainText('Chưa cập nhật được cảnh báo vùng cấm');
  assert.deepEqual(errors,[]);
  console.log('PASS: mixed queue, MONITOR viewer, location scope, receive, resolve, false alarm, history without images, partial outage and mobile.');
} finally { await browser.close(); }
