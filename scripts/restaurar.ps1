# Restaura um backup num banco NOVO (nunca por cima de um existente). Serve para o teste mensal e para emergência.
param(
  [Parameter(Mandatory)][string]$Arquivo,
  [Parameter(Mandatory)][string]$Chave,         # folego-backup.pfx
  [Parameter(Mandatory)][securestring]$Senha,
  [Parameter(Mandatory)][string]$MariaDbBin,
  [Parameter(Mandatory)][string]$Credenciais,   # .cnf de um usuário que possa criar o banco
  [string]$Banco = 'dbfolego_restauracao'
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
if ($Banco -notmatch '^[a-z0-9_]+$') { throw 'Nome de banco invalido.' }
$cliente = Join-Path $MariaDbBin 'mariadb.exe'
$existe = & $cliente "--defaults-file=$Credenciais" -N -e "SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='$Banco'"
if ($LASTEXITCODE -ne 0) { throw 'Nao consegui falar com o banco.' }
if ($existe -ne '0') { throw "O banco $Banco ja existe; escolha outro nome." }

$cert = New-Object Security.Cryptography.X509Certificates.X509Certificate2 -ArgumentList (Resolve-Path $Chave).Path, $Senha
$cms = New-Object Security.Cryptography.Pkcs.EnvelopedCms
$cms.Decode([IO.File]::ReadAllBytes((Resolve-Path $Arquivo).Path))
$cms.Decrypt((New-Object Security.Cryptography.X509Certificates.X509Certificate2Collection $cert))

& $cliente "--defaults-file=$Credenciais" -e "CREATE DATABASE $Banco CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
if ($LASTEXITCODE -ne 0) { throw 'Nao consegui criar o banco.' }
$info = New-Object Diagnostics.ProcessStartInfo $cliente
$info.Arguments = "--defaults-file=`"$Credenciais`" --default-character-set=utf8mb4 $Banco"
$info.UseShellExecute = $false; $info.RedirectStandardInput = $true
$p = [Diagnostics.Process]::Start($info)
$origem = New-Object IO.MemoryStream (, $cms.ContentInfo.Content)
$gz = New-Object IO.Compression.GZipStream($origem, [IO.Compression.CompressionMode]::Decompress)
$gz.CopyTo($p.StandardInput.BaseStream)
$p.StandardInput.Close(); $p.WaitForExit()
if ($p.ExitCode -ne 0) { throw 'A restauracao falhou no meio; o banco novo ficou incompleto.' }
Write-Host "Restaurado em $Banco."
