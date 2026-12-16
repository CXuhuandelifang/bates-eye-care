// 定时提醒系统
class EyeCareTimer {
  constructor() {
    this.intervals = {
      palming: 45 * 60 * 1000,     // 每45分钟提醒掌疗
      blinking: 20 * 60 * 1000,    // 每20分钟提醒眨眼
      distantGaze: 30 * 60 * 1000, // 每30分钟提醒远眺
      break: 60 * 60 * 1000        // 每60分钟提醒大休息
    };
    this.timers = {};
    this.isRunning = false;
    this.startTime = null;
    this.settings = this.loadSettings();
  }

  loadSettings() {
    const defaults = {
      palmingInterval: 45,
      blinkingInterval: 20,
      distantGazeInterval: 30,
      breakInterval: 60,
      soundEnabled: true,
      notificationEnabled: true,
      autoStart: false
    };
    try {
      const saved = localStorage.getItem('eyeCareSettings');
      return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
    } catch (e) {
      return defaults;
    }
  }

  saveSettings() {
    try {
      localStorage.setItem('eyeCareSettings', JSON.stringify(this.settings));
    } catch (e) {
      // silently fail
    }
  }

  updateSettings(newSettings) {
    this.settings = { ...this.settings, ...newSettings };
    this.saveSettings();
    if (this.isRunning) {
      this.stop();
      this.start();
    }
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.startTime = Date.now();

    // 设置各个提醒定时器
    this.timers.blinking = setInterval(() => {
      this.notify('blinking', '该眨眨眼了', '轻柔地眨眼10次，让眼睛得到滋润');
    }, this.settings.blinkingInterval * 60 * 1000);

    this.timers.distantGaze = setInterval(() => {
      this.notify('distantGaze', '看看远方', '放下手头工作，看向窗外最远处2分钟');
    }, this.settings.distantGazeInterval * 60 * 1000);

    this.timers.palming = setInterval(() => {
      this.notify('palming', '掌疗时间到', '搓热双手，做5分钟掌疗让眼睛彻底放松');
    }, this.settings.palmingInterval * 60 * 1000);

    this.timers.break = setInterval(() => {
      this.notify('break', '大休息时间', '你已经连续用眼1小时了，站起来活动一下吧');
    }, this.settings.breakInterval * 60 * 1000);

    this.updateStatusDisplay();
  }

  stop() {
    this.isRunning = false;
    Object.values(this.timers).forEach(timer => clearInterval(timer));
    this.timers = {};
    this.updateStatusDisplay();
  }

  toggle() {
    if (this.isRunning) {
      this.stop();
    } else {
      this.start();
    }
    return this.isRunning;
  }

  notify(type, title, body) {
    // 播放提示音
    if (this.settings.soundEnabled) {
      this.playSound(type);
    }

    // 发送系统通知
    if (this.settings.notificationEnabled && window.electronAPI) {
      window.electronAPI.sendNotification(title, body);
    }

    // 更新界面提醒
    this.showInAppNotification(type, title, body);
  }

  playSound(type) {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    // 不同类型使用不同音调
    const frequencies = {
      blinking: [523, 659],      // C5, E5 - 轻快
      distantGaze: [392, 523],   // G4, C5 - 舒缓
      palming: [330, 392, 523],  // E4, G4, C5 - 渐进
      break: [262, 330, 392, 523] // C4, E4, G4, C5 - 完整
    };

    const freqs = frequencies[type] || [440];
    let time = audioCtx.currentTime;

    freqs.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.frequency.value = freq;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.3, time + i * 0.3);
      gain.gain.exponentialRampToValueAtTime(0.01, time + i * 0.3 + 0.5);
      osc.start(time + i * 0.3);
      osc.stop(time + i * 0.3 + 0.5);
    });
  }

  showInAppNotification(type, title, body) {
    const container = document.getElementById('notification-container');
    if (!container) return;

    const notification = document.createElement('div');
    notification.className = `in-app-notification notification-${type}`;
    notification.innerHTML = `
      <div class="notification-content">
        <h4>${title}</h4>
        <p>${body}</p>
        <button onclick="this.parentElement.parentElement.remove()">知道了</button>
        <button onclick="startExerciseFromNotification('${type}')">开始练习</button>
      </div>
    `;
    container.appendChild(notification);

    // 30秒后自动消失
    setTimeout(() => {
      if (notification.parentElement) {
        notification.classList.add('fade-out');
        setTimeout(() => notification.remove(), 500);
      }
    }, 30000);
  }

  updateStatusDisplay() {
    const statusEl = document.getElementById('timer-status');
    if (statusEl) {
      if (this.isRunning) {
        statusEl.textContent = '护眼提醒已开启';
        statusEl.className = 'status-active';
      } else {
        statusEl.textContent = '护眼提醒已关闭';
        statusEl.className = 'status-inactive';
      }
    }
  }

  getRunningTime() {
    if (!this.startTime) return '未开始';
    const elapsed = Date.now() - this.startTime;
    const hours = Math.floor(elapsed / 3600000);
    const minutes = Math.floor((elapsed % 3600000) / 60000);
    if (hours > 0) return `${hours}小时${minutes}分钟`;
    return `${minutes}分钟`;
  }
}

// 全局实例
const eyeCareTimer = new EyeCareTimer();
