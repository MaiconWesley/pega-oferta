@echo off
chcp 65001 >nul
title Pega Oferta - Reiniciar (painel, WhatsApp e Postiz)
cd /d "%~dp0"

echo Encerrando Pega Oferta (painel :3000 e WhatsApp :4320) que estiver no ar...
for %%P in (3000 4320) do (
  for /f "tokens=5" %%a in ('netstat -ano ^| findstr LISTENING ^| findstr /C:":%%P "') do (
    echo   porta %%P: encerrando processo %%a...
    taskkill /PID %%a /T /F >nul 2>&1
  )
)
timeout /t 2 /nobreak >nul

where docker >nul 2>&1
if not errorlevel 1 (
  docker info >nul 2>&1
  if not errorlevel 1 (
    if exist "servicos\postiz\docker-compose.yml" (
      echo Reiniciando o Postiz local...
      pushd servicos\postiz
      docker compose restart
      popd
    )
  ) else (
    echo Docker parado: o Postiz nao sera reiniciado ^(abra o Docker Desktop para subir^).
  )
) else (
  echo Docker nao encontrado: o Postiz nao sera reiniciado.
)

echo.
echo Subindo o Pega Oferta em uma janela nova ^(feche com Ctrl+C nela para parar^)...
start "Pega Oferta" cmd /c "npm run tudo"
timeout /t 6 /nobreak >nul
start http://localhost:3000
echo Pronto: painel em http://localhost:3000 ^| Postiz em http://localhost:4007
