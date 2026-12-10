import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const base = process.env.KNOWLEDGE_TEST_URL || 'http://localhost:5173';
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE
  || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : undefined) });
const page = await browser.newPage();
const root = '/api/v1/knowledge';
const requests = [], errors = [];
const doc = (id, filename, status = 'COMPLETED') => ({ id, filename, status, sizeBytes: 512, updatedAt: '2026-11-27T00:00:00Z' });
const term = 'Giờ khám & phí + 5%';
let current = doc('original', 'Hướng dẫn.pdf');
let docs = [...Array.from({ length: 20 }, (_, i) => doc('file-' + i, i + '.txt')), current];
let chunks = [], ocr = JSON.stringify({ 'nội dung': term });
let serial = 0, rejectEdit = true, chunkApiAvailable = true;
function split(texts) {
  chunks = texts.map((content, ordinal) => ({ id: current.id + '-' + ordinal, ordinal, content, status: 'COMPLETED', active: true }));
}
split([ocr]);
function revision(filename, status, texts) {
  const next = doc('revision-' + ++serial, filename, status);
  docs = [next, ...docs.filter(d => d.id !== current.id)];
  current = next;
  ocr = texts.join('\n\n');
  split(texts);
  return current;
}
const origin = new URL(base).origin;
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(() => localStorage.setItem('mediassist-rover.session', JSON.stringify({
  account: { role: 'ADMIN', accountId: 'knowledge-test' }, tokens: { accessToken: 'test' },
})));
await page.route('**/*', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method();
  const json = (data, status = 200) => route.fulfill({ status, json: data });
  if (!path.startsWith('/api/')) return url.origin === origin ? route.continue() : route.abort();
  if (!path.startsWith(root + '/')) return json({ content: [], totalElements: 0 });
  assert.equal(req.headers().authorization, 'Bearer test');
  const params = Object.fromEntries(url.searchParams);
  requests.push({ method, path, params });
  if (!chunkApiAvailable && path.includes('/chunks')) {
    return json({ status: 404, error: 'RESOURCE_NOT_FOUND', message: 'API endpoint not found', path }, 404);
  }
  const paged = rows => {
    const page = Number(params.page), size = Number(params.size);
    assert.ok(Number.isInteger(page) && page >= 0 && size >= 1 && size <= 100);
    return json({ content: rows.slice(page * size, (page + 1) * size), page, size, totalElements: rows.length });
  };
  if (path === root + '/documents/search') return paged(ocr.includes(params.q)
    ? [{ id: current.id, filename: current.filename, excerpt: ocr.slice(0, 240), updatedAt: current.updatedAt }] : []);
  if (path === root + '/chunks/search') {
    if (params.documentId) assert.equal(params.documentId, current.id);
    return paged(chunks.filter(c => c.content.includes(params.q)).map(c => ({ ...c, documentId: current.id, filename: current.filename })));
  }
  const collection = root + '/documents';
  if (path === collection && method === 'GET') return paged(docs);
  const detail = collection + '/' + current.id;
  if (method === 'POST' && (path === collection || path === detail + '/replace')) {
    const body = await new Response(req.postDataBuffer(), { headers: { 'Content-Type': req.headers()['content-type'] } }).formData();
    assert.deepEqual([...body.keys()], ['file']);
    assert.equal(await body.get('file').text(), 'test document');
    const filename = body.get('file').name;
    if (path === collection) {
      current = doc('uploaded', filename);
      docs.unshift(current);
      ocr = term;
      return json(current, 202);
    }
    revision(filename, 'FAILED', ['Nội dung thay thế']);
    return json({ ...current, status: 'QUEUED' }, 202);
  }
  if (path === detail && method === 'GET') return json(current);
  if (path === detail + '/extracted-text') {
    assert.match(req.headers().accept, /text\/plain/);
    return route.fulfill({ contentType: 'text/plain; charset=utf-8', body: ocr });
  }
  if (path === detail + '/chunks') return json(chunks);
  if (path === detail && method === 'PUT') {
    const body = req.postDataJSON();
    assert.deepEqual(Object.keys(body), ['content']);
    if (rejectEdit) { rejectEdit = false; return json({ message: 'KNOWLEDGE_REPLACEMENT_PENDING' }, 409); }
    return json(revision(current.filename, 'PROCESSING', body.content.split('\n\n')), 202);
  }
  if (path.startsWith(detail + '/chunks/')) {
    const index = chunks.findIndex(c => c.id === path.split('/').at(-1));
    assert.ok(index >= 0);
    if (method === 'PUT') {
      const body = req.postDataJSON();
      assert.deepEqual(Object.keys(body), ['content']);
      return json(revision(current.filename, 'COMPLETED', chunks.map((c, i) => i === index ? body.content : c.content)), 202);
    }
    assert.equal(method, 'DELETE');
    chunks.splice(index, 1);
    ocr = chunks.map(c => c.content).join('\n\n');
    return route.fulfill({ status: 204 });
  }
  if (path === detail + '/retry' && method === 'POST') {
    assert.equal(req.postData(), null);
    current.status = 'COMPLETED';
    return json({ ...current, status: 'QUEUED' }, 202);
  }
  if (path === detail && method === 'DELETE') {
    docs = docs.filter(d => d.id !== current.id); chunks = []; ocr = '';
    return route.fulfill({ status: 204 });
  }
  return json({ message: 'Unexpected knowledge request: ' + method + ' ' + path }, 404);
});

