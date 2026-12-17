@echo off
chcp 65001 >nul
title Enviar alteracoes para o GitHub
cd /d "%~dp0"

echo ========================================================
echo   ENVIAR ALTERACOES PARA O GITHUB (Buscador de Agencias)
echo ========================================================
echo.

where git >nul 2>&1
if errorlevel 1 (
  echo [ERRO] Git nao encontrado neste computador.
  pause
  exit /b 1
)

if not exist ".git" (
  echo [ERRO] Esta pasta nao esta conectada ao GitHub.
  pause
  exit /b 1
)

for /f "delims=" %%i in ('git status --porcelain') do set "HAS_CHANGES=1"

if not defined HAS_CHANGES (
  echo Nenhuma alteracao encontrada na pasta.
  echo Nada foi enviado - 0 creditos gastos no Netlify.
  echo.
  pause
  exit /b 0
)

echo Arquivos alterados que serao enviados:
echo --------------------------------------------------------
git status --short
echo --------------------------------------------------------
echo.
set /p "CONFIRMA=Deseja enviar agora para o GitHub? (S/N): "
if /i not "%CONFIRMA%"=="S" (
  echo.
  echo Envio cancelado. Nada foi alterado no GitHub.
  echo.
  pause
  exit /b 0
)

echo.
set "MSG="
set /p "MSG=Resumo da alteracao (ou aperte ENTER para padrao): "
for /f "tokens=1-3 delims=/ " %%a in ("%date%") do set "DATA_HOJE=%%a/%%b/%%c"
set "HORA_AGORA=%time:~0,5%"
set "HORA_AGORA=%HORA_AGORA: =0%"
if "%MSG%"=="" set "MSG=Atualizacao do site (%DATA_HOJE% %HORA_AGORA%)"

echo.
echo [1/3] Preparando arquivos...
git add -A
if errorlevel 1 goto :erro

echo [2/3] Salvando versao local...
git commit -m "%MSG%"
if errorlevel 1 goto :erro

echo [3/3] Enviando para o GitHub...
git push
if errorlevel 1 goto :erro

echo.
echo ========================================================
echo   PRONTO! Enviado para o GitHub com sucesso!
echo   Se houve mudanca em BuscadorV2, o Netlify atualiza
echo   o site automaticamente em alguns segundos.
echo ========================================================
echo.
pause
exit /b 0

:erro
echo.
echo [ERRO] Nao foi possivel concluir o envio para o GitHub.
echo Verifique sua conexao com a internet e tente novamente.
echo.
pause
exit /b 1
