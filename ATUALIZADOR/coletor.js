'use strict';

const fs = require('fs');
const path = require('path');
const AgenciasData = require('./data-core.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const V2_HTML_PATH = path.join(ROOT_DIR, 'BuscadorV2', 'index.html');
const ORIGINAL_HTML_PATH = path.join(ROOT_DIR, 'buscadoragencia.html');
const DEFAULT_HTML_TARGETS = [V2_HTML_PATH, ORIGINAL_HTML_PATH];
const DEFAULT_HTML_PATH = ORIGINAL_HTML_PATH;
const BACKUPS_DIR = path.join(__dirname, 'backups');
const REPORT_PATH = path.join(__dirname, 'relatorio-alteracoes.txt');
const MAX_BACKUPS = 20;
const MIN_TOTAL_AGENCIAS = 400;
const REQUEST_TIMEOUT_MS = 25000;
const MAX_RETRIES = 2;

const ALLOWED_HOSTS = new Set([
  'www.cpfl.com.br',
  'cpfl.com.br',
  'www.rge-rs.com.br',
  'rge-rs.com.br'
]);

const SOURCES = [
  {
    sigla: 'RGE',
    empresa: 'RGE',
    pageUrl: 'https://www.cpfl.com.br/atendimento-presencial-rge'
  },
  {
    sigla: 'PIR',
    empresa: 'CPFL Piratininga',
    pageUrl: 'https://www.cpfl.com.br/atendimento-presencial-piratininga'
  },
  {
    sigla: 'PTA',
    empresa: 'CPFL Paulista',
    pageUrl: 'https://www.cpfl.com.br/atendimento-presencial-paulista'
  },
  {
    sigla: 'STA',
    empresa: 'CPFL Santa Cruz',
    pageUrl: 'https://www.cpfl.com.br/atendimento-presencial-santacruz'
  }
];

function formatDateBR(date = new Date()) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatTimestampForFile(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}`;
}

function getDisplayName(filePath) {
  const resolved = path.resolve(filePath);
  const rel = path.relative(ROOT_DIR, resolved);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return rel.replace(/\\/g, '/');
  }
  return path.basename(resolved);
}

function getBackupPrefix(filePath) {
  const resolved = path.resolve(filePath);
  const rel = path.relative(ROOT_DIR, resolved);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return rel.replace(/\.[^.]+$/, '').replace(/[\\/]+/g, '-');
  }
  return path.basename(resolved, path.extname(resolved));
}

function resolveTargetPaths(htmlPathOrPaths) {
  if (Array.isArray(htmlPathOrPaths) && htmlPathOrPaths.length > 0) {
    return [...new Set(htmlPathOrPaths.map(p => path.resolve(p)))];
  }
  if (typeof htmlPathOrPaths === 'string' && htmlPathOrPaths.trim()) {
    return [path.resolve(htmlPathOrPaths)];
  }
  const existing = DEFAULT_HTML_TARGETS.filter(p => fs.existsSync(p));
  if (!existing.length) {
    throw new Error('Nenhum arquivo HTML alvo encontrado (BuscadorV2/index.html ou buscadoragencia.html).');
  }
  return existing;
}

function assertAllowedUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`URL inválida: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`URL fora dos domínios oficiais permitidos: ${parsed.href}`);
  }
  return parsed.href;
}

