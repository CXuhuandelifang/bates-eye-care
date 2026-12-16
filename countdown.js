// Clock ticks are shared by all displays. Only the main renderer owns audio.
(function (root) {
  const marks = [540, 480, 420, 360, 300, 240, 180, 120, 60, 30, 10, 5, 4, 3, 2, 1];

  class VoiceCountdown {
    constructor(play, stop) {
      this.play = play;
      this.stop = stop;
      this.session = null;
    }

    update({ rest, seconds }) {
      if (!rest?.forced) {
        if (this.session) this.stop();
        this.session = null;
        return;
      }
      if (this.session?.end !== rest.end) {
        this.stop();
        this.session = { end: rest.end, last: Infinity };
      }
      // Do not repeat a cue on Esc confirmation, IPC echoes or a clock rollback.
      // A delayed renderer should skip missed numbers instead of queuing them.
      if (seconds >= this.session.last || seconds < 1) return;
      this.session.last = seconds;
      if (seconds === rest.duration) this.play('start');
      else if (marks.includes(seconds) && seconds <= rest.duration - 2) this.play(String(seconds));
    }

    complete(item) {
      if (!this.session || this.session.end !== item?.end) return;
      this.session = null;
      this.play('done');
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { VoiceCountdown, marks };
    return;
  }

  const enabled = document.getElementById('setting-voice');
  const volume = document.getElementById('setting-voice-volume');
  const output = document.getElementById('voice-volume-value');
  const preview = document.getElementById('voice-preview');
  const status = document.getElementById('voice-status');
  const audio = document.getElementById('voice-player');
  let previewTimer = null;

  function stop() {
    clearTimeout(previewTimer);
    previewTimer = null;
    preview.textContent = '试听倒计时';
    audio.pause();
  }

  function play(key) {
    if (!enabled.checked || !audio.volume) return;
    audio.src = 'voice/' + key + '.wav';
    audio.play().catch(error => {
      if (error.name === 'AbortError') return;
      stop();
      status.textContent = '语音播放失败，请检查音频输出设备或重新安装。';
      console.warn('[countdown]', error.message);
    });
  }

  function syncControls() {
    audio.volume = Number(volume.value) / 100;
    output.textContent = volume.value + '%';
    preview.disabled = !enabled.checked || !audio.volume;
    if (preview.disabled) stop();
    status.textContent = '';
  }

  preview.addEventListener('click', () => {
    if (previewTimer !== null) return stop();
    status.textContent = '';
    preview.textContent = '停止试听';
    const sample = ['3', '2', '1', 'done'];
    const next = () => {
      play(sample.shift());
      if (sample.length) previewTimer = setTimeout(next, 1000);
    };
    next();
  });
  audio.addEventListener('ended', () => {
    if (previewTimer !== null && audio.src.endsWith('/done.wav')) stop();
  });
  volume.addEventListener('input', syncControls);
  document.querySelectorAll('.sidebar-item').forEach(button => {
    button.addEventListener('click', () => { if (previewTimer !== null) stop(); });
  });
  window.addEventListener('pagehide', stop);
  const countdown = new VoiceCountdown(play, stop);
  root.countdownVoice = {
    syncControls,
    update(state) {
      if (state.rest && previewTimer !== null) stop();
      countdown.update(state);
    },
    complete: item => countdown.complete(item)
  };
})(typeof window !== 'undefined' ? window : globalThis);
