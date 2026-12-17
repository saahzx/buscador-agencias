'use strict';

const fs = require('fs');
const path = require('path');
const AgenciasData = require('./data-core.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const V2_HTML_PATH = path.join(ROOT_DIR, 'BuscadorV2', 'index.html');
const CLEAN_HTML_PATH = path.join(ROOT_DIR, 'BuscadorClean', 'index.html');
const ORIGINAL_HTML_PATH = path.join(ROOT_DIR, 'buscadoragencia.html');
const DEFAULT_HTML_TARGETS = [V2_HTML_PATH, CLEAN_HTML_PATH, ORIGINAL_HTML_PATH];
const DEFAULT_HTML_PATH = V2_HTML_PATH;
const BACKUPS_DIR = path.join(__dirname, 'backups');
const REPORT_PATH = path.join(__dirname, 'relatorio-alteracoes.txt');
const MANUAL_OVERRIDES_PATH = path.join(__dirname, 'correcoes-manuais.json');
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

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function comparableText(value) {
  return AgenciasData.normalize(cleanText(value)).replace(/[^a-z0-9]/g, '');
}

function defaultManualOverrides() {
  return {
    _instrucoes: "Regras aplicadas automaticamente por cima da lista oficial da CPFL/RGE em toda atualizacao (no PC e no GitHub). 'travadas' corrige e trava agencias existentes; 'adicionadas' inclui agencias novas que ainda nao estao no site oficial.",
    travadas: [],
    adicionadas: []
  };
}

function sanitizeManualOverrides(raw) {
  const base = defaultManualOverrides();
  if (!raw || typeof raw !== 'object') return base;

  const validCompanies = new Set(Object.keys(AgenciasData.companies));
  const normalizeCompany = v => {
    const code = cleanText(v).toUpperCase();
    return validCompanies.has(code) ? code : '';
  };

  if (Array.isArray(raw.travadas)) {
    base.travadas = raw.travadas
      .filter(item => item && typeof item === 'object')
      .map((item, idx) => {
        const empresa = normalizeCompany(item.empresa);
        const cidade = cleanText(item.cidade);
        const rawCampos = (item.campos && typeof item.campos === 'object') ? item.campos : {};
        const campos = {};
        for (const key of ['tipo', 'unidade', 'endereco', 'bairro', 'uf', 'cep', 'horario']) {
          const val = cleanText(rawCampos[key]);
          if (val) campos[key] = key === 'uf' ? val.toUpperCase() : val;
        }
        return {
          id: cleanText(item.id) || `lock-${Date.now()}-${idx}`,
          empresa,
          cidade,
          bairroAlvo: cleanText(item.bairroAlvo),
          unidadeAlvo: cleanText(item.unidadeAlvo),
          motivo: cleanText(item.motivo),
          campos
        };
      })
      .filter(item => item.empresa && item.cidade && Object.keys(item.campos).length > 0);
  }

  if (Array.isArray(raw.adicionadas)) {
    base.adicionadas = raw.adicionadas
      .filter(item => item && typeof item === 'object')
      .map((item, idx) => ({
        id: cleanText(item.id) || `add-${Date.now()}-${idx}`,
        empresa: normalizeCompany(item.empresa),
        cidade: cleanText(item.cidade),
        tipo: cleanText(item.tipo) || 'Rede Fácil',
        unidade: cleanText(item.unidade),
        endereco: cleanText(item.endereco),
        bairro: cleanText(item.bairro),
        uf: cleanText(item.uf).toUpperCase(),
        cep: cleanText(item.cep),
        horario: cleanText(item.horario),
        motivo: cleanText(item.motivo)
      }))
      .filter(item => item.empresa && item.cidade && item.tipo && item.endereco && item.horario);
  }

  return base;
}

function loadManualOverrides(filePath = MANUAL_OVERRIDES_PATH) {
  if (!fs.existsSync(filePath)) return defaultManualOverrides();
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return sanitizeManualOverrides(raw);
  } catch (err) {
    throw new Error(`Erro ao ler ${path.basename(filePath)}: ${err.message}`);
  }
}

function saveManualOverrides(data, filePath = MANUAL_OVERRIDES_PATH) {
  const sanitized = sanitizeManualOverrides(data);
  writeFileAtomic(filePath, `${JSON.stringify(sanitized, null, 2)}\n`);
  return sanitized;
}

