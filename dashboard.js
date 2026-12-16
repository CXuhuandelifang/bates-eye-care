const icons = {
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  eye: 'M2 12Q12-3 22 12Q12 27 2 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  timer: 'M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0M10 2h4m-2 0v3m6 3 2-2m-8 8 3-4',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  chart: 'M3 3v16q0 2 2 2h16M8 16v-5m5 5V5m5 11V8',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  focus: 'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  image: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l6-6 4 4 3-3 5 5M17 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  settings: 'M10 2h4l.8 2.5 2 .9 2.5-.8 2 3.5-1.8 2V14l1.8 2-2 3.5-2.5-.9-2 .9L14 22h-4l-.8-2.5-2-.9-2.5.9-2-3.5 1.8-2v-4L2.7 8l2-3.5 2.5.9 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  minus: 'M5 12h14', square: 'M5 5h14v14H5Z', close: 'M6 6l12 12M6 18 18 6',
  cup: 'M3 9h14v5q0 5-5 5H8q-5 0-5-5ZM17 10h2a3 3 0 0 1 0 6h-2M6 3v2m4-3v3m4-2v2M3 22h15',
  pause: 'M9 6v12m6-12v12', play: 'M7 5v14l11-7Z', right: 'm9 6 6 6-6 6',
  reset: 'M3 11a9 9 0 1 1 2 7M3 5v6h6',
  ink: 'M12 2c-1.6 4-7.5 8.3-7.5 13a7.5 7.5 0 0 0 15 0C19.5 10.3 13.6 6 12 2ZM8 15q.4 3 3 3.5',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 12l2.5 2.5 5-5',
  blink: 'M2 11q10 11 20 0M5 14l-2 3m6-1-1 4m7-4 1 4m3-6 2 3M4 7Q12 2 20 7',
  mountain: 'M1 19 9 6l8 13ZM13 12l3-4 7 11h-6m-11-8 3 1 2-2M20 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  palm: 'M7 14V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7q0 7-6 7-4 0-6-3l-4-6q0-2 2-1Z'
};

function putIcon(el, name) {
  el.querySelector('svg')?.remove();
  el.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[name] + '"/></svg>');
}
document.querySelectorAll('[data-icon]').forEach(el => putIcon(el, el.dataset.icon));
document.querySelectorAll('[data-open]').forEach(el => el.onclick = () =>
  document.querySelector('[data-page="' + el.dataset.open + '"]').click());
document.querySelectorAll('[data-quick]').forEach(el => el.onclick = () => startExercise(el.dataset.quick));
document.getElementById('home-toggle').onclick = () => sendReminderCommand('toggle');
document.getElementById('home-reset').onclick = () => sendReminderCommand('reset');
document.getElementById('rest-now').onclick = () => sendReminderCommand('rest');

function updateDashboard(state) {
  const btn = document.getElementById('home-toggle');
  const label = document.getElementById('home-status');
  label.textContent = state.rest ? '休息中' : state.running ? '距离下次休息' : state.paused ? '计时已暂停' : state.limited ? '今日计划提醒已达上限' : '自动提醒已关闭';
  label.parentNode.classList.toggle('idle', !state.running);
  btn.title = state.running ? '暂停计时' : state.paused ? '继续计时' : '开始计时';
  const icon = state.running ? 'pause' : 'play';
  if (btn.dataset.icon !== icon) {
    putIcon(btn, icon);
    btn.dataset.icon = icon;
  }
}

(function initInk() {
  const input = document.getElementById('ink-switch');
  const note = document.getElementById('ink-note');
  const api = window.electronAPI;
  function render({ enabled, desktop, restoreFailed }) {
    input.checked = enabled;
    input.disabled = false;
    document.documentElement.classList.toggle('ink', enabled);
    note.textContent = restoreFailed ? '桌面颜色恢复失败，请检查系统设置'
      : enabled ? desktop ? '桌面已切换为黑白灰度' : '系统不支持，仅应用内生效'
      : api ? '将整个桌面切换为黑白灰度' : '浏览器预览仅当前页面生效';
  }
  if (api) {
    api.onInkState(render);
    api.inkState().then(render).catch(() => { note.textContent = '水墨屏暂不可用'; });
  } else render({ enabled: false });
  input.onchange = async () => {
    input.disabled = true;
    try { render(api ? await api.setInk(input.checked) : { enabled: input.checked }); }
    catch {
      input.checked = !input.checked;
      input.disabled = false;
      note.textContent = '切换失败，请重试';
    }
  };
})();
