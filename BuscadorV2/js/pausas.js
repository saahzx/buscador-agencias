(() => {
  'use strict';

  const STORAGE_KEY = 'buscador-pausas-alarmes-v1';
  const BASE_TITLE = document.title;

  const DEFAULT_CONFIG = {
    soundEnabled: true,
    repeatSound: true,
    preAlertEnabled: true,
    volume: 85,
    pauses: [
      { id: 'pausa1', name: 'Pausa 1', durationMin: 10, icon: '☕', enabled: false, start: '10:00', end: '10:10' },
      { id: 'almoco', name: 'Almoço / Intervalo', durationMin: 60, icon: '🍽️', enabled: false, start: '12:00', end: '13:00' },
      { id: 'pausa2', name: 'Pausa 2', durationMin: 10, icon: '☕', enabled: false, start: '15:30', end: '15:40' }
    ],
    shiftEnd: {
      enabled: false,
      time: '18:00'
    }
  };

  const els = {
    toolbarBtn: document.getElementById('clockPauseButton'),
    toolbarClock: document.getElementById('toolbarClockTime'),
    toolbarHint: document.getElementById('toolbarNextPause'),
    modalClock: document.getElementById('pauseModalClock'),
    modalDate: document.getElementById('pauseModalDate'),
    activeTimerBar: document.getElementById('pauseActiveTimerBar'),
    activeTimerText: document.getElementById('pauseActiveTimerText'),
    cancelTimerBtn: document.getElementById('pauseCancelTimerBtn'),
    cardsContainer: document.getElementById('pauseCardsContainer'),
    chkSound: document.getElementById('pauseSoundEnabled'),
    chkRepeat: document.getElementById('pauseRepeatSound'),
    chkPreAlert: document.getElementById('pausePreAlertEnabled'),
    volumeRange: document.getElementById('pauseVolumeRange'),
    volumeValue: document.getElementById('pauseVolumeValue'),
    testSoundBtn: document.getElementById('pauseTestSoundBtn'),
    notifBtn: document.getElementById('pauseEnableNotifBtn'),
    notifStatus: document.getElementById('pauseNotifStatus'),
    appToast: document.getElementById('appToast'),
    toastMessage: document.getElementById('toastMessage'),

    ringBackdrop: document.getElementById('alarmRingBackdrop'),
    ringCard: document.getElementById('alarmRingCard'),
    ringIcon: document.getElementById('alarmRingIcon'),
    ringTitle: document.getElementById('alarmRingTitle'),
    ringDesc: document.getElementById('alarmRingDesc'),
    ringDismissBtn: document.getElementById('alarmDismissBtn'),
    ringSnoozeBtn: document.getElementById('alarmSnoozeBtn')
  };

  if (!els.toolbarBtn || !els.cardsContainer) return;

  let config = loadConfig();
  let audioCtx = null;
  let alarmAudio = null;
  let testingAudio = false;
  let alarmBeepInterval = null;
  let titleFlashInterval = null;
  let currentRingingAlarm = null;
  let quickTimer = null; // { pauseId, name, endAtMs }
  const firedKeys = new Set();

  function clampVolume(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 85;
    return Math.min(100, Math.max(10, Math.round(num)));
  }

  function getVolumeFactor() {
    return clampVolume(config.volume) / 100;
  }

  function getAlarmAudio() {
    if (!alarmAudio) {
      alarmAudio = new Audio('audio/alarme.wav');
      alarmAudio.preload = 'auto';
      alarmAudio.addEventListener('ended', () => {
        if (testingAudio) {
          testingAudio = false;
          updateTestBtnUI();
        }
      });
    }
    alarmAudio.volume = getVolumeFactor();
    return alarmAudio;
  }

  function updateTestBtnUI() {
    if (!els.testSoundBtn) return;
    els.testSoundBtn.innerHTML = testingAudio
      ? '<i class="bi bi-stop-fill me-1" aria-hidden="true"></i> Parar teste'
      : '<i class="bi bi-volume-up me-1" aria-hidden="true"></i> Testar som';
  }

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneDefaults();
      const parsed = JSON.parse(raw);
      const base = cloneDefaults();
      base.soundEnabled = parsed.soundEnabled !== undefined ? Boolean(parsed.soundEnabled) : true;
      base.repeatSound = parsed.repeatSound !== undefined ? Boolean(parsed.repeatSound) : true;
      base.preAlertEnabled = parsed.preAlertEnabled !== undefined ? Boolean(parsed.preAlertEnabled) : true;
      base.volume = clampVolume(parsed.volume !== undefined ? parsed.volume : 85);
      if (Array.isArray(parsed.pauses)) {
        base.pauses = base.pauses.map(def => {
          const saved = parsed.pauses.find(p => p && p.id === def.id);
          if (!saved) return def;
          return {
            ...def,
            enabled: Boolean(saved.enabled),
            start: isValidTime(saved.start) ? saved.start : def.start,
            end: isValidTime(saved.end) ? saved.end : def.end
          };
        });
      }
      if (parsed.shiftEnd && typeof parsed.shiftEnd === 'object') {
        base.shiftEnd = {
          enabled: Boolean(parsed.shiftEnd.enabled),
          time: isValidTime(parsed.shiftEnd.time) ? parsed.shiftEnd.time : base.shiftEnd.time
        };
      }
      return base;
    } catch {
      return cloneDefaults();
    }
  }

  function saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (err) {
      console.warn('Não foi possível salvar os alarmes de pausa:', err);
    }
  }

  function isValidTime(value) {
    return /^\d{2}:\d{2}$/.test(String(value || ''));
  }

  function timeToMinutes(hhmm) {
    if (!isValidTime(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }

  function minutesToTime(totalMin) {
    const wrapped = ((totalMin % 1440) + 1440) % 1440;
    const h = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function addMinutesToTime(hhmm, deltaMin) {
    const base = timeToMinutes(hhmm);
    if (base === null) return hhmm;
    return minutesToTime(base + deltaMin);
  }

  function todayKey(now) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function formatCountdown(msRemaining) {
    const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  // --- Áudio do alarme via Web Audio API (funciona offline!) ---
  function playChime(mode = 'start') {
    if (!config.soundEnabled) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const vol = getVolumeFactor();
      const isPre = mode === 'pre';
      const notes = mode === 'end'
        ? [587.33, 783.99, 1046.5, 1046.5] // D5 -> G5 -> C6 -> C6 (tom alegre de volta)
        : isPre
          ? [659.25, 880.0]                // E5 -> A5 (toque curto e suave de pré-aviso)
          : [523.25, 659.25, 783.99];      // C5 -> E5 -> G5 (tom suave de pausa)
      const peakGain = Math.max(0.04, (isPre ? 0.24 : 0.44) * vol);
      const stepSec = isPre ? 0.16 : 0.19;
      const decaySec = isPre ? 0.26 : 0.34;

      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = isPre ? 'sine' : 'triangle';
        const t = now + idx * stepSec;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(peakGain, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + decaySec + 0.02);
      });
    } catch (err) {
      console.warn('Áudio do alarme indisponível:', err);
    }
  }

  function stopAlarmLoop() {
    if (alarmAudio) {
      alarmAudio.pause();
      try { alarmAudio.currentTime = 0; } catch {}
    }
    if (testingAudio) {
      testingAudio = false;
      updateTestBtnUI();
    }
    if (alarmBeepInterval) {
      clearInterval(alarmBeepInterval);
      alarmBeepInterval = null;
    }
    if (titleFlashInterval) {
      clearInterval(titleFlashInterval);
      titleFlashInterval = null;
    }
    document.title = BASE_TITLE;
  }

  async function startAlarmSound(mode = 'start', isTest = false) {
    if (!config.soundEnabled && !isTest) return;
    const audio = getAlarmAudio();
    audio.loop = isTest ? false : Boolean(config.repeatSound);
    try {
      audio.currentTime = 0;
      await audio.play();
    } catch {
      // Fallback para o som sintético caso o arquivo MP3 não consiga tocar
      playChime(mode);
      if (!isTest && config.repeatSound && config.soundEnabled) {
        alarmBeepInterval = setInterval(() => playChime(mode), 2800);
      }
    }
  }

  function sendDesktopNotification(title, bodyText, requireInteraction = true) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const notif = new Notification(title, {
        body: bodyText,
        requireInteraction
      });
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
    } catch {}
  }

  function showPreAlertToast(message) {
    if (!els.appToast || !els.toastMessage) return;
    els.toastMessage.textContent = message;
    if (window.bootstrap?.Toast) {
      window.bootstrap.Toast.getOrCreateInstance(els.appToast, { delay: 6500 }).show();
    }
  }

  function triggerPreAlert(pause) {
    const msg = `⏳ Falta 1 min para colocar ${pause.name} (${pause.start}) — finalize seu atendimento!`;
    playChime('pre');
    showPreAlertToast(msg);
    sendDesktopNotification(`⏳ ${pause.name} em 1 minuto`, `Pausa agendada às ${pause.start}. Prepare-se para finalizar o atendimento.`, false);
  }

  function triggerShiftEndPreAlert(timeLabel) {
    const msg = `🏁 Falta 1 min para o Fim do Expediente (${timeLabel}) — prepare-se para bater o ponto!`;
    playChime('pre');
    showPreAlertToast(msg);
    sendDesktopNotification('🏁 Fim do Expediente em 1 minuto', `Saída programada às ${timeLabel}. Prepare-se para encerrar e bater o ponto.`, false);
  }

  function triggerAlarm({ mode, pauseName, timeLabel, detail }) {
    stopAlarmLoop();
    currentRingingAlarm = { mode, pauseName, timeLabel, detail };

    const isShiftEnd = mode === 'shiftEnd';
    const isEnd = mode === 'end' || isShiftEnd;
    const title = isShiftEnd
      ? 'Fim do Expediente — Bater Ponto!'
      : isEnd
        ? `Hora de TIRAR: ${pauseName}`
        : `Hora de COLOCAR: ${pauseName}`;

    if (els.ringCard) els.ringCard.classList.toggle('mode-end', isEnd);
    if (els.ringIcon) els.ringIcon.textContent = isShiftEnd ? '🏁' : (isEnd ? '✅' : '☕');
    if (els.ringTitle) els.ringTitle.textContent = title;
    if (els.ringDesc) els.ringDesc.textContent = detail;
    if (els.ringBackdrop) {
      els.ringBackdrop.classList.add('show');
      els.ringBackdrop.setAttribute('aria-hidden', 'false');
    }

    startAlarmSound(isEnd ? 'end' : 'start', false);

    let flashState = false;
    titleFlashInterval = setInterval(() => {
      flashState = !flashState;
      document.title = flashState ? `🔔 ${title}` : BASE_TITLE;
    }, 900);

    sendDesktopNotification(`⏰ ${title}`, detail);
  }

  function dismissAlarm() {
    stopAlarmLoop();
    currentRingingAlarm = null;
    if (els.ringBackdrop) {
      els.ringBackdrop.classList.remove('show');
      els.ringBackdrop.setAttribute('aria-hidden', 'true');
    }
  }

  function snoozeAlarm() {
    if (!currentRingingAlarm) return;
    const saved = { ...currentRingingAlarm };
    dismissAlarm();
    setTimeout(() => {
      triggerAlarm({
        ...saved,
        detail: `${saved.detail} (Lembrete adiado em 1 min)`
      });
    }, 60 * 1000);
  }

  // --- Cronômetro rápido (Iniciar pausa agora) ---
  function startQuickPauseTimer(pause) {
    const endAtMs = Date.now() + pause.durationMin * 60 * 1000;
    quickTimer = { pauseId: pause.id, name: pause.name, durationMin: pause.durationMin, endAtMs };
    updateClockAndSchedule();
  }

  function cancelQuickTimer() {
    quickTimer = null;
    updateClockAndSchedule();
  }

  // --- Próximo alarme programado ---
  function getNextScheduledAlarm(now) {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const upcoming = [];

    for (const p of config.pauses) {
      if (!p.enabled) continue;
      const startMin = timeToMinutes(p.start);
      const endMin = timeToMinutes(p.end);
      if (startMin !== null) {
        const diff = startMin > nowMin ? startMin - nowMin : (1440 - nowMin) + startMin;
        upcoming.push({ diff, time: p.start, label: `Colocar ${p.name}` });
      }
      if (endMin !== null) {
        const diff = endMin > nowMin ? endMin - nowMin : (1440 - nowMin) + endMin;
        upcoming.push({ diff, time: p.end, label: `Tirar ${p.name}` });
      }
    }

    if (config.shiftEnd?.enabled) {
      const shiftMin = timeToMinutes(config.shiftEnd.time);
      if (shiftMin !== null) {
        const diff = shiftMin > nowMin ? shiftMin - nowMin : (1440 - nowMin) + shiftMin;
        upcoming.push({ diff, time: config.shiftEnd.time, label: 'Fim do turno' });
      }
    }

    if (!upcoming.length) return null;
    upcoming.sort((a, b) => a.diff - b.diff);
    return upcoming[0];
  }

  function updateNotificationStatusUI() {
    if (!els.notifBtn || !els.notifStatus) return;
    if (!('Notification' in window)) {
      els.notifBtn.disabled = true;
      els.notifStatus.textContent = 'Notificações da área de trabalho não suportadas neste navegador.';
      return;
    }
    if (Notification.permission === 'granted') {
      els.notifBtn.classList.add('d-none');
      els.notifStatus.textContent = '🔔 Notificações do Windows ativas.';
    } else if (Notification.permission === 'denied') {
      els.notifBtn.disabled = true;
      els.notifStatus.textContent = 'Notificações bloqueadas nas permissões do navegador (o som e o aviso na tela continuam funcionando).';
    } else {
      els.notifBtn.classList.remove('d-none');
      els.notifStatus.textContent = 'Ative para receber aviso no Windows mesmo em outra janela.';
    }
  }

  function renderPauseCards() {
    els.cardsContainer.replaceChildren();
    for (const pause of config.pauses) {
      const card = document.createElement('div');
      card.className = `pause-item-card${pause.enabled ? ' enabled' : ''}`;

      const head = document.createElement('div');
      head.className = 'pause-item-head';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'pause-item-title';
      titleWrap.innerHTML = `<span>${pause.icon}</span><span>${pause.name}</span><span class="pause-duration-chip">${pause.durationMin === 60 ? '1 hora' : `${pause.durationMin} min`}</span>`;

      const toggleWrap = document.createElement('label');
      toggleWrap.className = 'form-check form-switch mb-0 d-flex align-items-center gap-2';
      toggleWrap.style.cursor = 'pointer';
      const toggleInput = document.createElement('input');
      toggleInput.type = 'checkbox';
      toggleInput.className = 'form-check-input';
      toggleInput.checked = pause.enabled;
      const toggleText = document.createElement('span');
      toggleText.className = 'small fw-semibold';
      toggleText.textContent = pause.enabled ? 'Alarme ativo' : 'Desativado';
      toggleInput.addEventListener('change', () => {
        pause.enabled = toggleInput.checked;
        card.classList.toggle('enabled', pause.enabled);
        toggleText.textContent = pause.enabled ? 'Alarme ativo' : 'Desativado';
        saveConfig();
        updateClockAndSchedule();
      });
      toggleWrap.append(toggleInput, toggleText);
      head.append(titleWrap, toggleWrap);

      const grid = document.createElement('div');
      grid.className = 'pause-time-grid';

      // Colocar pausa
      const startField = document.createElement('div');
      startField.className = 'pause-time-field';
      const startLabel = document.createElement('label');
      startLabel.textContent = 'Colocar pausa';
      const startInput = document.createElement('input');
      startInput.type = 'time';
      startInput.className = 'pause-time-input';
      startInput.value = pause.start;
      startField.append(startLabel, startInput);

      // Tirar pausa
      const endField = document.createElement('div');
      endField.className = 'pause-time-field';
      const endLabel = document.createElement('label');
      endLabel.textContent = 'Tirar pausa (voltar)';
      const endInput = document.createElement('input');
      endInput.type = 'time';
      endInput.className = 'pause-time-input';
      endInput.value = pause.end;
      endField.append(endLabel, endInput);

      startInput.addEventListener('change', () => {
        if (!isValidTime(startInput.value)) return;
        pause.start = startInput.value;
        pause.end = addMinutesToTime(pause.start, pause.durationMin);
        endInput.value = pause.end;
        if (!pause.enabled) {
          pause.enabled = true;
          toggleInput.checked = true;
          card.classList.add('enabled');
          toggleText.textContent = 'Alarme ativo';
        }
        saveConfig();
        updateClockAndSchedule();
      });

      endInput.addEventListener('change', () => {
        if (!isValidTime(endInput.value)) return;
        pause.end = endInput.value;
        saveConfig();
        updateClockAndSchedule();
      });

      const quickBtn = document.createElement('button');
      quickBtn.type = 'button';
      quickBtn.className = 'btn btn-outline-warning btn-sm';
      quickBtn.style.minHeight = '40px';
      quickBtn.innerHTML = `<i class="bi bi-stopwatch me-1" aria-hidden="true"></i>Iniciar agora`;
      quickBtn.title = `Inicia cronômetro de ${pause.durationMin === 60 ? '1 hora' : `${pause.durationMin} min`} agora e toca ao finalizar`;
      quickBtn.addEventListener('click', () => startQuickPauseTimer(pause));

      grid.append(startField, endField, quickBtn);
      card.append(head, grid);
      els.cardsContainer.append(card);
    }

    // 4º card opcional: Fim do Expediente / Bater Ponto
    const shift = config.shiftEnd || (config.shiftEnd = { enabled: false, time: '18:00' });
    const shiftCard = document.createElement('div');
    shiftCard.className = `pause-item-card pause-shift-card${shift.enabled ? ' enabled' : ''}`;

    const shiftHead = document.createElement('div');
    shiftHead.className = 'pause-item-head';

    const shiftTitle = document.createElement('div');
    shiftTitle.className = 'pause-item-title';
    shiftTitle.innerHTML = '<span>🏁</span><span>Fim do Expediente</span><span class="pause-duration-chip pause-shift-chip">Bater ponto</span>';

    const shiftToggleWrap = document.createElement('label');
    shiftToggleWrap.className = 'form-check form-switch mb-0 d-flex align-items-center gap-2';
    shiftToggleWrap.style.cursor = 'pointer';
    const shiftToggle = document.createElement('input');
    shiftToggle.type = 'checkbox';
    shiftToggle.className = 'form-check-input';
    shiftToggle.checked = shift.enabled;
    const shiftToggleText = document.createElement('span');
    shiftToggleText.className = 'small fw-semibold';
    shiftToggleText.textContent = shift.enabled ? 'Alarme ativo' : 'Desativado';
    shiftToggle.addEventListener('change', () => {
      shift.enabled = shiftToggle.checked;
      shiftCard.classList.toggle('enabled', shift.enabled);
      shiftToggleText.textContent = shift.enabled ? 'Alarme ativo' : 'Desativado';
      saveConfig();
      updateClockAndSchedule();
    });
    shiftToggleWrap.append(shiftToggle, shiftToggleText);
    shiftHead.append(shiftTitle, shiftToggleWrap);

    const shiftGrid = document.createElement('div');
    shiftGrid.className = 'pause-shift-grid';

    const shiftField = document.createElement('div');
    shiftField.className = 'pause-time-field';
    const shiftLabel = document.createElement('label');
    shiftLabel.textContent = 'Horário de saída';
    const shiftInput = document.createElement('input');
    shiftInput.type = 'time';
    shiftInput.className = 'pause-time-input';
    shiftInput.value = shift.time;
    shiftInput.addEventListener('change', () => {
      if (!isValidTime(shiftInput.value)) return;
      shift.time = shiftInput.value;
      if (!shift.enabled) {
        shift.enabled = true;
        shiftToggle.checked = true;
        shiftCard.classList.add('enabled');
        shiftToggleText.textContent = 'Alarme ativo';
      }
      saveConfig();
      updateClockAndSchedule();
    });
    shiftField.append(shiftLabel, shiftInput);

    const shiftHint = document.createElement('div');
    shiftHint.className = 'pause-shift-hint';
    shiftHint.textContent = 'Avisa na hora de encerrar o turno e bater o ponto (aparece também no Tela Ativa).';

    shiftGrid.append(shiftField, shiftHint);
    shiftCard.append(shiftHead, shiftGrid);
    els.cardsContainer.append(shiftCard);
  }

  function updateClockAndSchedule() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const hhmm = `${hh}:${mm}`;
    const fullTime = `${hh}:${mm}:${ss}`;

    if (els.toolbarClock) els.toolbarClock.textContent = fullTime;
    if (els.modalClock) els.modalClock.textContent = fullTime;
    if (els.modalDate) {
      els.modalDate.textContent = now.toLocaleDateString('pt-BR', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric'
      });
    }

    // 1. Verifica cronômetro rápido (Iniciar agora)
    if (quickTimer) {
      const remaining = quickTimer.endAtMs - Date.now();
      if (remaining <= 0) {
        const finished = quickTimer;
        quickTimer = null;
        triggerAlarm({
          mode: 'end',
          pauseName: finished.name,
          timeLabel: hhmm,
          detail: `Seu cronômetro de ${finished.durationMin === 60 ? '1 hora' : `${finished.durationMin} minutos`} acabou! Hora de tirar a pausa e voltar ao atendimento.`
        });
      }
    }

    // 2. Atualiza barra de cronômetro ativo + dica na toolbar
    if (quickTimer) {
      const countdown = formatCountdown(quickTimer.endAtMs - Date.now());
      els.toolbarBtn?.classList.add('timer-active');
      if (els.toolbarHint) els.toolbarHint.textContent = `${quickTimer.name}: ${countdown}`;
      if (els.activeTimerBar) els.activeTimerBar.classList.add('show');
      if (els.activeTimerText) {
        els.activeTimerText.textContent = `⏱️ ${quickTimer.name} em andamento — falta ${countdown} para tirar a pausa`;
      }
    } else {
      els.toolbarBtn?.classList.remove('timer-active');
      if (els.activeTimerBar) els.activeTimerBar.classList.remove('show');
      const next = getNextScheduledAlarm(now);
      if (els.toolbarHint) {
        els.toolbarHint.textContent = next ? `Próx: ${next.time} (${next.label})` : 'Pausas';
      }
    }

    // 3. Verifica alarmes programados (dispara uma única vez no minuto exato)
    const dayStr = todayKey(now);
    for (const pause of config.pauses) {
      if (!pause.enabled) continue;

      if (config.preAlertEnabled) {
        const preTime = addMinutesToTime(pause.start, -1);
        if (preTime === hhmm && now.getSeconds() <= 15) {
          const preKey = `${dayStr}|${pause.id}|pre|${hhmm}`;
          if (!firedKeys.has(preKey)) {
            firedKeys.add(preKey);
            triggerPreAlert(pause);
          }
        }
      }

      if (pause.start === hhmm && now.getSeconds() <= 15) {
        const key = `${dayStr}|${pause.id}|start|${hhmm}`;
        if (!firedKeys.has(key)) {
          firedKeys.add(key);
          triggerAlarm({
            mode: 'start',
            pauseName: pause.name,
            timeLabel: hhmm,
            detail: `Agora são ${hhmm}. Hora de colocar ${pause.name} (${pause.durationMin === 60 ? '1 hora' : `${pause.durationMin} min`}) — retorno previsto às ${pause.end}.`
          });
        }
      }

      if (pause.end === hhmm && now.getSeconds() <= 15) {
        const key = `${dayStr}|${pause.id}|end|${hhmm}`;
        if (!firedKeys.has(key)) {
          firedKeys.add(key);
          triggerAlarm({
            mode: 'end',
            pauseName: pause.name,
            timeLabel: hhmm,
            detail: `Agora são ${hhmm}. Hora de tirar ${pause.name} e voltar ao atendimento!`
          });
        }
      }
    }

    // 4. Verifica alarme de Fim do Expediente / Bater Ponto
    if (config.shiftEnd?.enabled && isValidTime(config.shiftEnd.time)) {
      if (config.preAlertEnabled) {
        const shiftPre = addMinutesToTime(config.shiftEnd.time, -1);
        if (shiftPre === hhmm && now.getSeconds() <= 15) {
          const preKey = `${dayStr}|shiftEnd|pre|${hhmm}`;
          if (!firedKeys.has(preKey)) {
            firedKeys.add(preKey);
            triggerShiftEndPreAlert(config.shiftEnd.time);
          }
        }
      }

      if (config.shiftEnd.time === hhmm && now.getSeconds() <= 15) {
        const key = `${dayStr}|shiftEnd|end|${hhmm}`;
        if (!firedKeys.has(key)) {
          firedKeys.add(key);
          triggerAlarm({
            mode: 'shiftEnd',
            pauseName: 'Fim do Expediente',
            timeLabel: hhmm,
            detail: `Agora são ${hhmm}. Bom descanso! Não esqueça de bater o ponto na saída.`
          });
        }
      }
    }
  }

  // Liga os controles
  if (els.chkSound) {
    els.chkSound.checked = config.soundEnabled;
    els.chkSound.addEventListener('change', () => {
      config.soundEnabled = els.chkSound.checked;
      saveConfig();
    });
  }

  if (els.chkRepeat) {
    els.chkRepeat.checked = config.repeatSound;
    els.chkRepeat.addEventListener('change', () => {
      config.repeatSound = els.chkRepeat.checked;
      saveConfig();
    });
  }

  if (els.chkPreAlert) {
    els.chkPreAlert.checked = config.preAlertEnabled;
    els.chkPreAlert.addEventListener('change', () => {
      config.preAlertEnabled = els.chkPreAlert.checked;
      saveConfig();
    });
  }

  if (els.volumeRange) {
    const syncVolumeUI = val => {
      const clamped = clampVolume(val);
      config.volume = clamped;
      els.volumeRange.value = String(clamped);
      if (els.volumeValue) els.volumeValue.textContent = `${clamped}%`;
      if (alarmAudio) alarmAudio.volume = clamped / 100;
    };
    syncVolumeUI(config.volume);
    els.volumeRange.addEventListener('input', () => {
      syncVolumeUI(els.volumeRange.value);
      saveConfig();
    });
  }

  els.testSoundBtn?.addEventListener('click', async () => {
    if (testingAudio) {
      stopAlarmLoop();
      return;
    }
    testingAudio = true;
    updateTestBtnUI();
    await startAlarmSound('start', true);
  });

  document.getElementById('pauseModal')?.addEventListener('hidden.bs.modal', () => {
    if (testingAudio) stopAlarmLoop();
  });

  els.notifBtn?.addEventListener('click', async () => {
    if (!('Notification' in window)) return;
    try {
      await Notification.requestPermission();
    } catch {}
    updateNotificationStatusUI();
  });

  els.cancelTimerBtn?.addEventListener('click', cancelQuickTimer);
  els.ringDismissBtn?.addEventListener('click', dismissAlarm);
  els.ringSnoozeBtn?.addEventListener('click', snoozeAlarm);

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && els.ringBackdrop?.classList.contains('show')) {
      dismissAlarm();
    }
  });

  renderPauseCards();
  updateNotificationStatusUI();
  updateClockAndSchedule();
  setInterval(updateClockAndSchedule, 1000);
})();
