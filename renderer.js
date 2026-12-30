// ============ Navigation ============
const sidebarItems = document.querySelectorAll('.sidebar-item');
const pages = document.querySelectorAll('.page');

sidebarItems.forEach(item => {
  item.addEventListener('click', () => {
    document.querySelector('.content').scrollTop = 0;
    const target = item.dataset.page;
    sidebarItems.forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    pages.forEach(p => p.classList.remove('active'));
    document.getElementById(`page-${target}`).classList.add('active');
  });
});

// Use the installed package metadata, also available to the HTTP preview.
async function showAppInfo() {
  const summary = document.getElementById('app-summary');
  const about = document.getElementById('app-about');
  if (!window.electronAPI && location.protocol === 'file:') return;
  const info = window.electronAPI
    ? await window.electronAPI.getAppInfo()
    : await fetch('./package.json').then(response => response.json());
  const author = typeof info.author === 'string' ? info.author : info.author.name;
  document.querySelectorAll('[data-app-version]').forEach(el => el.textContent = 'v' + info.version);
  document.querySelectorAll('[data-app-author]').forEach(el => el.textContent = author);
  document.getElementById('app-license').textContent = info.license;
  summary.hidden = about.hidden = false;
  summary.addEventListener('click', () => {
    document.querySelector('.sidebar-item[data-page="settings"]').click();
    about.focus({ preventScroll: true });
    about.scrollIntoView({ block: 'end' });
  });
}
showAppInfo().catch(error => console.error('[app-info]', error));

// ============ Window Controls ============
document.getElementById('btn-minimize').addEventListener('click', () => {
  if (window.electronAPI) window.electronAPI.minimizeWindow();
});
document.getElementById('btn-maximize').addEventListener('click', () => {
  if (window.electronAPI) window.electronAPI.toggleMaximize();
});
document.getElementById('btn-close').addEventListener('click', () => {
  if (window.electronAPI) window.electronAPI.closeWindow();
});

// ============ Timer ============
let timerSeconds = 25 * 60;
let browserReminderClock = null;
function localDay() {
  return new Date().toLocaleDateString('sv-SE');
}

function readBreaks() {
  try { return JSON.parse(localStorage.getItem('daily-breaks')) || {}; }
  catch { return {}; }
}

function renderToday() {
  const day = localDay();
  const time = document.getElementById('today');
  if (time.dateTime !== day) {
    time.dateTime = day;
    time.querySelector('span').textContent = new Date().toLocaleDateString('zh-CN',
      { month: 'long', day: 'numeric', weekday: 'long' }).replace('星期', '  星期');
  }
  const history = getExerciseHistory().find(entry => entry.date === day);
  const breaks = readBreaks();
  document.getElementById('stat-breaks').textContent = breaks.date === day ? breaks.count : 0;
  document.getElementById('stat-exercises').textContent = history?.count || 0;
  document.getElementById('stat-minutes').textContent = displayMinutes(history?.minutes || 0);
}

function currentSchedule() {
  return Training.schedule(localStorage, localDay(), readSettingsForm().breakDuration);
}

function planReminder(item) {
  Training.countReminder(localStorage, localDay(), item);
  refreshTraining();
}

function restCompleted(item) {
  if (!item || !Training.keys.includes(item.exercise)) return;
  countdownVoice.complete(item);
  const credited = Training.complete(localStorage, localDay(), item);
  recordExerciseSession(item.duration);
  refreshTraining(credited && item.planId ? item : null);
  const date = localDay();
  const stored = readBreaks();
  const count = stored.date === date ? stored.count + 1 : 1;
  localStorage.setItem('daily-breaks', JSON.stringify({ date, count }));
  renderToday();
}

renderToday();
setInterval(() => {
  if (document.getElementById('today').dateTime !== localDay()) {
    renderToday();
    refreshTraining();
  }
}, 1000);

const timerCountdown = document.getElementById('timer-countdown');
const timerStatus = document.getElementById('timer-status');
const timerStartBtn = document.getElementById('timer-start');
const timerResetBtn = document.getElementById('timer-reset');
const nextBreakTime = document.getElementById('next-break-time');

function formatTime(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function updateTimerDisplay() {
  timerCountdown.textContent = formatTime(timerSeconds);
}

function renderReminderState(state) {
  if (!state) return;
  timerSeconds = state.seconds;
  updateDashboard(state);
  countdownVoice.update(state);
  if (state.rest && immersiveTimer) exitImmersive();
  if (!window.electronAPI) {
    if (state.rest) document.querySelector('.chart-page-overlay[open]')?.close();
    window.renderRestPreview(state);
    document.querySelector('.container').inert = !!state.rest;
  }
  updateTimerDisplay();
  nextBreakTime.textContent = formatTime(state.seconds);
  timerStartBtn.textContent = state.running ? '暂停' : state.paused ? '继续' : '开始计时';
  timerStatus.textContent = state.running ? (state.mode === 'auto' ? '自动提醒已开启' : '工作中…') : state.paused ? '已暂停（含后台提醒）' : state.limited ? '今日计划提醒已达上限，可手动练习' : '自动提醒已关闭';
}

function reminderDue(item) {
  triggerShakeReminder();
  if (!window.electronAPI && document.getElementById('setting-notification').checked &&
      typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    const note = new Notification('护眼提醒', {
      body: Training.exercises[item.exercise].name + ' · ' + Training.label(item.duration) + '，点击开始练习。',
      silent: !document.getElementById('setting-sound').checked });
    note.onclick = () => {
      window.focus();
      if (Training.sameItem(item, currentSchedule().next)) sendReminderCommand('rest');
    };
  }
}

async function sendReminderCommand(command, item) {
  try {
    if (window.electronAPI) renderReminderState(await window.electronAPI.reminderCommand(command, item));
    else if (browserReminderClock) {
      const clock = browserReminderClock;
      renderReminderState(command === 'rest' ? clock.startRest(item) : command === 'toggle' ? clock.toggle() : clock.reset());
    }
  } catch (error) { showSettingsError(error); }
}

timerStartBtn.addEventListener('click', () => sendReminderCommand('toggle'));
timerResetBtn.addEventListener('click', () => sendReminderCommand('reset'));

// ============ Exercises ============
const exercises = Training.exercises;

const exerciseList = document.getElementById('exercise-list');
const exerciseGuide = document.getElementById('exercise-guide');
const guideTitle = document.getElementById('guide-title');
const guideStep = document.getElementById('guide-step');
const guideProgress = document.getElementById('guide-progress');
const guideEmoji = document.getElementById('guide-emoji');
const guideText = document.getElementById('guide-text');
const guideBack = document.getElementById('guide-back');
const guideNext = document.getElementById('guide-next');

let currentExercise = null;
let currentStep = 0;

document.querySelectorAll('.exercise-card').forEach(card => {
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      card.click();
    }
  });
  // Skip cards that aren't exercises (e.g. the two vision-chart openers).
  if (!card.dataset.exercise) return;
  card.addEventListener('click', () => {
    startExercise(card.dataset.exercise);
  });
});

function startExercise(key) {
  if (!Training.available(key)) return;
  const match = currentSchedule().pending?.find(slot => slot.exercise === key);
  if (match) return sendReminderCommand('rest', match);
  currentExercise = exercises[key];
  currentStep = 0;
  // Enter immersive meditation mode
  startImmersive(key);
}

// ============ Immersive Meditation Mode ============
// Web Audio API generated ambient sounds — no external assets needed.
let audioCtx = null;
let currentSound = null;   // { name, nodes: [...], stop: fn }
let immersiveTimer = null;
let stepSeconds = 0;
let immersiveEnds = [];

const immersiveOverlay = document.getElementById('immersive-overlay');
const immTitle = document.getElementById('immersive-title');
const immStepLabel = document.getElementById('immersive-step-label');
const immEmoji = document.getElementById('immersive-emoji');
const immCountdown = document.getElementById('immersive-countdown');
const immText = document.getElementById('immersive-text');
const immRingFg = document.getElementById('immersive-ring');
const immClose = document.getElementById('immersive-close');
const immSkip = document.getElementById('immersive-skip');
const soundBtns = document.querySelectorAll('.sound-btn');

const RING_RADIUS = 94;
const RING_CIRC = 2 * Math.PI * RING_RADIUS;
if (immRingFg) {
  immRingFg.setAttribute('stroke-dasharray', RING_CIRC);
  immRingFg.setAttribute('stroke-dashoffset', 0);
}

function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e) {}
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

function stopSound(fadeOutMs = 800) {
  if (!currentSound || !audioCtx) return;
  const now = audioCtx.currentTime;
  const gain = currentSound.masterGain;
  const nodes = currentSound.nodes;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(0.0001, now + fadeOutMs / 1000);
  setTimeout(() => {
    nodes.forEach(n => { try { n.stop && n.stop(); } catch(e) {} try { n.disconnect(); } catch(e) {} });
  }, fadeOutMs + 60);
  currentSound = null;
}

function makeNoiseBuffer(duration = 2, type = 'white') {
  const ctx = ensureAudio();
  const buf = ctx.createBuffer(1, ctx.sampleRate * duration, ctx.sampleRate);
  const data = buf.getChannelData(0);
  if (type === 'white') {
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } else if (type === 'pink') {
    // Paul Kellet pink noise algorithm
    let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886*b0 + w*0.0555179;
      b1 = 0.99332*b1 + w*0.0750759;
      b2 = 0.96900*b2 + w*0.1538520;
      b3 = 0.86650*b3 + w*0.3104856;
      b4 = 0.55000*b4 + w*0.5329522;
      b5 = -0.7616*b5 - w*0.0168980;
      data[i] = (b0+b1+b2+b3+b4+b5+b6+w*0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else if (type === 'brown') {
    let lastOut = 0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * w) / 1.02;
      data[i] = lastOut * 3.5;
    }
  }
  return buf;
}

function playRain() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const nodes = [];
  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 1.2);
  master.connect(ctx.destination);

  const src = ctx.createBufferSource();
  src.buffer = makeNoiseBuffer(3, 'white');
  src.loop = true;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 800;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 5000;

  src.connect(hp).connect(lp).connect(master);
  src.start();
  nodes.push(src, hp, lp, master);

  // Occasional low rumble (distant thunder-ish)
  const rumble = ctx.createBufferSource();
  rumble.buffer = makeNoiseBuffer(4, 'brown');
  rumble.loop = true;
  const rumbleLp = ctx.createBiquadFilter();
  rumbleLp.type = 'lowpass';
  rumbleLp.frequency.value = 200;
  const rumbleGain = ctx.createGain();
  rumbleGain.gain.value = 0.15;
  rumble.connect(rumbleLp).connect(rumbleGain).connect(master);
  rumble.start();
  nodes.push(rumble, rumbleLp, rumbleGain);

  return { nodes, masterGain: master };
}

