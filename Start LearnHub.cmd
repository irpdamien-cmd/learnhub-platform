@echo off
title LearnHub
cd /d "%~dp0"
set "PATH=%~dp0.tools\node;%PATH%"
node scripts\start.mjs
pause
