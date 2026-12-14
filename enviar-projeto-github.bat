@echo off
title Colecionador de Historias - Enviar projeto ao GitHub
echo.
echo  ============================================================
echo   Envio completo do projeto para o GitHub (sem precisar Git)
echo  ============================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0automacao\enviar-github.ps1"
echo.
pause