function playFire() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const nodes = [];
  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(0.4, ctx.currentTime + 1.2);
  master.connect(ctx.destination);

  const src = ctx.createBufferSource();
  src.buffer = makeNoiseBuffer(3, 'pink');
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1200;
  src.connect(lp).connect(master);
  src.start();
  nodes.push(src, lp, master);

  // Occasional crackle bursts via LFO on a gain node
  const crackleSrc = ctx.createBufferSource();
  crackleSrc.buffer = makeNoiseBuffer(2, 'white');
  crackleSrc.loop = true;
  const crackleGate = ctx.createGain();
  crackleGate.gain.value = 0;
  const crackleHp = ctx.createBiquadFilter();
  crackleHp.type = 'highpass';
  crackleHp.frequency.value = 2000;
  crackleSrc.connect(crackleHp).connect(crackleGate).connect(master);
  crackleSrc.start();

  const crackleInterval = setInterval(() => {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    crackleGate.gain.cancelScheduledValues(t);
    crackleGate.gain.setValueAtTime(0, t);
    crackleGate.gain.linearRampToValueAtTime(0.5 + Math.random() * 0.4, t + 0.01);
    crackleGate.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + Math.random() * 0.15);
  }, 180);
  nodes.push(crackleSrc, crackleHp, crackleGate);
  nodes.push({ stop: () => clearInterval(crackleInterval), disconnect: () => {} });

  return { nodes, masterGain: master };
}

function playWaves() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const nodes = [];
  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(0.35, ctx.currentTime + 1.2);
  master.connect(ctx.destination);

  const src = ctx.createBufferSource();
  src.buffer = makeNoiseBuffer(4, 'pink');
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;

  // Slow LFO modulates gain — simulates waves washing in and out
  const swellGain = ctx.createGain();
  swellGain.gain.value = 0.5;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.12;   // ~8s cycle
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.4;
  lfo.connect(lfoGain).connect(swellGain.gain);

  src.connect(lp).connect(swellGain).connect(master);
  src.start(); lfo.start();
  nodes.push(src, lp, swellGain, lfo, lfoGain, master);

  return { nodes, masterGain: master };
}

function playForest() {
  const ctx = ensureAudio();
  if (!ctx) return;
  const nodes = [];
  const master = ctx.createGain();
  master.gain.value = 0;
  master.gain.linearRampToValueAtTime(0.3, ctx.currentTime + 1.2);
  master.connect(ctx.destination);

  // Soft wind base (pink noise, low-passed)
  const wind = ctx.createBufferSource();
  wind.buffer = makeNoiseBuffer(4, 'pink');
  wind.loop = true;
  const windLp = ctx.createBiquadFilter();
  windLp.type = 'lowpass';
  windLp.frequency.value = 600;
  const windGain = ctx.createGain();
  windGain.gain.value = 0.5;
  // Slow LFO on wind gain
  const windLfo = ctx.createOscillator();
  windLfo.frequency.value = 0.08;
  const windLfoGain = ctx.createGain();
  windLfoGain.gain.value = 0.25;
  windLfo.connect(windLfoGain).connect(windGain.gain);
  wind.connect(windLp).connect(windGain).connect(master);
  wind.start(); windLfo.start();
  nodes.push(wind, windLp, windGain, windLfo, windLfoGain);

  // Occasional bird chirps — short FM bleeps at random pitches
  const chirpInterval = setInterval(() => {
    if (!audioCtx || Math.random() > 0.55) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const base = 1800 + Math.random() * 1400;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * (0.6 + Math.random() * 0.8), t + 0.08);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.08, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15 + Math.random() * 0.2);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + 0.4);
  }, 1200);
  nodes.push({ stop: () => clearInterval(chirpInterval), disconnect: () => {} });

  return { nodes, masterGain: master };
}

function playSound(name) {
  stopSound(200);
  soundBtns.forEach(b => b.classList.toggle('active', b.dataset.sound === name));
  if (name === 'none') return;
  let s;
  if (name === 'rain') s = playRain();
  else if (name === 'fire') s = playFire();
  else if (name === 'ocean' || name === 'waves') s = playWaves();
  else if (name === 'forest') s = playForest();
  if (s) currentSound = { name, ...s };
}

soundBtns.forEach(btn => {
  btn.addEventListener('click', () => playSound(btn.dataset.sound));
});

function startImmersive(key) {
  ensureAudio();
  immersiveOverlay.style.display = 'flex';
  requestAnimationFrame(() => immersiveOverlay.classList.add('active'));
  immTitle.textContent = currentExercise.name;
  immersiveEnds = Training.stepEnds(key, currentExercise.duration);
  currentStep = 0;
  showImmersiveStep();
  // Default to rain
  playSound('rain');
}

function stepLength() {
  return immersiveEnds[currentStep] - (immersiveEnds[currentStep - 1] || 0);
}

function showImmersiveStep() {
  const step = currentExercise.steps[currentStep];
  const totalSteps = currentExercise.steps.length;
  stepSeconds = stepLength();

  immStepLabel.textContent = `第 ${currentStep + 1} 步 · 共 ${totalSteps} 步`;
  immEmoji.innerHTML = step.emoji;
  immText.textContent = step.text;
  // Re-trigger fade-up animation
  immText.style.animation = 'none';
  void immText.offsetWidth;
  immText.style.animation = '';
  updateCountdown();

  if (immersiveTimer) clearInterval(immersiveTimer);
  immersiveTimer = setInterval(() => {
    stepSeconds--;
    updateCountdown();
    if (stepSeconds <= 0) {
      clearInterval(immersiveTimer);
      nextImmersiveStep();
    }
  }, 1000);
}

function updateCountdown() {
  const m = Math.floor(stepSeconds / 60);
  const s = stepSeconds % 60;
  immCountdown.textContent = m > 0 ? `${m}:${s.toString().padStart(2,'0')}` : `${s}`;
  const totalProgress = (immersiveEnds[currentStep] - stepSeconds) / currentExercise.duration;
  immRingFg.setAttribute('stroke-dashoffset', RING_CIRC * (1 - totalProgress));
}

function nextImmersiveStep() {
  if (currentStep < currentExercise.steps.length - 1) {
    currentStep++;
    showImmersiveStep();
  } else {
    recordExerciseSession();
    exitImmersive();
  }
}

function exitImmersive() {
  if (immersiveTimer) { clearInterval(immersiveTimer); immersiveTimer = null; }
  stopSound(600);
  immersiveOverlay.classList.remove('active');
  setTimeout(() => { immersiveOverlay.style.display = 'none'; }, 700);
  currentExercise = null;
  currentStep = 0;
}

immClose.addEventListener('click', exitImmersive);
immSkip.addEventListener('click', () => {
  if (immersiveTimer) clearInterval(immersiveTimer);
  nextImmersiveStep();
});

document.addEventListener('keydown', (e) => {
  if (immersiveOverlay.classList.contains('active')) {
    if (e.key === 'Escape') exitImmersive();
    if (e.key === ' ' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (immersiveTimer) clearInterval(immersiveTimer);
      nextImmersiveStep();
    }
  }
});

function showStep() {
  const step = currentExercise.steps[currentStep];
  guideTitle.textContent = currentExercise.name;
  guideStep.textContent = `第 ${currentStep + 1} 步 / 共 ${currentExercise.steps.length} 步`;
  guideProgress.style.width = `${((currentStep + 1) / currentExercise.steps.length) * 100}%`;
  guideEmoji.innerHTML = step.emoji;
  guideText.textContent = step.text;
  guideNext.textContent = currentStep === currentExercise.steps.length - 1 ? '完成' : '下一步';
}

guideNext.addEventListener('click', () => {
  if (currentStep < currentExercise.steps.length - 1) {
    currentStep++;
    showStep();
  } else {
    recordExerciseSession();
    exitExercise();
  }
});

guideBack.addEventListener('click', exitExercise);

function exitExercise() {
  exerciseGuide.style.display = 'none';
  exerciseList.style.display = 'grid';
  document.querySelector('.exercise-header').style.display = 'flex';
  currentExercise = null;
  currentStep = 0;
}

// ============ Settings persistence ============
const settingFields = { force: 'setting-force', reminder: 'setting-reminder', interval: 'setting-interval',
  breakDuration: 'setting-break', notification: 'setting-notification', sound: 'setting-sound',
  voice: 'setting-voice', voiceVolume: 'setting-voice-volume',
  autostart: 'setting-autostart', tray: 'setting-tray', shake: 'setting-shake', shakeStrength: 'setting-shake-strength' };

function readSettingsForm() {
  const values = {};
  for (const [key, id] of Object.entries(settingFields)) {
    const input = document.getElementById(id);
    values[key] = input.type === 'checkbox' ? input.checked : input.value;
  }
  return EyeCareReminder.normalizeSettings(values);
}

function applySettingsForm(settings) {
  const s = EyeCareReminder.normalizeSettings(settings);
  document.getElementById('btn-close').title = s.tray ? '关闭到托盘' : '退出应用';
  for (const [key, id] of Object.entries(settingFields)) {
    const input = document.getElementById(id);
    if (input.type === 'checkbox') input.checked = s[key];
    else input.value = s[key];
  }
  countdownVoice.syncControls();
}

function showSettingsError(error) {
  console.error('[settings]', error);
  let message = document.getElementById('settings-error');
  if (!message) {
    message = document.createElement('p');
    message.id = 'settings-error';
    message.setAttribute('role', 'alert');
    message.style.color = '#b42318';
    document.body.appendChild(message);
  }
  message.textContent = '设置保存或同步失败，请重试。';
}