async function fetchText(url, retries = MAX_RETRIES) {
  const safeUrl = assertAllowedUrl(url);
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(safeUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/json,text/plain,*/*;q=0.8',
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
          'Cache-Control': 'no-cache'
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ao acessar ${safeUrl}`);
      }
      const text = await response.text();
      if (!text || !text.trim()) {
        throw new Error(`Resposta vazia ao acessar ${safeUrl}`);
      }
      return { text, finalUrl: response.url || safeUrl };
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise(resolve => setTimeout(resolve, 900 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

function extractListUrlFromPage(html, pageUrl) {
  const patterns = [
    /URL_LISTA\s*=\s*['"]([^'"]+\.txt(?:\?[^'"]*)?)['"]/i,
    /['"]((?:https?:\/\/[^'"]+)?\/sites\/cpfl\/files\/[^'"]*Lista_Atendimento_Presencial[^'"]*\.txt(?:\?[^'"]*)?)['"]/i,
    /['"]((?:https?:\/\/[^'"]+)?\/sites\/cpfl\/files\/[^'"]+\.txt(?:\?[^'"]*)?)['"]/i
  ];
  for (const regex of patterns) {
    const match = html.match(regex);
    if (match && match[1]) {
      return assertAllowedUrl(new URL(match[1], pageUrl).href);
    }
  }
  throw new Error(`Não encontrei a URL da lista oficial (.txt) dentro de ${pageUrl}.`);
}

function countByCompany(records) {
  const counts = { RGE: 0, PIR: 0, PTA: 0, STA: 0 };
  for (const record of records) {
    if (record.empresa in counts) counts[record.empresa] += 1;
    else if (record.empresa) counts[record.empresa] = (counts[record.empresa] || 0) + 1;
  }
  return counts;
}

function readCurrentHtmlInfo(htmlPath = DEFAULT_HTML_PATH) {
  const resolved = path.resolve(htmlPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Arquivo HTML não encontrado: ${resolved}`);
  }
  const html = fs.readFileSync(resolved, 'utf8');
  const rawDataset = AgenciasData.extractHTML(html);
  const records = AgenciasData.parse(rawDataset);
  const dateMatch = html.match(/Atualizado\s+(\d{2}\/\d{2}\/\d{4})/i);
  return {
    htmlPath: resolved,
    fileName: path.basename(resolved),
    displayName: getDisplayName(resolved),
    html,
    records,
    total: records.length,
    byCompany: countByCompany(records),
    lastUpdatedDate: dateMatch ? dateMatch[1] : 'Desconhecida'
  };
}

function readTargetsInfo(htmlPathOrPaths) {
  const targetPaths = resolveTargetPaths(htmlPathOrPaths);
  const targets = targetPaths.map(p => readCurrentHtmlInfo(p));
  const primary = targets[0];
  return {
    primary,
    targets: targets.map(t => ({
      htmlPath: t.htmlPath,
      fileName: t.fileName,
      displayName: t.displayName,
      total: t.total,
      byCompany: t.byCompany,
      lastUpdatedDate: t.lastUpdatedDate
    }))
  };
}

async function fetchSource(source, onProgress) {
  if (onProgress) onProgress({ stage: 'page', sigla: source.sigla, empresa: source.empresa, url: source.pageUrl });
  const { text: pageHtml, finalUrl } = await fetchText(source.pageUrl);
  const listUrl = extractListUrlFromPage(pageHtml, finalUrl);

  if (onProgress) onProgress({ stage: 'list', sigla: source.sigla, empresa: source.empresa, url: listUrl });
  const { text: listText } = await fetchText(listUrl);
  const parsed = AgenciasData.parseOfficial(listText, source.sigla);

  if (parsed.total === 0) {
    throw new Error(`A lista oficial de ${source.empresa} (${source.sigla}) retornou 0 agências válidas.`);
  }

  return {
    sigla: source.sigla,
    empresa: source.empresa,
    pageUrl: finalUrl,
    listUrl,
    total: parsed.total,
    sourceRows: parsed.sourceRows,
    discarded: parsed.discarded,
    records: parsed.records
  };
}

function evaluateSafety(currentInfo, sourcesResult, allNewRecords) {
  const warnings = [];
  const totalOld = currentInfo.total;
  const totalNew = allNewRecords.length;

  if (sourcesResult.some(s => !s.ok)) {
    const failed = sourcesResult.filter(s => !s.ok).map(s => s.sigla).join(', ');
    warnings.push(`Falha ao capturar distribuidora(s): ${failed}.`);
  }

  if (totalNew < MIN_TOTAL_AGENCIAS) {
    warnings.push(`Total capturado (${totalNew}) está abaixo do mínimo esperado (${MIN_TOTAL_AGENCIAS}).`);
  }

  if (totalOld > 0 && totalNew < Math.floor(totalOld * 0.9)) {
    warnings.push(`Queda acima de 10% no total de agências (anterior: ${totalOld}, novo: ${totalNew}).`);
  }

  for (const item of sourcesResult) {
    if (!item.ok) continue;
    const prev = currentInfo.byCompany[item.sigla] || 0;
    if (prev > 0 && item.total < Math.floor(prev * 0.7)) {
      warnings.push(`Queda acima de 30% em ${item.sigla} (anterior: ${prev}, novo: ${item.total}).`);
    }
  }

  return {
    safe: warnings.length === 0,
    warnings
  };
}

async function captureAndCompare(options = {}) {
  const targetInput = options.htmlPaths || options.htmlPath;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const { primary: currentInfo, targets } = readTargetsInfo(targetInput);

  const sourcesResult = [];
  const allNewRecords = [];

  for (const source of SOURCES) {
    try {
      const data = await fetchSource(source, onProgress);
      sourcesResult.push({
        ok: true,
        sigla: data.sigla,
        empresa: data.empresa,
        pageUrl: data.pageUrl,
        listUrl: data.listUrl,
        total: data.total,
        previousTotal: currentInfo.byCompany[data.sigla] || 0,
        delta: data.total - (currentInfo.byCompany[data.sigla] || 0),
        sourceRows: data.sourceRows,
        discarded: data.discarded
      });
      allNewRecords.push(...data.records);
      if (onProgress) onProgress({ stage: 'done_source', sigla: data.sigla, empresa: data.empresa, total: data.total });
    } catch (error) {
      sourcesResult.push({
        ok: false,
        sigla: source.sigla,
        empresa: source.empresa,
        pageUrl: source.pageUrl,
        listUrl: null,
        total: 0,
        previousTotal: currentInfo.byCompany[source.sigla] || 0,
        delta: -(currentInfo.byCompany[source.sigla] || 0),
        error: error.message
      });
      if (onProgress) onProgress({ stage: 'error_source', sigla: source.sigla, empresa: source.empresa, error: error.message });
    }
  }

  const safety = evaluateSafety(currentInfo, sourcesResult, allNewRecords);
  const diff = AgenciasData.compare(currentInfo.records, allNewRecords);
  const reportText = buildFullReport(currentInfo, targets, sourcesResult, diff, safety);

  return {
    capturedAt: new Date().toISOString(),
    dateBR: formatDateBR(),
    currentInfo: {
      htmlPath: currentInfo.htmlPath,
      fileName: currentInfo.fileName,
      displayName: currentInfo.displayName,
      total: currentInfo.total,
      byCompany: currentInfo.byCompany,
      lastUpdatedDate: currentInfo.lastUpdatedDate
    },
    targets,
    sources: sourcesResult,
    records: allNewRecords,
    totalNew: allNewRecords.length,
    byCompanyNew: countByCompany(allNewRecords),
    safety,
    diff,
    reportText
  };
}

function buildFullReport(currentInfo, targets, sourcesResult, diff, safety) {
  const targetsSummary = targets
    .map(t => `${t.displayName} (${t.total} agências, rodapé ${t.lastUpdatedDate})`)
    .join(' | ');

  const header = [
    `RELATÓRIO DE ATUALIZAÇÃO — ${formatDateBR()}`,
    `Arquivos alvo: ${targetsSummary}`,
    `Base de referência da comparação: ${currentInfo.displayName}`,
    '',
    'FONTES OFICIAIS CONSULTADAS:',
    ...sourcesResult.map(item => {
      if (!item.ok) return `- [${item.sigla}] ${item.empresa}: ERRO — ${item.error}`;
      const sign = item.delta > 0 ? `+${item.delta}` : String(item.delta);
      return `- [${item.sigla}] ${item.empresa}: ${item.total} agências (anterior: ${item.previousTotal}, diferença: ${sign}) | ${item.listUrl}`;
    }),
    ''
  ];

  if (!safety.safe) {
    header.push('AVISOS DE SEGURANÇA:');
    for (const w of safety.warnings) header.push(`- ${w}`);
    header.push('');
  }

  header.push(AgenciasData.report(diff));
  return header.join('\n');
}

function ensureBackupsDir() {
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
}

function pruneOldBackups() {
  ensureBackupsDir();
  const entries = fs.readdirSync(BACKUPS_DIR)
    .filter(name => /\.html$/i.test(name))
    .map(name => {
      const fullPath = path.join(BACKUPS_DIR, name);
      const stat = fs.statSync(fullPath);
      return { name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const stale of entries.slice(MAX_BACKUPS)) {
    try { fs.unlinkSync(stale.fullPath); } catch { /* ignora erro de limpeza */ }
  }
}

