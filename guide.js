(function () {
  // Illustration paths are local constants. Plan names are always plain text.
  const face = '<path d="M37 33c0-26 46-26 46 0v12c0 14-14 24-23 24S37 59 37 45Z M48 65v9L25 83m47-18v9l23 9M55 56q5 3 10 0"/>';
  const closed = '<path d="M43 41q5 5 11 0m12 0q5 5 11 0"/>';
  const palm = '<path fill="#d1e7d9" d="M29 66 20 50q-2-6 3-4l7 8-6-22q0-4 4-2l6 14-3-20q1-4 4-1l4 19V21q2-4 4 0l1 21 4-16q4-3 4 2l-2 26-6 13v13H29Z"/>';
  const pair = '<g class="left">' + palm + '</g><g transform="translate(120 0) scale(-1 1)"><g class="left">' + palm + '</g></g>';
  const view = '<path fill="#d6e7d9" d="m37 57 23-32 12 17 9-10 22 25Z"/><path d="m54 34 6 4 5-5 M14 68h94M25 52V33m-8 9 8-18 8 18Z"/><circle cx="85" cy="19" r="6" fill="#f5b583" stroke="none"/>';
  const target = '<path d="M23 25v-9h12m50 0h12v9M23 63v9h12m50 0h12v-9"/><circle cx="60" cy="44" r="19" opacity=".35"/><circle class="spot" cx="60" cy="44" r="7" fill="#397564"/>';
  const images = {
    relax: face + closed + '<path class="down" d="M22 41v20l-6-6m6 6 6-6m70-14v20l-6-6m6 6 6-6"/>',
    closed: face + closed,
    blink: '<g class="lid"><path d="M15 45Q60-7 105 45Q60 97 15 45Z"/><circle cx="60" cy="45" r="15" fill="#bedcc9"/><circle cx="60" cy="45" r="6" fill="#316b5e"/></g><path d="m32 20-5-7m33 0V5m28 15 5-7"/>',
    hands: pair,
    cover: face + closed + pair,
    sway: '<g class="tilt">' + face + closed + '</g><path d="M26 47Q20 33 29 19l-10 2m10-2 2 9m63 19q6-14-3-28l10 2m-10-2-2 9"/>',
    point: target, shift: target,
    far: view, near: palm + '<circle cx="41" cy="21" r="13" stroke-dasharray="3 5"/>',
    alternate: view + '<g class="depth"><circle cx="37" cy="57" r="10" fill="#efb98e"/><circle cx="37" cy="57" r="3" fill="#285448"/></g>',
    shade: '<circle cx="70" cy="30" r="16" fill="#ffd7a3"/><path d="M71 6V1m24 30h9m-17-18 6-6M25 68a13 13 0 0 1 1-26 21 21 0 0 1 41-1 14 14 0 0 1 19 8 10 10 0 0 1 1 19Z" fill="#eef7ed"/>'
  };
  const overlay = document.createElement('section');
  overlay.id = 'rest-guide';
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', '休息练习');
  overlay.innerHTML = `
    <canvas class="scenery" aria-hidden="true"></canvas>
    <div class="rest-copy">
      <div class="rest-source"></div>
      <div class="rest-label"><b></b><span></span></div>
      <div class="rest-time"></div>
      <div class="rest-progress"></div>
      <svg viewBox="0 0 120 90" class="rest-action" aria-hidden="true"></svg>
      <h1 aria-live="polite"></h1><p></p>
    </div>
    <div class="rest-esc" role="status"></div>`;
  document.body.appendChild(overlay);
  const find = selector => overlay.querySelector(selector);
  const hint = find('.rest-esc');
  const icon = find('svg');
  let lastStep;
  function render({ seconds, rest }) {
    if (!rest) { overlay.hidden = true; lastStep = null; return; }
    if (overlay.hidden) {
      overlay.hidden = false;
      paintLandscape(find('canvas'));
    }
    const step = Training.stepAt(rest.exercise, rest.duration, seconds);
    const id = rest.end + '/' + rest.exercise + '/' + step.index;
    if (id !== lastStep) {
      lastStep = id;
      find('.rest-source').textContent = rest.planId ? rest.planName + ' · 第 ' + rest.day + ' 天 · 第 ' + (rest.index + 1) + ' 项' : '自由轮换';
      find('.rest-label b').textContent = Training.exercises[rest.exercise].name;
      find('.rest-label span').textContent = '第 ' + (step.index + 1) + ' / ' + step.count + ' 步';
      find('.rest-progress').innerHTML = '<i></i>'.repeat(step.count);
      icon.dataset.action = step.action;
      icon.innerHTML = images[step.action];
      find('h1').textContent = step.title;
      find('p').textContent = step.tip;
    }
    overlay.querySelectorAll('i').forEach((el, i) => {
      el.style.setProperty('--fill', Math.max(0, Math.min(1, step.progress - i)) * 100 + '%');
    });
    find('.rest-time').textContent = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
    if (hint.dataset.confirm !== String(rest.confirm)) {
      hint.dataset.confirm = rest.confirm;
      hint.innerHTML = rest.confirm ? '再按一次 <kbd>Esc</kbd> 退出本次休息' : '连续按两次 <kbd>Esc</kbd> 可提前退出';
    }
  }
  if (window.restAPI) window.restAPI.onState(render);
  else window.renderRestPreview = render;
})();