let settingsReady = false;
let settingsSaveQueue = Promise.resolve();
function saveSettings(event) {
  const force = document.getElementById('setting-force');
  if (force.checked && event?.target === force) document.getElementById('setting-reminder').checked = true;
  const s = readSettingsForm();
  applySettingsForm(s);
  try { localStorage.setItem('eye-care-settings', JSON.stringify(s)); }
  catch (error) { showSettingsError(error); }
  refreshTraining();
  if (browserReminderClock) renderReminderState(browserReminderClock.update(s));
  if (window.electronAPI && settingsReady) {
    settingsSaveQueue = settingsSaveQueue.then(() => window.electronAPI.saveSettings(s))
      .then(() => { const message = document.getElementById('settings-error'); if (message) message.remove(); })
      .catch(async error => {
        showSettingsError(error);
        applySettingsForm(await window.electronAPI.getSettings());
        refreshTraining();
      });
  }
}

async function loadSettings() {
  try { localStorage.removeItem('eye-care-screen-settings'); } catch {}
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('eye-care-settings') || 'null'); }
  catch (error) { console.warn('[settings-load]', error); }
  if (saved) applySettingsForm(saved);
  const inputs = Object.values(settingFields).map(id => document.getElementById(id));
  inputs.forEach(input => { input.disabled = true; });
  try {
    if (window.electronAPI) {
      window.electronAPI.onReminderState(renderReminderState);
      window.electronAPI.onReminderDue(reminderDue);
      window.electronAPI.onPlanReminder(planReminder);
      window.electronAPI.onRestCompleted(restCompleted);
      const stored = await window.electronAPI.getSettings();
      if (stored.settingsLoaded || !saved) applySettingsForm(stored);
      else {
        // Migrate existing local settings once without changing OS autostart.
        applySettingsForm({ ...saved, autostart: stored.autostart });
        await window.electronAPI.saveSettings(readSettingsForm());
      }
      renderReminderState(await window.electronAPI.getReminderState());
    } else {
      browserReminderClock = new EyeCareReminder.ReminderClock(readSettingsForm(),
        (kind, item) => {
          if (kind === 'rest-completed') restCompleted(item);
          else if (kind === 'plan-reminder') planReminder(item);
          else reminderDue(item);
        });
      document.addEventListener('keydown', event => {
        if (!browserReminderClock.rest) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        if (event.key === 'Escape') renderReminderState(browserReminderClock.escape(event.repeat));
      }, true);
      renderReminderState(browserReminderClock.state());
      setInterval(() => renderReminderState(browserReminderClock.tick()), 500);
    }
  } catch (error) { showSettingsError(error); }
  finally {
    settingsReady = true;
    refreshTraining();
    inputs.forEach(input => { input.disabled = false; });
  }
}

document.querySelectorAll('#page-settings input, #setting-force').forEach(input => {
  input.addEventListener('change', saveSettings);
});

// ============ Vision Stats Tracking ============
function getVisionData() {
  try {
    return JSON.parse(localStorage.getItem('vision-records') || '[]');
  } catch (e) { return []; }
}

function saveVisionData(data) {
  localStorage.setItem('vision-records', JSON.stringify(data));
}

function getExerciseHistory() {
  try {
    return JSON.parse(localStorage.getItem('exercise-history') || '[]');
  } catch (e) { return []; }
}

function saveExerciseHistory(history) {
  localStorage.setItem('exercise-history', JSON.stringify(history));
}

function displayMinutes(minutes) {
  return Math.round(minutes * 10) / 10;
}

function recordExerciseSession(duration = currentExercise.duration) {
  const history = getExerciseHistory();
  const today = localDay();
  let record = history.find(r => r.date === today);
  if (!record) {
    record = { date: today, count: 0, minutes: 0 };
    history.push(record);
  }
  record.count++;
  record.seconds = (record.seconds ?? Math.round(record.minutes * 60)) + duration;
  record.minutes = record.seconds / 60;
  saveExerciseHistory(history);
  renderToday();
  updateStatsDisplay();
}

function updateStatsDisplay() {
  const history = getExerciseHistory();
  const visionData = getVisionData();

  const totalDays = new Set(history.map(r => r.date)).size;
  const totalEx = history.reduce((sum, r) => sum + r.count, 0);
  const totalMins = history.reduce((sum, r) => sum + r.minutes, 0);

  const streak = calculateStreak(history);

  const elDays = document.getElementById('stat-total-days');
  const elStreak = document.getElementById('stat-streak');
  const elTotalEx = document.getElementById('stat-total-exercises');
  const elTotalMins = document.getElementById('stat-total-minutes');

  if (elDays) elDays.textContent = totalDays;
  if (elStreak) elStreak.textContent = streak;
  if (elTotalEx) elTotalEx.textContent = totalEx;
  if (elTotalMins) elTotalMins.textContent = displayMinutes(totalMins);

  updateMilestones(totalDays, streak, totalEx, visionData);
}

function calculateStreak(history) {
  if (!history.length) return 0;
  const dates = [...new Set(history.map(r => r.date))].sort().reverse();
  const today = localDay();
  let streak = 0;
  let checkDate = new Date(today);

  for (let i = 0; i < 365; i++) {
    const dateStr = checkDate.toISOString().split('T')[0];
    if (dates.includes(dateStr)) {
      streak++;
    } else if (i > 0) {
      break;
    }
    checkDate.setDate(checkDate.getDate() - 1);
  }
  return streak;
}

function updateMilestones(totalDays, streak, totalEx, visionData) {
  const milestones = [];
  if (streak >= 3) milestones.push('连续练习3天');
  if (streak >= 7) milestones.push('连续练习7天');
  if (streak >= 30) milestones.push('连续练习30天');
  if (totalEx >= 10) milestones.push('完成10次练习');
  if (totalEx >= 50) milestones.push('完成50次练习');
  if (totalEx >= 100) milestones.push('完成100次练习');
  if (totalDays >= 7) milestones.push('坚持一周');
  if (totalDays >= 30) milestones.push('坚持一个月');

  if (visionData.length >= 2) {
    const first = visionData[0];
    const last = visionData[visionData.length - 1];
    const leftImprove = last.left - first.left;
    const rightImprove = last.right - first.right;
    if (leftImprove >= 0.1) milestones.push(`左眼提升${leftImprove.toFixed(1)}`);
    if (rightImprove >= 0.1) milestones.push(`右眼提升${rightImprove.toFixed(1)}`);
  }

  const card = document.getElementById('milestone-card');
  const list = document.getElementById('milestone-list');
  if (card && list) {
    if (milestones.length > 0) {
      card.style.display = 'block';
      list.innerHTML = milestones.map(m => `<span class="milestone-badge">${m}</span>`).join('');
    } else {
      card.style.display = 'none';
    }
  }
}

// Vision chart drawing
function drawVisionChart(range) {
  const canvas = document.getElementById('vision-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.offsetWidth * dpr;
  canvas.height = 280 * dpr;
  ctx.scale(dpr, dpr);
  const W = canvas.offsetWidth;
  const H = 280;

  ctx.clearRect(0, 0, W, H);

  let data = getVisionData();
  if (!data.length) {
    ctx.fillStyle = '#999';
    ctx.font = '14px "Microsoft YaHei"';
    ctx.textAlign = 'center';
    ctx.fillText('暂无视力记录，请先添加记录', W / 2, H / 2);
    return;
  }

  const now = new Date();
  if (range === 30) {
    const cutoff = new Date(now - 30 * 86400000).toISOString().split('T')[0];
    data = data.filter(d => d.date >= cutoff);
  } else if (range === 90) {
    const cutoff = new Date(now - 90 * 86400000).toISOString().split('T')[0];
    data = data.filter(d => d.date >= cutoff);
  }

  if (!data.length) {
    ctx.fillStyle = '#999';
    ctx.font = '14px "Microsoft YaHei"';
    ctx.textAlign = 'center';
    ctx.fillText('所选时间段内无记录', W / 2, H / 2);
    return;
  }

  const padding = { top: 30, right: 30, bottom: 40, left: 50 };
  const chartW = W - padding.left - padding.right;
  const chartH = H - padding.top - padding.bottom;

  const allValues = data.flatMap(d => [d.left, d.right]).filter(v => v > 0);
  const minVal = Math.floor((Math.min(...allValues) - 0.2) * 10) / 10;
  const maxVal = Math.ceil((Math.max(...allValues) + 0.2) * 10) / 10;
  const valRange = maxVal - minVal || 1;

  const toX = (i) => padding.left + (i / (data.length - 1 || 1)) * chartW;
  const toY = (v) => padding.top + chartH - ((v - minVal) / valRange) * chartH;

  // Grid lines
  ctx.strokeStyle = '#e8f5e9';
  ctx.lineWidth = 1;
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const y = padding.top + (i / steps) * chartH;
    const val = maxVal - (i / steps) * valRange;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(W - padding.right, y);
    ctx.stroke();
    ctx.fillStyle = '#999';
    ctx.font = '11px "Microsoft YaHei"';
    ctx.textAlign = 'right';
    ctx.fillText(val.toFixed(1), padding.left - 8, y + 4);
  }

  // X-axis labels
  ctx.fillStyle = '#999';
  ctx.font = '10px "Microsoft YaHei"';
  ctx.textAlign = 'center';
  const labelStep = Math.max(1, Math.floor(data.length / 6));
  data.forEach((d, i) => {
    if (i % labelStep === 0 || i === data.length - 1) {
      ctx.fillText(d.date.slice(5), toX(i), H - 10);
    }
  });

  // Draw lines
  function drawLine(getData, color) {
    const points = data.map((d, i) => ({ x: toX(i), y: toY(getData(d)) })).filter(p => !isNaN(p.y));
    if (points.length < 1) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.stroke();
    points.forEach(p => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
      ctx.fillStyle = 'white';
      ctx.fill();
    });
  }

  drawLine(d => d.left, '#4a7c23');
  drawLine(d => d.right, '#ff9800');
}

// Save vision record
const saveVisionBtn = document.getElementById('save-vision');
if (saveVisionBtn) {
  document.getElementById('vision-date').valueAsDate = new Date();

  saveVisionBtn.addEventListener('click', () => {
    const left = parseFloat(document.getElementById('vision-left').value);
    const right = parseFloat(document.getElementById('vision-right').value);
    const date = document.getElementById('vision-date').value;
    const notes = document.getElementById('vision-notes').value.trim();

    if (!left || !right || !date) {
      alert('请填写完整的视力数据和日期');
      return;
    }
    if (left < 3.0 || left > 5.3 || right < 3.0 || right > 5.3) {
      alert('视力值范围应在 3.0 到 5.3 之间');
      return;
    }

    const data = getVisionData();
    const existing = data.findIndex(d => d.date === date);
    if (existing >= 0) {
      data[existing] = { date, left, right, notes };
    } else {
      data.push({ date, left, right, notes });
      data.sort((a, b) => a.date.localeCompare(b.date));
    }
    saveVisionData(data);
    drawVisionChart(currentChartRange);
    updateStatsDisplay();
    renderVisionHistory();

    document.getElementById('vision-left').value = '';
    document.getElementById('vision-right').value = '';
    document.getElementById('vision-notes').value = '';
    alert('视力记录已保存！');
  });
}

