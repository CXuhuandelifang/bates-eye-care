const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

fs.mkdirSync('.tmp', {recursive:true});
app.setPath('userData', fs.mkdtempSync(path.resolve('.tmp','speech-test-')));
const base = process.env.PACKAGED ? path.resolve('dist/win-unpacked/resources/app.asar') : path.resolve('.');
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
setTimeout(() => app.exit(2), 50000);
require(path.join(base,'main.js'));

app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0];
  // Test decoding and real media playback without changing the system volume.
  win.webContents.setAudioMuted(true);
  const run = js => win.webContents.executeJavaScript(js);
  const click = id => run('document.getElementById(' + JSON.stringify(id) + ').click()');
  const load = async () => {
    await new Promise(resolve => win.webContents.once('did-finish-load', resolve));
    await wait(400);
    await run(`{
      window.played = [];
      const player = document.getElementById('voice-player');
      player.addEventListener('playing', () => played.push([player.src.split('/').pop(), Date.now(), player.volume]));
      true;
    }`);
  };
  const escape = async () => {
    const rest = BrowserWindow.getAllWindows().find(w => w !== win && w.isFocused());
    assert.ok(rest);
    for (let i=0; i<2; i++) {
      rest.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});
      if (!rest.isDestroyed()) rest.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
      await wait(110);
    }
    assert.equal(BrowserWindow.getAllWindows().length,1);
  };
  await load();
  await run(`document.querySelector('[data-page=settings]').click()`);
  await wait(300);
  const settings = await win.webContents.capturePage();
  fs.writeFileSync('.tmp/voice-settings.png',settings.toPNG());
  await run(`{
    for (const [id,v] of [['setting-voice-volume',37],['setting-break',20]]) {
      const field=document.getElementById(id);
      field.value=v;
      field.dispatchEvent(new Event('change'));
    }
    true;
  }`);
  await click('voice-preview');
  await wait(550);
  console.log('preview',await run('played'));
  assert.deepEqual(await run('played.map(c=>c[0])'),['3.wav']);
  await click('voice-preview');
  await wait(650);
  assert.equal(await run('played.length'),1);
  await click('setting-voice');
  await wait(300);
  win.webContents.reload();
  await load();
  assert.deepEqual(await run('[document.getElementById("setting-voice").checked, document.getElementById("voice-player").volume]'),[false,.37]);
  await click('setting-force');
  await wait(700);
  assert.equal(await run('played.length'),0);
  await escape();
  await click('setting-force');
  await click('setting-voice');
  await wait(350);
  await click('setting-force');
  await wait(500);
  assert.equal(await run('document.getElementById("voice-player").paused'),false);
  await escape();
  assert.equal(await run('document.getElementById("voice-player").paused'),true);
  assert.equal(await run('readBreaks().count || 0'),0);
  assert.deepEqual(await run('played.map(c=>c[0])'),['start.wav']);
  win.webContents.reload();
  await load();
  win.hide();
  await run('electronAPI.reminderCommand("rest")');
  await wait(21700);
  const played = await run('played');
  console.log('hidden',played);
  assert.deepEqual(played.map(c=>c[0]),['start.wav','10.wav','5.wav','4.wav','3.wav','2.wav','1.wav','done.wav']);
  assert.ok(played.every(c=>c[2]===.37));
  for(let i=3;i<played.length;i++) assert.ok(Math.abs(played[i][1]-played[i-1][1]-1000)<400);
  assert.equal(await run('readBreaks().count'),1);
  assert.equal(await run('document.getElementById("voice-player").ended'),true);
  console.log('VOICE PASS');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
