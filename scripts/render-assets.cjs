// Regenerate both bundled graphics locally with the same Electron runtime as the app.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const page = (number, draw) => `<section>
  <header>贝兹护眼　 /　 双圆点观察卡　　　　　　　　　0${number}　/　02</header>
  <h1>${number === 1 ? '圆点与圆环' : '成对图形'}</h1>
  <p>每行左右各有一个图案。按自己的节奏观察，感到不适时请停止。</p>
  <svg viewBox="0 0 460 540" width="100%">${[0,1,2,3].map(i =>
    [230 - (42 + i * 13), 230 + (42 + i * 13)].map(x =>
      `<g transform="translate(${x}, ${65 + i * 134})" fill="#172b27">${draw(i)}</g>`
    ).join('')).join('')}</svg>
  <footer>仅供休息时观察使用　 ·　 不用于测量视力或诊断</footer>
</section>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false});
  const html = `<!doctype html><meta charset="utf-8"><title>双圆点观察卡</title>
    <style>
      @page {size:A4; margin:0} body {margin:0; font:11pt "Microsoft YaHei",sans-serif; color:#183d35}
      section {padding:19mm 22mm 0} section+section {break-before:page}
      header,footer {color:#477467; font-size:10pt; border-bottom:1px solid #98b4a7; padding-bottom:12px}
      h1 {font-size:26pt; margin:24px 0 0} p {margin:10px 0 0} footer {text-align:center}
    </style>
    ${page(1,i => `<circle r="${12-i*2}"/><circle r="${24+i*3}" stroke="#172b27" stroke-width="2" fill="none"/>`)}
    ${page(2,i => ['<rect x="-15" y="-15" width="30" height="30"/>','<path d="M0 -21L21 0L0 21L-21 0Z"/>',
      '<path d="M0 -21L20 15H-20Z"/>','<path d="M-4 -18H4V-4H18V4H4V18H-4V4H-18V-4H-4Z"/>'][i] + '<circle fill="white" r="3"/>')}`;
  await win.loadURL('data:text/html;charset=UTF-8,' + encodeURIComponent(html));
  const pdf = await win.webContents.printToPDF({ preferCSSPageSize:true, printBackground:true, displayHeaderFooter:false });
  fs.writeFileSync(path.join(root,'presbyopia_chart.pdf'),pdf);
  const script = fs.readFileSync(path.join(root,'landscape.js'),'utf8');
  const jpg = await win.webContents.executeJavaScript(`(() => {
    ${script}
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = (3840/scale) + 'px';
    canvas.style.height = (2160/scale) + 'px';
    document.body.appendChild(canvas);
    paintLandscape(canvas);
    return canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
  })()`);
  fs.mkdirSync(path.join(root,'wallpapers'),{recursive:true});
  fs.writeFileSync(path.join(root,'wallpapers','landscape.jpg'),Buffer.from(jpg,'base64'));
  app.quit();
}).catch(error => {console.error(error); app.exit(1);});