// Chart range controls
let currentChartRange = 30;
document.querySelectorAll('.chart-range-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chart-range-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentChartRange = btn.dataset.range === 'all' ? 'all' : parseInt(btn.dataset.range);
    drawVisionChart(currentChartRange);
  });
});

// Draw chart when stats page is shown
const originalSidebarClick = () => {};
sidebarItems.forEach(item => {
  item.addEventListener('click', () => {
    if (item.dataset.page === 'stats') {
      setTimeout(() => {
        drawVisionChart(currentChartRange);
        updateStatsDisplay();
        renderVisionHistory();
      }, 50);
    }
  });
});

updateStatsDisplay();

// ============ Vision History List ============
function renderVisionHistory() {
  const list = document.getElementById('vision-history-list');
  if (!list) return;
  const data = getVisionData().slice().reverse().slice(0, 20);
  if (!data.length) {
    list.innerHTML = '<p style="color:#999;font-size:13px;">暂无记录</p>';
    return;
  }
  list.innerHTML = data.map(d => `
    <div class="vision-history-item">
      <span class="vh-date">${d.date}</span>
      <span class="vh-values">左 ${d.left} / 右 ${d.right}</span>
      <span class="vh-notes">${d.notes || ''}</span>
    </div>
  `).join('');
}
renderVisionHistory();

// ============ Vision Test (E-Chart, 40cm Near Vision) ============
const VT_LEVELS = [
  { acuity: 4.0, size: 22 },
  { acuity: 4.1, size: 17 },
  { acuity: 4.2, size: 14 },
  { acuity: 4.3, size: 11 },
  { acuity: 4.4, size: 9 },
  { acuity: 4.5, size: 7 },
  { acuity: 4.6, size: 6 }
];

const DIRECTIONS = ['up', 'down', 'left', 'right'];
const DIR_ROTATIONS = { up: 270, right: 0, down: 90, left: 180 };

let vtState = { phase: 'intro', level: 0, errors: 0, eye: 'right', leftResult: null, rightResult: null, currentDir: 'right', correct: 0, trialInLevel: 0, correctInLevel: 0 };

const vtOverlay = document.getElementById('vision-test-overlay');
const vtIntro = document.getElementById('vt-intro');
const vtTesting = document.getElementById('vt-testing');
const vtResult = document.getElementById('vt-result');
const vtEChar = document.getElementById('vt-e-char');
const vtProgress = document.getElementById('vt-progress');
const vtEyeLabel = document.getElementById('vt-eye-label');

document.getElementById('start-vision-test').addEventListener('click', async () => {
  vtState = { phase: 'intro', level: 0, errors: 0, eye: 'right', leftResult: null, rightResult: null, currentDir: 'right', correct: 0, trialInLevel: 0, correctInLevel: 0 };
  vtOverlay.classList.add('active');
  vtIntro.style.display = 'block';
  vtTesting.style.display = 'none';
  vtResult.style.display = 'none';
});

document.getElementById('vt-close').addEventListener('click', async () => {
  vtOverlay.classList.remove('active');
});

document.getElementById('vt-start').addEventListener('click', async () => {
  vtState.phase = 'testing';
  vtState.level = 0;
  vtState.errors = 0;
  vtState.correct = 0;
  vtState.trialInLevel = 0;
  vtState.correctInLevel = 0;
  vtState.eye = 'right';
  vtIntro.style.display = 'none';
  vtTesting.style.display = 'block';
  vtEyeLabel.textContent = '正在测试：右眼（请用左手掌遮住左眼）';
  showNextE();
});

function showNextE() {
  const dir = DIRECTIONS[Math.floor(Math.random() * 4)];
  vtState.currentDir = dir;
  const level = VT_LEVELS[vtState.level];
  vtEChar.style.fontSize = level.size + 'px';
  vtEChar.style.transform = `rotate(${DIR_ROTATIONS[dir]}deg)`;
  vtEChar.textContent = 'E';
  vtProgress.textContent = `第 ${vtState.level + 1} 行 / 共 ${VT_LEVELS.length} 行 | 本行第 ${vtState.trialInLevel + 1}/3 个 | 近视力 ${level.acuity.toFixed(1)}`;
}

function vtHandleAnswer(answer) {
  if (vtState.phase !== 'testing') return;

  if (answer === vtState.currentDir) {
    vtState.correctInLevel++;
  }
  vtState.trialInLevel++;

  if (vtState.trialInLevel >= 3) {
    if (vtState.correctInLevel >= 2) {
      vtState.level++;
      vtState.errors = 0;
    } else {
      vtState.errors++;
    }
    vtState.trialInLevel = 0;
    vtState.correctInLevel = 0;

    if (vtState.errors >= 2 || vtState.level >= VT_LEVELS.length) {
      const resultLevel = Math.max(0, vtState.level - (vtState.errors >= 2 ? 0 : 0));
      const resultAcuity = resultLevel > 0 ? VT_LEVELS[resultLevel - 1].acuity : 3.9;
      if (vtState.eye === 'right') {
        vtState.rightResult = resultAcuity;
        vtState.eye = 'left';
        vtState.level = 0;
        vtState.errors = 0;
        vtState.trialInLevel = 0;
        vtState.correctInLevel = 0;
        vtEyeLabel.textContent = '正在测试：左眼（请用右手掌遮住右眼）';
        showNextE();
      } else {
        vtState.leftResult = resultAcuity;
        finishVisionTest();
      }
    } else {
      showNextE();
    }
  } else {
    showNextE();
  }
}

document.querySelectorAll('.vision-test-controls .dir-btn').forEach(btn => {
  btn.addEventListener('click', () => vtHandleAnswer(btn.dataset.dir));
});

document.getElementById('vt-cant-see').addEventListener('click', () => {
  if (vtState.phase !== 'testing') return;
  vtState.trialInLevel = 3;
  vtState.correctInLevel = 0;
  vtState.errors++;

  vtState.trialInLevel = 0;
  vtState.correctInLevel = 0;

  if (vtState.errors >= 2 || vtState.level >= VT_LEVELS.length) {
    const resultAcuity = vtState.level > 0 ? VT_LEVELS[vtState.level - 1].acuity : 3.9;
    if (vtState.eye === 'right') {
      vtState.rightResult = resultAcuity;
      vtState.eye = 'left';
      vtState.level = 0;
      vtState.errors = 0;
      vtEyeLabel.textContent = '正在测试：左眼（请用右手掌遮住右眼）';
      showNextE();
    } else {
      vtState.leftResult = resultAcuity;
      finishVisionTest();
    }
  } else {
    showNextE();
  }
});

async function finishVisionTest() {
  vtState.phase = 'done';
  vtTesting.style.display = 'none';
  vtResult.style.display = 'block';
  document.getElementById('vt-result-left').textContent = vtState.leftResult.toFixed(1);
  document.getElementById('vt-result-right').textContent = vtState.rightResult.toFixed(1);
  vtProgress.textContent = '';

  const today = localDay();
  const data = getVisionData();
  const existing = data.findIndex(d => d.date === today);
  const record = { date: today, left: vtState.leftResult, right: vtState.rightResult, notes: '(近视力自测)' };
  if (existing >= 0) {
    record.notes = data[existing].notes ? data[existing].notes + ' (自测更新)' : '(近视力自测)';
    data[existing] = record;
  } else {
    data.push(record);
    data.sort((a, b) => a.date.localeCompare(b.date));
  }
  saveVisionData(data);
  drawVisionChart(currentChartRange);
  updateStatsDisplay();
  renderVisionHistory();
}

document.getElementById('vt-done').addEventListener('click', () => {
  vtOverlay.classList.remove('active');
});

document.addEventListener('keydown', (e) => {
  if (vtState.phase !== 'testing' || !vtOverlay.classList.contains('active')) return;
  const keyMap = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  const dir = keyMap[e.key];
  if (dir) {
    e.preventDefault();
    const btn = document.querySelector(`.dir-btn[data-dir="${dir}"]`);
    if (btn) btn.click();
  }
});

window.electronAPI?.onChartEscape?.(() => {
  if (document.activeElement.matches('embed')) {
    document.activeElement.closest('.chart-page-overlay[open]')?.close();
  }
});

// Modal dialogs keep Tab inside the viewer and support Escape without a global shortcut.
for (const name of ['snellen', 'presbyopia']) {
  const opener = document.getElementById('open-' + name + '-chart');
  const dialog = document.getElementById(name + '-overlay');
  const back = document.getElementById(name + '-close');
  opener.addEventListener('click', () => dialog.showModal());
  back.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => opener.focus({ preventScroll: true }));
}

// ============ Green Wallpaper Module ============
const wpGrid = document.getElementById('wallpaper-grid');
const wpCustomBtn = document.getElementById('wp-custom-btn');
const wpStatus = document.getElementById('wp-status');

function showWpStatus(msg, isError) {
  if (!wpStatus) return;
  wpStatus.textContent = msg;
  wpStatus.style.color = isError ? '#d32f2f' : 'var(--green-mid)';
  wpStatus.style.display = 'block';
  setTimeout(() => { wpStatus.style.display = 'none'; }, 3000);
}

if (wpGrid) {
  const presetWallpapers = [
    { name: '水墨山水', file: 'wallpapers/landscape.jpg' }
  ];

  presetWallpapers.forEach(wp => {
    const card = document.createElement('div');
    card.className = 'wallpaper-card';
    card.innerHTML = `
      <img src="${wp.file}" alt="${wp.name}">
      <div class="wallpaper-actions">
        <button class="btn btn-primary btn-sm wp-set-btn">${wp.name} - 设为壁纸</button>
      </div>
    `;
    card.querySelector('.wp-set-btn').addEventListener('click', async () => {
      if (!window.electronAPI || !window.electronAPI.setWallpaper) return;
      const result = await window.electronAPI.setWallpaper(wp.file);
      if (result.success) {
        showWpStatus('壁纸设置成功！');
      } else {
        showWpStatus('设置失败：' + (result.error || '未知错误'), true);
      }
    });
    wpGrid.appendChild(card);
  });
}