function applyManualOverrides(records, overridesInput) {
  const overrides = overridesInput ? sanitizeManualOverrides(overridesInput) : loadManualOverrides();
  const list = records.map(r => ({ ...r }));
  const appliedLocks = [];
  const addedItems = [];
  const skippedDuplicates = [];
  const warnings = [];

  for (const lock of overrides.travadas) {
    const normCity = comparableText(lock.cidade);
    const normBairro = comparableText(lock.bairroAlvo);
    const normUnidade = comparableText(lock.unidadeAlvo);

    let matches = list.filter(r => r.empresa === lock.empresa && comparableText(r.cidade) === normCity);

    if (matches.length > 1 && normUnidade) {
      const byUnit = matches.filter(r => comparableText(r.unidade) === normUnidade);
      if (byUnit.length) matches = byUnit;
    }
    if (matches.length > 1 && normBairro) {
      const byBairro = matches.filter(r => comparableText(r.bairro) === normBairro);
      if (byBairro.length) matches = byBairro;
    }

    if (matches.length === 1) {
      const target = matches[0];
      for (const [key, val] of Object.entries(lock.campos)) {
        target[key] = val;
      }
      target.titulo = [target.cidade, target.bairro].filter(Boolean).join(' – ');
      appliedLocks.push({ id: lock.id, empresa: lock.empresa, cidade: target.cidade, titulo: target.titulo, motivo: lock.motivo });
    } else if (matches.length === 0) {
      // Se a agência travada sumiu do site oficial mas tem todos os campos obrigatórios, mantém ela viva
      const c = lock.campos;
      if (c.tipo && c.endereco && c.horario) {
        const recovered = {
          empresa: lock.empresa,
          legacy: false,
          cidade: lock.cidade,
          tipo: c.tipo,
          unidade: c.unidade || lock.unidadeAlvo || '',
          endereco: c.endereco,
          bairro: c.bairro || lock.bairroAlvo || '',
          uf: c.uf || (lock.empresa === 'RGE' ? 'RS' : 'SP'),
          cep: c.cep || '',
          horario: c.horario
        };
        recovered.titulo = [recovered.cidade, recovered.bairro].filter(Boolean).join(' – ');
        list.push(recovered);
        appliedLocks.push({ id: lock.id, empresa: lock.empresa, cidade: recovered.cidade, titulo: recovered.titulo, motivo: lock.motivo, recovered: true });
      } else {
        warnings.push(`Trava [${lock.empresa}] ${lock.cidade} não encontrada na lista oficial.`);
      }
    } else {
      warnings.push(`Trava [${lock.empresa}] ${lock.cidade} encontrou ${matches.length} agências — informe unidade ou bairro para desempatar.`);
    }
  }

  for (const add of overrides.adicionadas) {
    const normCity = comparableText(add.cidade);
    const normAddr = comparableText(add.endereco);
    const normUnit = comparableText(add.unidade);

    const alreadyExists = list.some(r =>
      r.empresa === add.empresa &&
      comparableText(r.cidade) === normCity &&
      (comparableText(r.endereco) === normAddr || (normUnit && comparableText(r.unidade) === normUnit))
    );

    if (alreadyExists) {
      skippedDuplicates.push({ id: add.id, empresa: add.empresa, cidade: add.cidade, endereco: add.endereco });
      continue;
    }

    const uf = add.uf || (add.empresa === 'RGE' ? 'RS' : 'SP');
    const newRecord = {
      empresa: add.empresa,
      legacy: false,
      cidade: add.cidade,
      tipo: add.tipo,
      unidade: add.unidade,
      endereco: add.endereco,
      bairro: add.bairro,
      uf,
      cep: add.cep,
      horario: add.horario,
      titulo: [add.cidade, add.bairro].filter(Boolean).join(' – ')
    };
    list.push(newRecord);
    addedItems.push({ id: add.id, empresa: add.empresa, cidade: add.cidade, titulo: newRecord.titulo, motivo: add.motivo });
  }

  return {
    records: list,
    summary: {
      totalConfiguredLocks: overrides.travadas.length,
      totalConfiguredAdds: overrides.adicionadas.length,
      appliedLocks,
      addedItems,
      skippedDuplicates,
      warnings
    }
  };
}

function applyManualOverridesToTargets(targetInput, overridesInput) {
  const targetPaths = resolveTargetPaths(targetInput);
  const { primary } = readTargetsInfo(targetPaths);
  const manualResult = applyManualOverrides(primary.records, overridesInput);
  const dateBR = formatDateBR();

  const prepared = targetPaths.map(targetPath => {
    const currentHtml = fs.readFileSync(targetPath, 'utf8');
    const updatedHtml = AgenciasData.updateHTML(currentHtml, manualResult.records, dateBR);
    const verifyRecords = AgenciasData.parse(AgenciasData.extractHTML(updatedHtml));
    if (verifyRecords.length !== manualResult.records.length) {
      throw new Error(`Validação pós-geração falhou em ${getDisplayName(targetPath)}.`);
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

  return {
    updatedFiles,
    dateBR,
    totalWritten: updatedFiles[0].totalWritten,
    manualSummary: manualResult.summary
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

  const manualResult = applyManualOverrides(allNewRecords);
  const finalRecords = manualResult.records;
  const safety = evaluateSafety(currentInfo, sourcesResult, finalRecords);
  const diff = AgenciasData.compare(currentInfo.records, finalRecords);
  const reportText = buildFullReport(currentInfo, targets, sourcesResult, diff, safety, manualResult.summary);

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
    records: finalRecords,
    totalNew: finalRecords.length,
    byCompanyNew: countByCompany(finalRecords),
    manualSummary: manualResult.summary,
    safety,
    diff,
    reportText
  };
}

function buildFullReport(currentInfo, targets, sourcesResult, diff, safety, manualSummary) {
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

  if (manualSummary && (manualSummary.appliedLocks.length || manualSummary.addedItems.length || manualSummary.warnings.length)) {
    header.push('CORREÇÕES MANUAIS APLICADAS (PRIORIDADE SOBRE O SITE OFICIAL):');
    for (const item of manualSummary.appliedLocks) {
      header.push(`- [TRAVADA] [${item.empresa}] ${item.titulo}${item.motivo ? ` (${item.motivo})` : ''}`);
    }
    for (const item of manualSummary.addedItems) {
      header.push(`- [ADICIONADA] [${item.empresa}] ${item.titulo}${item.motivo ? ` (${item.motivo})` : ''}`);
    }
    for (const warn of manualSummary.warnings) {
      header.push(`- [AVISO] ${warn}`);
    }
    header.push('');
  }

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
  MANUAL_OVERRIDES_PATH,
  SOURCES,
  AgenciasData,
  formatDateBR,
  getDisplayName,
  resolveTargetPaths,
  readCurrentHtmlInfo,
  readTargetsInfo,
  loadManualOverrides,
  saveManualOverrides,
  applyManualOverrides,
  applyManualOverridesToTargets,
  captureAndCompare,
  applyCaptureToHtml,
  listBackups,
  createBackup,
  restoreBackup
};
