# Sobe o MariaDB de desenvolvimento (só nesta máquina, porta 3307). Uso: .\scripts\banco-dev.ps1 [-Parar]
param([switch]$Parar)
$base = Join-Path $env:LOCALAPPDATA 'Folego-dev'
$bin = Join-Path $base 'mariadb\bin'
if ($Parar) {
  $raiz = ((Get-Content "$base\senhas-dev.txt") -match '^ROOT=') -replace '^ROOT=', ''
  & "$bin\mariadb-admin.exe" -h 127.0.0.1 -P 3307 -u root "-p$raiz" shutdown
  Write-Host 'Banco parado.'; return
}
if (Get-NetTCPConnection -State Listen -LocalPort 3307 -ErrorAction SilentlyContinue) { Write-Host 'Banco ja esta no ar (3307).'; return }
Start-Process -WindowStyle Hidden "$bin\mariadbd.exe" -ArgumentList "--defaults-file=`"$base\data\my.ini`"", '--bind-address=127.0.0.1'
foreach ($i in 1..30) {
  Start-Sleep -Milliseconds 500
  if (Get-NetTCPConnection -State Listen -LocalPort 3307 -ErrorAction SilentlyContinue) { Write-Host 'Banco no ar em 127.0.0.1:3307.'; return }
}
Write-Error "O banco nao subiu; veja o arquivo .err em $base\data"
