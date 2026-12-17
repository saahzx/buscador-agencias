# Buscador de Agências CPFL e RGE

Site estático para consulta rápida de agências de atendimento presencial (RGE, Paulista, Piratininga e Santa Cruz), acompanhado de um atualizador local em Node.js.

## Estrutura

- `BuscadorV2/` — Site principal (pronto para hospedar no Netlify ou abrir localmente).
  - Busca por cidade, bairro, endereço ou CEP + filtros por distribuidora e `Abertas agora` (com detecção automática de feriados nacionais).
  - Relógio e alarmes de pausas (Pausa 1, Almoço e Pausa 2), com pré-aviso de 1 minuto e controle de volume.
  - Modo Tela Ativa (miniplayer flutuante com relógio).
  - Modo Claro / Escuro, cores personalizadas e temas sazonais.
  - Suporte a instalação como aplicativo (PWA / offline).
- `ATUALIZADOR/` e `Atualizar-Agencias.bat` — Atualizador local que busca as listas oficiais mais recentes da CPFL/RGE e atualiza a base do site com backup automático.

## Publicação no Netlify

O arquivo `netlify.toml` já aponta o deploy para a pasta `BuscadorV2/`.
