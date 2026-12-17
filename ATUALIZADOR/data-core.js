/* Compartilhado pelo atualizador e incorporado no index para manter o site em arquivo único. */
/**
 * NÚCLEO DOS DADOS — usado no site, na extensão e no atualizador local.
 * Formato de um registro: empresa, titulo, cidade, tipo, unidade, endereco,
 * bairro, cep, horario e, quando fornecida pela fonte, uf.
 * Não depende de DOM nem de rede: transforma texto, compara registros e gera HTML.
 */
(function (root) {
  'use strict';
  // As siglas são as mesmas tags [PIR], [PTA], [RGE] e [STA] guardadas no TXT.
  const companies = { PIR: 'CPFL Piratininga', PTA: 'CPFL Paulista', RGE: 'RGE', STA: 'CPFL Santa Cruz' };
  // A ordem dos campos controla a exportação e a apresentação dos detalhes da agência.
  const fields = ['unidade', 'endereco', 'bairro', 'cep', 'horario'];
  const labels = { unidade: 'Unidade', endereco: 'Endereço', bairro: 'Bairro, cidade e UF', cep: 'CEP', horario: 'Horário de atendimento' };
  // Cria uma versão de comparação sem acentos, caixa ou espaços repetidos; o texto original é preservado.
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
  // Reconhece a linha do tipo no formato novo e o cabeçalho combinado no formato antigo.
  const isType = text => /^(rede facil|agencia (?:cpfl|rge)(?:\s*-\s*rede facil)?)$/.test(normalize(text));
  const isLegacyHeader = text => /^.+?\s*[-–—]\s*(?:rede f[aá]cil|ag[eê]ncia (?:cpfl|rge))\b/i.test(text);
  // Converte um rótulo visível, como Endereço, no nome interno do campo, como endereco.
  const fieldFor = text => Object.keys(labels).find(key => normalize(labels[key]) === normalize(text));
  // Transforma o TXT antigo ou os cartões do novo formato em um array de registros.
  // company é opcional quando a distribuidora já aparece nas tags do texto.
  function parse(text, company = '') {
    // Padroniza as quebras de linha e ignora linhas vazias, para aceitar blocos com espaçamentos diferentes.
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(line => line.trim()).filter(Boolean);
    const records = [];
    // tag mantém a distribuidora corrente; current acumula a agência que ainda não foi finalizada.
    let tag = company.replace(/[\[\]]/g, ''), current = null;
    // Ao encontrar outra tag/cabeçalho, guarda a agência anterior antes de começar a seguinte.
    const commit = () => { if (current) records.push(current); current = null; };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const tagMatch = line.match(/^\[(PIR|PTA|RGE|STA)\]$/);
      if (tagMatch) { commit(); tag = tagMatch[1]; continue; }
      // Antigo: cidade e tipo na mesma linha. Novo: título numa linha e tipo na linha seguinte.
      if (isLegacyHeader(line)) {
        commit();
        // Conserva o tipo combinado já existente no legado, evitando uma falsa mudança de tipo.
        const match = line.match(/^(.+?)\s*[-–—]\s*((?:Rede F[aá]cil|Ag[eê]ncia CPFL|Ag[eê]ncia RGE)(?:\s*[-–—]\s*Rede F[aá]cil)?)/i);
        current = { empresa: tag, titulo: line, cidade: match[1].trim(), tipo: match[2], legacy: true, linhas: [] };
      } else if (isType(lines[i + 1])) {
        commit();
        current = { empresa: tag, titulo: line, cidade: line.split(/\s[–—]\s/)[0], tipo: lines[++i], legacy: false, linhas: [] };
      } else if (current) current.linhas.push(line);
    }
    commit();
    // Segunda etapa: converte as linhas de cada bloco em campos nomeados, com valores vazios por padrão.
    return records.map(record => {
      fields.forEach(field => { record[field] = ''; });
      // No legado, bairro e CEP dividem uma linha; o horário pode aparecer sem dois-pontos.
      // Rede Fácil costuma ter nome da loja antes do endereço; agências próprias podem trazer só endereço.
      if (record.legacy) {
        const body = record.linhas.flatMap(line => line.split(/(?=Hor[aá]rio de atendimento)/i)).map(line => line.trim()).filter(Boolean);
        const neighborhood = body.find(line => /^Bairro\s*:/i.test(line)) || '';
        record.bairro = neighborhood.replace(/^Bairro\s*:\s*/i, '').split(/\s*-?\s*CEP\s*:?\s*/i)[0].trim();
        record.cep = (neighborhood.match(/CEP\s*:?\s*(.*)/i) || [,''])[1];
        record.horario = (body.find(line => /^Hor[aá]rio de atendimento\b/i.test(line)) || '').replace(/^Hor[aá]rio de atendimento\s*:?\s*/i, '');
        const address = body.filter(line => !/^Bairro\s*:|^Hor[aá]rio de atendimento\b/i.test(line));
        if (normalize(record.tipo) === 'rede facil' && address.length > 1) record.unidade = address.shift();
        record.endereco = address.join(' ').replace(/^Rua\s*:\s*/i, 'Rua ');
        record.titulo = [record.cidade, record.bairro].filter(Boolean).join(' – ');
      } else {
        // No formato novo, um rótulo seleciona o campo; as próximas linhas compõem seu valor até o próximo rótulo.
        let field = '';
        for (const line of record.linhas) {
          const label = fieldFor(line);
          if (label) field = label;
          else if (field) record[field] = [record[field], line].filter(Boolean).join(' ');
        }
        // A cidade e a UF vêm da localização, sem presumir o estado da distribuidora.
        const location = record.bairro.match(/^(.*) - (.+) - ([A-Z]{2})$/);
        if (location) { record.bairro = location[1]; record.cidade = location[2]; record.uf = location[3]; }
        else {
          // A CPFL também publica locais sem bairro: a localização fica Cidade - UF.
          const cityAndState = record.bairro.match(/^(.+) - ([A-Z]{2})$/);
          if (cityAndState) { record.bairro = ''; record.cidade = cityAndState[1]; record.uf = cityAndState[2]; }
        }
      }
      delete record.linhas;
      return record;
    });
  }
  // Lê o mesmo array JSON público que o site oficial usa para montar os cartões.
  // Alguns TXT vêm com "var locais =" antes do JSON; só removemos esse invólucro,
  // sem executar código remoto. O filtro replica os quatro campos exigidos pela CPFL.
  function parseOfficial(text, company = '') {
    const json = String(text).replace(/^\uFEFF/, '').trim()
      .replace(/^(?:var|let|const)\s+locais\s*=\s*/i, '').replace(/;\s*$/, '');
    let rows;
    try { rows = JSON.parse(json); }
    catch { throw new Error('O arquivo público da CPFL não contém um array JSON válido.'); }
    if (!Array.isArray(rows)) throw new Error('A lista pública da CPFL precisa ser um array.');
    const eligible = rows.filter(row => row && row.cidade && row.tipo && row.endereco && row.horario);
    const value = (row, key) => {
      if (row[key] != null && !['string', 'number'].includes(typeof row[key])) throw new Error(`Campo inválido na lista pública: ${key}.`);
      return String(row[key] ?? '').trim();
    };
    const records = eligible.map(row => {
      const record = { empresa: company, legacy: false };
      for (const key of ['cidade', 'tipo', 'unidade', 'bairro', 'uf', 'cep', 'horario']) record[key] = value(row, key);
      record.titulo = [record.cidade, record.bairro].filter(Boolean).join(' – ');
      record.endereco = [value(row, 'endereco'), value(row, 'complemento')].filter(Boolean).join(' - ');
      if (!record.cidade || !record.tipo || !record.endereco || !record.horario) throw new Error('Há campos obrigatórios vazios na lista pública.');
      return record;
    });
    // Não elimina repetições: preserva cada linha publicada, como faz o contador oficial.
    return { records, total: records.length, sourceRows: rows.length, discarded: rows.length - eligible.length };
  }
  // Produz o texto de uma agência no novo padrão. includeCompany controla a tag da distribuidora.
  function format(record, includeCompany = true) {
    const lines = includeCompany && record.empresa ? [`[${record.empresa}]`] : [];
    lines.push(record.titulo, record.tipo);
    for (const field of fields) {
      let value = record[field];
      if (field === 'bairro' && record.uf) value = [record.bairro, record.cidade, record.uf].filter(Boolean).join(' - ');
      if (value) lines.push(labels[field], value);
    }
    return lines.join('\n');
  }
  // Ordena uma cópia dos registros por cidade/título/endereço e separa os blocos por uma linha vazia.
  function serialize(records) {
    return [...records].sort((a, b) => a.cidade.localeCompare(b.cidade, 'pt-BR') || a.titulo.localeCompare(b.titulo, 'pt-BR') || a.endereco.localeCompare(b.endereco, 'pt-BR')).map(record => format(record)).join('\n\n');
  }
  // Ignora só caixa, acentos, espaços e pontuação; conserva números e palavras.
  const comparable = value => normalize(value).replace(/[^a-z0-9]/g, '');
  // Restringe a correspondência à mesma distribuidora e cidade; não mistura unidades de lugares diferentes.
  const scope = record => `${record.empresa}|${comparable(record.cidade)}`;
  // Lista somente os campos modificados, guardando antes/depois para explicar a mudança no relatório.
  // O título reorganizado e a UF acrescentada não contam, sozinhos, como alteração.
  function changes(before, after) {
    return ['tipo', ...fields].filter(field => comparable(before[field]) !== comparable(after[field])).map(field => ({ campo: labels[field] || 'Tipo', antes: before[field], depois: after[field] }));
  }
  // Associa registros sem apagar unidades que compartilham cidade ou nome.
  // Cada item tem used para só participar de uma correspondência; sobra nova/antiga vira inclusão/ausência.
  function compare(before, after) {
    const old = before.map(record => ({ record, used: false }));
    const fresh = after.map(record => ({ record, used: false }));
    const result = { anterior: before.length, novo: after.length, inalteradas: [], alteradas: [], novas: [], removidas: [], ambiguas: [] };
    // Só aceita um par quando a correspondência é única nos dois sentidos.
    // Isso evita escolher arbitrariamente entre duas unidades com características parecidas.
    function match(predicate) {
      for (const item of fresh.filter(item => !item.used)) {
        const candidates = old.filter(other => !other.used && scope(other.record) === scope(item.record) && predicate(other.record, item.record));
        if (candidates.length !== 1) continue;
        const partner = candidates[0];
        const reverse = fresh.filter(other => !other.used && scope(other.record) === scope(partner.record) && predicate(partner.record, other.record));
        if (reverse.length !== 1) continue;
        item.used = partner.used = true;
        const diff = changes(partner.record, item.record);
        if (diff.length) result.alteradas.push({ antes: partner.record, depois: item.record, campos: diff });
        else result.inalteradas.push(item.record);
      }
    }
    // Registros exatos primeiro, inclusive duplicados, sem colapsar agências da mesma cidade.
    for (const item of fresh) {
      const partner = old.find(other => !other.used && scope(other.record) === scope(item.record) && changes(other.record, item.record).length === 0);
      if (partner) { item.used = partner.used = true; result.inalteradas.push(item.record); }
    }
    // Depois dos registros exatos, procura endereço estável e depois nome estável da unidade.
    match((a, b) => Boolean(a.endereco) && comparable(a.endereco) === comparable(b.endereco));
    match((a, b) => Boolean(a.unidade) && comparable(a.unidade) === comparable(b.unidade));
    // Só considera a agência remanescente da cidade se tipo e bairro coincidirem.
    match((a, b) => !a.unidade && !b.unidade && comparable(a.tipo) === comparable(b.tipo) && comparable(a.bairro) === comparable(b.bairro));
    result.novas = fresh.filter(item => !item.used).map(item => item.record);
    result.removidas = old.filter(item => !item.used).map(item => item.record);
    // Sinaliza inclusões/ausências na mesma cidade que exigem conferência manual, sem inventar um vínculo.
    result.ambiguas = result.novas.filter(record => result.removidas.some(other => scope(other) === scope(record)));
    return result;
  }
  // Gera o relatório em texto: totais, quantidades por categoria e detalhes do que mudou.
  // O mesmo texto é mostrado no terminal e salvo em relatorio-alteracoes.txt.
  function report(result) {
    const title = record => `[${record.empresa}] ${record.titulo} / ${record.unidade || record.endereco}`;
    return [
      `Base anterior: ${result.anterior} | Base nova: ${result.novo}`,
      `Sem alteração nos campos comparados: ${result.inalteradas.length}`,
      `Alteradas: ${result.alteradas.length} | Incluídas: ${result.novas.length} | Ausentes na nova lista: ${result.removidas.length}`,
      'A comparação desconsidera a reorganização dos rótulos e a inclusão da UF. Ausência na lista não comprova fechamento.',
      ...(result.ambiguas.length ? [`Atenção: ${result.ambiguas.length} inclusão(ões) têm correspondência incerta na mesma cidade; confira as listas abaixo.`] : []),
      '', 'ALTERADAS', ...result.alteradas.flatMap(item => [title(item.depois), ...item.campos.map(field => `  ${field.campo}: ${field.antes || '(vazio)'} → ${field.depois || '(vazio)'}`)]),
      '', 'INCLUÍDAS', ...result.novas.map(title), '', 'AUSENTES NA NOVA LISTA', ...result.removidas.map(title)
    ].join('\n');
  }
  // Localiza somente o bloco de dados identificado por agencias_txt, sem executar os scripts do HTML.
  function extractHTML(html) {
    const match = html.match(/<script\b(?=[^>]*\bid=["']agencias_txt["'])[^>]*>([\s\S]*?)<\/script\s*>/i);
    if (!match) throw new Error('Não encontrei o bloco agencias_txt no HTML.');
    return match[1].trim();
  }
  // Troca o conteúdo do bloco de dados e a data exibida no rodapé.
  // Recebe uma data explícita ou usa o dia local atual; não consulta a CPFL por conta própria.
  function updateHTML(html, records, date = new Date().toLocaleDateString('pt-BR')) {
    extractHTML(html);
    const text = serialize(records);
    // Recusa conteúdo que poderia encerrar o bloco de dados do HTML antes da hora.
    if (/<\/script/i.test(text)) throw new Error('Conteúdo inválido na captura.');
    // A função de substituição preserva cifrões do texto, em vez de interpretá-los como padrões de replace.
    return html.replace(/(<script\b(?=[^>]*\bid=["']agencias_txt["'])[^>]*>)[\s\S]*?(<\/script\s*>)/i, (_, start, end) => `${start}\n${text}\n${end}`)
      .replace(/Atualizado\s+\d{2}\/\d{2}\/\d{4}/i, `Atualizado ${date}`);
  }
  // Expõe a mesma API em globalThis para o navegador e em module.exports para o Node.js.
  const api = { companies, fields, labels, normalize, parse, parseOfficial, format, serialize, compare, report, extractHTML, updateHTML };
  root.AgenciasData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
