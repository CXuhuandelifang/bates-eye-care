// Shared by the plan editor, the reminder clock, and every guide window.
(function (root) {
  const library = {
    blinking: ['轻柔眨眼', 90, [
      ['relax', '放松肩膀', '坐稳，把手从键盘上移开，放松眉头和双肩。'],
      ['blink', '轻柔眨眼', '慢慢合上眼睛，再自然睁开。轻轻重复几次。'],
      ['blink', '配合呼吸', '呼气时轻轻眨眼，吸气时放松，不用力挤眼。'],
      ['relax', '自然眨眼', '让视线离开屏幕，按自己的节奏自然眨眼。']
    ]],
    distance: ['远近交替', 120, [
      ['far', '望向远方', '看向远处的树梢或建筑，保持自然呼吸。'],
      ['near', '看看近处', '把目光移到身前的手指或桌上的物品。'],
      ['alternate', '远近交替', '在这两个目标之间缓慢切换视线，不用赶节奏。'],
      ['far', '再看远处', '最后望一望远处，放下双手，轻轻眨眼。']
    ]],
    palming: ['掌疗法', 180, [
      ['hands', '轻搓双手', '坐稳，双肘找到支撑，轻轻搓动掌心。'],
      ['cover', '轻覆双眼', '闭眼，弯曲手掌挡住光线，手掌不要压到眼球。'],
      ['cover', '放松呼吸', '保持双肩放松，自然呼吸，想象安静的湖面。'],
      ['cover', '静静休息', '保持闭眼，放松下巴和眉头，让手掌轻轻悬在眼前。'],
      ['blink', '缓慢睁眼', '慢慢移开双手，适应周围的光线后再睁开眼睛。']
    ]],
    swinging: ['摇摆法', 150, [
      ['relax', '坐稳放松', '双脚平放在地面，肩膀自然下垂。'],
      ['sway', '轻轻摇摆', '保持坐姿，身体小幅度向左右缓慢摇摆。'],
      ['sway', '让目光跟随', '视线随身体自然移动，不必盯住一个点。'],
      ['sway', '慢慢减速', '逐渐减小摇摆幅度，让身体回到中间。'],
      ['relax', '回到静止', '停下来，眨几下眼睛，放松双肩。']
    ]],
    centralization: ['汇视练习', 150, [
      ['point', '选择目标', '在身边找一件看得清楚的物品，比如一本书。'],
      ['point', '注视一点', '轻松看向封面上的一个字，保持自然眨眼。'],
      ['shift', '移动视线', '再看旁边的字，慢慢移动目光。'],
      ['shift', '留意细节', '依次看看两个相邻的小细节，不用眯眼。'],
      ['far', '放松远望', '把目光移向远处，自然呼吸。']
    ]],
    sunning: ['日光浴', 150, [
      ['shade', '选择柔和的环境光', '坐在有柔和散射光的地方，避开阳光直射和强光。'],
      ['closed', '轻闭双眼', '背向光源，闭上双眼，放松眉头和双肩。'],
      ['sway', '缓慢转头', '保持坐稳，头部小幅度向左右轻轻转动。'],
      ['blink', '慢慢睁眼', '回到舒适的坐姿，面向室内，慢慢睁眼。']
    ]]
  };
  const symbols = { relax: '🌿', blink: '👁', far: '⛰', near: '☝', alternate: '↔',
    hands: '🙌', cover: '🤲', sway: '↔', point: '◎', shift: '⟷', shade: '🌤', closed: '😌' };
  const exercises = Object.fromEntries(Object.entries(library).map(([key, [name, duration, steps]]) =>
    [key, { name, duration, steps: steps.map(([action, title, tip]) =>
      ({ action, title, tip, emoji: symbols[action], text: title + '\n' + tip })) }]));
  const keys = Object.keys(exercises);
  function available(key, hour = new Date().getHours()) {
    return key !== 'sunning' || (hour >= 6 && hour < 18);
  }
  const clamp = (v, min, max, fallback) => Number.isFinite(+v) && +v > 0
    ? Math.max(min, Math.min(max, Math.round(+v))) : fallback;
  const itemSeconds = item => clamp(item.duration, 30, 600, exercises[item.exercise].duration);
  function label(seconds) {
    const m = Math.floor(seconds / 60), s = seconds % 60;
    return s ? [m && m + ' 分', s + ' 秒'].filter(Boolean).join(' ') : m + ' 分钟';
  }
  function read(storage, key, fallback) {
    try { return JSON.parse(storage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function signature(items) {
    return JSON.stringify(items.map(it => [it.exercise, it.duration]));
  }
  function validPlan(plan) {
    return !!plan && typeof plan.name === 'string' && Array.isArray(plan.days) &&
      Number.isInteger(plan.cycleDays) && plan.cycleDays > 0 && plan.cycleDays === plan.days.length &&
      plan.days.every(day => Array.isArray(day?.items) && day.items.every(it => keys.includes(it?.exercise)));
  }

  // A completion belongs to an activation, a plan day and a specific slot.
  // Avoid matching by title, which would credit the wrong repeated exercise.
  function schedule(storage, date, breakDuration, hour = new Date().getHours()) {
    const cursor = Math.max(0, parseInt(storage.getItem('rest-rotation'), 10) || 0);
    // Keep the saved cursor until an eligible exercise actually finishes.
    const rotate = offset => ({
      exercise: keys[(cursor + offset) % keys.length], cursor: cursor + offset, duration: breakDuration
    });
    const dayRotation = rotate(0);
    const nightRotation = available(dayRotation.exercise, 0) ? dayRotation : rotate(1);
    const rotation = available(dayRotation.exercise, hour) ? dayRotation : nightRotation;
    const active = read(storage, 'active-plan', null);
    const plans = read(storage, 'training-plans', []);
    const plan = active && Array.isArray(plans) && plans.find(p => p.id === active.planId);
    if (!validPlan(plan)) return { next: rotation, nightNext: nightRotation };

    const key = 'training-progress-' + plan.id;
    let progress = read(storage, key, null);
    const currentDay = clamp(active.currentDay, 1, plan.cycleDays, 1);
    const itemsFor = day => plan.days[day - 1].items;
    if (!progress || progress.day !== currentDay || progress.startedAt !== active.startedAt) {
      const legacy = read(storage, 'plan-done-' + plan.id + '-' + date, []);
      progress = { day: currentDay, startedAt: active.startedAt, date,
        done: !progress && Array.isArray(legacy) ? legacy : [] };
    }
    let items = itemsFor(progress.day);
    if (progress.signature && progress.signature !== signature(items)) {
      // Retain only slots which were not changed by the editor.
      const before = JSON.parse(progress.signature);
      progress.done = progress.done.filter(i => items[i] &&
        before[i]?.[0] === items[i].exercise && before[i]?.[1] === items[i].duration);
    }
    progress.done = [...new Set(progress.done.filter(i => Number.isInteger(i) && !!items[i]))];
    if (progress.date !== date) {
      if (progress.done.length === items.length) {
        active.currentDay = progress.day = progress.day % plan.cycleDays + 1;
        storage.setItem('active-plan', JSON.stringify(active));
        items = itemsFor(progress.day);
        progress.done = [];
      }
      progress.date = date;
    }
    progress.signature = signature(items);
    const value = JSON.stringify(progress);
    if (storage.getItem(key) !== value) storage.setItem(key, value);
    const used = read(storage, 'training-reminders-' + plan.id, {});
    const count = used.date === date ? used.count : 0;
    const limit = clamp(plan.maxRemindersPerDay, 1, 20, 4);
    const slots = items.map((it, index) => ({
      planId: plan.id, planName: plan.name, startedAt: active.startedAt,
      day: progress.day, index, exercise: it.exercise, duration: itemSeconds(it)
    }));
    const unfinished = slots.filter(slot => !progress.done.includes(slot.index));
    const pending = unfinished.filter(slot => available(slot.exercise, hour));
    const deferred = unfinished.length - pending.length;
    // Also send a fallback for the instant the clock crosses 18:00 before the UI refreshes.
    const nightNext = unfinished.find(slot => available(slot.exercise, 0)) || nightRotation;
    return { plan, active, slots, pending, deferred, done: progress.done, next: pending[0] || rotation, nightNext,
      interval: pending.length ? clamp(plan.reminderMinutes, 5, 240, 25) : null,
      limited: pending.length > 0 && count >= limit, count, limit };
  }

  function sameItem(a, b) {
    return !!a && !!b && ['exercise','duration','planId','startedAt','day','index','cursor']
      .every(k => a[k] === b[k]);
  }
  function countReminder(storage, date, session) {
    if (!session?.planId) return;
    const key = 'training-reminders-' + session.planId;
    const prior = read(storage, key, {});
    storage.setItem(key, JSON.stringify({ date, count: prior.date === date ? prior.count + 1 : 1 }));
  }
  function complete(storage, date, session, hour = new Date().getHours()) {
    // Credit an exercise that crossed a time boundary using its original start time.
    const started = session.end && new Date(session.end - session.duration * 1000);
    const view = schedule(storage, date, session.duration, started ? started.getHours() : hour);
    if (session.planId) {
      if (!view.pending?.some(slot => sameItem(slot, session))) return false;
      const key = 'training-progress-' + session.planId;
      const progress = read(storage, key, null);
      progress.done.push(session.index);
      storage.setItem(key, JSON.stringify(progress));
    } else if (session.cursor !== undefined) {
      if (!sameItem(view.next, session)) return false;
      storage.setItem('rest-rotation', String(session.cursor + 1));
    }
    return true;
  }
  // Round cumulative boundaries so even odd durations add up to the exact timer.
  const stepWeights = { distance: [5, 1, 1, 3], centralization: [3, 3, 3, 3, 8] };
  function stepEnds(key, duration) {
    const weights = stepWeights[key] || exercises[key].steps.map(() => 1);
    const total = weights.reduce((sum, n) => sum + n, 0);
    let cumulative = 0;
    return weights.map(weight => {
      cumulative += weight;
      return Math.ceil(duration * cumulative / total);
    });
  }
  function stepAt(key, duration, seconds) {
    const steps = exercises[key].steps;
    const elapsed = Math.max(0, Math.min(duration, duration - seconds));
    const ends = stepEnds(key, duration);
    const index = elapsed === duration ? steps.length - 1 : ends.findIndex(end => elapsed < end);
    const start = ends[index - 1] || 0;
    const progress = index + (elapsed - start) / (ends[index] - start);
    return { ...steps[index], index, count: steps.length, progress };
  }
  const api = { exercises, keys, available, label, validPlan, schedule, sameItem, countReminder, complete, stepEnds, stepAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Training = api;
})(typeof window !== 'undefined' ? window : globalThis);
