// Create a lossless PNG at the same resolution as the saved map metadata.
export async function mapImage(page, width, height, obstacles = []) {
  const url = await page.evaluate(({ width, height, obstacles }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fefefe';
    ctx.fillRect(0, 0, width, height);
    for (const [x, y, w, h, color] of obstacles) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }
    return canvas.toDataURL('image/png');
  }, { width, height, obstacles });
  return Buffer.from(url.split(',')[1], 'base64');
}
