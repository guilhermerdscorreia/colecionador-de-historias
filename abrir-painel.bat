@echo off
title Colecionador de Historias - Painel
echo.
echo  Abrindo o painel de ofertas...
echo  Deixe esta janela aberta enquanto usa o painel. Para parar, feche-a.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0automacao\servir-local.ps1" -Abrir admin.html
pause
