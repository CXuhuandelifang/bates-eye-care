// Shared by Electron and the browser preview. Deadlines avoid background timer drift.
(function (root) {
  const training = typeof module !== 'undefined' && module.exports ? require('./training') : root.Training;
  const defaults = { reminder: true, force: false, interval: 25, breakDuration: 60, notification: true,
    sound: true, voice: true, voiceVolume: 65, autostart: false, tray: true, shake: true, shakeStrength: 8 };
  function normalizeSettings(input = {}, base = defaults) {
    const result = { ...defaults, ...base };
    if (!input || typeof input !== 'object' || Array.isArray(input)) return result;
    for (const key of ['reminder', 'force', 'notification', 'sound', 'voice', 'autostart', 'tray', 'shake']) {
      if (typeof input[key] === 'boolean') result[key] = input[key];
    }
    for (const [key, min, max] of [['interval', 5, 60], ['breakDuration', 20, 300], ['shakeStrength', 2, 20], ['voiceVolume', 0, 100]]) {
      if (input[key] !== undefined && input[key] !== '' && Number.isFinite(Number(input[key]))) {
        result[key] = Math.max(min, Math.min(max, Math.round(Number(input[key]))));
      }
    }
    return result;
  }
  class ReminderClock {
    constructor(settings, onDue = () => {}, now = Date.now) {
      this.settings = normalizeSettings(settings);
      this.onDue = onDue;
      this.now = now;
      this.rest = null;
      this.planInterval = null;
      this.limited = false;
      this.next = null;
      this.escapeAt = null;
      this.paused = false;
      this.mode = 'auto';
      this.remaining = this.interval * 60;
      this.deadline = this.settings.reminder ? now() + this.remaining * 1000 : null;
    }
    get interval() { return this.planInterval || this.settings.interval; }
    setSchedule({ next, nightNext, interval, limited }) {
      const previous = this.interval;
      const wasLimited = this.limited;
      this.next = this.validItem(next) ? { ...next } : null;
      this.nightNext = this.validItem(nightNext) && training.available(nightNext.exercise, 0)
        ? { ...nightNext } : null;
      this.planInterval = this.next?.planId && Number.isInteger(interval) && interval >= 5 && interval <= 240
        ? interval : null;
      this.limited = !!(this.planInterval && limited);
      if (!this.rest && (previous !== this.interval || wasLimited !== this.limited)) {
        this.reschedule();
      }
      return this.state();
    }
    validItem(item) {
      return training.keys.includes(item?.exercise) && Number.isInteger(item.duration) &&
        item.duration >= 20 && item.duration <= 600;
    }
    nextItem() {
      if (this.next && training.available(this.next.exercise, new Date(this.now()).getHours())) return this.next;
      return this.nightNext || { exercise: training.keys[0], cursor: 0, duration: this.settings.breakDuration };
    }
    reschedule() {
      const paused = this.paused;
      this.reset();
      if (paused) { this.paused = true; this.deadline = null; }
    }
    state() {
      if (this.rest) {
        const seconds = Math.max(0, Math.ceil((this.rest.end - this.now()) / 1000));
        return { seconds, running: false, paused: false, enabled: this.settings.reminder,
          rest: { ...this.rest, confirm: this.escapeAt !== null && this.now() - this.escapeAt < 1500 } };
      }
      const seconds = this.deadline === null ? this.remaining : Math.max(0, Math.ceil((this.deadline - this.now()) / 1000));
      return { seconds, running: this.deadline !== null, paused: this.paused, mode: this.mode, limited: this.limited,
        enabled: this.settings.reminder };
    }
    startRest(item = this.nextItem()) {
      if (!this.rest && this.validItem(item)) {
        if (!training.available(item.exercise, new Date(this.now()).getHours())) item = this.nextItem();
        this.rest = { ...item, forced: this.settings.force, end: this.now() + item.duration * 1000 };
        this.deadline = null;
        this.escapeAt = null;
      }
      return this.state();
    }
    escape(repeat) {
      if (!this.rest || repeat) return this.state();
      if (this.state().rest.confirm) return this.endRest(false);
      this.escapeAt = this.now();
      return this.state();
    }
    endRest(completed) {
      if (!this.rest) return this.state();
      const session = this.rest;
      this.rest = null;
      this.escapeAt = null;
      this.reschedule();
      if (completed) this.onDue('rest-completed', session);
      return this.state();
    }
    tick() {
      if (this.rest) return this.now() >= this.rest.end ? this.endRest(true) : this.state();
      if (this.deadline !== null && this.now() >= this.deadline) {
        const item = this.nextItem();
        const mode = this.mode;
        if (this.settings.force) this.startRest(item);
        else this.reset();
        if (mode === 'auto' && item.planId) this.onDue('plan-reminder', item);
        if (!this.settings.force) this.onDue(mode, item);
      }
      return this.state();
    }
    toggle() {
      if (this.rest) return this.state();
      if (this.deadline !== null) {
        this.remaining = this.state().seconds;
        this.deadline = null;
        this.paused = true;
      } else {
        if (!this.paused) this.mode = 'manual';
        this.paused = false;
        this.deadline = this.now() + this.remaining * 1000;
      }
      return this.state();
    }
    reset() {
      if (this.rest) return this.state();
      this.paused = false;
      this.mode = 'auto';
      this.remaining = this.interval * 60;
      this.deadline = this.settings.reminder && !this.limited ? this.now() + this.remaining * 1000 : null;
      return this.state();
    }
    update(input) {
      const previous = this.settings;
      this.settings = normalizeSettings(input, previous);
      if (this.settings.force && !previous.force) {
        this.paused = false;
        return this.startRest();
      }
      if (this.rest) return this.state();
      if ((!this.planInterval && previous.interval !== this.settings.interval) || previous.reminder !== this.settings.reminder) {
        this.reschedule();
      }
      return this.state();
    }
    resumeAfterSleep() {
      if (this.rest) return this.endRest(false);
      if (this.deadline !== null) this.deadline = this.now() + this.interval * 60000;
    }
  }
  const api = { defaults, normalizeSettings, ReminderClock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EyeCareReminder = api;
})(typeof window !== 'undefined' ? window : globalThis);
