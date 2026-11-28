@echo off
title CineShelf qBittorrent Sync
cd /d "%~dp0"
node --env-file=.env src/index.ts
pause
