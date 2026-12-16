const test = require('node:test');
const assert = require('node:assert/strict');
const { keys, schedule, complete, countReminder, stepAt } = require('../training');

const today = '2026-12-15', tomorrow = '2026-12-16';
function setup() {
  const data = new Map();
  const store = { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v) };
  const plan = { id: 'a', name: '演示', cycleDays: 2, reminderMinutes: 90, maxRemindersPerDay: 2,
    days: [{ items: [{ exercise:'distance', duration:35 }, { exercise:'distance', duration:72 }] },
      { items: [{ exercise:'palming', duration:500 }] }] };
  store.setItem('training-plans', JSON.stringify([plan]));
  store.setItem('active-plan', JSON.stringify({planId:'a',startedAt:1,currentDay:1}));
  return { store, plan, view: (date=today) => schedule(store,date,45) };
}

test('rotation visits every exercise once and advances only on completion', () => {
  const {store,view} = setup();
  store.setItem('active-plan','null');
  for (const key of keys) {
    const s = view().next;
    assert.equal(s.exercise,key);
    assert.equal(s.duration,45);
    assert.deepEqual(s,view().next);
    assert.ok(complete(store,today,s));
    assert.equal(complete(store,today,s),false);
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
