@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0\.."

set CSC="C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist %CSC% set CSC="C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"

REM Os arquivos do Postiz vao embutidos no exe: assim o instalador recria
REM servicos/postiz mesmo quando o clone vem de um repositorio sem essa pasta.
%CSC% /nologo /target:winexe /platform:anycpu /codepage:65001 ^
  /reference:System.Windows.Forms.dll /reference:System.Drawing.dll ^
  /resource:"servicos\postiz\docker-compose.yml",Postiz.docker-compose.yml ^
  /resource:"servicos\postiz\.env.example",Postiz.env.example ^
  /resource:"servicos\postiz\dynamicconfig\development-sql.yaml",Postiz.dynamicconfig.yaml ^
  /resource:"servicos\postiz\README.md",Postiz.README.md ^
  /resource:"servicos\postiz\instalar.bat",Postiz.instalar.bat ^
  /out:"Instalar-PegaOferta.exe" "instalador\Program.cs"

if errorlevel 1 (
  echo.
  echo Falhou a compilacao. Veja o erro acima.
  pause
  exit /b 1
)
echo.
echo Pronto: Instalar-PegaOferta.exe na raiz do projeto (dois cliques para usar).
pause
