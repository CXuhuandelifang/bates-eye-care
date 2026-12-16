const test = require('node:test');
const assert = require('node:assert/strict');
const { ReminderClock } = require('../reminder');

function setup(options = {}) {
  let now = 0;
  const events = [];
  const clock = new ReminderClock({ interval: 5, breakDuration: 20, ...options },
    event => events.push(event), () => now);
  return { clock, events, advance(ms) { now += ms; return clock.tick(); } };
}

test('switching force on starts immediately; subsequent breaks wait a full interval', () => {
  const { clock, events, advance } = setup({ notification: false });
  assert.equal(clock.update({ force: true }).seconds, 20);
  advance(10000);
  assert.equal(clock.update({ sound: false }).seconds, 10);
  assert.equal(clock.startRest().seconds, 10);
  assert.equal(clock.toggle().seconds, 10);
  assert.equal(clock.reset().seconds, 10);
  assert.equal(advance(10000).seconds, 300);
  assert.deepEqual(events, ['rest-completed']);
  assert.equal(advance(300000).rest.duration, 20);
  clock.escape(false);
  assert.equal(clock.escape(false).seconds, 300);
  assert.deepEqual(events, ['rest-completed']);
  assert.equal(advance(300000).rest.duration, 20);
});

test('a held Esc or stale first press cannot dismiss a break', () => {
  const { clock, advance } = setup();
  clock.startRest();
  assert.ok(clock.escape(false).rest.confirm);
  advance(1000);
  assert.ok(clock.escape(true).rest);
  assert.equal(advance(500).rest.confirm, false);
  assert.ok(clock.escape(false).rest.confirm);
  assert.equal(clock.escape(false).rest, undefined);
  assert.equal(clock.startRest().rest.confirm, false);
});

test('persisted force waits until due; disabling it restores ordinary notifications', () => {
  const { clock, advance, events } = setup({ force: true });
  assert.equal(clock.state().seconds, 300);
  assert.ok(advance(300000).rest);
  advance(20000);
  clock.update({ force: false });
  assert.equal(advance(300000).rest, undefined);
  assert.deepEqual(events, ['rest-completed', 'auto']);
});

test('manual rest respects disabled and paused reminders; sleep does not claim completion', () => {
  const { clock, events, advance } = setup({ reminder: false });
  clock.startRest();
  assert.equal(advance(20000).running, false);
  clock.update({ reminder: true });
  clock.toggle();
  clock.startRest();
  clock.resumeAfterSleep();
  assert.equal(clock.state().paused, true);
  assert.deepEqual(events, ['rest-completed']);
});

test('explicitly enabling force resumes a previously paused schedule after the break', () => {
  const { clock, advance } = setup();
  clock.toggle();
  assert.ok(clock.update({ force: true }).rest);
  assert.ok(advance(20000).running);
});
