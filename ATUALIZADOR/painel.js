'use strict';

const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const {
  resolveTargetPaths,
  getDisplayName,
  readTargetsInfo,
  captureAndCompare,
  applyCaptureToHtml,
  listBackups,
  restoreBackup
} = require('./coletor.js');

function parseArgs(argv) {
  const args = {
    port: 4789,
    openBrowser: true,
    htmlPaths: []
  };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--no-open') args.openBrowser = false;
    else if (token === '--port' && argv[i + 1]) args.port = Number(argv[++i]) || 0;
    else if (token === '--html' && argv[i + 1]) args.htmlPaths.push(path.resolve(argv[++i]));
  }
  return args;
}

function openTargetInBrowser(target) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', target], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Requisição muito grande.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch { reject(new Error('JSON inválido no corpo da requisição.')); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function isLocalOrigin(req, port) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

function renderPanelHtml() {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Atualizador Local — Buscador de Agências CPFL / RGE</title>
  <style>
    :root {
      --bg: #020617;
      --surface: #0f172a;
      --surface-2: #172033;
      --text: #e5e7eb;
      --muted: #94a3b8;
      --primary: #38bdf8;
      --primary-soft: rgba(56, 189, 248, 0.14);
      --success: #4ade80;
      --success-soft: rgba(74, 222, 128, 0.14);
      --warning: #facc15;
      --warning-soft: rgba(250, 204, 21, 0.14);
      --danger: #fb7185;
      --danger-soft: rgba(251, 113, 133, 0.14);
      --border: rgba(148, 163, 184, 0.2);
      --radius: 16px;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
      color: var(--text);
      background:
        radial-gradient(circle at 12% 0%, rgba(56, 189, 248, .14), transparent 32%),
        radial-gradient(circle at 88% 8%, rgba(74, 222, 128, .08), transparent 32%),
        linear-gradient(180deg, #0f172a 0%, #020617 75%);
      padding: 24px 16px 48px;
    }
    .wrap {
      max-width: 1060px;
      margin: 0 auto;
      display: grid;
      gap: 18px;
    }
    .card {
      background: rgba(15, 23, 42, 0.88);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.3);
    }
    .header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
    }
    h1 {
      margin: 0;
      font-size: 1.55rem;
      letter-spacing: -0.02em;
      color: #f8fafc;
    }
    .subtitle {
      margin: 6px 0 0;
      color: var(--muted);
      font-size: 0.94rem;
    }
    .targets-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }
    .target-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      background: var(--primary-soft);
      color: #bae6fd;
      border: 1px solid rgba(56, 189, 248, 0.3);
      font-size: 0.82rem;
      font-weight: 600;
    }
    .target-pill button {
      padding: 2px 8px;
      font-size: 0.74rem;
      border-radius: 999px;
      background: rgba(2, 6, 23, 0.45);
      color: #e0f2fe;
      border: 1px solid rgba(125, 211, 252, 0.35);
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
      gap: 12px;
      margin-top: 14px;
    }
    .stat-box {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 13px 15px;
    }
    .stat-label {
      color: var(--muted);
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .stat-value {
      font-size: 1.38rem;
      font-weight: 800;
      color: #f8fafc;
      margin-top: 4px;
    }
    .stat-sub {
      color: var(--muted);
      font-size: 0.8rem;
      margin-top: 4px;
      word-break: break-all;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 16px;
    }
    button {
      border: 1px solid transparent;
      border-radius: 11px;
      padding: 11px 16px;
      font-size: 0.94rem;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.12s ease, opacity 0.15s ease, filter 0.15s ease;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    button:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }
    button:disabled { opacity: 0.48; cursor: not-allowed; }
    .btn-primary { background: linear-gradient(135deg, #0284c7, #38bdf8); color: #020617; }
    .btn-success { background: linear-gradient(135deg, #16a34a, #4ade80); color: #052e16; }
    .btn-secondary { background: #1e293b; color: #e2e8f0; border-color: var(--border); }
    .btn-danger { background: rgba(251, 113, 133, 0.16); color: #fda4af; border-color: rgba(251, 113, 133, 0.35); }
    .btn-small { padding: 6px 11px; font-size: 0.82rem; border-radius: 8px; }
    .banner {
      margin-top: 14px;
      padding: 12px 14px;
      border-radius: 12px;
      font-size: 0.92rem;
      line-height: 1.45;
      display: none;
    }
    .banner.show { display: block; }
    .banner.info { background: var(--primary-soft); border: 1px solid rgba(56, 189, 248, 0.35); color: #bae6fd; }
    .banner.success { background: var(--success-soft); border: 1px solid rgba(74, 222, 128, 0.35); color: #bbf7d0; }
    .banner.warning { background: var(--warning-soft); border: 1px solid rgba(250, 204, 21, 0.4); color: #fef08a; }
    .banner.error { background: var(--danger-soft); border: 1px solid rgba(251, 113, 133, 0.4); color: #fecdd3; }
    .sources-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
      margin-top: 12px;
    }
    .source-card {
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 13px 14px;
    }
    .source-card.ok { border-color: rgba(74, 222, 128, 0.35); }
    .source-card.fail { border-color: rgba(251, 113, 133, 0.45); }
    .source-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-weight: 700;
      margin-bottom: 6px;
    }
    .badge {
      padding: 3px 8px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 700;
    }
    .badge-ok { background: var(--success-soft); color: var(--success); }
    .badge-fail { background: var(--danger-soft); color: var(--danger); }
    .source-url {
      font-size: 0.75rem;
      color: var(--muted);
      margin-top: 6px;
      word-break: break-all;
    }
    .diff-summary {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin: 12px 0;
    }
    .diff-chip {
      padding: 6px 12px;
      border-radius: 10px;
      font-size: 0.85rem;
      font-weight: 700;
      background: var(--surface-2);
      border: 1px solid var(--border);
    }
    .diff-chip.changed { color: var(--warning); border-color: rgba(250, 204, 21, 0.35); }
    .diff-chip.added { color: var(--success); border-color: rgba(74, 222, 128, 0.35); }
    .diff-chip.removed { color: var(--danger); border-color: rgba(251, 113, 133, 0.35); }
    textarea {
      width: 100%;
      min-height: 290px;
      resize: vertical;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: #020617;
      color: #e2e8f0;
      font-family: Consolas, "Cascadia Code", monospace;
      font-size: 0.85rem;
      line-height: 1.48;
      padding: 14px;
    }
    .force-box {
      display: none;
      margin-top: 12px;
      padding: 10px 12px;
      border-radius: 10px;
      background: var(--warning-soft);
      border: 1px solid rgba(250, 204, 21, 0.35);
      color: #fef08a;
      font-size: 0.88rem;
    }
    .force-box.show { display: flex; align-items: center; gap: 10px; }
    .backup-list {
      display: grid;
      gap: 8px;
      margin-top: 10px;
    }
    .backup-item {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 0.86rem;
    }
    .muted { color: var(--muted); }
    h2 { margin: 0 0 8px; font-size: 1.08rem; color: #f8fafc; }
    .section-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
  </style>
</head>
<body>
  <main class="wrap">
    <section class="card">
      <div class="header">
        <div>
          <h1>Atualizador Local — Agências CPFL / RGE</h1>
          <p class="subtitle">Consulta diretamente as listas oficiais JSON da CPFL e atualiza os sites configurados com backup automático.</p>
        </div>
      </div>

      <div class="targets-bar" id="targetsBar">
        <span class="target-pill">Carregando arquivos alvo...</span>
      </div>

      <div class="stats-grid" id="currentStats">
        <div class="stat-box"><div class="stat-label">Total atual</div><div class="stat-value" id="statTotal">—</div><div class="stat-sub" id="statDate">Última atualização: —</div></div>
        <div class="stat-box"><div class="stat-label">RGE</div><div class="stat-value" id="statRGE">—</div><div class="stat-sub">Rio Grande Energia</div></div>
        <div class="stat-box"><div class="stat-label">PTA</div><div class="stat-value" id="statPTA">—</div><div class="stat-sub">CPFL Paulista</div></div>
        <div class="stat-box"><div class="stat-label">STA</div><div class="stat-value" id="statSTA">—</div><div class="stat-sub">CPFL Santa Cruz</div></div>
        <div class="stat-box"><div class="stat-label">PIR</div><div class="stat-value" id="statPIR">—</div><div class="stat-sub">CPFL Piratininga</div></div>
      </div>

      <div class="actions">
        <button id="btnCapturar" class="btn-primary">🌐 1. Capturar Sites Oficiais</button>
        <button id="btnAplicar" class="btn-success" disabled>⚡ 2. Aplicar nos Sites</button>
        <button id="btnEncerrar" class="btn-danger">✖ Encerrar Atualizador</button>
      </div>

      <label class="force-box" id="forceBox">
        <input type="checkbox" id="chkForce">
        <span>Estou ciente dos avisos de segurança acima e desejo liberar a gravação mesmo assim.</span>
      </label>

      <div class="banner" id="statusBanner"></div>
    </section>

    <section class="card" id="sourcesSection" style="display:none;">
      <h2>Fontes oficiais capturadas</h2>
      <div class="sources-grid" id="sourcesGrid"></div>
    </section>

    <section class="card">
      <div class="section-head">
        <h2>Relatório de comparação</h2>
        <button id="btnCopiar" class="btn-secondary btn-small" disabled>📋 Copiar Relatório</button>
      </div>
      <div class="diff-summary" id="diffSummary"></div>
      <textarea id="reportBox" readonly placeholder="Clique em '1. Capturar Sites Oficiais' para consultar as 4 distribuidoras e ver exatamente o que mudou antes de atualizar os HTMLs..."></textarea>
    </section>

    <section class="card">
      <div class="section-head">
        <h2>Backups automáticos</h2>
        <span class="muted" style="font-size:0.84rem;">Um backup é criado automaticamente para cada site antes de cada alteração.</span>
      </div>
      <div class="backup-list" id="backupList">
        <div class="muted" style="font-size:0.88rem;">Carregando backups...</div>
      </div>
    </section>
  </main>

  <script>
    const els = {
      targetsBar: document.getElementById('targetsBar'),
      statTotal: document.getElementById('statTotal'),
      statDate: document.getElementById('statDate'),
      statRGE: document.getElementById('statRGE'),
      statPTA: document.getElementById('statPTA'),
      statSTA: document.getElementById('statSTA'),
      statPIR: document.getElementById('statPIR'),
      btnCapturar: document.getElementById('btnCapturar'),
      btnAplicar: document.getElementById('btnAplicar'),
      btnEncerrar: document.getElementById('btnEncerrar'),
      btnCopiar: document.getElementById('btnCopiar'),
      forceBox: document.getElementById('forceBox'),
      chkForce: document.getElementById('chkForce'),
      statusBanner: document.getElementById('statusBanner'),
      sourcesSection: document.getElementById('sourcesSection'),
      sourcesGrid: document.getElementById('sourcesGrid'),
      diffSummary: document.getElementById('diffSummary'),
      reportBox: document.getElementById('reportBox'),
      backupList: document.getElementById('backupList')
    };

    let lastCapture = null;

    function setBanner(type, text) {
      els.statusBanner.className = 'banner show ' + type;
      els.statusBanner.textContent = text;
    }

    function escapeHtml(str) {
      return String(str || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function renderStatus(data) {
      const info = data.currentInfo;
      const targets = data.targets || [info];
      els.targetsBar.innerHTML = targets.map((t, idx) =>
        '<span class="target-pill" title="' + escapeHtml(t.htmlPath) + '">' +
          '📄 <strong>' + escapeHtml(t.displayName || t.fileName) + '</strong>' +
          '<span>(' + t.total + ' • ' + escapeHtml(t.lastUpdatedDate) + ')</span>' +
          '<button type="button" data-open-target="' + idx + '">Abrir</button>' +
        '</span>'
      ).join('');
      els.btnAplicar.textContent = targets.length > 1
        ? '⚡ 2. Aplicar nos ' + targets.length + ' Sites'
        : '⚡ 2. Aplicar Atualização no HTML';
      els.statTotal.textContent = info.total;
      els.statDate.textContent = 'Rodapé: Atualizado ' + info.lastUpdatedDate;
      els.statRGE.textContent = info.byCompany.RGE ?? 0;
      els.statPTA.textContent = info.byCompany.PTA ?? 0;
      els.statSTA.textContent = info.byCompany.STA ?? 0;
      els.statPIR.textContent = info.byCompany.PIR ?? 0;
      renderBackups(data.backups || []);
    }

    function renderBackups(backups) {
      if (!backups.length) {
        els.backupList.innerHTML = '<div class="muted" style="font-size:0.88rem;">Nenhum backup salvo ainda. O primeiro será criado na próxima atualização.</div>';
        return;
      }
      els.backupList.innerHTML = backups.map(b => {
        const kb = (b.sizeBytes / 1024).toFixed(1);
        const dest = b.targetDisplayName ? ' → ' + escapeHtml(b.targetDisplayName) : '';
        return '<div class="backup-item">' +
          '<div><strong>' + escapeHtml(b.name) + '</strong> <span class="muted">(' + escapeHtml(b.createdAtBR) + ' • ' + kb + ' KB' + dest + ')</span></div>' +
          '<button class="btn-secondary btn-small" data-restore="' + escapeHtml(b.name) + '">↩ Restaurar</button>' +
        '</div>';
      }).join('');
    }

    function updateApplyButtonState() {
      if (!lastCapture || lastCapture.hasSourceError) {
        els.btnAplicar.disabled = true;
        return;
      }
      if (lastCapture.safety.safe) {
        els.btnAplicar.disabled = false;
      } else {
        els.btnAplicar.disabled = !els.chkForce.checked;
      }
    }

    function renderCapture(capture) {
      lastCapture = capture;
      els.sourcesSection.style.display = 'block';
      els.sourcesGrid.innerHTML = capture.sources.map(s => {
        const deltaText = s.delta > 0 ? '+' + s.delta : String(s.delta);
        const badge = s.ok
          ? '<span class="badge badge-ok">OK (' + s.total + ')</span>'
          : '<span class="badge badge-fail">ERRO</span>';
        const detail = s.ok
          ? 'Anterior: ' + s.previousTotal + ' • Diferença: <strong>' + deltaText + '</strong><div class="source-url">' + escapeHtml(s.listUrl) + '</div>'
          : '<div style="color:#fda4af;font-size:0.84rem;margin-top:4px;">' + escapeHtml(s.error) + '</div>';
        return '<div class="source-card ' + (s.ok ? 'ok' : 'fail') + '">' +
          '<div class="source-head"><span>[' + escapeHtml(s.sigla) + '] ' + escapeHtml(s.empresa) + '</span>' + badge + '</div>' +
          '<div style="font-size:0.85rem;">' + detail + '</div>' +
        '</div>';
      }).join('');

      const d = capture.diffSummary;
      els.diffSummary.innerHTML =
        '<span class="diff-chip">Anterior: ' + d.anterior + ' → Novo: ' + d.novo + '</span>' +
        '<span class="diff-chip">Sem alteração: ' + d.inalteradas + '</span>' +
        '<span class="diff-chip changed">Alteradas: ' + d.alteradas + '</span>' +
        '<span class="diff-chip added">Incluídas: ' + d.novas + '</span>' +
        '<span class="diff-chip removed">Ausentes: ' + d.removidas + '</span>';

      els.reportBox.value = capture.reportText;
      els.btnCopiar.disabled = false;
      els.chkForce.checked = false;

      if (capture.hasSourceError) {
        els.forceBox.classList.remove('show');
        setBanner('error', 'Uma ou mais distribuidoras falharam ao carregar. Tente capturar novamente antes de atualizar.');
      } else if (!capture.safety.safe) {
        els.forceBox.classList.add('show');
        setBanner('warning', 'Atenção (verificação de segurança): ' + capture.safety.warnings.join(' '));
      } else {
        els.forceBox.classList.remove('show');
        setBanner('info', 'Captura concluída com ' + capture.totalNew + ' agências! Revise o relatório abaixo e clique no botão verde para aplicar.');
      }
      updateApplyButtonState();
    }

    async function api(url, options = {}) {
      const res = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...options
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro na requisição (' + res.status + ')');
      return data;
    }

    async function loadStatus() {
      try {
        const data = await api('/api/status');
        renderStatus(data);
      } catch (err) {
        setBanner('error', 'Erro ao ler os arquivos HTML: ' + err.message);
      }
    }

    els.chkForce.addEventListener('change', updateApplyButtonState);

    els.targetsBar.addEventListener('click', async event => {
      const btn = event.target.closest('button[data-open-target]');
      if (!btn) return;
      try {
        await api('/api/abrir-buscador', {
          method: 'POST',
          body: JSON.stringify({ index: Number(btn.getAttribute('data-open-target')) })
        });
      } catch (err) {
        setBanner('error', 'Não foi possível abrir o site: ' + err.message);
      }
    });

    els.btnCapturar.addEventListener('click', async () => {
      els.btnCapturar.disabled = true;
      els.btnAplicar.disabled = true;
      setBanner('info', 'Consultando os 4 sites oficiais da CPFL / RGE... aguarde alguns segundos.');
      try {
        const data = await api('/api/capturar', { method: 'POST', body: '{}' });
        renderCapture(data);
      } catch (err) {
        setBanner('error', 'Falha na captura: ' + err.message);
      } finally {
        els.btnCapturar.disabled = false;
      }
    });

    els.btnAplicar.addEventListener('click', async () => {
      els.btnAplicar.disabled = true;
      els.btnCapturar.disabled = true;
      setBanner('info', 'Criando backups automáticos e gravando atualização nos sites...');
      try {
        const data = await api('/api/aplicar', {
          method: 'POST',
          body: JSON.stringify({ force: els.chkForce.checked })
        });
        renderStatus(data.status);
        els.forceBox.classList.remove('show');
        const names = (data.applied.updatedFiles || []).map(f => f.displayName).join(' e ');
        setBanner('success', '✅ Atualizado com sucesso: ' + names + ' (' + data.applied.totalWritten + ' agências • Atualizado ' + data.applied.dateBR + ').');
      } catch (err) {
        setBanner('error', 'Erro ao aplicar atualização: ' + err.message);
      } finally {
        els.btnCapturar.disabled = false;
        updateApplyButtonState();
      }
    });

    els.btnCopiar.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(els.reportBox.value);
        setBanner('info', '📋 Relatório copiado para a área de transferência.');
      } catch {
        els.reportBox.select();
        document.execCommand('copy');
        setBanner('info', '📋 Relatório copiado.');
      }
    });

    els.backupList.addEventListener('click', async event => {
      const btn = event.target.closest('button[data-restore]');
      if (!btn) return;
      const name = btn.getAttribute('data-restore');
      if (!confirm('Deseja restaurar o backup "' + name + '"? Um backup de segurança do arquivo atual será salvo antes.')) return;
      try {
        const data = await api('/api/restaurar', { method: 'POST', body: JSON.stringify({ name }) });
        renderStatus(data.status);
        setBanner('success', '↩ Backup "' + name + '" restaurado em ' + data.restored.targetDisplayName + ' (' + data.restored.totalRecords + ' agências).');
      } catch (err) {
        setBanner('error', 'Erro ao restaurar backup: ' + err.message);
      }
    });

    let sessionStream = null;
    try {
      sessionStream = new EventSource('/api/sessao');
    } catch {}

    window.addEventListener('pagehide', () => {
      if (sessionStream) {
        try { sessionStream.close(); } catch {}
      }
    });

    els.btnEncerrar.addEventListener('click', async () => {
      setBanner('info', 'Encerrando servidor local... você já pode fechar esta aba.');
      if (sessionStream) {
        try { sessionStream.close(); } catch {}
      }
      try { await api('/api/encerrar', { method: 'POST', body: '{}' }); } catch {}
      els.btnCapturar.disabled = true;
      els.btnAplicar.disabled = true;
      els.btnEncerrar.disabled = true;
    });

    loadStatus();
  </script>
</body>
</html>`;
}

function startServer(options = {}) {
  const targetInput = (options.htmlPaths && options.htmlPaths.length) ? options.htmlPaths : options.htmlPath;
  const targetPaths = resolveTargetPaths(targetInput);
  const preferredPort = options.port !== undefined ? options.port : 4789;
  const openBrowser = options.openBrowser !== undefined ? options.openBrowser : true;
  const autoShutdownGraceMs = options.autoShutdownGraceMs !== undefined ? options.autoShutdownGraceMs : 4000;
  const exitOnShutdown = options.exitOnShutdown !== undefined ? options.exitOnShutdown : (require.main === module);

  let latestCapture = null;
  let boundPort = preferredPort;
  let activeOperations = 0;
  let hadSession = false;
  let shutdownTimer = null;
  let shuttingDown = false;
  const sseClients = new Set();

  function buildStatusPayload() {
    const { primary, targets } = readTargetsInfo(targetPaths);
    return {
      currentInfo: {
        htmlPath: primary.htmlPath,
        fileName: primary.fileName,
        displayName: primary.displayName,
        total: primary.total,
        byCompany: primary.byCompany,
        lastUpdatedDate: primary.lastUpdatedDate
      },
      targets,
      backups: listBackups(targetPaths),
      hasCapture: Boolean(latestCapture)
    };
  }

  function cancelAutoShutdown() {
    if (shutdownTimer) {
      clearTimeout(shutdownTimer);
      shutdownTimer = null;
    }
  }

  function shutdownServer(reason = 'encerramento solicitado') {
    if (shuttingDown) return;
    shuttingDown = true;
    cancelAutoShutdown();
    console.log(`\nEncerrando servidor local (${reason})...`);
    for (const client of sseClients) {
      try { clearInterval(client.pingTimer); client.res.end(); } catch {}
    }
    sseClients.clear();
    server.close(() => {
      if (exitOnShutdown) process.exit(0);
    });
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    if (exitOnShutdown) {
      setTimeout(() => process.exit(0), 1000).unref();
    }
  }

  function scheduleAutoShutdown() {
    if (!hadSession || shuttingDown || sseClients.size > 0 || activeOperations > 0 || autoShutdownGraceMs <= 0) return;
    cancelAutoShutdown();
    shutdownTimer = setTimeout(() => {
      shutdownTimer = null;
      if (hadSession && sseClients.size === 0 && activeOperations === 0) {
        shutdownServer('guia do navegador fechada');
      }
    }, autoShutdownGraceMs);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);

      if (req.method === 'POST' && !isLocalOrigin(req, boundPort)) {
        return sendJson(res, 403, { error: 'Origem não autorizada.' });
      }

      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(renderPanelHtml());
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/sessao') {
        hadSession = true;
        cancelAutoShutdown();
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive'
        });
        res.write(': conectado\n\n');
        const pingTimer = setInterval(() => {
          try { res.write(': ping\n\n'); } catch {}
        }, 15000);
        const client = { res, pingTimer };
        sseClients.add(client);
        req.on('close', () => {
          clearInterval(pingTimer);
          sseClients.delete(client);
          scheduleAutoShutdown();
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/status') {
        return sendJson(res, 200, buildStatusPayload());
      }

      if (req.method === 'POST' && url.pathname === '/api/capturar') {
        activeOperations += 1;
        cancelAutoShutdown();
        try {
          const capture = await captureAndCompare({ htmlPaths: targetPaths });
          latestCapture = capture;
          return sendJson(res, 200, {
            capturedAt: capture.capturedAt,
            dateBR: capture.dateBR,
            totalNew: capture.totalNew,
            byCompanyNew: capture.byCompanyNew,
            sources: capture.sources,
            hasSourceError: capture.sources.some(s => !s.ok),
            safety: capture.safety,
            diffSummary: {
              anterior: capture.diff.anterior,
              novo: capture.diff.novo,
              inalteradas: capture.diff.inalteradas.length,
              alteradas: capture.diff.alteradas.length,
              novas: capture.diff.novas.length,
              removidas: capture.diff.removidas.length,
              ambiguas: capture.diff.ambiguas.length
            },
            reportText: capture.reportText
          });
        } finally {
          activeOperations -= 1;
          if (sseClients.size === 0 && !shuttingDown) scheduleAutoShutdown();
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/aplicar') {
        activeOperations += 1;
        cancelAutoShutdown();
        try {
          const body = await readJsonBody(req);
          if (!latestCapture) {
            return sendJson(res, 400, { error: 'Nenhuma captura em memória. Clique primeiro em Capturar Sites Oficiais.' });
          }
          const applied = applyCaptureToHtml(latestCapture, {
            htmlPaths: targetPaths,
            force: Boolean(body.force)
          });
          return sendJson(res, 200, {
            applied,
            status: buildStatusPayload()
          });
        } finally {
          activeOperations -= 1;
          if (sseClients.size === 0 && !shuttingDown) scheduleAutoShutdown();
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/restaurar') {
        activeOperations += 1;
        cancelAutoShutdown();
        try {
          const body = await readJsonBody(req);
          const explicit = targetPaths.length === 1 ? targetPaths[0] : undefined;
          const restored = restoreBackup(body.name, explicit);
          return sendJson(res, 200, {
            restored,
            status: buildStatusPayload()
          });
        } finally {
          activeOperations -= 1;
          if (sseClients.size === 0 && !shuttingDown) scheduleAutoShutdown();
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/abrir-buscador') {
        const body = await readJsonBody(req);
        const index = Number.isInteger(body.index) ? body.index : 0;
        const chosen = targetPaths[index] || targetPaths[0];
        openTargetInBrowser(chosen);
        return sendJson(res, 200, { ok: true, opened: getDisplayName(chosen) });
      }

      if (req.method === 'POST' && url.pathname === '/api/encerrar') {
        sendJson(res, 200, { ok: true });
        setTimeout(() => shutdownServer('botão Encerrar Atualizador'), 150);
        return;
      }

      sendJson(res, 404, { error: 'Rota não encontrada.' });
    } catch (error) {
      sendJson(res, 500, { error: error.message || 'Erro interno.' });
    }
  });

  function onListening() {
    boundPort = server.address().port;
    const panelUrl = `http://127.0.0.1:${boundPort}`;
    console.log('============================================================');
    console.log('  PAINEL LOCAL DO ATUALIZADOR DE AGÊNCIAS CPFL / RGE');
    console.log('============================================================');
    console.log(`Arquivos alvo: ${targetPaths.map(getDisplayName).join(' e ')}`);
    console.log(`Endereço     : ${panelUrl}`);
    console.log('O servidor encerra automaticamente ~4 segundos após fechar a guia do navegador.');
    console.log('Você também pode clicar em "Encerrar Atualizador" ou pressionar Ctrl+C.\n');
    if (openBrowser) {
      openTargetInBrowser(panelUrl);
    }
  }

  server.on('error', err => {
    if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
      server.listen(0, '127.0.0.1', onListening);
    } else {
      console.error('Erro ao iniciar servidor local:', err.message);
      process.exit(1);
    }
  });

  server.listen(preferredPort, '127.0.0.1', onListening);
  return server;
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  startServer(args);
}

module.exports = { startServer };
