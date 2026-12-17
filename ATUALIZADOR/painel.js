'use strict';

const http = require('http');
const path = require('path');
const { spawn, execFile } = require('child_process');
const {
  ROOT_DIR,
  AgenciasData,
  resolveTargetPaths,
  getDisplayName,
  readTargetsInfo,
  loadManualOverrides,
  saveManualOverrides,
  applyManualOverridesToTargets,
  captureAndCompare,
  applyCaptureToHtml,
  listBackups,
  restoreBackup
} = require('./coletor.js');

function runGit(args) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: ROOT_DIR, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const detail = (stderr || stdout || err.message || '').trim();
        return reject(new Error(detail || `Erro ao executar git ${args[0]}`));
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function getGitPendingInfo() {
  try {
    const { stdout } = await runGit(['status', '--porcelain']);
    const files = stdout
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => line.slice(2).trim());
    return { available: true, count: files.length, files };
  } catch {
    return { available: false, count: 0, files: [] };
  }
}

async function publishToGitHub() {
  const pending = await getGitPendingInfo();
  if (!pending.available) {
    throw new Error('Git não disponível nesta pasta.');
  }
  if (pending.count === 0) {
    return {
      skipped: true,
      message: 'Tudo já está sincronizado com o GitHub — nada enviado (0 créditos gastos no Netlify).'
    };
  }

  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const msg = `Atualizacao pelo painel local (${dd}/${mm}/${yyyy} ${hh}:${mi})`;

  await runGit(['add', '-A']);
  await runGit(['commit', '-m', msg]);

  try {
    await runGit(['pull', '--rebase', 'origin', 'main']);
  } catch (err) {
    try { await runGit(['rebase', '--abort']); } catch {}
    throw new Error('Houve uma atualização recente no GitHub que conflitou com a versão local. Tente clicar em "1. Capturar Sites Oficiais" e "2. Aplicar" antes de publicar novamente. Detalhe: ' + err.message);
  }

  await runGit(['push', 'origin', 'main']);
  return {
    skipped: false,
    filesCount: pending.count,
    message: `🚀 Publicado no GitHub com sucesso (${pending.count} ${pending.count === 1 ? 'arquivo' : 'arquivos'})! O Netlify atualiza o site online automaticamente em ~15 segundos.`
  };
}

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
    .btn-publish { background: linear-gradient(135deg, #9333ea, #6366f1); color: #ffffff; }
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
    .manual-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 10px;
    }
    .manual-form-box {
      display: none;
      margin-top: 14px;
      padding: 16px;
      border-radius: 14px;
      background: rgba(2, 6, 23, 0.58);
      border: 1px solid rgba(56, 189, 248, 0.28);
    }
    .manual-form-box.show { display: block; }
    .manual-search-wrap {
      margin-bottom: 12px;
      padding-bottom: 12px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    }
    .manual-search-results {
      display: grid;
      gap: 6px;
      margin-top: 8px;
      max-height: 210px;
      overflow-y: auto;
    }
    .manual-pick-btn {
      width: 100%;
      text-align: left;
      padding: 9px 12px;
      border-radius: 10px;
      border: 1px solid rgba(148, 163, 184, 0.22);
      background: var(--surface-2);
      color: var(--text);
      cursor: pointer;
      font-size: 0.85rem;
    }
    .manual-pick-btn:hover {
      border-color: var(--primary);
      background: rgba(56, 189, 248, 0.12);
    }
    .manual-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;
    }
    .manual-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .manual-field.full {
      grid-column: 1 / -1;
    }
    .manual-field label {
      font-size: 0.76rem;
      font-weight: 700;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .manual-input {
      width: 100%;
      padding: 9px 11px;
      border-radius: 10px;
      border: 1px solid rgba(148, 163, 184, 0.25);
      background: #0b1220;
      color: #f8fafc;
      font-size: 0.88rem;
      font-family: inherit;
    }
    .manual-input:focus {
      outline: none;
      border-color: var(--primary);
    }
    .manual-list {
      display: grid;
      gap: 8px;
      margin-top: 12px;
    }
    .manual-item {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 11px 13px;
      font-size: 0.86rem;
    }
    .manual-badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.73rem;
      font-weight: 800;
      margin-right: 6px;
    }
    .manual-badge.lock {
      background: var(--warning-soft);
      color: #fde68a;
      border: 1px solid rgba(250, 204, 21, 0.35);
    }
    .manual-badge.add {
      background: var(--success-soft);
      color: #86efac;
      border: 1px solid rgba(74, 222, 128, 0.35);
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
        <button id="btnPublicar" class="btn-publish" disabled>🚀 3. Publicar no Site (GitHub)</button>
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
        <h2>🔒 Correções Manuais (Travadas &amp; Agências Novas)</h2>
        <span class="muted" style="font-size:0.84rem;">Sempre têm prioridade sobre o site da CPFL/RGE — o atualizador (PC e GitHub) nunca apaga.</span>
      </div>

      <div class="manual-actions">
        <button type="button" id="btnOpenLockForm" class="btn-secondary btn-small">🔒 Corrigir / Travar agência existente</button>
        <button type="button" id="btnOpenAddForm" class="btn-secondary btn-small">➕ Adicionar agência nova</button>
      </div>

      <div id="manualFormBox" class="manual-form-box">
        <div class="section-head" style="margin-bottom:10px;">
          <strong id="manualFormTitle" style="color:#f8fafc;">Nova correção manual</strong>
          <button type="button" id="btnCloseManualForm" class="btn-secondary btn-small">Fechar</button>
        </div>

        <div id="manualSearchWrap" class="manual-search-wrap">
          <div class="manual-field">
            <label for="manualSearchInput">1. Pesquise a agência que deseja corrigir/travar (ex.: Mirassol)</label>
            <input type="search" id="manualSearchInput" class="manual-input" placeholder="Digite o nome da cidade ou bairro...">
          </div>
          <div id="manualSearchResults" class="manual-search-results"></div>
        </div>

        <form id="manualForm">
          <input type="hidden" id="mfKind" value="travada">
          <input type="hidden" id="mfId" value="">
          <input type="hidden" id="mfBairroAlvo" value="">
          <input type="hidden" id="mfUnidadeAlvo" value="">

          <div class="manual-grid">
            <div class="manual-field">
              <label for="mfEmpresa">Distribuidora *</label>
              <select id="mfEmpresa" class="manual-input" required>
                <option value="PTA">PTA — CPFL Paulista</option>
                <option value="RGE">RGE — Rio Grande Energia</option>
                <option value="STA">STA — CPFL Santa Cruz</option>
                <option value="PIR">PIR — CPFL Piratininga</option>
              </select>
            </div>
            <div class="manual-field">
              <label for="mfCidade">Cidade *</label>
              <input type="text" id="mfCidade" class="manual-input" required placeholder="Ex.: Mirassol">
            </div>
            <div class="manual-field">
              <label for="mfUf">UF *</label>
              <input type="text" id="mfUf" class="manual-input" maxlength="2" required placeholder="SP ou RS">
            </div>
            <div class="manual-field">
              <label for="mfTipo">Tipo *</label>
              <input type="text" id="mfTipo" class="manual-input" required placeholder="Rede Fácil ou Agência CPFL / RGE">
            </div>
            <div class="manual-field">
              <label for="mfUnidade">Unidade / Estabelecimento</label>
              <input type="text" id="mfUnidade" class="manual-input" placeholder="Nome da loja / unidade">
            </div>
            <div class="manual-field">
              <label for="mfBairro">Bairro</label>
              <input type="text" id="mfBairro" class="manual-input" placeholder="Ex.: Centro">
            </div>
            <div class="manual-field full">
              <label for="mfEndereco">Endereço *</label>
              <input type="text" id="mfEndereco" class="manual-input" required placeholder="Ex.: Rua Nova, 123">
            </div>
            <div class="manual-field">
              <label for="mfCep">CEP</label>
              <input type="text" id="mfCep" class="manual-input" placeholder="Ex.: 15130-000">
            </div>
            <div class="manual-field">
              <label for="mfHorario">Horário de atendimento *</label>
              <input type="text" id="mfHorario" class="manual-input" required placeholder="Ex.: Segunda à Sexta das 08h às 16h">
            </div>
            <div class="manual-field full">
              <label for="mfMotivo">Observação / Motivo (opcional)</label>
              <input type="text" id="mfMotivo" class="manual-input" placeholder="Ex.: Comunicado interno — endereço desatualizado no site da CPFL">
            </div>
          </div>

          <div class="actions" style="margin-top:14px;">
            <button type="submit" id="btnSaveManual" class="btn-success btn-small">💾 Salvar e aplicar nos sites agora</button>
          </div>
        </form>
      </div>

      <div id="manualList" class="manual-list">
        <div class="muted" style="font-size:0.86rem;">Nenhuma correção manual cadastrada ainda.</div>
      </div>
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
      btnPublicar: document.getElementById('btnPublicar'),
      btnEncerrar: document.getElementById('btnEncerrar'),
      btnCopiar: document.getElementById('btnCopiar'),
      forceBox: document.getElementById('forceBox'),
      chkForce: document.getElementById('chkForce'),
      statusBanner: document.getElementById('statusBanner'),
      sourcesSection: document.getElementById('sourcesSection'),
      sourcesGrid: document.getElementById('sourcesGrid'),
      diffSummary: document.getElementById('diffSummary'),
      reportBox: document.getElementById('reportBox'),
      backupList: document.getElementById('backupList'),
      btnOpenLockForm: document.getElementById('btnOpenLockForm'),
      btnOpenAddForm: document.getElementById('btnOpenAddForm'),
      btnCloseManualForm: document.getElementById('btnCloseManualForm'),
      manualFormBox: document.getElementById('manualFormBox'),
      manualFormTitle: document.getElementById('manualFormTitle'),
      manualSearchWrap: document.getElementById('manualSearchWrap'),
      manualSearchInput: document.getElementById('manualSearchInput'),
      manualSearchResults: document.getElementById('manualSearchResults'),
      manualForm: document.getElementById('manualForm'),
      btnSaveManual: document.getElementById('btnSaveManual'),
      manualList: document.getElementById('manualList'),
      mfKind: document.getElementById('mfKind'),
      mfId: document.getElementById('mfId'),
      mfBairroAlvo: document.getElementById('mfBairroAlvo'),
      mfUnidadeAlvo: document.getElementById('mfUnidadeAlvo'),
      mfEmpresa: document.getElementById('mfEmpresa'),
      mfCidade: document.getElementById('mfCidade'),
      mfUf: document.getElementById('mfUf'),
      mfTipo: document.getElementById('mfTipo'),
      mfUnidade: document.getElementById('mfUnidade'),
      mfBairro: document.getElementById('mfBairro'),
      mfEndereco: document.getElementById('mfEndereco'),
      mfCep: document.getElementById('mfCep'),
      mfHorario: document.getElementById('mfHorario'),
      mfMotivo: document.getElementById('mfMotivo')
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
      renderManualOverrides(data.manualOverrides || { travadas: [], adicionadas: [] });
      updatePublishButton(data.gitPending);
    }

    function updatePublishButton(gitPending) {
      if (!els.btnPublicar) return;
      if (!gitPending || !gitPending.available) {
        els.btnPublicar.disabled = true;
        els.btnPublicar.textContent = '🚀 3. Publicar no Site (Git indisponível)';
        return;
      }
      if (gitPending.count > 0) {
        els.btnPublicar.disabled = false;
        els.btnPublicar.textContent = '🚀 3. Publicar no Site (' + gitPending.count + (gitPending.count === 1 ? ' alteração)' : ' alterações)');
        els.btnPublicar.title = 'Arquivos prontos para enviar: ' + (gitPending.files || []).join(', ');
      } else {
        els.btnPublicar.disabled = true;
        els.btnPublicar.textContent = '✅ Site já publicado (sem alterações)';
        els.btnPublicar.title = 'Nenhuma alteração local pendente para enviar ao GitHub.';
      }
    }

    let currentOverrides = { travadas: [], adicionadas: [] };

    function renderManualOverrides(overrides) {
      currentOverrides = overrides || { travadas: [], adicionadas: [] };
      const travadas = currentOverrides.travadas || [];
      const adicionadas = currentOverrides.adicionadas || [];
      if (!travadas.length && !adicionadas.length) {
        els.manualList.innerHTML = '<div class="muted" style="font-size:0.86rem;">Nenhuma correção manual cadastrada ainda. Use os botões acima quando precisar travar um endereço (ex.: Mirassol) ou adicionar uma agência nova.</div>';
        return;
      }
      const rows = [];
      for (const item of travadas) {
        const c = item.campos || {};
        rows.push(
          '<div class="manual-item">' +
            '<div>' +
              '<span class="manual-badge lock">🔒 TRAVADA</span>' +
              '<strong>[' + escapeHtml(item.empresa) + '] ' + escapeHtml(item.cidade) + (c.bairro ? ' – ' + escapeHtml(c.bairro) : '') + '</strong>' +
              '<div class="muted" style="margin-top:3px;">' + escapeHtml(c.endereco || '') + (c.horario ? ' • ' + escapeHtml(c.horario) : '') + '</div>' +
              (item.motivo ? '<div class="muted" style="font-size:0.78rem;margin-top:2px;">Obs.: ' + escapeHtml(item.motivo) + '</div>' : '') +
            '</div>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn-secondary btn-small" data-edit-manual="travada:' + escapeHtml(item.id) + '">✏️ Editar</button>' +
              '<button type="button" class="btn-secondary btn-small" data-del-manual="travada:' + escapeHtml(item.id) + '">🔓 Destravar</button>' +
            '</div>' +
          '</div>'
        );
      }
      for (const item of adicionadas) {
        rows.push(
          '<div class="manual-item">' +
            '<div>' +
              '<span class="manual-badge add">➕ NOVA</span>' +
              '<strong>[' + escapeHtml(item.empresa) + '] ' + escapeHtml(item.cidade) + (item.bairro ? ' – ' + escapeHtml(item.bairro) : '') + '</strong>' +
              '<div class="muted" style="margin-top:3px;">' + escapeHtml(item.endereco || '') + (item.horario ? ' • ' + escapeHtml(item.horario) : '') + '</div>' +
              (item.motivo ? '<div class="muted" style="font-size:0.78rem;margin-top:2px;">Obs.: ' + escapeHtml(item.motivo) + '</div>' : '') +
            '</div>' +
            '<div style="display:flex;gap:6px;">' +
              '<button type="button" class="btn-secondary btn-small" data-edit-manual="adicionada:' + escapeHtml(item.id) + '">✏️ Editar</button>' +
              '<button type="button" class="btn-secondary btn-small" data-del-manual="adicionada:' + escapeHtml(item.id) + '">🗑️ Remover</button>' +
            '</div>' +
          '</div>'
        );
      }
      els.manualList.innerHTML = rows.join('');
    }

    function openManualForm(kind, preset) {
      els.manualForm.reset();
      els.mfKind.value = kind;
      els.mfId.value = preset?.id || '';
      els.mfBairroAlvo.value = preset?.bairroAlvo || '';
      els.mfUnidadeAlvo.value = preset?.unidadeAlvo || '';
      els.manualSearchInput.value = '';
      els.manualSearchResults.innerHTML = '';

      if (kind === 'travada') {
        els.manualFormTitle.textContent = preset?.id ? '✏️ Editar agência travada' : '🔒 Corrigir / Travar agência existente';
        els.manualSearchWrap.style.display = preset?.id ? 'none' : 'block';
      } else {
        els.manualFormTitle.textContent = preset?.id ? '✏️ Editar agência adicionada' : '➕ Adicionar agência nova';
        els.manualSearchWrap.style.display = 'none';
      }

      if (preset) {
        const c = preset.campos || preset;
        els.mfEmpresa.value = preset.empresa || 'PTA';
        els.mfCidade.value = preset.cidade || '';
        els.mfUf.value = c.uf || (preset.empresa === 'RGE' ? 'RS' : 'SP');
        els.mfTipo.value = c.tipo || 'Rede Fácil';
        els.mfUnidade.value = c.unidade || '';
        els.mfBairro.value = c.bairro || '';
        els.mfEndereco.value = c.endereco || '';
        els.mfCep.value = c.cep || '';
        els.mfHorario.value = c.horario || '';
        els.mfMotivo.value = preset.motivo || '';
      } else {
        els.mfEmpresa.value = 'PTA';
        els.mfUf.value = 'SP';
        els.mfTipo.value = 'Rede Fácil';
      }

      els.manualFormBox.classList.add('show');
      if (kind === 'travada' && !preset?.id) {
        els.manualSearchInput.focus();
      } else {
        els.mfCidade.focus();
      }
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

    els.btnPublicar.addEventListener('click', async () => {
      if (!confirm('Deseja enviar as alterações para o GitHub e publicar no site online agora?')) return;
      els.btnPublicar.disabled = true;
      els.btnCapturar.disabled = true;
      els.btnAplicar.disabled = true;
      setBanner('info', '🚀 Enviando alterações para o GitHub... aguarde alguns segundos.');
      try {
        const data = await api('/api/publicar', { method: 'POST', body: '{}' });
        renderStatus(data.status);
        setBanner(data.result.skipped ? 'info' : 'success', data.result.message);
      } catch (err) {
        setBanner('error', 'Erro ao publicar no GitHub: ' + err.message);
        await loadStatus();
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

    els.btnOpenLockForm.addEventListener('click', () => openManualForm('travada'));
    els.btnOpenAddForm.addEventListener('click', () => openManualForm('adicionada'));
    els.btnCloseManualForm.addEventListener('click', () => els.manualFormBox.classList.remove('show'));

    els.mfEmpresa.addEventListener('change', () => {
      if (!els.mfUf.value.trim() || els.mfUf.value === 'SP' || els.mfUf.value === 'RS') {
        els.mfUf.value = els.mfEmpresa.value === 'RGE' ? 'RS' : 'SP';
      }
    });

    let manualSearchTimer = null;
    els.manualSearchInput.addEventListener('input', () => {
      clearTimeout(manualSearchTimer);
      const q = els.manualSearchInput.value.trim();
      if (q.length < 2) {
        els.manualSearchResults.innerHTML = '';
        return;
      }
      manualSearchTimer = setTimeout(async () => {
        try {
          const data = await api('/api/agencias?q=' + encodeURIComponent(q));
          const list = data.results || [];
          if (!list.length) {
            els.manualSearchResults.innerHTML = '<div class="muted" style="font-size:0.84rem;">Nenhuma agência encontrada na base atual. Se for uma agência nova, use o botão "➕ Adicionar agência nova".</div>';
            return;
          }
          els.manualSearchResults.innerHTML = list.map((a, idx) =>
            '<button type="button" class="manual-pick-btn" data-pick-idx="' + idx + '">' +
              '<strong>[' + escapeHtml(a.empresa) + '] ' + escapeHtml(a.titulo) + '</strong>' +
              (a.unidade ? ' — ' + escapeHtml(a.unidade) : '') +
              '<div class="muted" style="font-size:0.80rem;">' + escapeHtml(a.endereco) + ' • ' + escapeHtml(a.horario) + '</div>' +
            '</button>'
          ).join('');
          els.manualSearchResults._items = list;
        } catch (err) {
          setBanner('error', 'Erro ao pesquisar agências: ' + err.message);
        }
      }, 180);
    });

    els.manualSearchResults.addEventListener('click', event => {
      const btn = event.target.closest('button[data-pick-idx]');
      if (!btn) return;
      const item = (els.manualSearchResults._items || [])[Number(btn.getAttribute('data-pick-idx'))];
      if (!item) return;
      els.mfEmpresa.value = item.empresa || 'PTA';
      els.mfCidade.value = item.cidade || '';
      els.mfUf.value = item.uf || (item.empresa === 'RGE' ? 'RS' : 'SP');
      els.mfTipo.value = item.tipo || 'Rede Fácil';
      els.mfUnidade.value = item.unidade || '';
      els.mfBairro.value = item.bairro || '';
      els.mfEndereco.value = item.endereco || '';
      els.mfCep.value = item.cep || '';
      els.mfHorario.value = item.horario || '';
      els.mfBairroAlvo.value = item.bairro || '';
      els.mfUnidadeAlvo.value = item.unidade || '';
      els.manualSearchResults.innerHTML = '<div style="color:#86efac;font-size:0.84rem;">✅ Agência carregada abaixo! Altere o que mudou e clique em Salvar.</div>';
      els.mfEndereco.focus();
    });

    els.manualForm.addEventListener('submit', async event => {
      event.preventDefault();
      els.btnSaveManual.disabled = true;
      try {
        const payload = {
          kind: els.mfKind.value,
          id: els.mfId.value.trim(),
          empresa: els.mfEmpresa.value,
          cidade: els.mfCidade.value.trim(),
          uf: els.mfUf.value.trim().toUpperCase(),
          tipo: els.mfTipo.value.trim(),
          unidade: els.mfUnidade.value.trim(),
          bairro: els.mfBairro.value.trim(),
          endereco: els.mfEndereco.value.trim(),
          cep: els.mfCep.value.trim(),
          horario: els.mfHorario.value.trim(),
          motivo: els.mfMotivo.value.trim(),
          bairroAlvo: els.mfBairroAlvo.value.trim(),
          unidadeAlvo: els.mfUnidadeAlvo.value.trim()
        };
        const data = await api('/api/correcoes/salvar', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        renderStatus(data.status);
        els.manualFormBox.classList.remove('show');
        setBanner('success', '🔒 Regra salva em ATUALIZADOR/correcoes-manuais.json e aplicada no site local! Agora clique em "🚀 3. Publicar no Site" lá em cima para colocar no ar.');
      } catch (err) {
        setBanner('error', 'Erro ao salvar correção manual: ' + err.message);
      } finally {
        els.btnSaveManual.disabled = false;
      }
    });

    els.manualList.addEventListener('click', async event => {
      const editBtn = event.target.closest('button[data-edit-manual]');
      if (editBtn) {
        const [kind, id] = editBtn.getAttribute('data-edit-manual').split(':');
        const list = kind === 'travada' ? (currentOverrides.travadas || []) : (currentOverrides.adicionadas || []);
        const found = list.find(x => x.id === id);
        if (found) openManualForm(kind, found);
        return;
      }
      const delBtn = event.target.closest('button[data-del-manual]');
      if (!delBtn) return;
      const [kind, id] = delBtn.getAttribute('data-del-manual').split(':');
      const msg = kind === 'travada'
        ? 'Destravar esta agência? Na próxima atualização ela voltará a receber o endereço oficial da CPFL/RGE.'
        : 'Remover esta agência adicionada manualmente da lista de regras?';
      if (!confirm(msg)) return;
      try {
        const data = await api('/api/correcoes/remover', {
          method: 'POST',
          body: JSON.stringify({ kind, id })
        });
        renderStatus(data.status);
        setBanner('info', '🔓 Regra removida de ATUALIZADOR/correcoes-manuais.json. Clique em Capturar & Aplicar se quiser recarregar o endereço oficial agora.');
      } catch (err) {
        setBanner('error', 'Erro ao remover regra: ' + err.message);
      }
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

  async function buildStatusPayload() {
    const { primary, targets } = readTargetsInfo(targetPaths);
    const gitPending = await getGitPendingInfo();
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
      manualOverrides: loadManualOverrides(),
      gitPending,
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
        return sendJson(res, 200, await buildStatusPayload());
      }

      if (req.method === 'GET' && url.pathname === '/api/agencias') {
        const q = AgenciasData.normalize(url.searchParams.get('q') || '').trim();
        const { primary } = readTargetsInfo(targetPaths);
        const results = q
          ? primary.records
              .filter(r => AgenciasData.normalize(`${r.empresa} ${r.cidade} ${r.bairro} ${r.unidade} ${r.endereco}`).includes(q))
              .slice(0, 12)
          : [];
        return sendJson(res, 200, { results });
      }

      if (req.method === 'POST' && url.pathname === '/api/correcoes/salvar') {
        activeOperations += 1;
        cancelAutoShutdown();
        try {
          const body = await readJsonBody(req);
          const kind = body.kind === 'adicionada' ? 'adicionada' : 'travada';
          const overrides = loadManualOverrides();
          const id = (body.id && String(body.id).trim()) || `${kind === 'travada' ? 'lock' : 'add'}-${Date.now()}`;

          if (kind === 'travada') {
            const entry = {
              id,
              empresa: body.empresa,
              cidade: body.cidade,
              bairroAlvo: body.bairroAlvo || body.bairro || '',
              unidadeAlvo: body.unidadeAlvo || '',
              motivo: body.motivo || '',
              campos: {
                tipo: body.tipo,
                unidade: body.unidade,
                endereco: body.endereco,
                bairro: body.bairro,
                uf: body.uf,
                cep: body.cep,
                horario: body.horario
              }
            };
            const idx = overrides.travadas.findIndex(x => x.id === id);
            if (idx >= 0) overrides.travadas[idx] = entry;
            else overrides.travadas.push(entry);
          } else {
            const entry = {
              id,
              empresa: body.empresa,
              cidade: body.cidade,
              tipo: body.tipo,
              unidade: body.unidade,
              endereco: body.endereco,
              bairro: body.bairro,
              uf: body.uf,
              cep: body.cep,
              horario: body.horario,
              motivo: body.motivo || ''
            };
            const idx = overrides.adicionadas.findIndex(x => x.id === id);
            if (idx >= 0) overrides.adicionadas[idx] = entry;
            else overrides.adicionadas.push(entry);
          }

          const saved = saveManualOverrides(overrides);
          const applied = applyManualOverridesToTargets(targetPaths, saved);
          return sendJson(res, 200, {
            saved,
            applied,
            status: await buildStatusPayload()
          });
        } finally {
          activeOperations -= 1;
          if (sseClients.size === 0 && !shuttingDown) scheduleAutoShutdown();
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/correcoes/remover') {
        activeOperations += 1;
        cancelAutoShutdown();
        try {
          const body = await readJsonBody(req);
          const overrides = loadManualOverrides();
          if (body.kind === 'travada') {
            overrides.travadas = overrides.travadas.filter(x => x.id !== body.id);
          } else {
            overrides.adicionadas = overrides.adicionadas.filter(x => x.id !== body.id);
          }
          const saved = saveManualOverrides(overrides);
          return sendJson(res, 200, {
            saved,
            status: await buildStatusPayload()
          });
        } finally {
          activeOperations -= 1;
          if (sseClients.size === 0 && !shuttingDown) scheduleAutoShutdown();
        }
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
            status: await buildStatusPayload()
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
            status: await buildStatusPayload()
          });
        } finally {
          activeOperations -= 1;
          if (sseClients.size === 0 && !shuttingDown) scheduleAutoShutdown();
        }
      }

      if (req.method === 'POST' && url.pathname === '/api/publicar') {
        activeOperations += 1;
        cancelAutoShutdown();
        try {
          const result = await publishToGitHub();
          return sendJson(res, 200, {
            result,
            status: await buildStatusPayload()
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
