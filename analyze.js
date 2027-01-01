const fs = require('fs');
const zlib = require('zlib');
// 简易 PNG 解码（只读未压缩的 RGBA 或过滤后的 IDAT，用 zlib 解压 + 处理 filter）
function decodePNG(file) {
  const buf = fs.readFileSync(file);
  const sig = buf.slice(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') throw new Error('not png');
  let pos = 8, w = 0, h = 0, bitDepth, colorType, idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.slice(pos + 4, pos + 8).toString('ascii');
    const data = buf.slice(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = w * bpp;
  const px = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  let offset = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[offset]; offset++;
    const line = raw.slice(offset, offset + stride); offset += stride;
    const recon = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? recon[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      switch (f) {
        case 0: break;
        case 1: v += a; break;
        case 2: v += b; break;
        case 3: v += (a + b) >> 1; break;
        case 4: { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); break; }
      }
      recon[i] = v & 0xff;
    }
    for (let i = 0; i < stride; i++) px[y * stride + i] = recon[i];
    if (bpp === 3) for (let i = 0; i < w; i++) { const s = y * stride + i * 3; px.fill(255, y * stride + w * 3 + i * 4 - 1, y * stride + w * 3 + i * 4); }
    prev = recon;
  }
  return { w, h, px };
}
const img = decodePNG('G:/New RuiHub/preview-card.png');
const { w, h, px } = img;
function at(x, y) {
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  const i = (y * w + x) * 4;
  return [px[i], px[i+1], px[i+2]];
}
// 采样：卡片A大致在 x=60,y=210 附近（窗口760x420，p-10=40，卡片160x140，两个卡片各占区域）
console.log('size', w + 'x' + h);
console.log('bg-l(60,20)=' + at(60,20).join(','));
console.log('cardA-center(100,200)=' + at(100,200).join(','));
console.log('cardA-edge(70,190)=' + at(70,190).join(','));
// 全图统计偏色柱状（用于判断彩色是否出现在边缘区域）
let colorful = 0;
for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
  const c = at(x, y); if (!c) continue;
  const max = Math.max(c[0],c[1],c[2]), min = Math.min(c[0],c[1],c[2]);
  if (max - min > 40 && max > 90) colorful++;
}
console.log('colorful-samples:', colorful);