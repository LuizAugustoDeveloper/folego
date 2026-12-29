# Backup diário: dump compactado e criptografado (AES-256, chave pública), sem gravar nada aberto em disco.
# Sai com erro se o dump vier incompleto ou a cópia externa falhar; só apaga antigos depois de dar tudo certo.
param(
  [Parameter(Mandatory)][string]$MariaDbBin,    # pasta com mariadb-dump.exe
  [Parameter(Mandatory)][string]$Credenciais,   # arquivo .cnf com [client] host, port, user e password
  [Parameter(Mandatory)][string]$Certificado,   # folego-backup.cer
  [Parameter(Mandatory)][string]$Pasta,
  [string]$CopiarPara,                          # pasta FORA deste servidor (rede ou sincronizada)
  [string]$Rclone,                              # rclone.exe, para enviar a uma nuvem
  [string]$RcloneConfig,                        # rclone.conf, com acesso só para administradores
  [string]$Nuvem,                               # destino no rclone, por exemplo nuvem:folego-backup
  [string]$Banco = 'dbfolego',
  [int]$Dias = 30
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
if ($Dias -lt 1) { throw 'Dias precisa ser pelo menos 1.' }
if ($Nuvem -and -not ($Rclone -and $RcloneConfig)) { throw 'Para enviar a nuvem, informe -Rclone e -RcloneConfig.' }
New-Item -ItemType Directory -Force $Pasta | Out-Null

$info = New-Object Diagnostics.ProcessStartInfo (Join-Path $MariaDbBin 'mariadb-dump.exe')
$info.Arguments = "--defaults-file=`"$Credenciais`" --single-transaction --skip-lock-tables --hex-blob --default-character-set=utf8mb4 $Banco"
$info.UseShellExecute = $false; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
$p = [Diagnostics.Process]::Start($info)
$erros = $p.StandardError.ReadToEndAsync()
$aberto = New-Object IO.MemoryStream
$p.StandardOutput.BaseStream.CopyTo($aberto)
$p.WaitForExit()
if ($p.ExitCode -ne 0) { throw "mariadb-dump falhou: $($erros.Result)" }
$sql = $aberto.ToArray()
$fim = [Text.Encoding]::UTF8.GetString($sql, [Math]::Max(0, $sql.Length - 200), [Math]::Min(200, $sql.Length))
if ($fim -notmatch '-- Dump completed') { throw 'O dump veio incompleto.' }

$compactado = New-Object IO.MemoryStream
$gz = New-Object IO.Compression.GZipStream($compactado, [IO.Compression.CompressionMode]::Compress)
$gz.Write($sql, 0, $sql.Length); $gz.Close()

$cert = New-Object Security.Cryptography.X509Certificates.X509Certificate2 $Certificado
$aes256 = New-Object Security.Cryptography.Pkcs.AlgorithmIdentifier (New-Object Security.Cryptography.Oid '2.16.840.1.101.3.4.1.42')
$conteudo = New-Object Security.Cryptography.Pkcs.ContentInfo (, $compactado.ToArray())
$cms = New-Object Security.Cryptography.Pkcs.EnvelopedCms($conteudo, $aes256)
$cms.Encrypt((New-Object Security.Cryptography.Pkcs.CmsRecipient $cert))

$arquivo = Join-Path $Pasta "folego-$(Get-Date -Format yyyyMMdd-HHmmss).sql.gz.p7m"
[IO.File]::WriteAllBytes("$arquivo.parcial", $cms.Encode())
Move-Item "$arquivo.parcial" $arquivo
if ($CopiarPara) {
  Copy-Item $arquivo $CopiarPara
  $copia = Join-Path $CopiarPara (Split-Path $arquivo -Leaf)
  if ((Get-FileHash $copia).Hash -ne (Get-FileHash $arquivo).Hash) { throw 'A copia externa saiu diferente do original.' }
}
function Invoke-Rclone([string[]]$argumentos, [string]$falha) {
  & $Rclone --config $RcloneConfig @argumentos --log-level ERROR
  if ($LASTEXITCODE -ne 0) { throw $falha }
}
if ($Nuvem) {
  $nome = Split-Path $arquivo -Leaf
  Invoke-Rclone @('copyto', $arquivo, "$Nuvem/$nome") 'O envio para a nuvem falhou. O backup local foi mantido.'
  # Baixa de volta e compara: so vale o que da para recuperar.
  $volta = "$arquivo.conferencia"
  try {
    Invoke-Rclone @('copyto', "$Nuvem/$nome", $volta) 'Nao consegui baixar o backup de volta da nuvem.'
    if ((Get-FileHash $volta).Hash -ne (Get-FileHash $arquivo).Hash) { throw 'O backup na nuvem saiu diferente do original.' }
  } finally { Remove-Item $volta -ErrorAction SilentlyContinue }
}
if (-not $CopiarPara -and -not $Nuvem) { Write-Warning 'Sem copia externa: este backup so existe neste servidor.' }

foreach ($onde in @($Pasta, $CopiarPara) | Where-Object { $_ }) {
  Get-ChildItem $onde -File -Filter 'folego-*.sql.gz.p7m' | Where-Object LastWriteTime -lt (Get-Date).AddDays(-$Dias) | Remove-Item
}
if ($Nuvem) { Invoke-Rclone @('delete', $Nuvem, '--include', 'folego-*.sql.gz.p7m', '--min-age', "${Dias}d") 'Nao consegui apagar os backups antigos da nuvem.' }
Write-Host "Backup pronto: $arquivo"
