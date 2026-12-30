const test = require('node:test');
const assert = require('node:assert/strict');
const { keys, schedule, complete, countReminder, stepEnds, stepAt } = require('../training');

const today = '2026-12-15', tomorrow = '2026-12-16';
function setup() {
  const data = new Map();
  const store = { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v) };
  const plan = { id: 'a', name: '演示', cycleDays: 2, reminderMinutes: 90, maxRemindersPerDay: 2,
    days: [{ items: [{ exercise:'distance', duration:35 }, { exercise:'distance', duration:72 }] },
      { items: [{ exercise:'palming', duration:500 }] }] };
  store.setItem('training-plans', JSON.stringify([plan]));
  store.setItem('active-plan', JSON.stringify({planId:'a',startedAt:1,currentDay:1}));
  return { store, plan, view: (date=today) => schedule(store,date,45,12) };
}

test('rotation visits every exercise once and advances only on completion', () => {
  const {store,view} = setup();
  store.setItem('active-plan','null');
  for (const key of keys) {
    const s = view().next;
    assert.equal(s.exercise,key);
    assert.equal(s.duration,45);
    assert.deepEqual(s,view().next);
    assert.ok(complete(store,today,s,12));
    assert.equal(complete(store,today,s,12),false);
  }
  assert.equal(view().next.exercise,keys[0]);
});
test('same exercise in two slots uses exact duration, identity, and day', () => {
  const {store,view} = setup();
  const first = view().next;
  assert.equal(first.duration,35);
  assert.equal(view().interval,90);
  assert.ok(complete(store,today,first));
  assert.equal(complete(store,today,first),false);
  assert.equal(view().next.duration,72);
  assert.ok(complete(store,today,view().next));
  assert.equal(view().next.cursor,0);
  assert.equal(view().interval,null);
  assert.equal(view(tomorrow).next.duration,500);
  assert.deepEqual(view(tomorrow).done,[]);
});
test('out-of-order click and edits cannot credit another slot', () => {
  const {store,plan,view} = setup();
  const first = view().next;
  assert.ok(complete(store,today,view().slots[1]));
  assert.equal(view().next.index,0);
  plan.days[0].items[0].exercise='blinking';
  store.setItem('training-plans',JSON.stringify([plan]));
  assert.equal(complete(store,today,first),false);
  assert.deepEqual(view().done,[1]);
  const item = view().next;
  store.setItem('active-plan',JSON.stringify({planId:'a',startedAt:2,currentDay:1}));
  assert.equal(complete(store,today,item),false);
});
test('legacy progress, daily limit and incomplete day survive restart', () => {
  const {store,view} = setup();
  store.setItem('plan-done-a-'+today,'[0]');
  assert.equal(view().next.index,1);
  countReminder(store,today,view().next);
  assert.equal(view().limited,false);
  countReminder(store,today,view().next);
  assert.equal(view().limited,true);
  assert.equal(view(tomorrow).limited,false);
  assert.equal(view(tomorrow).next.index,1);
});
test('all exercise steps are reachable at minimum duration', () => {
  for (const key of keys) {
    const steps = Array.from({length:20}, (_,i)=>stepAt(key,20,20-i));
    assert.equal(new Set(steps.map(s=>s.index)).size,steps[0].count);
    assert.ok(steps.every(s => s.action && s.title && s.tip));
  }
});

const { ReminderClock } = require('../reminder');
test('notification, manual rest, forced timer, and completion use the same item', () => {
  const { store,view } = setup();
  let time = 0;
  const events = [];
  const clock = new ReminderClock({}, (kind, item) => {
    events.push(kind);
    if (kind === 'rest-completed') complete(store,today,item);
    if (kind === 'plan-reminder') countReminder(store,today,item);
    clock.setSchedule(view());
  }, () => time);
  clock.setSchedule(view());
  assert.equal(clock.state().seconds,5400);
  time += 5400000;
  clock.tick();
  assert.deepEqual(events,['plan-reminder','auto']);
  assert.equal(clock.startRest().rest.duration,35);
  clock.escape(false);
  clock.escape(false);
  assert.equal(view().next.index,0);
  clock.update({force:true});
  assert.equal(clock.state().rest.index,0);
  time += 35000;
  clock.tick();
  assert.equal(view().next.index,1);
  time += 5400000;
  assert.equal(clock.tick().rest.duration,72);
  clock.escape(false);
  clock.escape(false);
  assert.equal(clock.state().limited,true);
  assert.equal(clock.state().running,false);
  assert.equal(clock.startRest().rest.index,1);
  time += 72000;
  assert.equal(clock.tick().seconds,1500);
  assert.deepEqual(view().done,[0,1]);
  assert.equal(clock.state().running,true);
  assert.deepEqual(events,['plan-reminder','auto','rest-completed','plan-reminder','rest-completed']);
});

