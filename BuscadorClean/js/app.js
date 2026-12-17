(() => {
  'use strict';

  const CONFIG = Object.freeze({
    initialLimit: 30,
    loadStep: 30,
    searchDelay: 120,
    warningStorageKey: 'agencias-warning-ack-v2',
    colorStorageKey: 'agencias-custom-color-v1',
    themeModeStorageKey: 'buscador-theme-mode-v1',
    defaultColor: '#7dd3fc'
  });

  const FIELD_ICONS = Object.freeze({
    unidade: 'bi-shop',
    endereco: 'bi-signpost-2',
    bairro: 'bi-geo-alt',
    cep: 'bi-mailbox',
    horario: 'bi-clock'
  });

  const COMPANY_META = Object.freeze({
    RGE: { code: 'RGE', name: 'RGE', css: 'company-rge' },
    PTA: { code: 'PTA', name: 'CPFL Paulista', css: 'company-pta' },
    STA: { code: 'STA', name: 'CPFL Santa Cruz', css: 'company-sta' },
    PIR: { code: 'PIR', name: 'CPFL Piratininga', css: 'company-pir' }
  });

  const elements = {
    dataset: document.getElementById('agencias_txt'),
    searchInput: document.getElementById('searchInput'),
    inputWrap: document.getElementById('searchInputWrap'),
    clearButton: document.getElementById('clearButton'),
    companyFilters: document.getElementById('companyFilters'),
    openNowFilterBtn: document.getElementById('openNowFilterBtn'),
    openNowCount: document.getElementById('openNowCount'),
    colorPickerButton: document.getElementById('colorPickerButton'),
    siteColorPicker: document.getElementById('siteColorPicker'),
    colorPreview: document.getElementById('colorPreview'),
    resetColorButton: document.getElementById('resetColorButton'),
    appearanceWrap: document.getElementById('appearanceWrap'),
    appearancePopover: document.getElementById('appearancePopover'),
    appearanceCloseBtn: document.getElementById('appearanceCloseBtn'),
    themeDarkBtn: document.getElementById('themeDarkBtn'),
    themeLightBtn: document.getElementById('themeLightBtn'),
    appearanceEventBox: document.getElementById('appearanceEventBox'),
    appearanceEventNotice: document.getElementById('appearanceEventNotice'),
    appearanceEventToggle: document.getElementById('appearanceEventToggle'),
    appearanceSwatches: document.getElementById('appearanceSwatches'),
    appearanceCustomColorBtn: document.getElementById('appearanceCustomColorBtn'),
    results: document.getElementById('results'),
    totalCount: document.getElementById('totalCount'),
    filteredCount: document.getElementById('filteredCount'),
    resultsSummary: document.getElementById('resultsSummary'),
    renderSummary: document.getElementById('renderSummary'),
    loadMoreWrap: document.getElementById('loadMoreWrap'),
    loadMoreButton: document.getElementById('loadMoreButton'),
    acknowledgeWarning: document.getElementById('acknowledgeWarning'),
    toast: document.getElementById('appToast'),
    toastMessage: document.getElementById('toastMessage'),
    seasonLayer: document.getElementById('seasonLayer'),
    backToTop: document.getElementById('backToTop')
  };

  const state = {
    agencies: [],
    filtered: [],
    activeCompany: 'ALL',
    onlyOpenNow: false,
    renderLimit: CONFIG.initialLimit,
    searchTimer: null,
    toast: null
  };

  function normalizeText(value = '') {
    return String(value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[–—]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function detectType(type) {
    const normalized = normalizeText(type);
    if (normalized.includes('agencia cpfl')) return 'cpfl';
    if (normalized.includes('agencia rge')) return 'rge';
    if (normalized.includes('rede facil')) return 'rede-facil';
    return 'other';
  }

  function buildMapsUrl(record) {
    const location = record.uf
      ? [record.bairro, record.cidade, record.uf].filter(Boolean).join(', ')
      : [record.bairro, record.cidade].filter(Boolean).join(', ');
    const query = [record.endereco, location, record.cep, 'Brasil'].filter(Boolean).join(', ');
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  function parseDataset(rawText) {
    return AgenciasData.parse(rawText).map((record, id) => {
      const companyCode = (record.empresa || '').toUpperCase();
      const companyMeta = COMPANY_META[companyCode] || null;
      const completeText = AgenciasData.format(record, false);
      const companySearch = companyMeta ? `[${companyCode}] ${companyCode} ${companyMeta.name}` : '';
      return {
        ...record,
        id,
        companyCode,
        companyMeta,
        city: record.cidade,
        header: record.titulo,
        type: detectType(record.tipo),
        completeText,
        mapsUrl: buildMapsUrl(record),
        cityNormalized: normalizeText(record.cidade),
        searchNormalized: normalizeText([completeText, companySearch].join('\n'))
      };
    }).sort((a, b) => a.city.localeCompare(b.city, 'pt-BR', { sensitivity: 'base', numeric: true }));
  }

  function createHighlightedFragment(text, query) {
    const fragment = document.createDocumentFragment();
    const normalizedQuery = normalizeText(query);

    if (!normalizedQuery) {
      fragment.append(document.createTextNode(text));
      return fragment;
    }

    const originalCharacters = Array.from(text);
    let normalizedText = '';
    const indexMap = [];

    originalCharacters.forEach((character, originalIndex) => {
      const normalizedCharacter = normalizeText(character);
      normalizedText += normalizedCharacter;
      for (let i = 0; i < normalizedCharacter.length; i += 1) {
        indexMap.push(originalIndex);
      }
    });

    const foundAt = normalizedText.indexOf(normalizedQuery);
    if (foundAt < 0) {
      fragment.append(document.createTextNode(text));
      return fragment;
    }

    const start = indexMap[foundAt] ?? 0;
    const endMapIndex = foundAt + normalizedQuery.length - 1;
    const end = (indexMap[endMapIndex] ?? start) + 1;

    fragment.append(document.createTextNode(text.slice(0, start)));

    const mark = document.createElement('mark');
    mark.className = 'search-highlight';
    mark.textContent = text.slice(start, end);
    fragment.append(mark);

    fragment.append(document.createTextNode(text.slice(end)));
    return fragment;
  }

  function pluralize(value, singular, plural) {
    return `${value.toLocaleString('pt-BR')} ${value === 1 ? singular : plural}`;
  }

  function refreshOpenStatuses() {
    const evaluator = window.BuscadorHorarios?.evaluateAgencyStatus;
    const now = new Date();
    let openTotal = 0;
    for (const agency of state.agencies) {
      const status = evaluator ? evaluator(agency.horario, now) : { state: 'unknown', label: '', detail: '' };
      agency.openStatus = status;
      if (status.state === 'open' || status.state === 'closing') openTotal += 1;
    }
    if (elements.openNowCount) {
      elements.openNowCount.textContent = openTotal.toLocaleString('pt-BR');
    }
    if (elements.openNowFilterBtn) {
      elements.openNowFilterBtn.classList.toggle('active', state.onlyOpenNow);
      elements.openNowFilterBtn.setAttribute('aria-pressed', String(state.onlyOpenNow));
    }
  }

  function updateFilterCounts() {
    if (!elements.companyFilters) return;
    const counts = { ALL: state.agencies.length, RGE: 0, PTA: 0, STA: 0, PIR: 0 };
    for (const agency of state.agencies) {
      if (agency.companyCode in counts) counts[agency.companyCode] += 1;
    }
    elements.companyFilters.querySelectorAll('[data-company]').forEach(btn => {
      const key = btn.dataset.company;
      const badge = btn.querySelector('.chip-count');
      if (badge && key in counts) badge.textContent = counts[key].toLocaleString('pt-BR');
      btn.classList.toggle('active', key === state.activeCompany);
      btn.setAttribute('aria-pressed', String(key === state.activeCompany));
    });
    if (elements.openNowFilterBtn) {
      elements.openNowFilterBtn.classList.toggle('active', state.onlyOpenNow);
      elements.openNowFilterBtn.setAttribute('aria-pressed', String(state.onlyOpenNow));
    }
  }

  function levenshteinDistance(a, b, maxAllowed = 3) {
    if (a === b) return 0;
    const lenA = a.length;
    const lenB = b.length;
    if (Math.abs(lenA - lenB) > maxAllowed) return maxAllowed + 1;
    if (!lenA) return lenB;
    if (!lenB) return lenA;

    let prev = new Array(lenB + 1);
    let curr = new Array(lenB + 1);
    for (let j = 0; j <= lenB; j += 1) prev[j] = j;

    for (let i = 1; i <= lenA; i += 1) {
      curr[0] = i;
      let rowMin = i;
      const charA = a.charCodeAt(i - 1);
      for (let j = 1; j <= lenB; j += 1) {
        const cost = charA === b.charCodeAt(j - 1) ? 0 : 1;
        const val = Math.min(
          prev[j] + 1,
          curr[j - 1] + 1,
          prev[j - 1] + cost
        );
        curr[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxAllowed) return maxAllowed + 1;
      [prev, curr] = [curr, prev];
    }
    return prev[lenB];
  }

  function findCitySuggestions(normalizedQuery, maxSuggestions = 5) {
    const clean = normalizedQuery.replace(/[^\p{L}\p{N}\s-]/gu, '').trim();
    if (clean.length < 3 || /^\d+$/.test(clean)) return [];

    const maxAllowed = clean.length <= 4 ? 1 : clean.length <= 8 ? 2 : 3;
    const seen = new Map();
    const pool = state.activeCompany === 'ALL'
      ? state.agencies
      : state.agencies.filter(a => a.companyCode === state.activeCompany);
    const source = pool.length ? pool : state.agencies;

    for (const agency of source) {
      if (!agency.cityNormalized) continue;
      const entry = seen.get(agency.cityNormalized);
      if (entry) {
        entry.count += 1;
      } else {
        seen.set(agency.cityNormalized, {
          city: agency.city,
          norm: agency.cityNormalized,
          count: 1
        });
      }
    }

    const candidates = [];
    const queryWords = clean.split(' ').filter(Boolean);

    for (const item of seen.values()) {
      let bestDist = levenshteinDistance(clean, item.norm, maxAllowed);
      let bonus = 0;

      // Também compara contra palavras ou prefixos de cidades compostas (ex.: "goncalve" -> "Bento Gonçalves")
      if (bestDist > maxAllowed || queryWords.length === 1) {
        const words = item.norm.split(' ').filter(w => w.length >= 3);
        for (const w of words) {
          const d = levenshteinDistance(clean, w, Math.min(maxAllowed, 2));
          if (d < bestDist) {
            bestDist = d;
            bonus = 0.25;
          }
        }
      }

      // Verifica erro pequeno no prefixo (ex.: digitou "soroab" para "sorocaba")
      if (bestDist > maxAllowed && item.norm.length > clean.length) {
        const prefix = item.norm.slice(0, clean.length);
        const prefixMax = clean.length <= 5 ? 1 : 2;
        const dPrefix = levenshteinDistance(clean, prefix, prefixMax);
        if (dPrefix <= prefixMax) {
          bestDist = dPrefix;
          bonus = 0.4;
        }
      }

      if (bestDist <= maxAllowed) {
        const ratio = bestDist / Math.max(clean.length, 1);
        if (ratio <= 0.42) {
          const sameStart = item.norm.startsWith(clean.slice(0, 2)) ? -0.35 : 0;
          candidates.push({
            city: item.city,
            score: bestDist + bonus + sameStart,
            count: item.count
          });
        }
      }
    }

    candidates.sort((a, b) => a.score - b.score || b.count - a.count || a.city.localeCompare(b.city, 'pt-BR'));
    return candidates.slice(0, maxSuggestions).map(c => c.city);
  }

  function renderEmpty(icon, title, message, options = {}) {
    elements.results.className = '';
    elements.results.replaceChildren();

    const wrapper = document.createElement('div');
    wrapper.className = 'empty-state';

    const iconElement = document.createElement('i');
    iconElement.className = `bi ${icon}`;
    iconElement.setAttribute('aria-hidden', 'true');

    const heading = document.createElement('h2');
    heading.textContent = title;

    const paragraph = document.createElement('p');
    paragraph.className = 'mb-0';
    paragraph.textContent = message;

    wrapper.append(iconElement, heading, paragraph);

    if (options.relaxedCount > 0) {
      const relaxWrap = document.createElement('div');
      relaxWrap.className = 'empty-relax-wrap';
      const relaxBtn = document.createElement('button');
      relaxBtn.type = 'button';
      relaxBtn.className = 'empty-relax-btn';
      relaxBtn.innerHTML = `<i class="bi bi-funnel me-1" aria-hidden="true"></i>Mostrar ${pluralize(options.relaxedCount, 'resultado', 'resultados')} sem os filtros ativos`;
      relaxBtn.addEventListener('click', () => {
        state.activeCompany = 'ALL';
        state.onlyOpenNow = false;
        updateFilterCounts();
        applyFilters();
      });
      relaxWrap.append(relaxBtn);
      wrapper.append(relaxWrap);
    }

    if (Array.isArray(options.suggestions) && options.suggestions.length) {
      const sugBox = document.createElement('div');
      sugBox.className = 'empty-suggestions';

      const sugLabel = document.createElement('div');
      sugLabel.className = 'empty-suggestions-label';
      sugLabel.textContent = 'Você quis dizer:';

      const sugList = document.createElement('div');
      sugList.className = 'empty-suggestions-list';

      for (const cityName of options.suggestions) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'empty-suggestion-chip';
        chip.innerHTML = `<i class="bi bi-search" aria-hidden="true"></i><span></span>`;
        chip.querySelector('span').textContent = cityName;
        chip.addEventListener('click', () => {
          elements.searchInput.value = cityName;
          applyFilters();
          elements.searchInput.focus();
        });
        sugList.append(chip);
      }

      sugBox.append(sugLabel, sugList);
      wrapper.append(sugBox);
    }

    if (options.mapsQuery) {
      const mapsWrap = document.createElement('div');
      mapsWrap.className = 'empty-maps-wrap';

      const companyTerm = state.activeCompany === 'RGE'
        ? 'RGE'
        : state.activeCompany !== 'ALL'
          ? 'CPFL'
          : 'CPFL RGE';
      const mapsSearch = `agencia atendimento ${companyTerm} perto de ${options.mapsQuery}, Brasil`;
      const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsSearch)}`;

      const mapsLink = document.createElement('a');
      mapsLink.className = 'empty-maps-btn';
      mapsLink.href = mapsUrl;
      mapsLink.target = '_blank';
      mapsLink.rel = 'noopener noreferrer';
      mapsLink.innerHTML = `<i class="bi bi-geo-alt-fill" aria-hidden="true"></i><span></span>`;
      mapsLink.querySelector('span').textContent = `Buscar agência ${companyTerm} mais próxima de “${options.mapsQuery}” no Google Maps`;

      mapsWrap.append(mapsLink);
      wrapper.append(mapsWrap);
    }

    elements.results.append(wrapper);
    elements.loadMoreWrap.classList.add('d-none');
    elements.renderSummary.textContent = '';
  }

  function createResultCard(agency, query) {
    const article = document.createElement('article');
    article.className = 'result-card';
    article.dataset.agencyId = String(agency.id);
    if (agency.companyCode) article.dataset.company = agency.companyCode;

    const header = document.createElement('div');
    header.className = 'result-card-header';

    const headingGroup = document.createElement('div');
    headingGroup.className = 'result-heading-group';

    const title = document.createElement('h2');
    title.className = 'result-title';
    title.append(createHighlightedFragment(agency.header, query));
    headingGroup.append(title);

    const badges = document.createElement('div');
    badges.className = 'card-badges';

    if (agency.companyMeta) {
      const companyBadge = document.createElement('span');
      companyBadge.className = `company-badge ${agency.companyMeta.css}`;
      companyBadge.textContent = agency.companyMeta.code;
      companyBadge.title = agency.companyMeta.name;
      badges.append(companyBadge);
    }

    if (agency.tipo) {
      const typePill = document.createElement('span');
      const isOwn = agency.type === 'cpfl' || agency.type === 'rge';
      typePill.className = `agency-type-pill${isOwn ? ' type-own' : ''}`;
      typePill.textContent = agency.tipo;
      badges.append(typePill);
    }

    if (agency.openStatus && agency.openStatus.state !== 'unknown') {
      const statusBadge = document.createElement('span');
      statusBadge.className = `open-status-badge status-${agency.openStatus.state}`;
      statusBadge.dataset.statusBadge = '1';
      statusBadge.textContent = agency.openStatus.label;
      if (agency.openStatus.detail) statusBadge.title = agency.openStatus.detail;
      badges.append(statusBadge);
    }

    headingGroup.append(badges);

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const mapLink = document.createElement('a');
    mapLink.className = 'card-icon-btn';
    mapLink.href = agency.mapsUrl;
    mapLink.target = '_blank';
    mapLink.rel = 'noopener noreferrer';
    mapLink.setAttribute('aria-label', `Abrir ${agency.city} no Google Maps`);
    mapLink.title = 'Abrir no Google Maps';
    mapLink.innerHTML = '<i class="bi bi-geo-alt" aria-hidden="true"></i>';

    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.className = 'copy-btn';
    copyButton.dataset.copyId = String(agency.id);
    copyButton.setAttribute('aria-label', `Copiar informações de ${agency.city}`);
    copyButton.title = `Copiar informações de ${agency.city}`;
    copyButton.innerHTML = '<i class="bi bi-clipboard" aria-hidden="true"></i>';

    actions.append(mapLink, copyButton);
    header.append(headingGroup, actions);

    const body = document.createElement('div');
    body.className = 'result-body';

    const fieldsList = document.createElement('dl');
    fieldsList.className = 'agency-fields';

    for (const key of AgenciasData.fields) {
      let value = agency[key];
      if (key === 'bairro' && agency.uf) {
        value = [agency.bairro, agency.cidade, agency.uf].filter(Boolean).join(' - ');
      }
      if (!value) continue;

      const fieldRow = document.createElement('div');
      fieldRow.className = `agency-field field-${key}`;

      const label = document.createElement('dt');
      const iconClass = FIELD_ICONS[key];
      if (iconClass) {
        const icon = document.createElement('i');
        icon.className = `bi ${iconClass}`;
        icon.setAttribute('aria-hidden', 'true');
        label.append(icon);
      }
      label.append(document.createTextNode(key === 'bairro' && !agency.uf ? 'Bairro' : AgenciasData.labels[key]));

      const content = document.createElement('dd');
      content.append(createHighlightedFragment(value, query));

      fieldRow.append(label, content);
      fieldsList.append(fieldRow);
    }

    body.append(fieldsList);
    article.append(header, body);
    return article;
  }

  function renderResults() {
    const query = elements.searchInput.value.trim();
    const visible = state.filtered.slice(0, state.renderLimit);

    elements.results.setAttribute('aria-busy', 'true');
    elements.results.className = 'results-grid';

    const fragment = document.createDocumentFragment();
    visible.forEach(agency => fragment.append(createResultCard(agency, query)));
    elements.results.replaceChildren(fragment);

    const remaining = Math.max(state.filtered.length - visible.length, 0);
    elements.renderSummary.textContent = remaining
      ? `Exibindo ${visible.length} de ${state.filtered.length}`
      : state.filtered.length ? `Exibindo todos os ${state.filtered.length}` : '';

    elements.loadMoreWrap.classList.toggle('d-none', remaining === 0);
    elements.loadMoreButton.textContent = remaining
      ? `Mostrar mais (${Math.min(CONFIG.loadStep, remaining)})`
      : 'Mostrar mais';

    if (remaining > 0) {
      const icon = document.createElement('i');
      icon.className = 'bi bi-plus-circle me-1';
      icon.setAttribute('aria-hidden', 'true');
      elements.loadMoreButton.prepend(icon);
    }

    elements.results.setAttribute('aria-busy', 'false');
  }

  function applyFilters({ resetLimit = true } = {}) {
    const query = elements.searchInput.value.trim();
    const normalizedQuery = normalizeText(query);

    elements.inputWrap?.classList.toggle('has-value', Boolean(query));
    if (resetLimit) state.renderLimit = CONFIG.initialLimit;

    state.filtered = state.agencies.filter(agency => {
      const matchesCompany = state.activeCompany === 'ALL' || agency.companyCode === state.activeCompany;
      if (!matchesCompany) return false;
      if (state.onlyOpenNow) {
        const st = agency.openStatus?.state;
        if (st !== 'open' && st !== 'closing') return false;
      }
      return !normalizedQuery || agency.searchNormalized.includes(normalizedQuery);
    });

    elements.filteredCount.textContent = pluralize(state.filtered.length, 'resultado', 'resultados');

    if (!state.agencies.length) {
      renderEmpty('bi-database-x', 'Nenhuma agência carregada', 'Cole os dados dentro do bloco agencias_txt e recarregue a página.');
      elements.resultsSummary.textContent = 'Dataset vazio ou em formato não reconhecido.';
      return;
    }

    const companyLabel = state.activeCompany === 'ALL'
      ? ''
      : ` em ${COMPANY_META[state.activeCompany]?.name || state.activeCompany}`;
    const openLabel = state.onlyOpenNow ? ' (abertas agora)' : '';

    if (!query && state.activeCompany === 'ALL' && !state.onlyOpenNow) {
      elements.resultsSummary.textContent = `${pluralize(state.agencies.length, 'agência disponível', 'agências disponíveis')}, em ordem alfabética.`;
      renderResults();
      return;
    }

    if (!state.filtered.length) {
      const hasExtraFilters = state.activeCompany !== 'ALL' || state.onlyOpenNow;
      const relaxedCount = query && hasExtraFilters
        ? state.agencies.filter(a => a.searchNormalized.includes(normalizedQuery)).length
        : 0;
      const suggestions = query ? findCitySuggestions(normalizedQuery, 5) : [];
      const mapsQuery = query.length >= 2 ? query : '';
      const emptyMsg = suggestions.length
        ? 'Não encontramos exatamente esse termo — veja as cidades parecidas abaixo ou procure a mais próxima no mapa.'
        : 'Revise o nome da cidade, bairro, CEP, endereço ou os filtros ativos.';

      renderEmpty('bi-geo-alt', 'Nenhum resultado encontrado', emptyMsg, {
        relaxedCount,
        suggestions,
        mapsQuery
      });
      elements.resultsSummary.textContent = 'Nenhuma agência corresponde à pesquisa atual.';
      return;
    }

    elements.resultsSummary.textContent = query
      ? `${pluralize(state.filtered.length, 'resultado encontrado', 'resultados encontrados')} para “${query}”${companyLabel}${openLabel}.`
      : `${pluralize(state.filtered.length, 'agência encontrada', 'agências encontradas')}${companyLabel}${openLabel}.`;

    renderResults();
  }

  function scheduleFilter() {
    window.clearTimeout(state.searchTimer);
    state.searchTimer = window.setTimeout(() => applyFilters(), CONFIG.searchDelay);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.append(textarea);
    textarea.select();

    const successful = document.execCommand('copy');
    textarea.remove();

    if (!successful) throw new Error('Falha ao copiar');
  }

  function showToast(message) {
    elements.toastMessage.textContent = message;
    state.toast ??= bootstrap.Toast.getOrCreateInstance(elements.toast, { delay: 2200 });
    state.toast.show();
  }

  function isValidHexColor(value) {
    return /^#[0-9a-f]{6}$/i.test(String(value || '').trim());
  }

  function normalizeHexColor(value) {
    const color = String(value || '').trim();
    return isValidHexColor(color) ? color.toLowerCase() : CONFIG.defaultColor;
  }

  function hexToRgb(hex) {
    const normalized = normalizeHexColor(hex).slice(1);
    return {
      r: parseInt(normalized.slice(0, 2), 16),
      g: parseInt(normalized.slice(2, 4), 16),
      b: parseInt(normalized.slice(4, 6), 16)
    };
  }

  function setUserColorVariables(color) {
    const normalized = normalizeHexColor(color);
    const { r, g, b } = hexToRgb(normalized);
    const root = document.documentElement;

    // Se a cor for muito clara para fundo branco, escurece automaticamente para manter ótimo contraste no Modo Claro
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const factor = luminance > 0.55 ? 0.54 : (luminance > 0.42 ? 0.72 : 1);
    const lr = Math.round(r * factor);
    const lg = Math.round(g * factor);
    const lb = Math.round(b * factor);

    root.style.setProperty('--user-color', normalized);
    root.style.setProperty('--user-color-soft', `rgba(${r}, ${g}, ${b}, .14)`);
    root.style.setProperty('--user-color-border', `rgba(${r}, ${g}, ${b}, .28)`);
    root.style.setProperty('--user-color-border-strong', `rgba(${r}, ${g}, ${b}, .48)`);
    root.style.setProperty('--user-color-glow', `rgba(${r}, ${g}, ${b}, .18)`);
    root.style.setProperty('--user-color-readable', normalized);
    root.style.setProperty('--user-color-light-readable', `rgb(${lr}, ${lg}, ${lb})`);
  }

  function applyUserColor(color, options = {}) {
    const { save = true, notify = false } = options;
    const normalized = normalizeHexColor(color);

    setUserColorVariables(normalized);
    document.body.classList.add('user-color-active');

    if (elements.siteColorPicker) elements.siteColorPicker.value = normalized;
    if (elements.colorPreview) elements.colorPreview.style.backgroundColor = normalized;
    elements.resetColorButton?.classList.remove('d-none');

    if (save) {
      try {
        localStorage.setItem(CONFIG.colorStorageKey, normalized);
      } catch (error) {
        console.warn('Não foi possível salvar a cor personalizada.', error);
      }
    }

    if (notify) showToast('Cor personalizada aplicada.');
  }

  function clearUserColor(options = {}) {
    const { save = true, notify = false } = options;
    const root = document.documentElement;

    ['--user-color', '--user-color-soft', '--user-color-border', '--user-color-border-strong', '--user-color-glow', '--user-color-readable', '--user-color-light-readable'].forEach(property => {
      root.style.removeProperty(property);
    });

    document.body.classList.remove('user-color-active');
    if (elements.siteColorPicker) elements.siteColorPicker.value = CONFIG.defaultColor;
    if (elements.colorPreview) elements.colorPreview.style.backgroundColor = CONFIG.defaultColor;
    elements.resetColorButton?.classList.add('d-none');

    if (save) {
      try {
        localStorage.removeItem(CONFIG.colorStorageKey);
      } catch (error) {
        console.warn('Não foi possível remover a cor personalizada.', error);
      }
    }

    if (notify) showToast('Cor padrão restaurada.');
  }

  function setupColorCustomizer() {
    if (!elements.colorPickerButton || !elements.siteColorPicker) return;

    const PRESET_COLORS = [
      { name: 'Azul padrão', hex: '#7dd3fc' },
      { name: 'Esmeralda', hex: '#4ade80' },
      { name: 'Roxo', hex: '#c084fc' },
      { name: 'Rosa', hex: '#f472b6' },
      { name: 'Dourado', hex: '#facc15' },
      { name: 'Coral', hex: '#fb7185' },
      { name: 'Turquesa', hex: '#2dd4bf' }
    ];

    function renderPresetSwatches() {
      if (!elements.appearanceSwatches) return;
      const current = normalizeHexColor(elements.siteColorPicker.value);
      elements.appearanceSwatches.replaceChildren();
      for (const preset of PRESET_COLORS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `appearance-swatch${current === preset.hex ? ' active' : ''}`;
        btn.style.backgroundColor = preset.hex;
        btn.title = preset.name;
        btn.setAttribute('aria-label', preset.name);
        btn.addEventListener('click', () => {
          applyUserColor(preset.hex, { notify: true });
          renderPresetSwatches();
        });
        elements.appearanceSwatches.append(btn);
      }
    }

    function refreshEventNotice() {
      if (!elements.appearanceEventBox || !elements.appearanceEventNotice || !elements.appearanceEventToggle) return;
      const evState = window.BuscadorEventos?.getState?.();
      if (!evState) {
        elements.appearanceEventBox.classList.add('d-none');
        return;
      }

      const hasActiveEvent = evState.activeEvent && evState.activeEvent !== 'none';
      const hasScheduledEvent = evState.scheduledEvent && evState.scheduledEvent !== 'none';

      if (!hasActiveEvent && !hasScheduledEvent) {
        elements.appearanceEventBox.classList.add('d-none');
        return;
      }

      elements.appearanceEventBox.classList.remove('d-none');
      elements.appearanceEventBox.classList.toggle('is-off', !hasActiveEvent);
      elements.appearanceEventToggle.checked = hasActiveEvent;

      if (hasActiveEvent) {
        elements.appearanceEventNotice.textContent =
          `Evento ativo (${evState.activeName}): ele tem prioridade sobre a cor personalizada. Desative abaixo se quiser usar sua própria cor.`;
      } else {
        elements.appearanceEventNotice.textContent =
          `Evento de ${evState.scheduledName} desativado neste navegador — sua cor personalizada está ativa.`;
      }
    }

    function setPopoverOpen(open) {
      if (!elements.appearancePopover) return;
      elements.appearancePopover.classList.toggle('show', open);
      elements.appearancePopover.setAttribute('aria-hidden', String(!open));
      elements.colorPickerButton.setAttribute('aria-expanded', String(open));
      if (open) {
        refreshEventNotice();
        renderPresetSwatches();
      }
    }

    function applyThemeMode(mode, { save = true, notify = false } = {}) {
      const isLight = mode === 'light';
      document.documentElement.classList.toggle('light-mode', isLight);
      const metaTheme = document.getElementById('metaThemeColor');
      if (metaTheme) metaTheme.setAttribute('content', isLight ? '#f8fafc' : '#0f172a');

      elements.themeDarkBtn?.classList.toggle('active', !isLight);
      elements.themeDarkBtn?.setAttribute('aria-pressed', String(!isLight));
      elements.themeLightBtn?.classList.toggle('active', isLight);
      elements.themeLightBtn?.setAttribute('aria-pressed', String(isLight));

      if (save) {
        try { localStorage.setItem(CONFIG.themeModeStorageKey, isLight ? 'light' : 'dark'); } catch {}
      }
      if (notify) {
        showToast(isLight ? '☀️ Modo claro ativado.' : '🌙 Modo escuro ativado.');
      }
    }

    try {
      const savedMode = localStorage.getItem(CONFIG.themeModeStorageKey);
      applyThemeMode(savedMode === 'light' ? 'light' : 'dark', { save: false });
    } catch {
      applyThemeMode('dark', { save: false });
    }

    elements.themeDarkBtn?.addEventListener('click', () => applyThemeMode('dark', { save: true, notify: true }));
    elements.themeLightBtn?.addEventListener('click', () => applyThemeMode('light', { save: true, notify: true }));

    try {
      const savedColor = localStorage.getItem(CONFIG.colorStorageKey);
      if (isValidHexColor(savedColor)) applyUserColor(savedColor, { save: false });
      else clearUserColor({ save: false });
    } catch {
      clearUserColor({ save: false });
    }

    elements.colorPickerButton.addEventListener('click', event => {
      event.stopPropagation();
      const isOpen = elements.appearancePopover?.classList.contains('show');
      setPopoverOpen(!isOpen);
    });

    elements.appearanceCloseBtn?.addEventListener('click', () => setPopoverOpen(false));

    elements.appearanceEventToggle?.addEventListener('change', () => {
      const enabled = Boolean(elements.appearanceEventToggle.checked);
      window.BuscadorEventos?.setEventEnabled(enabled);
      refreshEventNotice();
      showToast(enabled ? 'Evento sazonal reativado.' : 'Evento desativado — sua cor personalizada agora está ativa.');
    });

    elements.appearanceCustomColorBtn?.addEventListener('click', () => {
      if (typeof elements.siteColorPicker.showPicker === 'function') {
        elements.siteColorPicker.showPicker();
      } else {
        elements.siteColorPicker.click();
      }
    });

    elements.siteColorPicker.addEventListener('input', event => {
      applyUserColor(event.target.value, { notify: false });
      renderPresetSwatches();
    });

    elements.siteColorPicker.addEventListener('change', event => {
      applyUserColor(event.target.value, { notify: true });
      renderPresetSwatches();
    });

    elements.resetColorButton?.addEventListener('click', () => {
      clearUserColor({ notify: true });
      renderPresetSwatches();
    });

    document.addEventListener('click', event => {
      if (!elements.appearancePopover?.classList.contains('show')) return;
      if (elements.appearanceWrap && !elements.appearanceWrap.contains(event.target)) {
        setPopoverOpen(false);
      }
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && elements.appearancePopover?.classList.contains('show')) {
        setPopoverOpen(false);
      }
    });

    window.addEventListener('buscador:event-changed', refreshEventNotice);
    renderPresetSwatches();
    refreshEventNotice();
  }

  function clearSearch() {
    elements.searchInput.value = '';
    state.activeCompany = 'ALL';
    state.onlyOpenNow = false;
    updateFilterCounts();
    applyFilters();
    elements.searchInput.focus();
  }

  function setupBackToTop() {
    if (!elements.backToTop) return;
    const toggle = () => {
      elements.backToTop.classList.toggle('show', window.scrollY > 360);
    };
    window.addEventListener('scroll', toggle, { passive: true });
    elements.backToTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    toggle();
  }

  function initialize() {
    state.agencies = parseDataset(elements.dataset.textContent);
    state.filtered = [...state.agencies];

    elements.totalCount.textContent = pluralize(state.agencies.length, 'agência', 'agências');
    elements.filteredCount.textContent = '0 resultados';
    elements.seasonLayer?.replaceChildren();

    refreshOpenStatuses();
    updateFilterCounts();
    applyFilters();
    setupColorCustomizer();
    setupBackToTop();

    // Atualiza somente os selos "Aberto/Fechado" nos cartões já visíveis a cada 60s (sem recriar nem piscar os cards)
    function updateStatusBadgesInPlace() {
      const prevOpenCount = elements.openNowCount?.textContent || '';
      refreshOpenStatuses();
      const nextOpenCount = elements.openNowCount?.textContent || '';

      if (state.onlyOpenNow && prevOpenCount !== nextOpenCount) {
        applyFilters({ resetLimit: false });
        return;
      }

      elements.results.querySelectorAll('.result-card[data-agency-id]').forEach(card => {
        const agency = state.agencies.find(item => item.id === Number(card.dataset.agencyId));
        const badge = card.querySelector('[data-status-badge]');
        if (!agency || !badge || !agency.openStatus) return;
        const nextClass = `open-status-badge status-${agency.openStatus.state}`;
        if (badge.className !== nextClass) badge.className = nextClass;
        if (badge.textContent !== agency.openStatus.label) badge.textContent = agency.openStatus.label;
        if (agency.openStatus.detail && badge.title !== agency.openStatus.detail) badge.title = agency.openStatus.detail;
      });
    }

    window.setInterval(updateStatusBadgesInPlace, 60000);

    elements.searchInput.addEventListener('input', scheduleFilter);
    elements.clearButton.addEventListener('click', clearSearch);

    elements.companyFilters?.addEventListener('click', event => {
      const openBtn = event.target.closest('#openNowFilterBtn');
      if (openBtn) {
        state.onlyOpenNow = !state.onlyOpenNow;
        updateFilterCounts();
        applyFilters();
        return;
      }
      const button = event.target.closest('[data-company]');
      if (!button) return;
      state.activeCompany = button.dataset.company || 'ALL';
      updateFilterCounts();
      applyFilters();
    });

    elements.loadMoreButton.addEventListener('click', () => {
      state.renderLimit += CONFIG.loadStep;
      renderResults();
    });

    elements.results.addEventListener('click', async event => {
      const button = event.target.closest('[data-copy-id]');
      if (!button) return;

      const agency = state.agencies.find(item => item.id === Number(button.dataset.copyId));
      if (!agency) return;

      try {
        await copyText(agency.completeText);
        button.classList.add('copied');
        button.innerHTML = '<i class="bi bi-check-lg" aria-hidden="true"></i>';
        showToast(`Informações de ${agency.city} copiadas.`);
        window.setTimeout(() => {
          button.classList.remove('copied');
          button.innerHTML = '<i class="bi bi-clipboard" aria-hidden="true"></i>';
        }, 1500);
      } catch (error) {
        console.error(error);
        showToast('Não foi possível copiar as informações.');
      }
    });

    elements.acknowledgeWarning?.addEventListener('click', () => {
      try {
        localStorage.setItem(CONFIG.warningStorageKey, '1');
      } catch (error) {
        console.warn('Não foi possível salvar a confirmação do aviso.', error);
      }
    });

    document.addEventListener('keydown', event => {
      const activeTag = document.activeElement?.tagName;
      const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

      if (event.key === '/' && !isTyping) {
        event.preventDefault();
        elements.searchInput.focus();
      }

      if (event.key === 'Escape' && document.activeElement === elements.searchInput) {
        clearSearch();
      }
    });

    try {
      const acknowledged = localStorage.getItem(CONFIG.warningStorageKey) === '1';
      if (!acknowledged) {
        bootstrap.Modal.getOrCreateInstance(document.getElementById('warningModal')).show();
      }
    } catch (error) {
      console.warn('Não foi possível consultar a confirmação do aviso.', error);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize, { once: true });
  } else {
    initialize();
  }
})();