function inferTargetPathFromBackupName(backupName, fallbackPaths) {
  const candidates = resolveTargetPaths(fallbackPaths);
  for (const candidate of candidates) {
    const prefix = getBackupPrefix(candidate);
    if (backupName.toLowerCase().startsWith(`${prefix.toLowerCase()}-`)) {
      return candidate;
    }
  }
  return candidates[0];
}

function listBackups(fallbackPaths) {
  ensureBackupsDir();
  return fs.readdirSync(BACKUPS_DIR)
    .filter(name => /\.html$/i.test(name))
    .map(name => {
      const fullPath = path.join(BACKUPS_DIR, name);
      const stat = fs.statSync(fullPath);
      const targetPath = inferTargetPathFromBackupName(name, fallbackPaths);
      return {
        name,
        fullPath,
        targetPath,
        targetDisplayName: getDisplayName(targetPath),
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        createdAtBR: stat.mtime.toLocaleString('pt-BR')
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function createBackup(htmlPath = DEFAULT_HTML_PATH) {
  ensureBackupsDir();
  const resolved = path.resolve(htmlPath);
  const prefix = getBackupPrefix(resolved);
  const backupName = `${prefix}-${formatTimestampForFile()}.html`;
  const backupPath = path.join(BACKUPS_DIR, backupName);
  fs.copyFileSync(resolved, backupPath);
  pruneOldBackups();
  return { name: backupName, fullPath: backupPath, targetDisplayName: getDisplayName(resolved) };
}

function writeFileAtomic(targetPath, content) {
  const tempPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tempPath, content, 'utf8');
  fs.renameSync(tempPath, targetPath);
}

function applyCaptureToHtml(capture, options = {}) {
  const targetInput = options.htmlPaths || options.htmlPath || (capture.targets ? capture.targets.map(t => t.htmlPath) : capture.currentInfo?.htmlPath);
  const targetPaths = resolveTargetPaths(targetInput);
  const force = Boolean(options.force);
  const dateBR = options.dateBR || formatDateBR();

  if (!capture || !Array.isArray(capture.records) || capture.records.length === 0) {
    throw new Error('Nenhuma captura válida disponível para aplicar.');
  }

  if (capture.sources.some(s => !s.ok)) {
    throw new Error('Não é possível aplicar a atualização porque uma ou mais distribuidoras falharam na captura.');
  }

  if (!capture.safety.safe && !force) {
    throw new Error(`Atualização bloqueada pela verificação de segurança: ${capture.safety.warnings.join(' ')}`);
  }

  // Pré-gera e valida todos os arquivos antes de gravar qualquer um deles.
  const prepared = targetPaths.map(targetPath => {
    const currentHtml = fs.readFileSync(targetPath, 'utf8');
    const updatedHtml = AgenciasData.updateHTML(currentHtml, capture.records, dateBR);
    const verifyRecords = AgenciasData.parse(AgenciasData.extractHTML(updatedHtml));
    if (verifyRecords.length !== capture.records.length) {
      throw new Error(`Validação pós-geração falhou em ${getDisplayName(targetPath)}: esperado ${capture.records.length} registros, lido ${verifyRecords.length}.`);
    }
    return {
      htmlPath: targetPath,
      displayName: getDisplayName(targetPath),
      updatedHtml,
      totalWritten: verifyRecords.length
    };
  });

  const updatedFiles = prepared.map(item => {
    const backup = createBackup(item.htmlPath);
    writeFileAtomic(item.htmlPath, item.updatedHtml);
    return {
      htmlPath: item.htmlPath,
      displayName: item.displayName,
      backup,
      totalWritten: item.totalWritten
    };
  });

  const reportPath = options.reportPath || REPORT_PATH;
  writeFileAtomic(reportPath, capture.reportText);

  return {
    htmlPath: updatedFiles[0].htmlPath,
    backup: updatedFiles[0].backup,
    updatedFiles,
    reportPath,
    dateBR,
    totalWritten: updatedFiles[0].totalWritten
  };
}

function restoreBackup(backupName, explicitTargetPath) {
  if (!backupName || backupName.includes('/') || backupName.includes('\\') || backupName.includes('..')) {
    throw new Error('Nome de backup inválido.');
  }
  const backupPath = path.join(BACKUPS_DIR, backupName);
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup não encontrado: ${backupName}`);
  }
  const target = explicitTargetPath
    ? path.resolve(explicitTargetPath)
    : inferTargetPathFromBackupName(backupName);
  const content = fs.readFileSync(backupPath, 'utf8');
  const parsed = AgenciasData.parse(AgenciasData.extractHTML(content));
  const safetyBackup = createBackup(target);
  writeFileAtomic(target, content);
  return {
    restoredFrom: backupName,
    safetyBackup,
    totalRecords: parsed.length,
    htmlPath: target,
    targetDisplayName: getDisplayName(target)
  };
}

module.exports = {
  ROOT_DIR,
  V2_HTML_PATH,
  ORIGINAL_HTML_PATH,
  DEFAULT_HTML_TARGETS,
  DEFAULT_HTML_PATH,
  BACKUPS_DIR,
  REPORT_PATH,
  SOURCES,
  AgenciasData,
  formatDateBR,
  getDisplayName,
  resolveTargetPaths,
  readCurrentHtmlInfo,
  readTargetsInfo,
  captureAndCompare,
  applyCaptureToHtml,
  listBackups,
  createBackup,
  restoreBackup
};
