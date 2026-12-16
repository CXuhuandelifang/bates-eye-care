const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { normalizeSettings, ReminderClock } = require('../reminder');
const { VoiceCountdown, marks } = require('../countdown');

function setup(settings = {}) {
  const cues = [];
  let now = 0;
  let playing = null;
  const voice = new VoiceCountdown(key => { playing = key; cues.push(key); }, () => { playing = null; });
  const clock = new ReminderClock(settings, (kind, item) => {
    if (kind === 'rest-completed') voice.complete(item);
  }, () => now);
  function tick(seconds = 0) {
    now += seconds * 1000;
    voice.update(clock.tick());
  }
  return { clock, tick, cues, playing: () => playing };
}

test('countdown follows the clock, including a ten-minute plan, without echoing IPC updates', () => {
  const { clock, tick, cues, playing } = setup({ force: true });
  clock.startRest({exercise:'distance',duration:600});
  for (let i = 0; i < 600; i++) {
    tick();
    tick();
    tick(1);
  }
  assert.deepEqual(cues,['start', ...marks.map(String), 'done']);
  assert.equal(playing(),'done');
});

test('normal manual rest stays silent, switching on force and the next automatic rest both speak', () => {
  const { clock, tick, cues } = setup({ interval: 5, breakDuration: 20 });
  clock.startRest();
  tick();
  tick(10);
  tick(10);
  assert.deepEqual(cues,[]);
  clock.update({force:true});
  tick();
  tick(10);
  tick(10);
  tick(300);
  assert.deepEqual(cues,['start','10','done','start']);
});

test('one Esc never repeats a cue, two stop it immediately and cancel the ending', () => {
  const { clock, tick, cues, playing } = setup({force:true, breakDuration:30});
  clock.startRest();
  tick();
  tick(25);
  clock.escape(false);
  tick();
  assert.equal(playing(),'5');
  clock.escape(false);
  tick();
  tick(5);
  assert.equal(playing(),null);
  assert.deepEqual(cues,['start','5']);
});

test('late ticks skip expired cues, resume from sleep stops speech', () => {
  const { clock, tick, cues, playing } = setup({force:true, breakDuration:31});
  clock.startRest();
  tick();
  tick(1);
  tick(25);
  tick(3);
  clock.resumeAfterSleep();
  tick();
  assert.deepEqual(cues,['start','5','2']);
  assert.equal(playing(),null);
});

test('voice settings are independent of notification sound and clamp to the slider', () => {
  assert.equal(normalizeSettings({}).voice,true);
  assert.equal(normalizeSettings({sound:false}).voice,true);
  assert.equal(normalizeSettings({voice:false}).voice,false);
  assert.equal(normalizeSettings({voiceVolume:140}).voiceVolume,100);
  assert.equal(normalizeSettings({voiceVolume:-1}).voiceVolume,0);
  assert.equal(normalizeSettings({voiceVolume:'35'}).voiceVolume,35);
});

test('offline assets have PCM audio and final numbers fit in a second', () => {
  for (const key of [...marks, 'start', 'done']) {
    const wav = fs.readFileSync(path.join(__dirname,'..','voice',key+'.wav'));
    assert.equal(wav.toString('ascii',8,12),'WAVE');
    assert.equal(wav.readUInt16LE(20),1);
    const length = wav.readUInt32LE(wav.indexOf('data')+4) / wav.readUInt32LE(28);
    assert.ok(length > .2 && length < (key <= 5 ? .9 : 2));
  }
});
