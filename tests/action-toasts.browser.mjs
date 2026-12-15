import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5175';
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const now = new Date('2026-12-10T03:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 30_000));
  await page.goto(`${base}/login`);
  const form = page.getByRole('button', { name: 'Đăng nhập', exact: true });
  await form.waitFor();
  const loginPosition = await form.boundingBox();

  const show = (kind, title, detail) => page.evaluate(async ([type, message, description]) => {
    const { toast } = await import('/src/shared/notifications/toast.js');
    toast[type](message, description);
  }, [kind, title, detail]);
  await show('success', 'Đã lưu ca', 'Ca chiều · Nhân viên 1');
  const viewport = page.getByRole('region', { name: 'Thông báo thao tác' });
  const success = viewport.getByRole('status');
  await expect(success).toContainText('Đã lưu ca');
  assert.deepEqual(await form.boundingBox(), loginPosition, 'A toast must not move page content');
  const floating = await viewport.boundingBox();
  assert.equal(floating.width, 260);
  assert.ok(Math.abs(1100 - floating.x - floating.width - 16) < 1);
  assert.ok(Math.abs(760 - floating.y - floating.height - 16) < 1, 'Toast must be pinned near the bottom');
  const receivesClicks = await success.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    return !!document.elementFromPoint(bounds.x + 5, bounds.y + 5)?.closest('.mar-toast');
  });
  assert.equal(receivesClicks, false, 'Toast copy must let page clicks through');
  await page.clock.runFor(3990);
  await expect(success).toBeVisible();
  await page.clock.runFor(15);
  await expect(viewport).toHaveCount(0);

  // The browser top layer must keep the toast clickable when a native modal is open.
  await page.evaluate(() => {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', 'Biểu mẫu thử nghiệm');
    dialog.textContent = 'Đang chỉnh sửa';
    document.body.append(dialog);
    dialog.showModal();
  });
  const dialog = page.getByRole('dialog', { name: 'Biểu mẫu thử nghiệm' });
  await show('error', 'Không thể lưu ca', 'Nhân viên trùng giờ trực.');
  const danger = dialog.locator('.mar-toast-error');
  await expect(danger.getByRole('alert')).toContainText('Nhân viên trùng giờ trực.');
  const close = danger.getByRole('button', { name: 'Đóng thông báo' });
  const hit = await close.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
  });
  assert.equal(hit, true, 'Native dialogs must not obscure the toast or its close button');
  await danger.hover({ force: true });
  await page.clock.runFor(6100);
  await expect(danger).toBeVisible();
  await page.mouse.move(20, 20);
  await page.clock.runFor(5900);
  await expect(danger).toBeVisible();
  await page.clock.runFor(110);
  await expect(danger).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.evaluate(node => { node.close(); node.remove(); });

  await page.setViewportSize({ width: 390, height: 740 });
  await page.evaluate(async () => {
    const { toast } = await import('/src/shared/notifications/toast.js');
    for (const message of ['Đã tạo', 'Đã sửa', 'Đã xóa', 'Đã xử lý', 'Đã xử lý']) toast.success(message);
  });
  const stack = viewport.locator('.mar-toast');
  await expect(stack).toHaveCount(3);
  const mobile = await viewport.boundingBox();
  assert.ok(Math.abs(740 - mobile.y - mobile.height - 16) < 1, 'Mobile toast stack must be pinned near the bottom');
  assert.ok(Math.abs(390 - mobile.x - mobile.width - 16) < 1);
  await stack.first().getByRole('button', { name: 'Đóng thông báo' }).click();
  await expect(stack.filter({ hasText: 'Đã xử lý' })).toHaveCount(1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('Action toasts: fixed overlay, modal layer, timings, hover, close and mobile stacking passed.');
} finally {
  await browser.close();
}
