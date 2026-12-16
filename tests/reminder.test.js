const test = require('node:test');
const assert = require('node:assert/strict');
const { defaults, normalizeSettings, ReminderClock } = require('../reminder');
function setup(settings) {
  let time = 0;
  let count = 0;
  const clock = new ReminderClock(settings, () => count++, () => time);
  return { clock, advance: ms => { time += ms; return clock.tick(); }, count: () => count };
}
test('settings validate ranges, booleans and unknown properties', () => {
  const settings = normalizeSettings({ interval: -5, breakDuration: 999, sound: false, tray: 'false', unknown: true });
  assert.equal(settings.interval, 5);
  assert.equal(settings.breakDuration, 300);
  assert.equal(settings.sound, false);
  assert.equal(settings.tray, true);
  assert.equal(settings.unknown, undefined);
  assert.deepEqual(normalizeSettings(null), defaults);
  assert.equal(normalizeSettings({ interval: 'NaN' }).interval, 25);
});
test('one notification at deadline and no background drift or catch-up burst', () => {
  const t = setup({ interval: 5 });
  assert.equal(t.advance(250000).seconds, 50);
  assert.equal(t.count(), 0);
  assert.equal(t.advance(50000).seconds, 300);
  assert.equal(t.count(), 1);
  t.advance(3600000);
  assert.equal(t.count(), 2);
});
test('disabling auto reminders stops the existing deadline', () => {
  const t = setup({ interval: 5 });
  t.clock.update({ reminder: false });
  assert.equal(t.advance(600000).running, false);
  assert.equal(t.count(), 0);
  t.clock.update({ reminder: true });
  assert.equal(t.advance(1000).seconds, 299);
});
test('pause and resume preserve remaining time', () => {
  const t = setup({ interval: 5 });
  t.advance(100000);
  t.clock.toggle();
  assert.equal(t.advance(600000).seconds, 200);
  assert.equal(t.count(), 0);
  t.clock.toggle();
  assert.equal(t.advance(1000).seconds, 199);
});
test('unrelated settings do not reset timer or undo tray pause', () => {
  const t = setup({ interval: 5 });
  t.advance(10000);
  t.clock.update({ sound: false });
  assert.equal(t.clock.state().seconds, 290);
  t.clock.toggle();
  t.clock.update({ interval: 10 });
  assert.equal(t.clock.state().paused, true);
  assert.equal(t.clock.state().running, false);
  assert.equal(t.clock.state().seconds, 600);
});
test('manual timer works with auto reminders disabled, completes once', () => {
  const t = setup({ interval: 5, reminder: false });
  t.clock.toggle();
  assert.equal(t.clock.state().mode, 'manual');
  t.advance(300000);
  assert.equal(t.count(), 1);
  assert.equal(t.clock.state().running, false);
  t.advance(300000);
  assert.equal(t.count(), 1);
});
test('reset and wake from sleep restart a full interval', () => {
  const t = setup({ interval: 5 });
  t.advance(100000);
  t.clock.resumeAfterSleep();
  assert.equal(t.clock.state().seconds, 300);
  t.clock.toggle();
  assert.equal(t.clock.reset().running, true);
  assert.equal(t.clock.state().seconds, 300);
});
