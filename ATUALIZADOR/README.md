# Atualizador Local — Buscador de Agências CPFL / RGE

Este atualizador substitui a antiga extensão `AgenciasHelper` (que deixou de funcionar após a CPFL migrar os 4 sites para páginas dinâmicas com listas JSON hospedadas no portal da CPFL).

## Como usar (modo visual — recomendado)

1. Dê dois cliques em **`Atualizar-Agencias.bat`** na pasta principal.
2. O painel local abrirá automaticamente no seu navegador.
3. Clique em **1. Capturar Sites Oficiais** para consultar as 4 distribuidoras (`RGE`, `PIR`, `PTA`, `STA`) e visualizar o relatório completo do que mudou.
4. Revise o relatório e clique em **2. Aplicar nos 2 Sites**.
5. O atualizador cria backup automático para **`BuscadorV2/index.html`** e **`buscadoragencia.html`** e atualiza os dois arquivos ao mesmo tempo (incluindo a data do rodapé `Atualizado DD/MM/AAAA`).
6. Ao fechar a guia do navegador, o servidor local encerra automaticamente após ~4 segundos.

## Como usar (modo terminal)

Dê dois cliques em **`ATUALIZADOR/atualizar-terminal.bat`** ou rode no terminal:

```powershell
# Captura, mostra o relatório e pergunta antes de atualizar
node ATUALIZADOR/atualizar.js

# Apenas simula e mostra o que mudou (não altera o HTML)
node ATUALIZADOR/atualizar.js --simular

# Atualiza direto sem perguntar
node ATUALIZADOR/atualizar.js --aplicar

# Restaura o backup automático mais recente
node ATUALIZADOR/atualizar.js --restaurar
```

## O que o atualizador faz automaticamente

- Consulta as 4 páginas oficiais da CPFL/RGE:
  - RGE: `https://www.cpfl.com.br/atendimento-presencial-rge`
  - CPFL Piratininga: `https://www.cpfl.com.br/atendimento-presencial-piratininga`
  - CPFL Paulista: `https://www.cpfl.com.br/atendimento-presencial-paulista`
  - CPFL Santa Cruz: `https://www.cpfl.com.br/atendimento-presencial-santacruz`
- Descobre automaticamente a URL atualizada do arquivo `.txt` JSON em cada página (mesmo quando a CPFL muda o mês ou o nome do arquivo).
- Usa o mesmo núcleo de dados (`data-core.js`) embutido no `buscadoragencia.html`.
- Bloqueia a gravação caso alguma distribuidora falhe ou haja queda brusca suspeita (>10% no total ou >30% em uma distribuidora).
- Cria backup automático em `ATUALIZADOR/backups/` (mantém os 20 mais recentes) e salva o último relatório em `ATUALIZADOR/relatorio-alteracoes.txt`.

## Correções Manuais (Travadas & Agências Novas)

O arquivo **`ATUALIZADOR/correcoes-manuais.json`** tem prioridade sobre o site oficial da CPFL/RGE — tanto no atualizador local (`Atualizar-Agencias.bat`) quanto no robô do GitHub (dias 1 e 15):

- **Travadas (`travadas`):** corrige e trava uma agência existente (ex.: quando Mirassol muda de endereço mas o site da CPFL continua mostrando o antigo). O atualizador sempre mantém o seu endereço travado.
- **Adicionadas (`adicionadas`):** inclui uma agência nova que ainda não entrou no site oficial (e evita duplicar se um dia passar a constar oficialmente).

Você pode gerenciar tudo pelo painel visual do `Atualizar-Agencias.bat` (sem precisar editar JSON na mão) ou editar `ATUALIZADOR/correcoes-manuais.json` diretamente no GitHub.
