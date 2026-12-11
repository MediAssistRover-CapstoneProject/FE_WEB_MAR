export async function openMapPanel(page, name) {
  const tab = page.getByRole('group', { name: 'Chọn bảng công cụ' }).getByRole('button', { name, exact: true });
  if (await tab.getAttribute('aria-pressed') !== 'true') await tab.click();
}

export async function selectMapObject(page, row) {
  await openMapPanel(page, 'Đối tượng');
  const group = row.locator('xpath=ancestor::details[1]');
  if (await group.getAttribute('open') === null) await group.locator('summary').click();
  await row.click();
}

export async function applyMapPresentation(page) {
  await page.getByRole('button', { name: 'Áp dụng bản đồ', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận áp dụng', exact: true }).click();
}
