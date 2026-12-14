@echo off
title Colecionador de Historias - Teste da automacao
echo.
echo  Testando a automacao (nada real e alterado nem enviado)...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0automacao\testar.ps1"
pause
