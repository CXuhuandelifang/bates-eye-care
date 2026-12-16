const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

// Use a separate profile so this can run alongside the installed app.
fs.mkdirSync('.tmp', { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.resolve('.tmp','charts-')));
const base = process.env.PACKAGED ? path.resolve('dist/win-unpacked/resources/app.asar') : path.resolve('.');
require(path.join(base, 'main.js'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const manual = process.argv.includes('--manual');
setTimeout(() => app.exit(2), manual ? 240000 : 30000);

app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0];
  const content = win.webContents;
  await new Promise(resolve => content.once('did-finish-load', resolve));
  const run = js => content.executeJavaScript(js);
  const drag = () => run(`['.brand','.titlebar'].map(s=>getComputedStyle(document.querySelector(s)).webkitAppRegion)`);
  await run(`document.title = '贝兹护眼 · 训练表回归验证';
    document.querySelector('[data-page=exercises]').click();
    document.getElementById('open-snellen-chart').scrollIntoView({block:'center'});`);
  await wait(350);
  assert.deepEqual(await drag(), ['drag','drag']);
  const y = await run("document.querySelector('.content').scrollTop");
  for (const name of ['snellen', 'presbyopia']) {
    for (const method of ['button', 'escape', 'pdf-escape']) {
      const opener = 'open-' + name + '-chart';
      const back = name + '-close';
      await run("document.getElementById('" + opener + "').click()");
      await wait(450);
      assert.equal(await run("document.activeElement.id"),back);
      assert.deepEqual(await drag(), ['no-drag','no-drag']);
      assert.equal(await run("document.querySelectorAll('dialog:modal').length"), 1);
      const el = await run("document.getElementById('" + back + "').getBoundingClientRect().toJSON()");
      assert.equal(await run("document.elementFromPoint(" + (el.x + el.width/2) + "," + (el.y + el.height/2) + ").id"),back);
      console.log(name,method,'ready');
      if (manual) {
        // For OS-level pointer testing, wait for the person running the test.
        while (await run("!!document.querySelector('dialog[open]')")) await wait(150);
        await wait(650);
      } else if (method === 'button') {
        await run("document.getElementById('" + back + "').click()");
      } else {
        if (method === 'pdf-escape') {
          // Click inside the PDF before pressing Escape to exercise plugin focus.
          for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
            content.sendInputEvent({ type, x: 125, y: 386, button: 'left', clickCount: 1 });
          }
          await wait(300);
          assert.equal(await run("document.activeElement.tagName"), 'EMBED');
        }
        content.sendInputEvent({type:'keyDown',keyCode:'Escape'});
        content.sendInputEvent({type:'keyUp',keyCode:'Escape'});
      }
      await wait(200);
      assert.equal(await run("document.querySelector('dialog[open]') === null"),true);
      assert.equal(await run("document.activeElement.id"),opener);
      assert.equal(await run("document.querySelector('.content').scrollTop"),y);
      assert.deepEqual(await drag(), ['drag','drag']);
      console.log(name,method,'PASS');
    }
  }
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
