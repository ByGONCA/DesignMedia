@echo off
title DesignMedia
echo Building and launching DesignMedia Desktop App...
call npm run build
start "" npx electron .
