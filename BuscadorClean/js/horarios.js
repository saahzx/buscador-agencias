/**
 * ANALISADOR DE HORÁRIO DE ATENDIMENTO — BUSCADOR V2
 * Estima se uma agência está aberta ou fechada agora com base no horário
 * publicado e no relógio local do navegador.
 */
(function (root) {
  'use strict';

  const DAY_MAP = [
    { regex: /\b(?:domingo|dom)\b/g, day: 0 },
    { regex: /\b(?:segunda(?:-feira)?|seg|2[aª°])\b/g, day: 1 },
    { regex: /\b(?:terca(?:-feira)?|ter|3[aª°])\b/g, day: 2 },
    { regex: /\b(?:quarta(?:-feira)?|qua|4[aª°])\b/g, day: 3 },
    { regex: /\b(?:quinta(?:-feira)?|qui|5[aª°])\b/g, day: 4 },
    { regex: /\b(?:sexta(?:-feira)?|sex|6[aª°])\b/g, day: 5 },
    { regex: /\b(?:sabados?|sab)\b/g, day: 6 }
  ];

  function normalize(text) {
    return String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[–—]/g, '-')
      .toLowerCase();
  }

  function toMinutes(hours, minutes) {
    const h = Number(hours);
    const m = minutes === undefined || minutes === '' ? 0 : Number(minutes);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 24 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }

  function formatMinutes(totalMin) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`;
  }

  function parseDateBR(str) {
    const m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return null;
    return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  }

  // Algoritmo gregoriano (Meeus/Jones/Butcher) para calcular a Páscoa em qualquer ano
  function getEasterDate(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month - 1, day);
  }

  function addDays(date, days) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    copy.setDate(copy.getDate() + days);
    return copy;
  }

  function dateKey(date) {
    return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function getBrazilianHoliday(now) {
    const year = now.getFullYear();
    const key = dateKey(now);

    const fixed = {
      '01-01': 'Confraternização Universal',
      '04-21': 'Tiradentes',
      '05-01': 'Dia do Trabalhador',
      '09-07': 'Independência do Brasil',
      '10-12': 'Nossa Senhora Aparecida',
      '11-02': 'Finados',
      '11-15': 'Proclamação da República',
      '11-20': 'Dia da Consciência Negra',
      '12-25': 'Natal'
    };
    if (fixed[key]) return { name: fixed[key], kind: 'Feriado' };

    const easter = getEasterDate(year);
    const movable = [
      { date: addDays(easter, -48), name: 'Carnaval (Segunda-feira)', kind: 'Carnaval' },
      { date: addDays(easter, -47), name: 'Carnaval (Terça-feira)', kind: 'Carnaval' },
      { date: addDays(easter, -2), name: 'Sexta-feira Santa', kind: 'Feriado' },
      { date: addDays(easter, 60), name: 'Corpus Christi', kind: 'Feriado' }
    ];
    for (const item of movable) {
      if (dateKey(item.date) === key) {
        return { name: item.name, kind: item.kind };
      }
    }
    return null;
  }

  function hasTemporaryClosureToday(normText, now) {
    if (/(?:temporariamente fechad|sem atendimento presencial|atendimento suspenso)/i.test(normText)) {
      return true;
    }
    const periodMatch = normText.match(/(?:nao havera atendimento|fechad[ao]|recesso)[^0-9]*(\d{2}\/\d{2}\/\d{4})\s*(?:a|ate)\s*(\d{2}\/\d{2}\/\d{4})/) ||
      normText.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:a|ate)\s*(\d{2}\/\d{2}\/\d{4})[^.]*(?:nao havera atendimento|fechad[ao]|recesso)/);
    if (periodMatch) {
      const start = parseDateBR(periodMatch[1]);
      const end = parseDateBR(periodMatch[2]);
      if (start && end) {
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (today >= start && today <= end) return true;
      }
    }
    return false;
  }

  function extractDaysFromFragment(fragment) {
    const tokens = [];
    for (const entry of DAY_MAP) {
      entry.regex.lastIndex = 0;
      let match;
      while ((match = entry.regex.exec(fragment)) !== null) {
        tokens.push({ index: match.index, end: match.index + match[0].length, day: entry.day });
      }
    }
    if (!tokens.length) return [];
    tokens.sort((a, b) => a.index - b.index);

    const days = new Set();
    for (let i = 0; i < tokens.length; i += 1) {
      const curr = tokens[i];
      const next = tokens[i + 1];
      if (next) {
        const between = fragment.slice(curr.end, next.index).trim();
        if (/^(?:a|ate|-)$/.test(between)) {
          let d = curr.day;
          for (let step = 0; step < 7; step += 1) {
            days.add(d);
            if (d === next.day) break;
            d = (d + 1) % 7;
          }
          i += 1;
          continue;
        }
      }
      days.add(curr.day);
    }
    return [...days];
  }

  function extractTimeRanges(fragment) {
    const ranges = [];
    const regex = /(\d{1,2})\s*(?:(?:h|hrs|hs|:)\s*(\d{1,2})?)?\s*(?:min|hrs|hs|h|s)?\s*(?:as|a|ate|-)\s*(\d{1,2})\s*(?:(?:h|hrs|hs|:)\s*(\d{1,2})?)?\s*(?:min|hrs|hs|h|s)?/g;
    let match;
    while ((match = regex.exec(fragment)) !== null) {
      // Exige que pelo menos um dos lados tenha marcador de hora (h, :, hs, hrs) ou "as/ate" com hora válida
      if (!/[h:]|as|ate/.test(match[0])) continue;
      const start = toMinutes(match[1], match[2]);
      const end = toMinutes(match[3], match[4]);
      if (start !== null && end !== null && end > start && start >= 5 * 60 && end <= 23 * 60 + 59) {
        ranges.push([start, end]);
      }
    }
    return ranges;
  }

  function parseScheduleRules(rawText) {
    const norm = normalize(rawText);
    // Divide cláusulas quando há menção explícita a outro bloco de dias (ex: "e aos sábados ...", "; sábado ...")
    const clauses = norm
      .split(/\s*(?:;|\/|\be\s+(?:aos?\s+)?(?=sab|dom|seg|ter|qua|qui|sex|[2-6][aª°]))\s*/)
      .map(s => s.trim())
      .filter(Boolean);

    const rules = [];
    let lastDays = null;

    for (const clause of clauses) {
      const days = extractDaysFromFragment(clause);
      const ranges = extractTimeRanges(clause);
      if (days.length) lastDays = days;
      if (ranges.length) {
        const effectiveDays = days.length ? days : (lastDays || [1, 2, 3, 4, 5]);
        rules.push({ days: effectiveDays, ranges });
      }
    }

    return rules;
  }

  function evaluateAgencyStatus(horarioText, now = new Date()) {
    if (!horarioText || !String(horarioText).trim()) {
      return { state: 'unknown', label: 'Horário não informado', detail: '' };
    }

    const holiday = getBrazilianHoliday(now);
    if (holiday) {
      return {
        state: 'notice',
        label: `${holiday.kind} • confirmar`,
        detail: `${holiday.name}: confirme se a unidade tem expediente hoje.`
      };
    }

    const norm = normalize(horarioText);
    if (hasTemporaryClosureToday(norm, now)) {
      return {
        state: 'notice',
        label: 'Ver aviso no horário',
        detail: 'Há menção de fechamento temporário ou recesso no texto do horário.'
      };
    }

    const rules = parseScheduleRules(horarioText);
    if (!rules.length) {
      return { state: 'unknown', label: 'Conferir horário', detail: '' };
    }

    const today = now.getDay();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const todayRanges = [];
    for (const rule of rules) {
      if (rule.days.includes(today)) {
        todayRanges.push(...rule.ranges);
      }
    }

    todayRanges.sort((a, b) => a[0] - b[0]);

    for (const [start, end] of todayRanges) {
      if (nowMin >= start && nowMin < end) {
        const remaining = end - nowMin;
        if (remaining <= 30) {
          return {
            state: 'closing',
            label: `Fecha em ${remaining} min`,
            detail: `Estimativa: aberto até ${formatMinutes(end)}`
          };
        }
        return {
          state: 'open',
          label: 'Aberto agora',
          detail: `Estimativa: aberto até ${formatMinutes(end)}`
        };
      }
    }

    // Fechado agora: verifica se ainda abre hoje mais tarde
    const nextToday = todayRanges.find(([start]) => start > nowMin);
    if (nextToday) {
      return {
        state: 'closed',
        label: `Fechado • abre ${formatMinutes(nextToday[0])}`,
        detail: `Estimativa: próximo atendimento hoje às ${formatMinutes(nextToday[0])}`
      };
    }

    return {
      state: 'closed',
      label: 'Fechado agora',
      detail: 'Estimativa fora do horário publicado para hoje'
    };
  }

  const api = { evaluateAgencyStatus, parseScheduleRules, getBrazilianHoliday };
  root.BuscadorHorarios = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