if (wpCustomBtn) {
  wpCustomBtn.addEventListener('click', async () => {
    if (!window.electronAPI || !window.electronAPI.selectWallpaperFile) return;
    const filePath = await window.electronAPI.selectWallpaperFile();
    if (!filePath) return;
    const result = await window.electronAPI.setWallpaper(filePath);
    if (result.success) {
      showWpStatus('壁纸设置成功！');
    } else if (result.error) {
      showWpStatus('设置失败：' + result.error, true);
    }
  });
}

// ============ Focus Mode ============
(function initFocusMode() {
  const focusTabs = document.querySelectorAll('.focus-tab');
  const focusPanels = document.querySelectorAll('.focus-panel');
  const focusStatus = document.getElementById('focus-status');
  if (!focusTabs.length) return;

  focusTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.focusTab;
      focusTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      focusPanels.forEach(p => p.classList.remove('active'));
      document.getElementById('focus-panel-' + target).classList.add('active');
    });
  });

  const frOpacity = document.getElementById('fr-opacity');
  const frOpacityVal = document.getElementById('fr-opacity-val');
  const frColor = document.getElementById('fr-color');
  const frHeight = document.getElementById('fr-height');
  const frPreview = document.getElementById('fr-preview');

  const fcOpacity = document.getElementById('fc-opacity');
  const fcOpacityVal = document.getElementById('fc-opacity-val');
  const fcSize = document.getElementById('fc-size');
  const fcSizeVal = document.getElementById('fc-size-val');
  const fcColor = document.getElementById('fc-color');
  const fcLetterbox = document.getElementById('fc-letterbox');
  const fcPreview = document.getElementById('fc-preview');

  let focusActive = false;
  let currentMode = 'reading';

  function readingCfg() {
    return {
      mode: 'reading',
      maskColor: frColor.value,
      maskOpacity: parseInt(frOpacity.value) / 100,
      bandHeight: parseInt(frHeight.value)
    };
  }
  function cinemaCfg() {
    return {
      mode: 'cinema',
      cinemaColor: fcColor.value,
      cinemaOpacity: parseInt(fcOpacity.value) / 100,
      vignetteSize: parseInt(fcSize.value),
      letterbox: fcLetterbox.checked
    };
  }

  function pushIf(mode) {
    if (focusActive && currentMode === mode && window.electronAPI && window.electronAPI.updateFocus) {
      window.electronAPI.updateFocus(mode === 'reading' ? readingCfg() : cinemaCfg());
    }
  }

  frOpacity.addEventListener('input', () => { frOpacityVal.textContent = frOpacity.value + '%'; pushIf('reading'); });
  frColor.addEventListener('input', () => pushIf('reading'));
  frHeight.addEventListener('input', () => pushIf('reading'));
  fcOpacity.addEventListener('input', () => { fcOpacityVal.textContent = fcOpacity.value + '%'; pushIf('cinema'); });
  fcSize.addEventListener('input', () => { fcSizeVal.textContent = fcSize.value + '%'; pushIf('cinema'); });
  fcColor.addEventListener('input', () => pushIf('cinema'));
  fcLetterbox.addEventListener('change', () => pushIf('cinema'));

  async function startFocus(mode) {
    if (!window.electronAPI || !window.electronAPI.startFocus) {
      focusStatus.textContent = '当前环境不支持聚焦模式。';
      return;
    }
    currentMode = mode;
    const cfg = mode === 'reading' ? readingCfg() : cinemaCfg();
    await window.electronAPI.startFocus(cfg);
    focusActive = true;
    focusStatus.textContent = '聚焦模式已启动 — 移动鼠标定位，按 ESC 退出。';
  }

  frPreview.addEventListener('click', () => startFocus('reading'));
  fcPreview.addEventListener('click', () => startFocus('cinema'));

  if (window.electronAPI && window.electronAPI.onFocusStopped) {
    window.electronAPI.onFocusStopped(() => {
      focusActive = false;
      focusStatus.textContent = '聚焦模式已退出。';
    });
  }
})();

// ============ Window Shake Reminder ============
function triggerShakeReminder() {
  const toggle = document.getElementById('setting-shake');
  if (toggle && !toggle.checked) return;
  if (!window.electronAPI || !window.electronAPI.shakeWindow) return;
  const strengthEl = document.getElementById('setting-shake-strength');
  const strength = strengthEl ? parseInt(strengthEl.value) : 8;
  window.electronAPI.shakeWindow({ amplitude: strength, cycles: 4 });
}

const shakeTestBtn = document.getElementById('shake-test');
if (shakeTestBtn) {
  shakeTestBtn.addEventListener('click', () => {
    if (!window.electronAPI || !window.electronAPI.shakeWindow) return;
    const strengthEl = document.getElementById('setting-shake-strength');
    const strength = strengthEl ? parseInt(strengthEl.value) : 8;
    window.electronAPI.shakeWindow({ amplitude: strength, cycles: 4 });
  });
}

// ============ Reminder setup ============
(function initOnboarding() {
  const overlay = document.getElementById('onboarding-overlay');
  if (!overlay) return;


  const card = document.getElementById('onboarding-card');
  const slides = card.querySelectorAll('.ob-slide');
  const dotsWrap = document.getElementById('ob-dots');
  const answers = {};
  let idx = 0;

  // Build dots
  slides.forEach(() => {
    const d = document.createElement('div');
    d.className = 'ob-dot';
    dotsWrap.appendChild(d);
  });
  const dots = dotsWrap.querySelectorAll('.ob-dot');

  function show(i) {
    idx = i;
    slides.forEach(s => s.classList.remove('active'));
    slides[i].classList.add('active');
    dots.forEach((d, di) => d.classList.toggle('active', di === i));
  }

  // "开始" and any .ob-next buttons advance
  card.querySelectorAll('.ob-next').forEach(btn => {
    btn.addEventListener('click', () => show(idx + 1));
  });

  // Option buttons: record answer, auto-advance
  card.querySelectorAll('.ob-options').forEach(group => {
    const key = group.dataset.key;
    group.querySelectorAll('.ob-option').forEach(opt => {
      opt.addEventListener('click', () => {
        group.querySelectorAll('.ob-option').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        answers[key] = opt.dataset.value;
        setTimeout(() => {
          if (idx < slides.length - 1) show(idx + 1);
          if (idx === slides.length - 1) fillSummary();
        }, 260);
      });
    });
  });

  function fillSummary() {
    const sceneMap = { office: '办公文档', code: '编程设计', study: '学习阅读', mixed: '综合使用' };
    const goalMap = { relax: '缓解眼疲劳', improve: '改善视力', habit: '养成护眼习惯' };
    const interval = answers.interval || '20';
    const parts = [];
    if (answers.scene) parts.push(sceneMap[answers.scene]);
    parts.push(`每 ${interval} 分钟提醒休息`);
    if (answers.goal) parts.push('目标：' + goalMap[answers.goal]);
    const el = document.getElementById('ob-summary');
    if (el) el.textContent = '已为你配置：' + parts.join(' · ') + '。随时可在「设置」中调整。';
  }

  function applyAndFinish() {
    // Apply interval to settings UI + persisted settings
    const interval = parseInt(answers.interval || '20');
    const intervalEl = document.getElementById('setting-interval');
    if (intervalEl) {
      intervalEl.value = interval;
      intervalEl.dispatchEvent(new Event('change'));
    }
    localStorage.setItem('onboarding-done', 'true');
    localStorage.setItem('onboarding-answers', JSON.stringify(answers));
    overlay.classList.remove('active');
  }

  const finishBtn = document.getElementById('ob-finish');
  if (finishBtn) finishBtn.addEventListener('click', applyAndFinish);

  document.getElementById('setup-reminders').addEventListener('click', () => {
    show(0);
    overlay.classList.add('active');
  });
  overlay.addEventListener('click', e => {
    if (e.target === overlay) overlay.classList.remove('active');
  });
})();

