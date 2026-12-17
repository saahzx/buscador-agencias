'use strict';

const readline = require('readline');
const path = require('path');
const {
  resolveTargetPaths,
  getDisplayName,
  captureAndCompare,
  applyCaptureToHtml,
  listBackups,
  restoreBackup
} = require('./coletor.js');

function parseArgs(argv) {
  const args = {
    dryRun: false,
    autoYes: false,
    force: false,
    onlyIfChanged: false,
    restore: false,
    help: false,
    htmlPaths: []
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--simular' || token === '--dry-run') args.dryRun = true;
    else if (token === '--aplicar' || token === '--sim' || token === '-y') args.autoYes = true;
    else if (token === '--forcar' || token === '--force') args.force = true;
    else if (token === '--somente-se-mudar' || token === '--only-if-changed') args.onlyIfChanged = true;
    else if (token === '--restaurar' || token === '--restore') args.restore = true;
    else if (token === '--ajuda' || token === '--help' || token === '-h') args.help = true;
    else if (token === '--html' && argv[i + 1]) {
      args.htmlPaths.push(path.resolve(argv[++i]));
    }
  }
  return args;
}

function showHelp() {
  console.log(`
Atualizador Local — Buscador de Agências CPFL / RGE

Uso:
  node ATUALIZADOR/atualizar.js [opções]

Por padrão, atualiza simultaneamente BuscadorV2/index.html e buscadoragencia.html.

Opções:
  --simular, --dry-run   Captura e compara sem alterar os arquivos HTML
  --aplicar, -y          Aplica a atualização automaticamente sem perguntar
  --somente-se-mudar     Só altera o HTML se houver inclusão, alteração ou remoção
  --forcar, --force      Permite aplicar mesmo com aviso de queda acentuada
  --html <caminho>       Atualiza apenas o arquivo informado (pode repetir a flag)
  --restaurar            Restaura o backup automático mais recente
  --ajuda, -h            Exibe esta ajuda
`);
}

function askYesNo(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, answer => {
      rl.close();
      const cleaned = String(answer || '').trim().toLowerCase();
      resolve(cleaned === '' || cleaned === 's' || cleaned === 'sim' || cleaned === 'y' || cleaned === 'yes');
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    showHelp();
    return;
  }

  const targetPaths = resolveTargetPaths(args.htmlPaths.length ? args.htmlPaths : undefined);

  console.log('============================================================');
  console.log('  ATUALIZADOR LOCAL — BUSCADOR DE AGÊNCIAS CPFL / RGE');
  console.log('============================================================');
  console.log('Arquivos alvo:');
  for (const target of targetPaths) {
    console.log(`  - ${getDisplayName(target)} (${target})`);
  }
  console.log('');

  if (args.restore) {
    const backups = listBackups(targetPaths);
    if (!backups.length) {
      console.error('Nenhum backup disponível em ATUALIZADOR/backups.');
      process.exitCode = 1;
      return;
    }
    const latest = backups[0];
    console.log(`Backup mais recente: ${latest.name} (${latest.createdAtBR}) → ${latest.targetDisplayName}`);
    const confirmed = args.autoYes ? true : await askYesNo('Deseja restaurar esse backup agora? [S/n] ');
    if (!confirmed) {
      console.log('Restauração cancelada.');
      return;
    }
    const explicit = args.htmlPaths.length === 1 ? args.htmlPaths[0] : undefined;
    const restored = restoreBackup(latest.name, explicit);
    console.log(`\nRestaurado com sucesso em ${restored.targetDisplayName} a partir de: ${restored.restoredFrom}`);
    console.log(`Agências no arquivo restaurado: ${restored.totalRecords}`);
    console.log(`Backup de segurança do estado anterior salvo em: ${restored.safetyBackup.name}`);
    return;
  }

  console.log('Consultando as 4 páginas oficiais da CPFL / RGE...\n');

  const capture = await captureAndCompare({
    htmlPaths: targetPaths,
    onProgress(event) {
      if (event.stage === 'page') {
        console.log(`[${event.sigla}] Lendo página oficial: ${event.url}`);
      } else if (event.stage === 'list') {
        console.log(`[${event.sigla}] Baixando lista JSON: ${event.url}`);
      } else if (event.stage === 'done_source') {
        console.log(`[${event.sigla}] OK — ${event.total} agências válidas.\n`);
      } else if (event.stage === 'error_source') {
        console.error(`[${event.sigla}] ERRO — ${event.error}\n`);
      }
    }
  });

  console.log('------------------------------------------------------------');
  console.log(capture.reportText);
  console.log('------------------------------------------------------------\n');

  if (args.dryRun) {
    console.log('Modo simulação (--simular): nenhum arquivo HTML foi modificado.');
    return;
  }

  if (capture.sources.some(s => !s.ok)) {
    console.error('BLOQUEADO: uma ou mais distribuidoras falharam. Nenhum HTML foi alterado.');
    process.exitCode = 1;
    return;
  }

  if (!capture.safety.safe && !args.force) {
    console.error('BLOQUEADO PELA VERIFICAÇÃO DE SEGURANÇA:');
    for (const w of capture.safety.warnings) console.error(`  - ${w}`);
    console.error('\nSe tiver certeza de que a queda é legítima, rode novamente com --forcar.');
    process.exitCode = 1;
    return;
  }

  const totalMudancas =
    (capture.diff?.alteradas?.length || 0) +
    (capture.diff?.novas?.length || 0) +
    (capture.diff?.removidas?.length || 0) +
    (capture.diff?.ambiguas?.length || 0);

  if (args.onlyIfChanged && totalMudancas === 0) {
    console.log('ℹ️ Nenhuma agência foi incluída, alterada ou removida na CPFL/RGE.');
    console.log('Nenhum arquivo foi modificado (0 créditos gastos no Netlify).');
    return;
  }

  const nomes = targetPaths.map(getDisplayName).join(' e ');
  const shouldApply = args.autoYes
    ? true
    : await askYesNo(`Deseja aplicar essa atualização em ${nomes}? [S/n] `);

  if (!shouldApply) {
    console.log('Atualização cancelada pelo usuário. Nenhuma alteração foi feita.');
    return;
  }

  const applied = applyCaptureToHtml(capture, {
    htmlPaths: targetPaths,
    force: args.force
  });

  console.log('\n✅ ATUALIZAÇÃO CONCLUÍDA COM SUCESSO!');
  console.log(`- Total gravado      : ${applied.totalWritten} agências`);
  console.log(`- Data no rodapé     : Atualizado ${applied.dateBR}`);
  for (const item of applied.updatedFiles) {
    console.log(`- Atualizado         : ${item.displayName} (backup: ${item.backup.name})`);
  }
  console.log(`- Relatório salvo em : ${applied.reportPath}`);
}

main().catch(error => {
  console.error('\nERRO FATAL:', error.message);
  process.exitCode = 1;
});