test('an in-flight exercise keeps its original duration and slot across schedule changes', () => {
  const {view} = setup();
  const clock = new ReminderClock({});
  clock.setSchedule(view());
  clock.startRest(view().slots[1]);
  clock.setSchedule({next: view().slots[0], interval: 120});
  assert.equal(clock.state().rest.duration,72);
  assert.equal(clock.state().rest.index,1);
  clock.escape(false);
  assert.equal(clock.escape(false).seconds,7200);
});

test('night rotation skips sunning without consuming the next exercise twice', () => {
  const { store } = setup();
  store.setItem('active-plan','null');
  store.setItem('rest-rotation',String(keys.indexOf('sunning')));
  const at = hour => schedule(store,today,60,hour).next;
  for (const hour of [6,17]) assert.equal(at(hour).exercise,'sunning');
  for (const hour of [18,23,0,5]) assert.equal(at(hour).exercise,'blinking');
  assert.equal(at(6).exercise,'sunning');
  const blink = at(5);
  assert.ok(complete(store,today,{ ...blink, end: new Date(2026,11,19,6,0,30).getTime() },6));
  assert.equal(at(6).exercise,'distance');
});

test('a night plan keeps original slot IDs, defers sunning and resumes in daylight', () => {
  const { store,plan } = setup();
  plan.days[0].items = [{exercise:'sunning',duration:90},{exercise:'distance',duration:60}];
  store.setItem('training-plans',JSON.stringify([plan]));
  const night = () => schedule(store,today,45,18);
  assert.equal(night().next.index,1);
  assert.equal(night().interval,90);
  assert.ok(complete(store,today,night().next,18));
  assert.equal(night().deferred,1);
  assert.equal(night().next.exercise,'blinking');
  assert.equal(night().interval,null);
  assert.deepEqual(night().done,[1]);
  const morning = schedule(store,tomorrow,45,6);
  assert.equal(morning.next.index,0);
  assert.equal(morning.next.exercise,'sunning');
  assert.deepEqual(morning.done,[1]);
});

test('18:00 deadline and stale manual calls cannot start sunning', () => {
  const { store,plan } = setup();
  plan.days[0].items[0].exercise='sunning';
  store.setItem('training-plans',JSON.stringify([plan]));
  const day = schedule(store,today,45,17);
  let now = new Date(2026,11,19,16,30).getTime();
  for (const force of [false,true]) {
    const events = [];
    const clock = new ReminderClock({force},(kind,item)=>events.push(item.exercise),()=>now);
    clock.setSchedule(day);
    assert.equal(clock.nextItem().exercise,'sunning');
    now += 90*60000;
    clock.tick();
    assert.deepEqual(events,force ? ['distance'] : ['distance','distance']);
    if (!force) clock.startRest(day.next);
    assert.equal(clock.rest.index,1);
    now -= 90*60000;
  }
});

test('distance devotes 80% to far gaze, and centralization ends with a longer gaze', () => {
  assert.deepEqual(stepEnds('distance',60),[30,36,42,60]);
  assert.deepEqual(stepEnds('distance',120),[60,72,84,120]);
  assert.deepEqual(stepEnds('centralization',60),[9,18,27,36,60]);
  assert.deepEqual(stepEnds('centralization',150),[23,45,68,90,150]);
  for (const duration of [20,30,35,40,59,60,120,599,600]) {
    for (const key of keys) {
      const ends = stepEnds(key,duration);
      assert.equal(ends.at(-1),duration);
      let last = -1;
      for (let elapsed=0; elapsed<=duration; elapsed++) {
        const step = stepAt(key,duration,duration-elapsed);
        assert.ok(step.progress > last);
        assert.equal(step.index,Math.min(ends.length-1,ends.filter(x=>x<=elapsed).length));
        last = step.progress;
      }
      assert.equal(last,ends.length);
    }
  }
});
