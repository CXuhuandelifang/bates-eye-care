const { spawn } = require('node:child_process');
const path = require('node:path');

function createInk(app, onChange) {
  let child;
  let enabled = false;
  let queue = Promise.resolve();
  const state = () => ({ enabled, desktop: !!child && enabled });

  function start() {
    if (process.platform !== 'win32') return;
    return new Promise(resolve => {
      const exe = path.join(app.isPackaged ? process.resourcesPath : __dirname, 'ink.exe');
      const proc = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      proc.stdin.on('error', () => {}); // helper may have already exited
      const timer = setTimeout(() => { proc.stdin.end(); resolve(); }, 5000);
      proc.stdout.once('data', data => {
        clearTimeout(timer);
        if (!proc.stdin.writableEnded && data.toString().startsWith('ready')) child = proc;
        else proc.stdin.end();
        resolve();
      });
      proc.once('error', error => console.error('[ink]', error.message));
      proc.once('close', () => {
        clearTimeout(timer);
        if (proc === child) {
          child = null;
          onChange(state());
        }
        resolve();
      });
    });
  }

  async function change(value) {
    if (value === enabled) return state();
    let restoreFailed = false;
    if (value) await start();
    else if (child) {
      const proc = child;
      child = null;
      restoreFailed = await new Promise(resolve => {
        proc.once('close', code => resolve(code !== 0));
        proc.stdin.end();
      });
    }
    enabled = value;
    return { ...state(), restoreFailed };
  }
  return { state, set(value) { return queue = queue.then(() => change(!!value)); } };
}

module.exports = { createInk };
