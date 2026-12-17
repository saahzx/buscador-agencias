/**
 * MANTER TELA ATIVA + MINIPLAYER COMPACTO (PICTURE-IN-PICTURE) — BUSCADOR V2
 *
 * Ao clicar no botão 🖥️:
 * - Em HTTPS (Netlify) / localhost com suporte a Document PiP: abre um widget
 *   flutuante bem pequeno e nítido (220×86) com relógio, próxima pausa e Wake Lock.
 * - Em file:/// ou navegadores sem Document PiP: usa Video PiP compacto (280×160),
 *   evitando o esticamento do Opera em proporções ultra-largas.
 */
(() => {
  'use strict';

  const button = document.getElementById('wakeLockButton');
  if (!button) return;

  let active = false;
  let hostedInExternalPip = false;
  let handoffInProgress = false;
  let wakeLockSentinel = null;
  let pipWindow = null;
  let pipVideo = null;
  let pipCanvas = null;
  let pipCtx = null;
  let drawTimer = null;

  function showToast(message) {
    const toastEl = document.getElementById('appToast');
    const msgEl = document.getElementById('toastMessage');
    if (toastEl && msgEl && window.bootstrap?.Toast) {
      msgEl.textContent = message;
      window.bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 2600 }).show();
    }
  }

  function updateUI() {
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
    button.title = active
      ? 'Tela ativa + Relógio flutuante LIGADO (clique para fechar)'
      : 'Manter tela ativa com relógio flutuante (funciona mesmo em outra guia)';

    const notesWakeBtn = document.getElementById('notesWakeBtn') || pipWindow?.document?.getElementById('notesWakeBtn');
    if (notesWakeBtn) {
      notesWakeBtn.classList.toggle('is-active', active);
      notesWakeBtn.setAttribute('aria-pressed', String(active));
    }
  }

  function getClockSnapshot() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const timeStr = `${hh}:${mm}:${ss}`;
    const dateStr = now.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

    const pauseHintEl = document.getElementById('toolbarNextPause');
    const pauseBtnEl = document.getElementById('clockPauseButton');
    const isTimerRunning = Boolean(pauseBtnEl?.classList.contains('timer-active'));
    const rawHint = (pauseHintEl?.textContent || '').trim();
    const pauseLine = isTimerRunning
      ? `⏱ ${rawHint}`
      : (rawHint && rawHint !== 'Pausas' ? rawHint : 'Sem pausas ativas');

    return { timeStr, dateStr, pauseLine, isTimerRunning };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // --- Modo 1: Document Picture-in-Picture (super pequeno 220x86 em HTTPS/Netlify) ---
  async function startDocumentPip() {
    const dpip = window.documentPictureInPicture;
    if (!dpip || typeof dpip.requestWindow !== 'function') return false;

    const win = await dpip.requestWindow({ width: 224, height: 92 });
    pipWindow = win;

    win.document.title = 'Tela ativa';
    win.document.head.innerHTML = `<style>
      *{box-sizing:border-box;margin:0;padding:0}
      html,body{width:100%;height:100%;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif;
        background:linear-gradient(180deg,#0f172a,#020617);color:#f8fafc;user-select:none}
      .bar{height:3px;background:linear-gradient(90deg,#38bdf8,#4ade80,#38bdf8)}
      body.timer .bar{background:linear-gradient(90deg,#facc15,#fde68a,#facc15)}
      .wrap{height:calc(100% - 3px);padding:6px 10px 7px;display:flex;flex-direction:column;justify-content:space-between;align-items:center}
      .top{width:100%;display:flex;justify-content:space-between;align-items:center;font-size:10px;font-weight:700}
      .status{display:inline-flex;align-items:center;gap:5px;color:#86efac;letter-spacing:.04em}
      .dot{width:6px;height:6px;border-radius:99px;background:#4ade80;box-shadow:0 0 6px #4ade80}
      .date-group{display:inline-flex;align-items:center;gap:6px}
      .date{color:#94a3b8}
      .notes-mini-open{border:1px solid rgba(148,163,184,.28);background:rgba(30,41,59,.85);color:#bae6fd;
        border-radius:5px;padding:1px 5px;font-size:9.5px;font-weight:700;cursor:pointer;line-height:1.3}
      .notes-mini-open:hover{background:rgba(56,189,248,.22);border-color:rgba(125,211,252,.55);color:#fff}
      .clock{font-family:Consolas,"Cascadia Code",monospace;font-size:28px;font-weight:800;line-height:1;letter-spacing:.03em;color:#f8fafc}
      body.timer .clock{color:#fef08a}
      .pill{width:100%;text-align:center;font-size:10.5px;font-weight:700;color:#bae6fd;
        background:rgba(30,41,59,.78);border:1px solid rgba(148,163,184,.24);border-radius:7px;
        padding:3px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      body.timer .pill{color:#fef08a;background:rgba(250,204,21,.16);border-color:rgba(250,204,21,.45)}
    </style>`;

    win.document.body.innerHTML = `
      <div class="bar"></div>
      <div class="wrap">
        <div class="top">
          <span class="status"><span class="dot"></span>TELA ATIVA</span>
          <span class="date-group">
            <span class="date" id="pDate">--/--</span>
            <button type="button" class="notes-mini-open" id="pOpenNotes" title="Abrir Notas junto com o Relógio">Notas</button>
          </span>
        </div>
        <div class="clock" id="pClock">--:--:--</div>
        <div class="pill" id="pHint">Sem pausas ativas</div>
      </div>
    `;

    const pDate = win.document.getElementById('pDate');
    const pClock = win.document.getElementById('pClock');
    const pHint = win.document.getElementById('pHint');
    const pOpenNotes = win.document.getElementById('pOpenNotes');
    pOpenNotes?.addEventListener('click', () => {
      window.BuscadorNotas?.openInPiP?.();
    });

    const updateDocClock = () => {
      const snap = getClockSnapshot();
      if (pDate) pDate.textContent = snap.dateStr;
      if (pClock) pClock.textContent = snap.timeStr;
      if (pHint) pHint.textContent = snap.pauseLine;
      win.document.body.classList.toggle('timer', snap.isTimerRunning);
    };
    updateDocClock();
    drawTimer = setInterval(updateDocClock, 1000);

    // Pede Wake Lock diretamente na janela PiP (que fica sempre visível acima das outras guias)
    await acquireNativeWakeLock(win);
    await mountSilentKeepAliveVideo(win);

    win.addEventListener('pagehide', async () => {
      if (handoffInProgress || !active || hostedInExternalPip) return;
      active = false;
      await cleanupAll(false);
      updateUI();
      showToast('🖥️ Relógio flutuante fechado — modo tela ativa desativado.');
    }, { once: true });

    return true;
  }

  async function mountSilentKeepAliveVideo(targetWin) {
    if (!targetWin || targetWin.closed) return;
    try {
      const c = targetWin.document.createElement('canvas');
      c.width = 16; c.height = 16;
      const cx = c.getContext('2d');
      cx.fillStyle = '#020617'; cx.fillRect(0, 0, 16, 16);
      const v = targetWin.document.createElement('video');
      v.muted = true; v.playsInline = true; v.autoplay = true;
      v.style.cssText = 'position:fixed;width:2px;height:2px;bottom:0;left:0;opacity:0.001;pointer-events:none;';
      v.srcObject = c.captureStream(1);
      targetWin.document.body.append(v);
      pipVideo = v;
      await v.play();
    } catch {}
  }

  function prepareHandoffSync() {
    if (!active) return;
    handoffInProgress = true;
    hostedInExternalPip = false;
    if (drawTimer) {
      clearInterval(drawTimer);
      drawTimer = null;
    }
  }

  async function attachToExternalPip(hostWin) {
    if (!hostWin || hostWin.closed) {
      handoffInProgress = false;
      return false;
    }
    await cleanupAll(false);
    handoffInProgress = false;
    hostedInExternalPip = true;
    pipWindow = hostWin;
    active = true;

    const pushClock = () => {
      if (!hostedInExternalPip || !pipWindow || pipWindow.closed) return;
      window.BuscadorNotas?.setClockBarState?.(true, getClockSnapshot());
    };
    pushClock();
    drawTimer = setInterval(pushClock, 1000);

    await acquireNativeWakeLock(hostWin);
    await mountSilentKeepAliveVideo(hostWin);
    updateUI();
    return true;
  }

  async function onExternalPipClosed(reopenStandalone = false) {
    if (!hostedInExternalPip) return;
    hostedInExternalPip = false;
    pipWindow = null;

    if (drawTimer) {
      clearInterval(drawTimer);
      drawTimer = null;
    }
    window.BuscadorNotas?.setClockBarState?.(false);

    if (reopenStandalone && active) {
      let opened = false;
      try {
        opened = await startVideoPip();
      } catch {
        await cleanupAll(true);
      }
      if (!opened) {
        try { opened = await startDocumentPip(); } catch {}
      }
      updateUI();
      return;
    }

    await cleanupAll(false);
    active = false;
    updateUI();
    showToast('🖥️ Janela flutuante fechada — modo tela ativa desativado.');
  }

  // --- Modo 2: Video Picture-in-Picture compacto (280x160 — funciona até em file:///) ---
  function renderCanvasFrame() {
    if (!pipCtx || !pipCanvas) return;
    const ctx = pipCtx;
    const w = pipCanvas.width;
    const h = pipCanvas.height;
    const { timeStr, dateStr, pauseLine, isTimerRunning } = getClockSnapshot();

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#020617');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const glow = ctx.createRadialGradient(w * 0.5, 0, 8, w * 0.5, 0, w * 0.65);
    glow.addColorStop(0, isTimerRunning ? 'rgba(250, 204, 21, 0.22)' : 'rgba(56, 189, 248, 0.18)');
    glow.addColorStop(1, 'rgba(2, 6, 23, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const topLine = ctx.createLinearGradient(0, 0, w, 0);
    topLine.addColorStop(0, '#38bdf8');
    topLine.addColorStop(0.5, isTimerRunning ? '#facc15' : '#4ade80');
    topLine.addColorStop(1, '#38bdf8');
    ctx.fillStyle = topLine;
    ctx.fillRect(0, 0, w, 3);

    ctx.beginPath();
    ctx.arc(20, 24, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#4ade80';
    ctx.fill();

    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#86efac';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('TELA ATIVA', 31, 24);

    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(dateStr, w - 16, 24);

    ctx.font = '800 48px Consolas, "Cascadia Code", monospace';
    ctx.fillStyle = isTimerRunning ? '#fef08a' : '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeStr, w / 2, h * 0.52);

    const pillW = w - 28;
    const pillH = 28;
    const pillX = 14;
    const pillY = h - pillH - 12;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 9);
    ctx.fillStyle = isTimerRunning ? 'rgba(250, 204, 21, 0.16)' : 'rgba(30, 41, 59, 0.78)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = isTimerRunning ? 'rgba(250, 204, 21, 0.45)' : 'rgba(148, 163, 184, 0.24)';
    ctx.stroke();

    ctx.font = '700 12.5px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = isTimerRunning ? '#fef08a' : '#bae6fd';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let displayHint = pauseLine;
    while (ctx.measureText(displayHint).width > pillW - 18 && displayHint.length > 8) {
      displayHint = displayHint.slice(0, -2) + '…';
    }
    ctx.fillText(displayHint, w / 2, pillY + pillH / 2 + 0.5);
  }

  async function startVideoPip() {
    pipCanvas = document.createElement('canvas');
    // Proporção 1.75:1 (280×160): respeita altura mínima do Opera/Chrome sem esticar a largura
    pipCanvas.width = 280;
    pipCanvas.height = 160;
    pipCtx = pipCanvas.getContext('2d');
    if (!pipCtx || typeof pipCanvas.captureStream !== 'function') {
      throw new Error('Canvas stream não suportado neste navegador.');
    }

    renderCanvasFrame();
    drawTimer = setInterval(renderCanvasFrame, 1000);

    const stream = pipCanvas.captureStream(4);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.setAttribute('aria-hidden', 'true');
    video.style.cssText = 'position:fixed;width:2px;height:2px;bottom:0;left:0;opacity:0.001;pointer-events:none;z-index:-1;';
    video.srcObject = stream;
    document.body.append(video);
    pipVideo = video;

    video.addEventListener('leavepictureinpicture', async () => {
      if (handoffInProgress || !active || hostedInExternalPip) return;
      active = false;
      await cleanupAll(false);
      updateUI();
      showToast('🖥️ Miniplayer fechado — modo tela ativa desativado.');
    }, { once: true });

    await new Promise((resolve, reject) => {
      if (video.readyState >= 1) return resolve();
      video.addEventListener('loadedmetadata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error('Erro ao preparar vídeo do relógio.')), { once: true });
    });

    await video.play();

    let pipOpened = false;
    if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
      try {
        await video.requestPictureInPicture();
        pipOpened = true;
      } catch (err) {
        console.warn('Video PiP não pôde abrir:', err.message);
      }
    }

    await acquireNativeWakeLock(window);
    return pipOpened;
  }

  async function acquireNativeWakeLock(targetWin = window) {
    const nav = targetWin?.navigator;
    if (!nav || !('wakeLock' in nav) || typeof nav.wakeLock?.request !== 'function') return;
    try {
      const sentinel = await nav.wakeLock.request('screen');
      wakeLockSentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
      });
    } catch {}
  }

  async function cleanupAll(exitPip = true) {
    if (drawTimer) {
      clearInterval(drawTimer);
      drawTimer = null;
    }

    if (exitPip && pipWindow && !pipWindow.closed) {
      try { pipWindow.close(); } catch {}
    }
    pipWindow = null;

    if (exitPip && document.pictureInPictureElement && document.pictureInPictureElement === pipVideo) {
      try { await document.exitPictureInPicture(); } catch {}
    }

    if (pipVideo) {
      try {
        pipVideo.pause();
        const stream = pipVideo.srcObject;
        if (stream && typeof stream.getTracks === 'function') {
          stream.getTracks().forEach(track => track.stop());
        }
        pipVideo.srcObject = null;
        pipVideo.remove();
      } catch {}
      pipVideo = null;
    }

    pipCanvas = null;
    pipCtx = null;

    if (wakeLockSentinel) {
      try { await wakeLockSentinel.release(); } catch {}
      wakeLockSentinel = null;
    }
  }

  async function toggleWakeLock() {
    const notesPip = window.BuscadorNotas?.getPipWindow?.();

    if (active) {
      const wasHosted = hostedInExternalPip;
      active = false;
      hostedInExternalPip = false;
      await cleanupAll(!wasHosted);
      if (wasHosted) {
        window.BuscadorNotas?.setClockBarState?.(false);
      }
      updateUI();
      showToast('🖥️ Modo tela ativa desativado.');
      return;
    }

    // Se as Notas já estiverem em Picture-in-Picture, acopla o Relógio + Tela Ativa na mesma janela!
    if (notesPip && !notesPip.closed) {
      await attachToExternalPip(notesPip);
      showToast('🖥️ Relógio + Tela ativa ligados junto com as Notas!');
      return;
    }

    try {
      await cleanupAll(true);
      let opened = false;

      // 1. Prioriza Video PiP compacto (sem barra cinza do navegador quando só o relógio está ativo)
      try {
        opened = await startVideoPip();
      } catch {
        await cleanupAll(true);
      }

      // 2. Fallback para Document PiP apenas se o Video PiP não estiver disponível
      if (!opened) {
        opened = await startDocumentPip();
      }

      active = true;
      updateUI();
      if (opened) {
        showToast('🖥️ Relógio flutuante ativo! A tela não vai apagar mesmo trocando de guia.');
      } else {
        showToast('🖥️ Tela ativa ligada nesta aba.');
      }
    } catch (err) {
      active = false;
      await cleanupAll(true);
      updateUI();
      showToast('Não foi possível ativar o modo tela ativa neste navegador.');
      console.error(err);
    }
  }

  window.BuscadorTelaAtiva = {
    isActive: () => active,
    toggle: toggleWakeLock,
    prepareHandoffSync,
    attachToExternalPip,
    onExternalPipClosed
  };

  document.addEventListener('visibilitychange', () => {
    if (active && document.visibilityState === 'visible' && !wakeLockSentinel) {
      acquireNativeWakeLock(pipWindow && !pipWindow.closed ? pipWindow : window);
    }
  });

  window.addEventListener('pagehide', () => {
    cleanupAll(false);
  });

  button.addEventListener('click', toggleWakeLock);
  updateUI();
})();
