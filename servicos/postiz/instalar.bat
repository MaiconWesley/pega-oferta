@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where docker >nul 2>&1
if errorlevel 1 (
  echo Docker nao encontrado nesta maquina.
  echo Instale o Docker Desktop ^(uma vez, pede reinicio^):
  echo   winget install -e --id Docker.DockerDesktop
  echo ou baixe em https://www.docker.com/products/docker-desktop/
  echo Depois abra o Docker Desktop, espere ele iniciar e rode este instalar.bat de novo.
  pause
  exit /b 1
)

echo Subindo o Postiz local (primeira vez baixa as imagens, pode demorar)...
docker compose up -d
if errorlevel 1 (
  echo.
  echo Nao consegui subir. Confira se o Docker Desktop esta aberto e tente de novo.
  pause
  exit /b 1
)

echo.
echo Pronto. Abra http://localhost:4007 e crie a sua conta do Postiz.
echo Depois: conecte as redes dentro do Postiz e pegue a chave da API em Configuracoes dele
echo para o Pega Oferta usar (endpoint http://127.0.0.1:4007, chave para liberar endpoint local:
echo PEGA_PERMITIR_ENDPOINT_LOCAL=1 no .env da raiz, quando a integracao for ligada).
start http://localhost:4007
pause
