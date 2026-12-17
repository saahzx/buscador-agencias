@echo off
chcp 65001 >nul
title Atualizador Local - Buscador de Agencias CPFL / RGE

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ERRO] O Node.js nao foi encontrado neste computador.
  echo Instale o Node.js em https://nodejs.org/ e tente novamente.
  echo.
  pause
  exit /b 1
)

node "%~dp0ATUALIZADOR\painel.js"
if errorlevel 1 (
  echo.
  echo Ocorreu um erro ao executar o atualizador.
  pause
)
