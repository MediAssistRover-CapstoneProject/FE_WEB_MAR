import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { vi } from '../src/i18n/vi.js';
import { ENDPOINT_CATEGORIES } from '../src/features/facility/facilityContract.js';
import { mapImage } from './fixtures/map-image.mjs';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
const STORAGE_KEY='mediassist.map-studio.lidar.v3';
const legacy={schema:3,revision:0,name:'Map mô phỏng cũ',scan:{status:'complete',progress:100},zones:[{id:'local-zone',name:'Vùng mô phỏng cũ',type:'KEEP_OUT',points:[{x:100,y:100},{x:200,y:100},{x:200,y:200}]}],endpoints:[],endpointGroups:[],saved:null};
await context.addInitScript(({legacy,key})=>{
  sessionStorage.setItem('mediassist-rover.session',JSON.stringify({tokens:{accessToken:'test-only'},account:{role:'ADMIN'}}));
  if(!sessionStorage.getItem('map-database-fixture')){
    localStorage.setItem(key,JSON.stringify(legacy));
    sessionStorage.setItem('map-database-fixture','seeded');
  }
},{legacy,key:STORAGE_KEY});
const page=await context.newPage(),errors=[],writes=[],images=[];
page.on('pageerror',e=>errors.push(e.message));
const map=(id,status)=>({mapId:id,mapName:`Map database ${id}`,floorId:'floor-1',versionNo:1,status,widthM:10,heightM:8,resolutionMPerPixel:.05,originXM:0,originYM:0,originYawRad:0});
let maps=[map('a','ACTIVE'),map('b','DRAFT')],failMaps=false;
const samplePoint = (id, endpointName, endpointType, xM, yM) => ({
  mapId: 'b', endpointId: id, endpointCode: id, endpointName, endpointType, xM, yM, yawRad: 0,
  active: true, accessible: true, publicVisible: false,
});
const endpoints = [
  samplePoint('LT_01', 'Quầy lễ tân', 'WAYPOINT', 2, 5.5),
  samplePoint('SAC_01', 'Trạm sạc chính', 'CHARGER', 8, 5.5),
  samplePoint('DO_01', 'Điểm đỗ hành lang', 'PARK', 7, 2),
];
const raster = await mapImage(page, 200, 160, [
  [0, 0, 200, 160, '#cdcdcd'], [12, 12, 176, 136, '#000'], [15, 15, 170, 130, '#fefefe'],
  [72, 13, 3, 50, '#000'], [130, 13, 3, 50, '#000'], [14, 62, 38, 3, '#000'],
  [61, 62, 36, 3, '#000'], [110, 62, 43, 3, '#000'], [172, 62, 14, 3, '#000'],
  [14, 100, 28, 3, '#000'], [59, 100, 46, 3, '#000'], [70, 100, 3, 47, '#000'],
]);
const validatePointPath = '/api/v1/maps/b/validate-navigation-point';
await page.route(url=>url.pathname.startsWith('/api/'),async route=>{
  const req=route.request(),url=new URL(req.url()),resource=url.pathname.split('/')[3];
  const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  if (req.method() !== 'GET') {
    writes.push(url.pathname);
    if (req.method() === 'POST' && url.pathname === validatePointPath) return reply({ mapId: 'b', knownFree: true });
    if (req.method() === 'POST' && url.pathname === '/api/v1/endpoints') {
      const body = req.postDataJSON();
      const point = { ...body, endpointId: 'saved-' + body.endpointCode };
      endpoints.push(point);
      return reply(point, 201);
    }
    return reply({ message: 'Unexpected write' }, 400);
  }
  if (resource === 'endpoints') return reply({ content: endpoints, last: true, totalPages: 1 });
  if(url.pathname.endsWith('/image-metadata')){
    const id=url.pathname.split('/')[4];images.push(id);
    return reply({map_id:id,width_px:200,height_px:160,resolution_m_per_pixel:.05,origin_x_m:0,origin_y_m:0,origin_yaw_rad:0,navigation_reload_safe:true});
  }
  if(url.pathname.endsWith('/image.png'))return route.fulfill({contentType:'image/png',body:raster});
  if(resource==='maps'&&failMaps)return reply({message:'Database unavailable'},503);
  if(url.pathname.endsWith('/published/all'))return reply([]);
  return reply({content:resource==='maps'?maps:[],last:true,totalPages:1});
});
const base=process.env.TEST_URL||'http://127.0.0.1:5175';
const tab=name=>page.getByRole('navigation',{name:vi('Map Studio stages'),exact:true}).getByRole('button',{name,exact:true});
const expectMap=async id=>{
  await page.locator(`[data-map-id="${id}"]`).waitFor();
  await page.locator('.fgp-map-content image').waitFor();
  await page.getByText('Đang đọc bản đồ quét…', {exact:true}).waitFor({state:'hidden'});
  assert.equal(await page.locator('.ls-map').count(),0,'No local simulation canvas');
  assert.equal(await page.getByText('Vùng mô phỏng cũ',{exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:/mô phỏng/i}).count(),0,'No simulation entry');
};
await mkdir('.workstation-build/map-database-flow',{recursive:true});
try{
  await page.goto(base+'/admin/map');
  await page.getByRole('heading',{name:'Thư viện bản đồ',level:2,exact:true}).waitFor();
  const picker=page.locator('.sml-picker'),summary=picker.locator('summary');
  await summary.getByText('Map database a',{exact:true}).waitFor();
  assert.equal(await picker.getAttribute('open'),null,'Map picker starts compact');
  await summary.focus();await page.keyboard.press('Enter');
  await page.getByRole('button',{name:/Map database b/}).waitFor();
  for(const width of [2560,1024,1440]){
    await page.setViewportSize({width,height:1000});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Map picker fits '+width);
  }
  await page.getByRole('button',{name:/Map database b/}).click();
  assert.equal(await picker.getAttribute('open'),null,'Choosing a map collapses the picker');
  await summary.getByText('Map database b',{exact:true}).waitFor();
  await summary.click();await summary.click();
  assert.equal(await picker.getAttribute('open'),null,'Picker can be opened and closed');
  await page.screenshot({path:'.workstation-build/map-database-flow/library-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await summary.click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'.workstation-build/map-database-flow/library-mobile.png',fullPage:true});
  await summary.click();await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'Mở bản đồ',exact:true}).click();
  await expectMap('b');
  await page.getByRole('button',{name:'← Thư viện bản đồ',exact:true}).click();
  await summary.getByText('Map database b',{exact:true}).waitFor();
  await page.getByRole('button',{name:'← Quay lại bản đồ đang chỉnh',exact:true}).click();
  await expectMap('b');
  await tab('3. Điểm đích').click();await expectMap('b');
  assert.equal(await page.getByLabel('Bản đồ BE',{exact:true}).count(),0,'Editor uses the map selected in the library');
  assert.equal(await page.getByText('Đã đọc danh mục từ BE. Chưa thay đổi dữ liệu máy chủ.',{exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Công khai 0 điểm đích',exact:true}).count(),0);
  for(const width of [2560,1440,1024,390]){
    await page.setViewportSize({width,height:1000});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Endpoint fits '+width);
    await page.screenshot({path:`.workstation-build/map-database-flow/endpoint-${width}.png`,fullPage:true});
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'← Thư viện bản đồ',exact:true}).click();
  await summary.click();
  await page.getByRole('button',{name:/Map database a/}).click();
  await page.getByRole('button',{name:'Mở bản đồ',exact:true}).click();
  await tab('2. Vùng').click();await expectMap('a');
  await tab('1. Quét').click();
  assert.equal(await page.getByRole('button',{name:/mô phỏng/i}).count(),0);
  await tab('2. Vùng').click();await expectMap('a');
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),STORAGE_KEY),JSON.stringify(legacy),'Mapping does not rewrite legacy local drafts');
  await page.screenshot({path:'.workstation-build/map-database-flow/zones-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'.workstation-build/map-database-flow/zones-mobile.png',fullPage:true});

  // Even without a completed local scan, database tabs remain available.
  await page.evaluate(()=>localStorage.clear());
  await page.goto(base+'/admin/map');
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),STORAGE_KEY),null,'Mapping no longer creates simulated drafts');
  await page.getByRole('button',{name:'Quét map mới',exact:true}).click();
  await tab('2. Vùng').click();await expectMap('a');
  assert.equal(await page.evaluate(key=>localStorage.getItem(key),STORAGE_KEY),null);
  await page.goto(base+'/admin/map?mapId=b');await expectMap('b');
  assert.deepEqual(writes, []);
  const types = Object.entries(ENDPOINT_CATEGORIES);
  const typeField = page.getByRole('combobox', { name: 'Loại điểm', exact: true });
  const newPoint = page.getByRole('button', { name: 'Tạo điểm đích', exact: true });
  const list = page.getByRole('region', { name: 'Điểm đã lưu', exact: true });
  const back = page.getByRole('button', { name: 'Danh sách điểm đích', exact: true });
  await list.getByRole('button', { name: /Quầy lễ tân/ }).waitFor();
  assert.equal(await typeField.isVisible(), false, 'The form opens only for a chosen point or a new point');
  const search = list.getByRole('searchbox', { name: 'Tìm điểm đích' });
  await search.fill('tram sac');
  assert.equal(await list.getByRole('button').count(), 1);
  await list.getByRole('button', { name: /Trạm sạc chính/ }).waitFor();
  await search.fill('');
  await page.setViewportSize({ width: 390, height: 844 });
  const nameToggle = page.getByRole('checkbox', { name: 'Hiện tên điểm' });
  const markers = page.locator('.ep-map-panel .fgp-marker');
  await page.waitForFunction(() => document.querySelector('.ep-map-panel .fgp-endpoint-label.is-hidden') !== null);
  assert.equal(await nameToggle.isChecked(), false);
  await nameToggle.check();
  assert.equal(await markers.locator('.fgp-endpoint-label.is-hidden').count(), 0);
  await nameToggle.uncheck();
  const [createBox, mapBox] = await Promise.all([newPoint.boundingBox(), page.locator('.ep-map-panel').boundingBox()]);
  assert.ok(createBox.y + createBox.height <= mapBox.y + 1, 'The create action precedes the mobile map');
  await newPoint.click();
  await page.getByLabel('Mã điểm', { exact: true }).fill('CANCEL');
  await page.getByLabel('Tên điểm', { exact: true }).fill('Bản nháp sẽ hủy');
  await page.getByRole('button', { name: 'Lưu điểm đích', exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'X (m)');
  assert.equal(await page.getByLabel('X (m)', { exact: true }).isVisible(), true);
  await page.getByRole('button', { name: 'Hủy tạo điểm', exact: true }).click();
  await list.waitFor();
  assert.equal(await list.getByRole('button', { name: /Bản nháp sẽ hủy/ }).count(), 0);
  await list.getByRole('button', { name: /Quầy lễ tân/ }).click();
  await page.getByLabel('Tên điểm', { exact: true }).fill('Quầy lễ tân tạm');
  await back.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy', exact: true }).click();
  assert.equal(await page.getByLabel('Tên điểm', { exact: true }).inputValue(), 'Quầy lễ tân tạm');
  await page.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  assert.equal(await page.getByLabel('Tên điểm', { exact: true }).inputValue(), 'Quầy lễ tân');
  await back.click();
  assert.deepEqual(writes, []);
  for (const [code, label] of types) {
    await newPoint.click();
    assert.equal(await typeField.inputValue(), 'WAYPOINT');
    assert.deepEqual(await typeField.locator('option').evaluateAll(options => options.map(option => [option.value, option.label])), types);
    await typeField.selectOption({ label });
    await page.getByLabel('Mã điểm', { exact: true }).fill(code);
    await page.getByLabel('Tên điểm', { exact: true }).fill(label);
    if (code === 'WAYPOINT') {
      const canvas = page.locator('.ep-map-panel svg[role="img"]');
      await canvas.scrollIntoViewIfNeeded();
      const position = await canvas.locator('.fgp-map-content').evaluate(node => {
        const p = new DOMPoint(2.2, -3.5).matrixTransform(node.getScreenCTM());
        return { x: p.x, y: p.y };
      });
      await page.mouse.click(position.x, position.y);
      await canvas.locator('[data-draft-endpoint]').waitFor();
      await page.waitForFunction(() => {
        const top = document.querySelector('.ep-properties').getBoundingClientRect().top;
        return top >= 0 && top < innerHeight / 2;
      });
      await page.locator('.ep-properties').screenshot({ path: '.workstation-build/map-database-flow/endpoint-mobile-create.png' });
    } else {
      await page.getByRole('button', { name: 'Nhập tọa độ', exact: true }).click();
      assert.equal(await page.getByLabel('X (m)', { exact: true }).evaluate(input => document.activeElement === input), true);
      await page.getByLabel('X (m)', { exact: true }).fill('2.2');
      await page.getByLabel('Y (m)', { exact: true }).fill('3.5');
    }
    await page.getByRole('button', { name: 'Lưu điểm đích', exact: true }).click();
    await page.getByRole('heading', { name: 'Chỉnh điểm đích', exact: true }).waitFor();
    assert.equal(endpoints.at(-1).endpointType, code);
    assert.equal(endpoints.at(-1).mapId, 'b');
    await back.click();
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await page.reload();
  for (const [code] of types) {
    await list.locator('[data-endpoint-id="saved-' + code + '"]').click();
    assert.equal(await typeField.inputValue(), code);
    await back.click();
  }
  await tab('2. Vùng').click();await expectMap('b');
  assert.ok(images.includes('a')&&images.includes('b'),'Images requested by selected database map ID');

  // Missing or unavailable database maps never fall back to a local map.
  maps=[];await page.goto(base+'/admin/map');
  await page.getByText('Database chưa có bản đồ.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Quét map mới',exact:true}).click();
  await tab('2. Vùng').click();
  await page.getByText('Chưa có bản đồ để chỉnh sửa',{exact:true}).waitFor();
  assert.equal(await page.locator('.ls-map').count(),0);
  failMaps=true;await page.goto(base+'/admin/map');
  await page.getByRole('alert').filter({hasText:'Database unavailable'}).waitFor();
  assert.deepEqual(writes, types.flatMap(() => [validatePointPath, '/api/v1/endpoints']));
  assert.deepEqual(errors,[]);
  console.log('PASS: database map selection, endpoint types on create and reload, empty/error states and mobile layout. All API requests mocked.');
}finally{await browser.close();}
