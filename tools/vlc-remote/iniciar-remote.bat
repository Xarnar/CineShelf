@echo off
title CineShelf VLC Remote
cd /d "%~dp0"
node --env-file=.env src/index.ts
pause