const button = name => page.getByRole('button', { name, exact: true });
const editDialog = page.getByRole('dialog');
const file = name => ({ name, mimeType: 'application/msword', buffer: Buffer.from('test document') });
async function search(mode, value) {
  await page.getByLabel('Tìm theo').selectOption(mode);
  await page.getByRole('searchbox').fill(value);
  await button('Tìm kiếm').click();
}
try {
  await page.goto(base + '/admin/voice-scripts?tab=ai-knowledge');
  await expect(page.getByText('21 tài liệu', { exact: true })).toBeVisible();
  await button('Trang sau').click();
  await expect(page.getByRole('row', { name: /Hướng dẫn.pdf/ })).toBeVisible();
  assert.ok(requests.some(r => r.params.page === '1' && r.params.size === '20'));
  await page.getByLabel('Số dòng mỗi trang').selectOption('10');
  await expect(page.getByText('Trang 1 / 3')).toBeVisible();
  await search('filename', 'Hướng dẫn');
  await expect(page.getByRole('row', { name: /Hướng dẫn.pdf/ })).toBeVisible();
  await search('ocr', term);
  await button('Mở văn bản OCR').click();
  await expect(page.locator('pre')).toHaveText(ocr);
  await button('Sửa văn bản OCR').click();
  const changed = 'Mở cửa\n\n' + term + '  ';
  await editDialog.getByLabel('Nội dung OCR').fill(changed);
  await button('Lưu văn bản OCR').click();
  await expect(page.locator('.mar-toast').filter({ hasText: 'đang được xử lý' })).toBeVisible();
  await expect(editDialog.getByLabel('Nội dung OCR')).toHaveValue(changed);
  await button('Lưu văn bản OCR').click();
  await expect(page.getByText('revision-1', { exact: true })).toBeVisible();
  await expect(page.getByText('Đang xử lý', { exact: true })).toBeVisible();
  current.status = 'COMPLETED';
  await expect(page.locator('.ai-detail').getByText('Sẵn sàng', { exact: true })).toBeVisible({ timeout: 9000 });
  assert.equal(ocr, changed);

  await button('Về kho dữ liệu AI').click();
  await search('chunks', term);
  await button('Mở đoạn').click();
  await expect(page.getByText('Đoạn 2', { exact: true })).toBeVisible();
  await button('Xem tất cả các đoạn').click();
  await expect(page.getByText('Đoạn 1', { exact: true })).toBeVisible();
  await page.getByLabel('Tìm đoạn trong tài liệu này').fill(term);
  await button('Tìm đoạn').click();
  await expect(page.getByText('Đoạn 1', { exact: true })).toHaveCount(0);
  await button('Sửa đoạn').click();
  await editDialog.getByLabel('Nội dung đoạn').fill('Đã sửa một đoạn');
  await button('Lưu đoạn').click();
  await expect(page.getByText('revision-2', { exact: true })).toBeVisible();
  assert.deepEqual(chunks.map(c => c.content), ['Mở cửa', 'Đã sửa một đoạn']);
  assert.deepEqual(requests.filter(r => r.path === root + '/chunks/search').map(r => r.params.documentId), [undefined, 'revision-1']);

  await button('Thay tệp nguồn').click();
  await page.getByLabel('Tệp nguồn mới').setInputFiles(file('thay-the.DOC'));
  await button('Thay tệp nguồn').click();
  await expect(page.getByRole('heading', { name: 'thay-the.DOC' })).toBeVisible();
  await button('Chạy lại xử lý').click();
  await expect(page.locator('.ai-detail').getByText('Sẵn sàng', { exact: true })).toBeVisible();
  await button('Các đoạn (chunk)').click();
  await button('Xóa đoạn').click();
  await editDialog.getByRole('button', { name: 'Hủy', exact: true }).click();
  assert.ok(!requests.some(r => r.method === 'DELETE'));
  await button('Xóa đoạn').click();
  await button('Xác nhận').click();
  await expect(page.getByText('Tài liệu chưa có đoạn nào.')).toBeVisible();
  await button('Trạng thái').click();
  await button('Xóa tài liệu').click();
  await button('Xác nhận').click();
  await expect(page.getByText('Không có kết quả phù hợp.')).toBeVisible();
  await button('Xóa bộ lọc').click();
  await expect(page.getByText('20 tài liệu', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await button('+ Thêm dữ liệu cho AI').click();
  await page.getByLabel('Tài liệu', { exact: true }).setInputFiles(file('nguon.doc'));
  await button('Tải tài liệu lên AI').click();
  await expect(page.getByRole('heading', { name: 'nguon.doc' })).toBeVisible();
  await expect(page.getByText('uploaded', { exact: true })).toBeVisible();

  chunkApiAvailable = false;
  await button('Các đoạn (chunk)').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Máy chủ này chưa hỗ trợ thao tác trên từng đoạn' })).toBeVisible();
  await button('Văn bản OCR').click();
  await expect(page.locator('pre')).toHaveText(term);
  await button('Về kho dữ liệu AI').click();
  await search('chunks', term);
  await button('Tìm trong văn bản OCR').click();
  await button('Mở văn bản OCR').click();
  await expect(page.locator('pre')).toHaveText(term);
  assert.deepEqual(errors, []);
  console.log('PASS all 13 knowledge endpoints through Voice & Scripts, revision tracking and the OCR fallback on servers without chunk APIs (mock API).');
} finally {
  await browser.close();
}
