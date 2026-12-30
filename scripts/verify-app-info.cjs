// Exercise both the development build and the packaged Windows resources.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

fs.mkdirSync('.tmp', { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.resolve('.tmp', 'info-')));
const base = path.resolve(process.env.PACKAGED ? 'dist/win-unpacked/resources/app.asar' : '.');
const expected = require('../package.json');
require(path.join(base, 'main.js'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
setTimeout(() => app.exit(2), 30000);

app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0];
  const content = win.webContents;
  await new Promise(resolve => content.once('did-finish-load', resolve));
  const run = js => content.executeJavaScript(js);
  const shot = async name => fs.writeFileSync(path.resolve('.tmp', name + '.png'), (await content.capturePage()).toPNG());
  for (const [width, height] of [[1080,780],[800,600]]) {
    win.setSize(width,height);
    await run("document.querySelector('.sidebar-item[data-page=home]').click()");
    await wait(450);
    const info = await run(`(() => {
      const sidebar = document.querySelector('.sidebar');
      const summary = document.getElementById('app-summary');
      return {
        version: summary.querySelector('[data-app-version]').innerText,
        author: summary.querySelector('[data-app-author]').innerText,
        fits: summary.getBoundingClientRect().height > 0 &&
          sidebar.scrollHeight <= sidebar.clientHeight && sidebar.scrollWidth <= sidebar.clientWidth
      };
    })()`);
    assert.equal(info.version,'v' + expected.version);
    assert.equal(info.author,expected.author);
    assert.ok(info.fits, 'sidebar must fit ' + width + 'x' + height);
    await shot('info-home-' + width);
    await run("document.getElementById('app-summary').click()");
    await wait(250);
    const details = await run(`(() => {
      const about = document.getElementById('app-about');
      const rect = about.getBoundingClientRect();
      return [document.querySelector('.page.active').id, document.activeElement.id,
        rect.top >= 34 && rect.bottom <= innerHeight && rect.height > 0,
        ...Array.from(about.querySelectorAll('dd'), node => node.innerText)];
    })()`);
    assert.deepEqual(details, ['page-settings', 'app-about', true, info.version, info.author, expected.license]);
    await shot('info-about-' + width);
    console.log(width,height,info,'PASS');
  }
  // The focus mask needs to receive display settings, but no other app capabilities.
  const focusReady = new Promise(resolve => app.once('browser-window-created', (_, focus) => {
    focus.webContents.once('did-finish-load', () => resolve(focus));
  }));
  await run("electronAPI.startFocus({ mode: 'reading', bandHeight: 235, maskOpacity: 0 })");
  const focus = await focusReady;
  await wait(200);
  assert.deepEqual(await focus.webContents.executeJavaScript('Object.keys(window.electronAPI)'), ['onFocusConfig']);
  assert.equal(await focus.webContents.executeJavaScript('cfg.bandHeight'), 235);
  await run('electronAPI.stopFocus()');
  console.log('Focus overlay bridge PASS');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
