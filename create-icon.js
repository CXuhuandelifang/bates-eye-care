// 生成应用图标 (256x256 PNG → ICO)
// 使用纯 JavaScript 生成一个绿色护眼主题图标

const fs = require('fs');
const path = require('path');

// 创建一个简单的 256x256 PNG 图标
// 绿色圆形背景 + 眼睛图案
function createPNG(size) {
  // PNG 文件结构
  const width = size;
  const height = size;

  // 创建像素数据 (RGBA)
  const pixels = Buffer.alloc(width * height * 4);

  const cx = width / 2;
  const cy = height / 2;
  const radius = width * 0.42;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist <= radius) {
        // 绿色渐变圆形背景
        const t = dist / radius;
        const r = Math.round(45 + t * 30);  // 45-75
        const g = Math.round(140 - t * 40); // 140-100
        const b = Math.round(30 + t * 10);  // 30-40

        pixels[idx] = r;
        pixels[idx + 1] = g;
        pixels[idx + 2] = b;
        pixels[idx + 3] = 255;

        // 眼睛形状 (白色椭圆)
        const eyeW = radius * 0.6;
        const eyeH = radius * 0.35;
        const eyeDist = Math.sqrt((dx / eyeW) ** 2 + (dy / eyeH) ** 2);

        if (eyeDist <= 1) {
          // 白色眼白
          pixels[idx] = 255;
          pixels[idx + 1] = 255;
          pixels[idx + 2] = 255;
          pixels[idx + 3] = 255;

          // 绿色虹膜
          const irisR = radius * 0.18;
          const irisDist = Math.sqrt(dx * dx + dy * dy);
          if (irisDist <= irisR) {
            pixels[idx] = 74;
            pixels[idx + 1] = 124;
            pixels[idx + 2] = 35;
            pixels[idx + 3] = 255;

            // 黑色瞳孔
            const pupilR = radius * 0.08;
            if (irisDist <= pupilR) {
              pixels[idx] = 20;
              pixels[idx + 1] = 20;
              pixels[idx + 2] = 20;
              pixels[idx + 3] = 255;
            }

            // 高光
            const hlx = dx + radius * 0.05;
            const hly = dy + radius * 0.05;
            const hlDist = Math.sqrt(hlx * hlx + hly * hly);
            if (hlDist <= radius * 0.04) {
              pixels[idx] = 255;
              pixels[idx + 1] = 255;
              pixels[idx + 2] = 255;
              pixels[idx + 3] = 255;
            }
          }
        }
      } else if (dist <= radius + 2) {
        // 抗锯齿边缘
        const alpha = Math.max(0, Math.round(255 * (1 - (dist - radius) / 2)));
        pixels[idx] = 45;
        pixels[idx + 1] = 140;
        pixels[idx + 2] = 30;
        pixels[idx + 3] = alpha;
      } else {
        // 透明背景
        pixels[idx] = 0;
        pixels[idx + 1] = 0;
        pixels[idx + 2] = 0;
        pixels[idx + 3] = 0;
      }
    }
  }

  return encodePNG(width, height, pixels);
}

function encodePNG(width, height, pixels) {
  const zlib = require('zlib');

  // 添加 filter byte (0 = None) 到每一行
  const rawData = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    rawData[y * (width * 4 + 1)] = 0; // filter: none
    pixels.copy(rawData, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(rawData);

  // Build PNG file
  const chunks = [];

  // Signature
  chunks.push(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

  // IHDR
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  chunks.push(createChunk('IHDR', ihdr));

  // IDAT
  chunks.push(createChunk('IDAT', compressed));

  // IEND
  chunks.push(createChunk('IEND', Buffer.alloc(0)));

  return Buffer.concat(chunks);
}

function createChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);

  const typeBuffer = Buffer.from(type, 'ascii');
  const crcData = Buffer.concat([typeBuffer, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcData));

  return Buffer.concat([length, typeBuffer, data, crc]);
}

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function createICO(pngBuffers) {
  // ICO 文件格式
  const numImages = pngBuffers.length;
  const headerSize = 6 + numImages * 16;

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);     // reserved
  header.writeUInt16LE(1, 2);     // type: ICO
  header.writeUInt16LE(numImages, 4);

  const entries = [];
  const sizes = [256, 48, 32, 16];
  let offset = headerSize;

  for (let i = 0; i < numImages; i++) {
    const entry = Buffer.alloc(16);
    const size = sizes[i] || 256;
    entry[0] = size === 256 ? 0 : size; // width (0 = 256)
    entry[1] = size === 256 ? 0 : size; // height
    entry[2] = 0;  // color palette
    entry[3] = 0;  // reserved
    entry.writeUInt16LE(1, 4);  // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(pngBuffers[i].length, 8);  // size
    entry.writeUInt32LE(offset, 12);  // offset
    offset += pngBuffers[i].length;
    entries.push(entry);
  }

  return Buffer.concat([header, ...entries, ...pngBuffers]);
}

// 生成多尺寸图标
console.log('生成应用图标...');
const png256 = createPNG(256);
const png48 = createPNG(48);
const png32 = createPNG(32);
const png16 = createPNG(16);

// 保存 PNG (electron-builder 也可以用)
fs.writeFileSync(path.join(__dirname, 'icon.png'), png256);
console.log('  ✓ icon.png (256x256)');

// 保存 ICO
const ico = createICO([png256, png48, png32, png16]);
fs.writeFileSync(path.join(__dirname, 'icon.ico'), ico);
console.log('  ✓ icon.ico (多尺寸)');

console.log('图标生成完成！');
