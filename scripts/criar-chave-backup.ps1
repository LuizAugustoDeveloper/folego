# Cria o par de chaves do backup. Rode no SEU computador, nunca no servidor.
#   folego-backup.cer: vai para o servidor; só serve para criptografar.
#   folego-backup.pfx: abre os backups. Guarde em dois lugares seguros; sem ele (e a senha) não há restauração.
param([Parameter(Mandatory)][string]$Pasta, [Parameter(Mandatory)][securestring]$Senha)
$ErrorActionPreference = 'Stop'
if (Test-Path "$Pasta\folego-backup.pfx") { throw 'Ja existe uma chave nesta pasta. Os backups antigos dependem dela.' }
New-Item -ItemType Directory -Force $Pasta | Out-Null
$c = New-SelfSignedCertificate -Subject 'CN=Folego backup' -Type DocumentEncryptionCert -KeyLength 3072 -KeyAlgorithm RSA `
  -KeyExportPolicy Exportable -KeyUsage KeyEncipherment, DataEncipherment -CertStoreLocation Cert:\CurrentUser\My -NotAfter (Get-Date).AddYears(20)
try {
  Export-PfxCertificate -Cert $c -FilePath "$Pasta\folego-backup.pfx" -Password $Senha | Out-Null
  Export-Certificate -Cert $c -FilePath "$Pasta\folego-backup.cer" | Out-Null
} finally { Remove-Item "Cert:\CurrentUser\My\$($c.Thumbprint)" -DeleteKey }
Write-Host "Chaves criadas em $Pasta."