// ============ Achievement Poster ============
(function initPoster() {
  const genBtn = document.getElementById('generate-poster');
  const overlay = document.getElementById('poster-overlay');
  const canvas = document.getElementById('poster-canvas');
  const closeBtn = document.getElementById('poster-close');
  const saveBtn = document.getElementById('poster-save');
  const statusEl = document.getElementById('poster-status');
  if (!genBtn || !canvas) return;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawPoster() {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;

    // Gather stats
    const days = document.getElementById('stat-total-days').textContent || '0';
    const streak = document.getElementById('stat-streak').textContent || '0';
    const totalEx = document.getElementById('stat-total-exercises').textContent || '0';
    const totalMin = document.getElementById('stat-total-minutes').textContent || '0';
    const milestones = Array.from(document.querySelectorAll('#milestone-list .milestone-badge')).map(b => b.textContent);
    const today = new Date();
    const dateStr = `${today.getFullYear()}.${String(today.getMonth()+1).padStart(2,'0')}.${String(today.getDate()).padStart(2,'0')}`;

    // Background gradient
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2d5016');
    g.addColorStop(0.55, '#4a7c23');
    g.addColorStop(1, '#6fa832');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Soft decorative circles
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath(); ctx.arc(500, 120, 130, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.arc(90, 700, 100, 0, Math.PI*2); ctx.fill();

    // Header
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '600 26px "Microsoft YaHei"';
    ctx.fillText('🌿 贝兹护眼', W/2, 90);
    ctx.font = '15px "Microsoft YaHei"';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('今日护眼成就', W/2, 122);

    // Eye motif
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(W/2, 190, 60, 34, 0, 0, Math.PI*2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(W/2, 190, 20, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle = '#2d5016';
    ctx.beginPath(); ctx.arc(W/2, 190, 10, 0, Math.PI*2); ctx.fill();

    // Stats cards (2x2)
    const stats = [
      { num: days, label: '累计练习天数' },
      { num: streak, label: '连续练习天数' },
      { num: totalEx, label: '累计练习次数' },
      { num: totalMin, label: '累计护眼分钟' }
    ];
    const cardW = 230, cardH = 96, gap = 20;
    const startX = (W - cardW*2 - gap) / 2;
    const startY = 270;
    stats.forEach((s, i) => {
      const cx = startX + (i % 2) * (cardW + gap);
      const cy = startY + Math.floor(i / 2) * (cardH + gap);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      roundRect(ctx, cx, cy, cardW, cardH, 16);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '700 40px "Microsoft YaHei"';
      ctx.textAlign = 'center';
      ctx.fillText(s.num, cx + cardW/2, cy + 48);
      ctx.font = '14px "Microsoft YaHei"';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText(s.label, cx + cardW/2, cy + 74);
    });

    // Milestones
    let my = startY + cardH*2 + gap + 44;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '600 18px "Microsoft YaHei"';
    ctx.fillText('🏆 已解锁里程碑', W/2, my);
    my += 30;
    if (milestones.length === 0) {
      ctx.font = '14px "Microsoft YaHei"';
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText('坚持练习，即将解锁第一枚成就', W/2, my + 6);
      my += 30;
    } else {
      ctx.font = '14px "Microsoft YaHei"';
      const show = milestones.slice(0, 6);
      let line = '';
      const lines = [];
      show.forEach(m => {
        const test = line ? line + '  ·  ' + m : m;
        if (ctx.measureText(test).width > W - 100 && line) {
          lines.push(line); line = m;
        } else { line = test; }
      });
      if (line) lines.push(line);
      lines.forEach(l => {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.fillText(l, W/2, my);
        my += 26;
      });
    }

    // Footer
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '13px "Microsoft YaHei"';
    ctx.fillText(dateStr + '  ·  贝兹自然疗法护眼', W/2, H - 40);
  }

  genBtn.addEventListener('click', () => {
    drawPoster();
    overlay.classList.add('active');
    if (statusEl) statusEl.textContent = '';
  });

  closeBtn.addEventListener('click', () => overlay.classList.remove('active'));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.classList.remove('active');
  });

  saveBtn.addEventListener('click', async () => {
    const dataUrl = canvas.toDataURL('image/png');
    if (window.electronAPI && window.electronAPI.savePoster) {
      const res = await window.electronAPI.savePoster(dataUrl);
      if (res.success) {
        if (statusEl) statusEl.textContent = '已保存到：' + res.path;
      } else if (!res.canceled) {
        if (statusEl) statusEl.textContent = '保存失败：' + (res.error || '未知错误');
      }
    } else {
      // Fallback: browser download
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = '护眼成就.png';
      a.click();
    }
  });
})();



// ============ Training Plans ============
const EXERCISE_META = Object.fromEntries(Training.keys.map(key => [key, {
  name: exercises[key].name, defaultDuration: exercises[key].duration
}]));

const refreshTraining = (function initTraining() {
  const EXERCISE_KEYS = Training.keys;

  const bannerEl = document.getElementById('plan-banner');
  const listEl = document.getElementById('plan-list');
  const emptyEl = document.getElementById('plan-empty');
  const btnCreate = document.getElementById('plan-new');
  const btnImport = document.getElementById('plan-import-open');

  // Editor refs
  const editorModal = document.getElementById('plan-editor-modal');
  const editorTitle = document.getElementById('plan-editor-title');
  const editorClose = document.getElementById('plan-editor-close');
  const editorCancel = document.getElementById('pe-cancel');
  const editorSave = document.getElementById('pe-save');
  const inpName = document.getElementById('pe-name');
  const inpDesc = document.getElementById('pe-desc');
  const inpCycle = document.getElementById('pe-cycle');
  const inpFreq = document.getElementById('pe-remind');
  const inpMax = document.getElementById('pe-max');
  const daysContainer = document.getElementById('pe-days');
  const modeSwitch = document.getElementById('pe-mode-switch');
  const modeHint = document.getElementById('pe-mode-hint');

  // Import modal refs
  const importModal = document.getElementById('plan-import-modal');
  const importClose = document.getElementById('plan-import-close');
  const importFromCode = document.getElementById('pi-ok');
  const importFromFile = document.getElementById('pi-file');
  const importCodeInput = document.getElementById('pi-code');
  const importStatus = document.getElementById('pi-status');

  // Export modal refs
  const exportModal = document.getElementById('plan-export-modal');
  const exportClose = document.getElementById('plan-export-close');
  const exportCodeEl = document.getElementById('px-code');
  const exportCopyBtn = document.getElementById('px-copy');
  const exportFileBtn = document.getElementById('px-file');
  const exportStatus = document.getElementById('px-status');

  // Feedback modal refs
  const fbModal = document.getElementById('plan-feedback-modal');
  const fbClose = document.getElementById('pf-close');
  const fbSkip = document.getElementById('pf-skip');
  const fbSave = document.getElementById('pf-save');
  const fbNote = document.getElementById('pf-note');

  let editingPlan = null; // draft in editor

  let feedbackSession = null;

  // ---------- Rendering ----------
  function renderList() {
    const plans = getPlans().filter(Training.validPlan);
    const active = getActivePlan();
    if (!plans.length) {
      listEl.innerHTML = '';
      emptyEl.style.display = 'block';
    } else {
      emptyEl.style.display = 'none';
      listEl.innerHTML = plans.map(p => {
        const isActive = active && active.planId === p.id;
        const itemsToday = p.days && p.days[0] ? p.days[0].items.length : 0;
        const description = p.builtin && !Training.available('sunning') && typeof p.description === 'string'
          ? p.description.replace('汇视和日光浴', '汇视') : p.description;
        const created = p.createdAt ? formatCreatedAt(p.createdAt) : '';
        return `
          <div class="plan-card ${isActive ? 'active' : ''}" data-plan-id="${escapeHtml(p.id)}">
            <h4>${escapeHtml(p.name)}</h4>
            <div class="plan-card-desc">${escapeHtml(description || '（暂无简介）')}</div>
            <div class="plan-card-meta">
              <span>&#128197; ${p.cycleDays} 天循环</span>
              <span>&#9203; 每 ${escapeHtml(p.reminderMinutes)} 分钟提醒</span>
              <span>&#128190; 首日 ${itemsToday} 项</span>
              ${created ? `<span>&#128221; 创建于 ${created}</span>` : ''}
            </div>
            <div class="plan-card-actions">
              ${isActive
                ? `<button class="btn btn-secondary" data-act="stop">停用</button>`
                : `<button class="btn btn-primary" data-act="start">启用</button>`}
              <button class="btn btn-secondary" data-act="edit">编辑</button>
              <button class="btn btn-secondary" data-act="copy">复制</button>
              <button class="btn btn-secondary" data-act="export">导出</button>
              <button class="btn btn-secondary" data-act="delete" style="color:#c62828;">删除</button>
            </div>
          </div>`;
      }).join('');
    }
    renderBanner();
  }

  function renderBanner(completed = null) {
    const { plan, active, slots, pending, deferred, done, next, nightNext, interval, limited, count, limit } = currentSchedule();
    if (completed) feedbackSession = completed;
    if (feedbackSession?.startedAt !== active?.startedAt || feedbackSession?.day !== active?.currentDay)
      feedbackSession = null;
    const schedule = { next, nightNext, interval, limited };
    if (window.electronAPI) window.electronAPI.setSchedule(schedule).catch(showSettingsError);
    else if (browserReminderClock) renderReminderState(browserReminderClock.setSchedule(schedule));
    for (const button of document.querySelectorAll('[data-quick]')) {
      const key = button.dataset.quick;
      const slot = pending?.find(slot => slot.exercise === key);
      button.querySelector('small').textContent = Training.label(slot?.duration ?? exercises[key].duration);
      button.title = slot ? '按计划练习 · ' + plan.name : exercises[key].name;
    }
    for (const card of document.querySelectorAll('.exercise-card[data-exercise]')) {
      const key = card.dataset.exercise;
      card.hidden = !Training.available(key);
      const slot = pending?.find(slot => slot.exercise === key);
      card.querySelector('.duration').textContent = (slot ? '计划时长 · ' : '练习时长 · ') +
        Training.label(slot?.duration ?? exercises[key].duration);
    }
    const detail = exercises[next.exercise].name + ' · ' + Training.label(next.duration);
    const source = next.planId ? plan.name + ' · 第 ' + next.day + ' 天'
      : deferred ? '剩余项目留到白天 · 自由轮换'
      : plan ? '今日计划已完成 · 自由轮换' : '自由轮换';
    document.getElementById('next-exercise').textContent = '下次练习 · ' + detail;
    document.getElementById('next-exercise').title = source + ' · ' + detail;
    document.getElementById('timer-detail').textContent = source + ' · ' + detail;
    document.getElementById('schedule-note').textContent = next.planId
      ? '当前按「' + plan.name + '」每 ' + interval + ' 分钟提醒，练习时长由计划指定。以下为自由轮换设置。'
      : '自由轮换使用下方间隔和时长。启用训练计划后，优先使用计划设置。';
    if (!plan) {
      bannerEl.style.display = 'none';
      return;
    }
    bannerEl.style.display = 'block';
    bannerEl.innerHTML = `
      <h3>${escapeHtml(plan.name)} · 第 ${active.currentDay}/${plan.cycleDays} 天</h3>
      <div class="progress">已完成 ${done.length} / ${slots.length} 项 · ${deferred && pending.length ? deferred + ' 项留到白天 · ' : ''}${
        !pending.length && deferred ? '剩余项目留到白天，夜间使用自由轮换' :
        !pending.length ? '本日计划已完成，明天自动进入下一天' :
        limited ? '今日提醒已达上限，可点击下方项目继续' :
        '下次练习为' + exercises[next.exercise].name + ' · 每 ' + interval + ' 分钟提醒，今日已提醒 ' + count + ' / ' + limit + ' 次'
      }</div>
      <div class="today-items">
        ${slots.filter(it => Training.available(it.exercise)).map(it => `
          <button class="today-item ${done.includes(it.index) ? 'done' : ''}" data-idx="${it.index}" ${done.includes(it.index) ? 'disabled' : ''}>
            <span>${done.includes(it.index) ? '✓' : '▷'}</span>
            <span>${exercises[it.exercise].name}</span>
            <span>${Training.label(it.duration)}</span>
          </button>`).join('')}
      </div>
      ${feedbackSession ? '<button class="btn btn-secondary" id="banner-feedback">记录练习感受</button>' : ''}
      ${!pending.length && !deferred ? '<button class="btn btn-secondary" id="banner-finish-day">提前进入下一天</button>' : ''}
    `;
  }

  function escapeHtml(s) {
    if (s == null) return '';
    return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function formatCreatedAt(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ---------- List event delegation ----------
  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const card = btn.closest('.plan-card');
    const planId = card.dataset.planId;
    const plan = getPlans().find(p => p.id === planId);
    if (!plan) return;
    const act = btn.dataset.act;
    if (act === 'start')  activatePlan(plan.id);
    if (act === 'stop')   { setActivePlan(null); renderList(); }
    if (act === 'edit')   openEditor(plan);
    if (act === 'copy')   duplicatePlan(plan);
    if (act === 'export') exportPlan(plan);
    if (act === 'delete') deletePlan(plan);
  });

  bannerEl.addEventListener('click', e => {
    if (e.target.id === 'banner-finish-day') return finishDay();
    if (e.target.id === 'banner-feedback' && feedbackSession) {
      openFeedback({ planId: feedbackSession.planId, currentDay: feedbackSession.day }, feedbackSession.exercise);
      return;
    }
    const button = e.target.closest('.today-item:not(.done)');
    if (!button) return;
    const slot = currentSchedule().pending?.find(it => it.index === Number(button.dataset.idx));
    if (slot) sendReminderCommand('rest', slot);
  });

  function activatePlan(planId) {
    setActivePlan({ planId, startedAt: Date.now(), currentDay: 1 });
    renderList();
  }

  function duplicatePlan(plan) {
    const plans = getPlans();
    const copy = JSON.parse(JSON.stringify(plan));
    copy.id = 'plan-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
    copy.name = plan.name + '（副本）';
    copy.createdAt = Date.now();
    plans.push(copy);
    savePlans(plans);
    renderList();
  }

  function deletePlan(plan) {
    if (!confirm(`删除计划「${plan.name}」？此操作不可撤销。`)) return;
    const plans = getPlans().filter(p => p.id !== plan.id);
    savePlans(plans);
    const active = getActivePlan();
    if (active && active.planId === plan.id) setActivePlan(null);
    renderList();
  }

  function finishDay() {
    const active = getActivePlan();
    if (!active) return;
    const { plan, pending, deferred } = currentSchedule();
    if (!plan || pending.length || deferred) return;
    setActivePlan({ ...active, currentDay: active.currentDay % plan.cycleDays + 1, startedAt: Date.now() });
    renderList();
  }

  // ---------- Editor ----------
  function detectMode(plan) {
    // If all days have identical items (by exercise+duration in order), treat as uniform.
    if (!plan.days || plan.days.length <= 1) return 'uniform';
    const sig = (items) => items.map(it => it.exercise + ':' + it.duration).join('|');
    const first = sig(plan.days[0].items || []);
    return plan.days.every(d => sig(d.items || []) === first) ? 'uniform' : 'perDay';
  }

  function openEditor(plan) {
    editingPlan = plan
      ? JSON.parse(JSON.stringify(plan))
      : {
          id: 'plan-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6),
          name: '', description: '',
          createdAt: Date.now(),
          cycleDays: 7, reminderMinutes: 90, maxRemindersPerDay: 4,
          days: [{ day: 1, items: [] }]
        };
    editingPlan.mode = plan ? detectMode(editingPlan) : 'uniform';
    // Seed template from day 1 (or empty)
    editingPlan.template = (editingPlan.days[0] && editingPlan.days[0].items)
      ? JSON.parse(JSON.stringify(editingPlan.days[0].items))
      : [];
    editorTitle.textContent = plan ? '编辑计划' : '新建计划';
    inpName.value = editingPlan.name;
    inpDesc.value = editingPlan.description || '';
    inpCycle.value = editingPlan.cycleDays;
    inpFreq.value = editingPlan.reminderMinutes;
    inpMax.value = editingPlan.maxRemindersPerDay;
    // ensure days array matches cycleDays
    syncDaysLength();
    updateModeUI();
    renderDays();
    editorModal.classList.add('active');
  }
  function closeEditor() { editorModal.classList.remove('active'); editingPlan = null; }

  function updateModeUI() {
    modeSwitch.querySelectorAll('.tp-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === editingPlan.mode);
    });
    modeHint.textContent = editingPlan.mode === 'uniform'
      ? '只填一次，自动应用到每一天。'
      : '为每一天单独安排练习项目。';
  }

  function syncDaysLength() {
    const target = Math.max(1, Math.min(90, parseInt(inpCycle.value) || 1));
    while (editingPlan.days.length < target) {
      editingPlan.days.push({ day: editingPlan.days.length + 1, items: [] });
    }
    if (editingPlan.days.length > target) {
      editingPlan.days = editingPlan.days.slice(0, target);
    }
    editingPlan.cycleDays = target;
  }

  function renderItemRows(items, dayIdxAttr) {
    return items.map((it, ii) => `
      <div class="plan-item-row" ${dayIdxAttr} data-idx="${ii}">
        <select class="plan-item-ex">
          ${EXERCISE_KEYS.filter(k => k === it.exercise || Training.available(k)).map(k => `<option value="${k}" ${k === it.exercise ? 'selected' : ''}>${Training.available(k) ? EXERCISE_META[k].name : '日光浴（仅白天）'}</option>`).join('')}
        </select>
        <input type="number" class="plan-item-dur" min="30" max="600" step="10" value="${escapeHtml(it.duration)}">
        <span style="font-size:12px;color:var(--text-light);">秒</span>
        <button class="tp-btn-mini" data-del-item="${dayIdxAttr ? dayIdxAttr.match(/\d+/)[0] + '-' : 'T-'}${ii}" style="color:#c62828;">删除</button>
      </div>
    `).join('') || '<div style="color:var(--text-light);font-size:13px;">还没有练习，点右上"+ 添加练习"</div>';
  }

  function renderDays() {
    if (editingPlan.mode === 'uniform') {
      daysContainer.innerHTML = `
        <div class="plan-day-block" data-day="T">
          <div class="plan-day-header">
            <div class="plan-day-title">每日练习（共 ${editingPlan.cycleDays} 天）</div>
            <button class="tp-btn-mini" data-add-item="T">+ 添加练习</button>
          </div>
          <div class="plan-items">
            ${renderItemRows(editingPlan.template, '')}
          </div>
        </div>`;
      return;
    }
    daysContainer.innerHTML = editingPlan.days.map((d, di) => `
      <div class="plan-day-block" data-day="${di}">
        <div class="plan-day-header">
          <div class="plan-day-title">第 ${di + 1} 天</div>
          <button class="tp-btn-mini" data-add-item="${di}">+ 添加练习</button>
        </div>
        <div class="plan-items">
          ${renderItemRows(d.items, `data-day="${di}"`)}
        </div>
      </div>
    `).join('');
  }

  function bucketFor(key) {
    return key === 'T' ? editingPlan.template : editingPlan.days[parseInt(key)].items;
  }

  daysContainer.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-add-item]');
    if (addBtn) {
      bucketFor(addBtn.dataset.addItem).push({ exercise: 'palming', duration: EXERCISE_META.palming.defaultDuration });
      renderDays();
      return;
    }
    const delBtn = e.target.closest('[data-del-item]');
    if (delBtn) {
      const parts = delBtn.dataset.delItem.split('-');
      const key = parts[0];
      const ii = parseInt(parts[1]);
      bucketFor(key).splice(ii, 1);
      renderDays();
      return;
    }
  });

  daysContainer.addEventListener('change', (e) => {
    const row = e.target.closest('.plan-item-row');
    if (!row) return;
    const key = row.dataset.day ?? 'T'; // 'T' or numeric string
    const ii = parseInt(row.dataset.idx);
    const it = bucketFor(key)[ii];
    if (!it) return;
    if (e.target.classList.contains('plan-item-ex')) {
      it.exercise = e.target.value;
      it.duration = EXERCISE_META[it.exercise].defaultDuration;
      renderDays();
    }
    if (e.target.classList.contains('plan-item-dur')) {
      it.duration = Math.max(30, Math.min(600, parseInt(e.target.value) || 60));
    }
  });

  modeSwitch.addEventListener('click', (e) => {
    const btn = e.target.closest('.tp-mode-btn');
    if (!btn || !editingPlan) return;
    const newMode = btn.dataset.mode;
    if (newMode === editingPlan.mode) return;
    if (newMode === 'perDay') {
      // Expand template to each day
      editingPlan.days = editingPlan.days.map((d, i) => ({
        day: i + 1,
        items: JSON.parse(JSON.stringify(editingPlan.template || []))
      }));
    } else {
      // Switching to uniform — seed template from day 1 (or keep template if empty)
      const day0 = (editingPlan.days[0] && editingPlan.days[0].items) || [];
      if (day0.length) editingPlan.template = JSON.parse(JSON.stringify(day0));
    }
    editingPlan.mode = newMode;
    updateModeUI();
    renderDays();
  });

  inpCycle.addEventListener('change', () => {
    syncDaysLength();
    renderDays();
  });

  editorClose.addEventListener('click', closeEditor);
  editorCancel.addEventListener('click', closeEditor);
  editorSave.addEventListener('click', () => {
    const name = (inpName.value || '').trim();
    if (!name) { alert('请填写计划名称'); return; }
    if (editingPlan.mode === 'uniform' && !editingPlan.template.length) {
      alert('请至少添加一项练习。');
      return;
    }
    if (editingPlan.mode === 'perDay' && !editingPlan.days.some(day => day.items.length)) {
      alert('请至少安排一项练习。');
      return;
    }
    editingPlan.name = name;
    editingPlan.description = (inpDesc.value || '').trim();
    editingPlan.reminderMinutes = Math.max(5, Math.min(240, parseInt(inpFreq.value) || 60));
    editingPlan.maxRemindersPerDay = Math.max(1, Math.min(20, parseInt(inpMax.value) || 4));
    // If uniform mode, expand template to every day; drop template afterwards.
    if (editingPlan.mode === 'uniform') {
      editingPlan.days = editingPlan.days.map((d, i) => ({
        day: i + 1,
        items: JSON.parse(JSON.stringify(editingPlan.template || []))
      }));
    }
    // Strip transient editor-only fields before persisting.
    const toSave = JSON.parse(JSON.stringify(editingPlan));
    delete toSave.mode;
    delete toSave.template;
    const plans = getPlans();
    const idx = plans.findIndex(p => p.id === toSave.id);
    if (idx >= 0) plans[idx] = toSave;
    else plans.push(toSave);
    savePlans(plans);
    closeEditor();
    renderList();
  });

  btnCreate.addEventListener('click', () => openEditor(null));

  // ---------- Import / Export ----------
  function encodePlan(plan) {
    const json = JSON.stringify(plan);
    // simple utf8-safe base64
    const b64 = btoa(unescape(encodeURIComponent(json)));
    // 8-char rolling CRC-ish checksum
    let sum = 0;
    for (let i = 0; i < json.length; i++) sum = ((sum << 5) - sum + json.charCodeAt(i)) | 0;
    const tag = (sum >>> 0).toString(16).padStart(8, '0');
    return 'EYEPLAN1.' + b64 + '.' + tag;
  }
  function decodePlan(code) {
    const parts = (code || '').trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'EYEPLAN1') throw new Error('分享码格式无效');
    const json = decodeURIComponent(escape(atob(parts[1])));
    let sum = 0;
    for (let i = 0; i < json.length; i++) sum = ((sum << 5) - sum + json.charCodeAt(i)) | 0;
    const tag = (sum >>> 0).toString(16).padStart(8, '0');
    if (tag !== parts[2]) throw new Error('分享码校验失败，可能被截断');
    const plan = JSON.parse(json);
    if (!Training.validPlan(plan)) throw new Error('计划结构或练习项目无效');
    // Re-issue id to avoid collision
    plan.id = 'plan-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
    plan.createdAt = Date.now();
    return plan;
  }

  let currentExportPlan = null;
  function exportPlan(plan) {
    currentExportPlan = plan;
    const code = encodePlan(plan);
    exportCodeEl.value = code;
    exportStatus.textContent = '';
    exportModal.classList.add('active');
    setTimeout(() => { exportCodeEl.focus(); exportCodeEl.select(); }, 30);
  }

  exportClose.addEventListener('click', () => exportModal.classList.remove('active'));
  exportCopyBtn.addEventListener('click', async () => {
    const code = exportCodeEl.value;
    try {
      await navigator.clipboard.writeText(code);
      exportStatus.style.color = 'var(--green-mid)';
      exportStatus.textContent = '已复制到剪贴板，可以粘贴到微信/邮件发给朋友。';
    } catch (e) {
      // Fallback: select the textarea so user can Ctrl+C manually
      exportCodeEl.focus();
      exportCodeEl.select();
      document.execCommand && document.execCommand('copy');
      exportStatus.style.color = 'var(--green-mid)';
      exportStatus.textContent = '已选中分享码，可以按 Ctrl+C 手动复制。';
    }
  });
  exportFileBtn.addEventListener('click', () => {
    if (!currentExportPlan) return;
    const code = exportCodeEl.value;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = (currentExportPlan.name || 'plan').replace(/[\\/:*?"<>|]+/g, '_');
    a.download = safeName + '.eyeplan';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    exportStatus.style.color = 'var(--green-mid)';
    exportStatus.textContent = '已保存到下载目录。';
  });

  btnImport.addEventListener('click', () => {
    importCodeInput.value = '';
    importStatus.textContent = '';
    importModal.classList.add('active');
  });
  importClose.addEventListener('click', () => importModal.classList.remove('active'));
  importFromCode.addEventListener('click', () => {
    try {
      const plan = decodePlan(importCodeInput.value);
      const plans = getPlans();
      plans.push(plan);
      savePlans(plans);
      importStatus.style.color = 'var(--green-mid)';
      importStatus.textContent = `已导入「${plan.name}」`;
      renderList();
      setTimeout(() => importModal.classList.remove('active'), 900);
    } catch (e) {
      importStatus.style.color = '#c62828';
      importStatus.textContent = '导入失败：' + e.message;
    }
  });
  // File import: use a hidden <input type=file>
  importFromFile.addEventListener('click', () => {
    const fi = document.createElement('input');
    fi.type = 'file';
    fi.accept = '.eyeplan,.json,application/json,text/plain';
    fi.addEventListener('change', () => {
      const f = fi.files && fi.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const text = String(r.result || '').trim();
          const plan = text.startsWith('EYEPLAN1.') ? decodePlan(text) : (() => {
            const p = JSON.parse(text);
            if (!Training.validPlan(p)) throw new Error('计划结构或练习项目无效');
            p.id = 'plan-' + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
            p.createdAt = Date.now();
            return p;
          })();
          const plans = getPlans();
          plans.push(plan);
          savePlans(plans);
          importStatus.style.color = 'var(--green-mid)';
          importStatus.textContent = `已导入「${plan.name}」`;
          renderList();
          setTimeout(() => importModal.classList.remove('active'), 900);
        } catch (e) {
          importStatus.style.color = '#c62828';
          importStatus.textContent = '导入失败：' + e.message;
        }
      };
      r.readAsText(f, 'utf-8');
    });
    fi.click();
  });

  // ---------- Feedback modal ----------
  let pendingFeedback = null; // { planId, day, exercise }
  function openFeedback(ctx, exerciseKey) {
    pendingFeedback = { planId: ctx.planId, day: ctx.currentDay, exercise: exerciseKey };
    const subEl = document.getElementById('pf-subtitle');
    if (subEl) subEl.textContent = `刚才的${EXERCISE_META[exerciseKey] ? EXERCISE_META[exerciseKey].name : exerciseKey}感觉如何 — 用 30 秒记录一下当下的眼睛状态。`;
    fbNote.value = '';
    ['fatigue','clarity','dryness'].forEach(k => {
      const r = document.getElementById('pf-' + k);
      const b = document.getElementById('pf-' + k + '-v');
      if (r) r.value = 3;
      if (b) b.textContent = 3;
    });
    fbModal.classList.add('active');
  }
  fbModal.addEventListener('input', (e) => {
    if (e.target && e.target.type === 'range') {
      const b = document.getElementById(e.target.id + '-v');
      if (b) b.textContent = e.target.value;
    }
  });
  fbSkip.addEventListener('click', () => { fbModal.classList.remove('active'); pendingFeedback = null; });
  fbSave.addEventListener('click', () => {
    if (!pendingFeedback) { fbModal.classList.remove('active'); return; }
    savePlanFeedback({
      ...pendingFeedback,
      timestamp: Date.now(),
      fatigue: parseInt(document.getElementById('pf-fatigue').value),
      clarity: parseInt(document.getElementById('pf-clarity').value),
      dryness: parseInt(document.getElementById('pf-dryness').value),
      note: (fbNote.value || '').trim()
    });
    feedbackSession = null;
    renderBanner();
    fbModal.classList.remove('active');
    pendingFeedback = null;
  });

  let daytime = Training.available('sunning');
  function refreshPeriod() {
    const now = Training.available('sunning');
    if (daytime === now) return;
    daytime = now;
    renderList();
    if (editingPlan) renderDays();
  }
  setInterval(refreshPeriod, 1000);
  window.addEventListener('focus', refreshPeriod);
  seedBuiltinPlans();
  renderList();
  return renderBanner;
})();

// ============ Training Plans ============
// Data layer, built-in seeds, page rendering, editor, feedback capture, day progression.
// Storage keys:
//   'training-plans'          — array of user + builtin plans
//   'active-plan'             — { planId, startedAt, currentDay }
//   'plan-feedback'           — array of feedback entries
//   'training-plans-seeded'   — flag so we only seed defaults once

function planId() {
  return 'plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function getPlans() {
  try { return JSON.parse(localStorage.getItem('training-plans') || '[]'); }
  catch (e) { return []; }
}
function savePlans(plans) {
  localStorage.setItem('training-plans', JSON.stringify(plans));
}
function getActivePlan() {
  try { return JSON.parse(localStorage.getItem('active-plan') || 'null'); }
  catch (e) { return null; }
}
function setActivePlan(state) {
  if (state) localStorage.setItem('active-plan', JSON.stringify(state));
  else localStorage.removeItem('active-plan');
}
function getPlanFeedback() {
  try { return JSON.parse(localStorage.getItem('plan-feedback') || '[]'); }
  catch (e) { return []; }
}
function savePlanFeedback(entry) {
  const list = getPlanFeedback();
  list.push(entry);
  localStorage.setItem('plan-feedback', JSON.stringify(list));
}

// Build a "same items every day" plan of N days from a list of exercise keys.
function buildRepeatingPlan(name, description, cycleDays, itemsPerDay, reminderMinutes) {
  const days = [];
  for (let d = 1; d <= cycleDays; d++) {
    days.push({ day: d, items: itemsPerDay.map(k => ({
      exercise: k, duration: EXERCISE_META[k].defaultDuration
    }))});
  }
  return {
    id: planId(),
    name, description, cycleDays,
    reminderMinutes,
    maxRemindersPerDay: 4,
    createdAt: Date.now(),
    builtin: true,
    days
  };
}

function seedBuiltinPlans() {
  if (localStorage.getItem('training-plans-seeded') === 'true') return;
  // Drop any builtin plans already present before re-seeding, so a flag-key
  // mismatch across app versions can never duplicate the defaults.
  const plans = getPlans().filter(p => !p.builtin);

  // 21天贝兹入门:  week1 掌疗+眨眼, week2 加远望, week3 加汇视/摇摆
  const beginner = { id: planId(), name: '21天贝兹入门', description: '循序渐进的三周计划：第一周掌疗放松，第二周加入远望，第三周综合训练。',
    cycleDays: 21, reminderMinutes: 90, maxRemindersPerDay: 4, createdAt: Date.now(), builtin: true, days: [] };
  for (let d = 1; d <= 21; d++) {
    let items;
    if (d <= 7)       items = ['palming', 'blinking'];
    else if (d <= 14) items = ['palming', 'blinking', 'distance'];
    else              items = ['palming', 'distance', 'centralization', 'swinging'];
    beginner.days.push({ day: d, items: items.map(k => ({ exercise: k, duration: EXERCISE_META[k].defaultDuration }))});
  }
  plans.push(beginner);

  // 程序员救星: 7 天循环, 每天 掌疗+远望+眨眼
  plans.push(buildRepeatingPlan(
    '程序员救星',
    '面向长时间面对屏幕的用眼场景，重点缓解睫状肌僵化与视疲劳。',
    7, ['palming', 'distance', 'blinking'], 60
  ));

  // 老花缓解: 7 天循环, 重汇视+日光浴
  plans.push(buildRepeatingPlan(
    '老花缓解',
    '针对中老年老花与调节力下降，以汇视和日光浴为主，配合摇摆放松。',
    7, ['sunning', 'centralization', 'swinging', 'palming'], 120
  ));

  savePlans(plans);
  localStorage.setItem('training-plans-seeded', 'true');
}

loadSettings();
