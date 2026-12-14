@echo off
title Colecionador de Historias - Site local
echo.
echo  Abrindo o site em modo local...
echo  Deixe esta janela aberta enquanto olha o site. Para parar, feche-a.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0automacao\servir-local.ps1" -Abrir index.html
pause
