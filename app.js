/**
 * 语录 - 夜间梦话记录与分析助手
 * 核心应用逻辑
 */

(function() {
  'use strict';

  // ===== 全局状态 =====
  const state = {
    isMonitoring: false,
    isRecording: false,
    audioContext: null,
    mediaStream: null,
    analyser: null,
    mediaRecorder: null,
    recordedChunks: [],
    recordings: [],
    currentRecording: null,
    playbackAudio: null,
    monitorStartTime: null,
    recordingStartTime: null,
    sensitivity: 5,
    minDuration: 3,
    autoStopHours: 4,
    db: null,
    autoStopTimer: null,
    visualizerInterval: null,
    recordingTimer: null
  };

  // ===== DOM 元素 =====
  const elements = {};

  function initElements() {
    elements.splashScreen = document.getElementById('splash-screen');
    elements.mainScreen = document.getElementById('main-screen');
    elements.detailScreen = document.getElementById('detail-screen');
    elements.settingsScreen = document.getElementById('settings-screen');
    elements.statusIndicator = document.getElementById('status-indicator');
    elements.statusText = document.getElementById('status-text');
    elements.recordingTime = document.getElementById('recording-time');
    elements.visualizer = document.getElementById('audio-visualizer');
    elements.btnStart = document.getElementById('btn-start-monitor');
    elements.btnStop = document.getElementById('btn-stop-monitor');
    elements.sensitivity = document.getElementById('sensitivity');
    elements.minDuration = document.getElementById('min-duration');
    elements.recordingsList = document.getElementById('recordings-list');
    elements.emptyState = document.getElementById('empty-state');
    elements.recordingsCount = document.getElementById('recordings-count');
    elements.statTotal = document.getElementById('stat-total');
    elements.statDuration = document.getElementById('stat-duration');
    elements.statTonight = document.getElementById('stat-tonight');
    elements.statAvg = document.getElementById('stat-avg');
    elements.toast = document.getElementById('toast');
    elements.btnSettings = document.getElementById('btn-settings');
    elements.btnBack = document.getElementById('btn-back');
    elements.btnBackSettings = document.getElementById('btn-back-settings');
    elements.btnDeleteRecording = document.getElementById('btn-delete-recording');
    elements.btnPlay = document.getElementById('btn-play');
    elements.iconPlay = document.getElementById('icon-play');
    elements.iconPause = document.getElementById('icon-pause');
    elements.playbackProgress = document.getElementById('playback-progress');
    elements.currentTime = document.getElementById('current-time');
    elements.totalTime = document.getElementById('total-time');
    elements.detailTime = document.getElementById('detail-time');
    elements.detailDate = document.getElementById('detail-date');
    elements.detailDuration = document.getElementById('detail-duration');
    elements.detailTags = document.getElementById('detail-tags');
    elements.detailWaveform = document.getElementById('detail-waveform');
    elements.recordingNote = document.getElementById('recording-note');
    elements.autoStop = document.getElementById('auto-stop');
    elements.audioQuality = document.getElementById('audio-quality');
    elements.btnExport = document.getElementById('btn-export');
    elements.btnClear = document.getElementById('btn-clear');
    elements.navItems = document.querySelectorAll('.nav-item');
  }

  // ===== IndexedDB 数据库 =====
  function initDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('YuluDB', 1);
      
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        state.db = request.result;
        resolve(state.db);
      };
      
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('recordings')) {
          const store = db.createObjectStore('recordings', { keyPath: 'id' });
          store.createIndex('date', 'date', { unique: false });
        }
      };
    });
  }

  function saveRecording(recording) {
    return new Promise((resolve, reject) => {
      const transaction = state.db.transaction(['recordings'], 'readwrite');
      const store = transaction.objectStore('recordings');
      const request = store.put(recording);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  function deleteRecording(id) {
    return new Promise((resolve, reject) => {
      const transaction = state.db.transaction(['recordings'], 'readwrite');
      const store = transaction.objectStore('recordings');
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  function getAllRecordings() {
    return new Promise((resolve, reject) => {
      const transaction = state.db.transaction(['recordings'], 'readonly');
      const store = transaction.objectStore('recordings');
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // ===== 音频可视化 =====
  function initVisualizer() {
    const canvas = elements.visualizer;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    
    return { canvas, ctx, width: rect.width, height: rect.height };
  }

  function drawVisualizer() {
    if (!state.analyser) return;
    
    const viz = initVisualizer();
    const bufferLength = state.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    
    function draw() {
      if (!state.isMonitoring) {
        viz.ctx.clearRect(0, 0, viz.width, viz.height);
        return;
      }
      
      state.analyser.getByteFrequencyData(dataArray);
      
      viz.ctx.clearRect(0, 0, viz.width, viz.height);
      
      const barCount = 64;
      const barWidth = viz.width / barCount;
      const gap = 2;
      
      for (let i = 0; i < barCount; i++) {
        const dataIndex = Math.floor(i * bufferLength / barCount);
        const value = dataArray[dataIndex];
        const percent = value / 255;
        const barHeight = percent * viz.height * 0.8;
        
        const x = i * barWidth + gap / 2;
        const y = (viz.height - barHeight) / 2;
        
        const gradient = viz.ctx.createLinearGradient(0, y, 0, y + barHeight);
        gradient.addColorStop(0, 'rgba(167, 139, 250, 0.8)');
        gradient.addColorStop(0.5, 'rgba(103, 232, 249, 0.6)');
        gradient.addColorStop(1, 'rgba(167, 139, 250, 0.3)');
        
        viz.ctx.fillStyle = gradient;
        viz.ctx.fillRect(x, y, barWidth - gap, barHeight);
      }
      
      requestAnimationFrame(draw);
    }
    
    draw();
  }

  // ===== 智能音频检测 (VAD) =====
  function detectAudioActivity() {
    if (!state.analyser) return 0;
    
    const bufferLength = state.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    state.analyser.getByteFrequencyData(dataArray);
    
    // 重点关注人声频段（约 80Hz - 4000Hz）
    // FFT 256, sampleRate 44100 -> 每个 bin 约 172Hz
    // 但人声主能量在 80-1000Hz 区间，对应 bin 0-6 附近
    let sum = 0;
    let count = 0;
    const startBin = 1;
    const endBin = Math.min(30, bufferLength);
    for (let i = startBin; i < endBin; i++) {
      sum += dataArray[i];
      count++;
    }
    
    const average = count > 0 ? sum / count : 0;
    // 灵敏度：1=最低（阈值40），10=最高（阈值5）
    const threshold = 5 + (10 - state.sensitivity) * 4;
    
    return average > threshold ? average : 0;
  }

  // ===== 录音管理 =====
  async function startMonitoring() {
    try {
      state.mediaStream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: 44100
        }
      });
      
      state.audioContext = new (window.AudioContext || window.webkitAudioContext)();
      state.analyser = state.audioContext.createAnalyser();
      state.analyser.fftSize = 256;
      
      const source = state.audioContext.createMediaStreamSource(state.mediaStream);
      source.connect(state.analyser);
      
      state.isMonitoring = true;
      state.monitorStartTime = Date.now();
      
      updateStatus('monitoring');
      drawVisualizer();
      startAudioDetection();
      startRecordingTimer();
      
      // 设置自动停止
      const autoStopHours = parseInt(elements.autoStop.value);
      if (autoStopHours > 0) {
        state.autoStopTimer = setTimeout(() => {
          showToast('已达到设定的监测时长，自动停止');
          stopMonitoring();
        }, autoStopHours * 60 * 60 * 1000);
      }
      
      elements.btnStart.classList.add('hidden');
      elements.btnStop.classList.remove('hidden');
      
      showToast('开始监测，请保持App在前台运行');
      
    } catch (err) {
      console.error('启动监测失败:', err);
      showToast('无法访问麦克风，请检查权限设置');
    }
  }

  function stopMonitoring() {
    state.isMonitoring = false;
    
    if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
      state.mediaRecorder.stop();
    }
    
    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach(track => track.stop());
    }
    
    if (state.audioContext) {
      state.audioContext.close();
    }
    
    if (state.autoStopTimer) {
      clearTimeout(state.autoStopTimer);
      state.autoStopTimer = null;
    }
    
    if (state.recordingTimer) {
      clearInterval(state.recordingTimer);
      state.recordingTimer = null;
    }
    
    state.mediaStream = null;
    state.audioContext = null;
    state.analyser = null;
    state.mediaRecorder = null;
    
    updateStatus('ready');
    elements.recordingTime.textContent = '00:00:00';
    elements.btnStart.classList.remove('hidden');
    elements.btnStop.classList.add('hidden');
    
    showToast('监测已停止');
  }

  function startAudioDetection() {
    let silenceStart = null;
    let isCurrentlyRecording = false;
    let lastActivityLog = 0;
    
    function checkAudio() {
      if (!state.isMonitoring) {
        return;
      }
      
      const activity = detectAudioActivity();
      
      // 调试：每秒输出一次音量信息
      const now = Date.now();
      if (now - lastActivityLog > 1000) {
        console.log(`[语录] 音量: ${activity.toFixed(1)}, 录音中: ${isCurrentlyRecording}, 监测中: ${state.isMonitoring}`);
        lastActivityLog = now;
      }
      
      if (activity > 0 && !isCurrentlyRecording) {
        // 检测到声音，开始录音
        isCurrentlyRecording = true;
        silenceStart = null;
        console.log('[语录] 检测到声音，开始录音');
        startRecording();
      } else if (activity > 0 && isCurrentlyRecording) {
        // 持续有声音，重置静音计时
        silenceStart = null;
      } else if (activity === 0 && isCurrentlyRecording) {
        // 检测静音
        if (!silenceStart) {
          silenceStart = Date.now();
        } else if (Date.now() - silenceStart > 1500) {
          // 静音超过1.5秒，停止录音
          console.log('[语录] 静音超时，停止录音');
          isCurrentlyRecording = false;
          silenceStart = null;
          stopRecording();
        }
      }
      
      requestAnimationFrame(checkAudio);
    }
    
    checkAudio();
  }

  function startRecording() {
    if (!state.mediaStream || state.isRecording) {
      console.log('[语录] 跳过录音：mediaStream=', !!state.mediaStream, ' isRecording=', state.isRecording);
      return;
    }
    
    state.recordedChunks = [];
    state.isRecording = true;
    state.recordingStartTime = Date.now();
    
    const options = { mimeType: 'audio/webm;codecs=opus' };
    if (!MediaRecorder.isTypeSupported(options.mimeType)) {
      options.mimeType = 'audio/webm';
    }
    if (!MediaRecorder.isTypeSupported(options.mimeType)) {
      options.mimeType = '';
    }
    
    try {
      state.mediaRecorder = options.mimeType 
        ? new MediaRecorder(state.mediaStream, options) 
        : new MediaRecorder(state.mediaStream);
    } catch (e) {
      console.error('[语录] MediaRecorder 创建失败:', e);
      state.isRecording = false;
      return;
    }
    
    state.mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        state.recordedChunks.push(event.data);
        console.log('[语录] 收到数据块，大小:', event.data.size);
      }
    };
    
    state.mediaRecorder.onstop = async () => {
      const duration = (Date.now() - state.recordingStartTime) / 1000;
      console.log(`[语录] 录音停止，时长: ${duration.toFixed(1)}秒，块数: ${state.recordedChunks.length}`);
      
      if (state.recordedChunks.length > 0 && duration >= state.minDuration) {
        const blob = new Blob(state.recordedChunks, { type: state.mediaRecorder.mimeType || 'audio/webm' });
        console.log('[语录] 保存录音，blob大小:', blob.size);
        await saveAudioRecording(blob, duration);
      } else {
        const reason = state.recordedChunks.length === 0 ? '没有音频数据' : `时长${duration.toFixed(1)}秒不足${state.minDuration}秒`;
        console.log('[语录] 录音被丢弃:', reason);
        showToast(`录音过短（${duration.toFixed(1)}秒），未保存`);
      }
      
      state.isRecording = false;
      state.recordedChunks = [];
    };
    
    state.mediaRecorder.onerror = (e) => {
      console.error('[语录] MediaRecorder 错误:', e);
      state.isRecording = false;
    };
    
    try {
      state.mediaRecorder.start(250);
      console.log('[语录] MediaRecorder 已启动，mimeType:', state.mediaRecorder.mimeType);
      updateStatus('recording');
    } catch (e) {
      console.error('[语录] MediaRecorder 启动失败:', e);
      state.isRecording = false;
    }
  }

  function stopRecording() {
    if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
      state.mediaRecorder.stop();
      updateStatus('monitoring');
    }
  }

  async function saveAudioRecording(blob, duration) {
    const id = Date.now().toString();
    const now = new Date();
    
    // 将blob转为base64存储
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    
    await new Promise((resolve) => {
      reader.onloadend = async () => {
        const recording = {
          id: id,
          date: now.toISOString(),
          time: now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
          dateStr: now.toLocaleDateString('zh-CN'),
          duration: Math.round(duration),
          durationStr: formatDuration(duration),
          audioData: reader.result,
          note: '',
          type: classifyAudio(duration)
        };
        
        await saveRecording(recording);
        state.recordings.unshift(recording);
        renderRecordings();
        updateStats();
        
        showToast(`检测到${recording.type === 'snore' ? '鼾声' : '梦话'}，已保存`);
        resolve();
      };
    });
  }

  function classifyAudio(duration) {
    // 简单分类：短于15秒可能是梦话，长于15秒可能是鼾声
    return duration > 15 ? 'snore' : 'talk';
  }

  function formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    if (mins > 0) {
      return `${mins}分${secs}秒`;
    }
    return `${secs}秒`;
  }

  function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  // ===== 状态更新 =====
  function updateStatus(status) {
    elements.statusIndicator.className = 'status-indicator';
    
    switch (status) {
      case 'monitoring':
        elements.statusIndicator.classList.add('detecting');
        elements.statusText.textContent = '正在监测...';
        break;
      case 'recording':
        elements.statusIndicator.classList.add('recording');
        elements.statusText.textContent = '正在录音...';
        break;
      default:
        elements.statusText.textContent = '准备就绪';
        break;
    }
  }

  function startRecordingTimer() {
    state.recordingTimer = setInterval(() => {
      if (!state.isMonitoring) return;
      
      const elapsed = Math.floor((Date.now() - state.monitorStartTime) / 1000);
      const hours = Math.floor(elapsed / 3600);
      const mins = Math.floor((elapsed % 3600) / 60);
      const secs = elapsed % 60;
      
      elements.recordingTime.textContent = 
        `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }, 1000);
  }

  // ===== 录音列表渲染 =====
  function renderRecordings() {
    if (state.recordings.length === 0) {
      elements.recordingsList.innerHTML = '';
      elements.recordingsList.appendChild(elements.emptyState);
      elements.emptyState.style.display = 'block';
      elements.recordingsCount.textContent = '0 条';
      return;
    }
    
    elements.emptyState.style.display = 'none';
    elements.recordingsCount.textContent = `${state.recordings.length} 条`;
    
    elements.recordingsList.innerHTML = '';
    
    state.recordings.forEach(recording => {
      const item = document.createElement('div');
      item.className = 'recording-item fade-in';
      item.dataset.id = recording.id;
      
      const iconSvg = recording.type === 'snore' 
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14H9v-2h2v2zm0-3H9V7h2v6z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg>';
      
      item.innerHTML = `
        <div class="recording-icon">
          ${iconSvg}
        </div>
        <div class="recording-info">
          <div class="recording-time">${recording.time}</div>
          <div class="recording-meta">${recording.dateStr} · ${recording.type === 'snore' ? '鼾声' : '梦话'}</div>
        </div>
        <div class="recording-duration">${recording.durationStr}</div>
      `;
      
      item.addEventListener('click', () => openDetail(recording));
      elements.recordingsList.appendChild(item);
    });
  }

  // ===== 统计更新 =====
  function updateStats() {
    const total = state.recordings.length;
    const totalDuration = state.recordings.reduce((sum, r) => sum + r.duration, 0);
    const avgDuration = total > 0 ? Math.round(totalDuration / total) : 0;
    
    // 今晚的录音（今天0点之后）
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tonightCount = state.recordings.filter(r => new Date(r.date) >= today).length;
    
    elements.statTotal.textContent = total;
    elements.statDuration.textContent = Math.round(totalDuration / 60);
    elements.statTonight.textContent = tonightCount;
    elements.statAvg.textContent = avgDuration;
  }

  // ===== 详情页 =====
  function openDetail(recording) {
    state.currentRecording = recording;
    
    elements.detailTime.textContent = recording.time;
    elements.detailDate.textContent = recording.dateStr;
    elements.detailDuration.textContent = recording.durationStr;
    elements.recordingNote.value = recording.note || '';
    
    // 标签
    const typeLabel = recording.type === 'snore' ? '鼾声' : '梦话';
    const typeClass = recording.type === 'snore' ? 'snore' : 'talk';
    elements.detailTags.innerHTML = `<span class="tag ${typeClass}">${typeLabel}</span>`;
    
    // 绘制波形
    drawDetailWaveform();
    
    // 重置播放状态
    resetPlayback();
    
    showScreen('detail');
  }

  function drawDetailWaveform() {
    const canvas = elements.detailWaveform;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    
    const width = rect.width;
    const height = rect.height;
    
    ctx.clearRect(0, 0, width, height);
    
    // 生成模拟波形
    const bars = 100;
    const barWidth = width / bars;
    const centerY = height / 2;
    
    for (let i = 0; i < bars; i++) {
      const progress = i / bars;
      const amplitude = Math.sin(progress * Math.PI * 4) * 0.5 + 0.5;
      const noise = Math.random() * 0.3;
      const barHeight = (amplitude + noise) * height * 0.6;
      
      const x = i * barWidth;
      const y = centerY - barHeight / 2;
      
      const gradient = ctx.createLinearGradient(0, y, 0, y + barHeight);
      gradient.addColorStop(0, 'rgba(167, 139, 250, 0.6)');
      gradient.addColorStop(0.5, 'rgba(103, 232, 249, 0.4)');
      gradient.addColorStop(1, 'rgba(167, 139, 250, 0.2)');
      
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y, barWidth - 1, barHeight);
    }
  }

  // ===== 播放控制 =====
  function togglePlayback() {
    if (!state.currentRecording) return;
    
    if (state.playbackAudio && !state.playbackAudio.paused) {
      pausePlayback();
    } else {
      startPlayback();
    }
  }

  function startPlayback() {
    if (!state.currentRecording) return;
    
    if (state.playbackAudio) {
      state.playbackAudio.play();
      updatePlaybackUI(true);
      return;
    }
    
    state.playbackAudio = new Audio(state.currentRecording.audioData);
    
    state.playbackAudio.addEventListener('loadedmetadata', () => {
      elements.totalTime.textContent = formatTime(state.playbackAudio.duration);
    });
    
    state.playbackAudio.addEventListener('timeupdate', () => {
      const progress = (state.playbackAudio.currentTime / state.playbackAudio.duration) * 100;
      elements.playbackProgress.style.width = `${progress}%`;
      elements.currentTime.textContent = formatTime(state.playbackAudio.currentTime);
    });
    
    state.playbackAudio.addEventListener('ended', () => {
      resetPlayback();
    });
    
    state.playbackAudio.play();
    updatePlaybackUI(true);
  }

  function pausePlayback() {
    if (state.playbackAudio) {
      state.playbackAudio.pause();
      updatePlaybackUI(false);
    }
  }

  function resetPlayback() {
    if (state.playbackAudio) {
      state.playbackAudio.pause();
      state.playbackAudio = null;
    }
    elements.playbackProgress.style.width = '0%';
    elements.currentTime.textContent = '0:00';
    elements.totalTime.textContent = formatTime(state.currentRecording?.duration || 0);
    updatePlaybackUI(false);
  }

  function updatePlaybackUI(isPlaying) {
    if (isPlaying) {
      elements.iconPlay.classList.add('hidden');
      elements.iconPause.classList.remove('hidden');
    } else {
      elements.iconPlay.classList.remove('hidden');
      elements.iconPause.classList.add('hidden');
    }
  }

  // ===== 删除录音 =====
  async function deleteCurrentRecording() {
    if (!state.currentRecording) return;
    
    if (!confirm('确定要删除这条录音吗？')) return;
    
    await deleteRecording(state.currentRecording.id);
    state.recordings = state.recordings.filter(r => r.id !== state.currentRecording.id);
    
    renderRecordings();
    updateStats();
    showScreen('main');
    showToast('录音已删除');
  }

  // ===== 导出功能 =====
  async function exportRecordings() {
    if (state.recordings.length === 0) {
      showToast('没有录音可导出');
      return;
    }
    
    const exportData = {
      app: '语录',
      version: '1.0',
      exportDate: new Date().toISOString(),
      recordings: state.recordings.map(r => ({
        id: r.id,
        date: r.date,
        time: r.time,
        duration: r.duration,
        type: r.type,
        note: r.note
      }))
    };
    
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `语录_录音记录_${new Date().toLocaleDateString('zh-CN')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    
    showToast('记录已导出');
  }

  // ===== 清除数据 =====
  async function clearAllData() {
    if (!confirm('确定要清除所有数据吗？此操作不可恢复！')) return;
    
    const transaction = state.db.transaction(['recordings'], 'readwrite');
    const store = transaction.objectStore('recordings');
    await store.clear();
    
    state.recordings = [];
    renderRecordings();
    updateStats();
    showToast('所有数据已清除');
  }

  // ===== 页面导航 =====
  function showScreen(screenName) {
    document.querySelectorAll('.screen').forEach(screen => {
      screen.classList.remove('active');
    });
    
    switch (screenName) {
      case 'main':
        elements.mainScreen.classList.add('active');
        break;
      case 'detail':
        elements.detailScreen.classList.add('active');
        break;
      case 'settings':
        elements.settingsScreen.classList.add('active');
        break;
    }
  }

  // ===== Toast =====
  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add('show');
    
    setTimeout(() => {
      elements.toast.classList.remove('show');
    }, 3000);
  }

  // ===== 事件监听 =====
  function initEventListeners() {
    // 开始/停止监测
    elements.btnStart.addEventListener('click', startMonitoring);
    elements.btnStop.addEventListener('click', stopMonitoring);
    
    // 灵敏度
    elements.sensitivity.addEventListener('input', (e) => {
      state.sensitivity = parseInt(e.target.value);
    });
    
    // 最小时长
    elements.minDuration.addEventListener('change', (e) => {
      state.minDuration = parseInt(e.target.value);
    });
    
    // 设置
    elements.btnSettings.addEventListener('click', () => showScreen('settings'));
    elements.btnBackSettings.addEventListener('click', () => showScreen('main'));
    
    // 详情页
    elements.btnBack.addEventListener('click', () => {
      pausePlayback();
      showScreen('main');
    });
    
    elements.btnDeleteRecording.addEventListener('click', deleteCurrentRecording);
    elements.btnPlay.addEventListener('click', togglePlayback);
    
    // 备注
    elements.recordingNote.addEventListener('blur', async () => {
      if (state.currentRecording) {
        state.currentRecording.note = elements.recordingNote.value;
        await saveRecording(state.currentRecording);
      }
    });
    
    // 设置项
    elements.autoStop.addEventListener('change', (e) => {
      state.autoStopHours = parseInt(e.target.value);
    });
    
    // 导出和清除
    elements.btnExport.addEventListener('click', exportRecordings);
    elements.btnClear.addEventListener('click', clearAllData);
    
    // 底部导航
    elements.navItems.forEach(item => {
      item.addEventListener('click', () => {
        const page = item.dataset.page;
        
        elements.navItems.forEach(nav => nav.classList.remove('active'));
        item.classList.add('active');
        
        // 滚动到对应区域
        const sections = {
          monitor: '.monitor-panel',
          recordings: '.recordings-section',
          stats: '.stats-section'
        };
        
        const target = document.querySelector(sections[page]);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth' });
        }
      });
    });
    
    // 防止屏幕休眠（监测时）
    if ('wakeLock' in navigator) {
      let wakeLock = null;
      
      const requestWakeLock = async () => {
        try {
          wakeLock = await navigator.wakeLock.request('screen');
        } catch (err) {
          console.log('唤醒锁定请求失败:', err);
        }
      };
      
      const releaseWakeLock = () => {
        if (wakeLock) {
          wakeLock.release();
          wakeLock = null;
        }
      };
      
      elements.btnStart.addEventListener('click', requestWakeLock);
      elements.btnStop.addEventListener('click', releaseWakeLock);
    }
  }

  // ===== 初始化 =====
  async function init() {
    initElements();
    
    // 注册 Service Worker
    if ('serviceWorker' in navigator) {
      try {
        await navigator.serviceWorker.register('sw.js');
      } catch (err) {
        console.log('Service Worker 注册失败:', err);
      }
    }
    
    // 初始化数据库
    try {
      await initDB();
      state.recordings = await getAllRecordings();
      state.recordings.sort((a, b) => new Date(b.date) - new Date(a.date));
      renderRecordings();
      updateStats();
    } catch (err) {
      console.error('数据库初始化失败:', err);
    }
    
    initEventListeners();
    
    // 启动页动画
    setTimeout(() => {
      elements.splashScreen.classList.remove('active');
      elements.mainScreen.classList.add('active');
    }, 2500);
  }

  // 启动应用
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
