# Monta o pacote de produção em publicacao\ (API + web + migrations + scripts do servidor). Não envia nada.
# Uso: .\scripts\publicar.ps1     Passo a passo no servidor: privado\producao.md (fora do Git)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot
function Invoke-Passo([string]$nome, [scriptblock]$acao) {
  Write-Host "== $nome"
  & $acao
  if ($LASTEXITCODE -ne 0) { throw "Parou em: $nome" }
}

$versao = (git -C $raiz rev-parse --short HEAD).Trim()
if (git -C $raiz status --porcelain) {
  $versao += '-alterado'
  Write-Warning 'Ha alteracoes sem commit; o pacote sai marcado como "alterado".'
}
$destino = Join-Path $raiz "publicacao\folego-$(Get-Date -Format yyyyMMdd-HHmmss)-$versao"
$env:EXPO_PUBLIC_API_URL = $null   # na web, a API fica no mesmo endereço do site

Push-Location (Join-Path $raiz 'app')
try {
  Invoke-Passo 'Tipos' { npm run typecheck }
  Invoke-Passo 'Testes do app' { npm test }
  Invoke-Passo 'Web' { npm run build:web }
} finally { Pop-Location }

Push-Location (Join-Path $raiz 'backend')
try {
  Invoke-Passo 'API' { dotnet publish src\Folego.Api -c Release -r win-x64 --self-contained true -o "$destino\api" }
  Invoke-Passo 'Ferramentas' { dotnet tool restore --tool-manifest dotnet-tools.json }
  Invoke-Passo 'Migrations' {
    dotnet ef migrations bundle --project src\Folego.Infra --startup-project src\Folego.Api `
      --configuration Release --self-contained -r win-x64 --force -o "$destino\migrar.exe"
  }
} finally { Pop-Location }

Remove-Item "$destino\api\appsettings.Development.json" -ErrorAction SilentlyContinue
Copy-Item (Join-Path $raiz 'app\dist') "$destino\api\wwwroot" -Recurse
Copy-Item (Join-Path $PSScriptRoot 'servidor') "$destino\servidor" -Recurse
Compress-Archive "$destino\*" "$destino.zip"
Write-Host "Pacote pronto: $destino.zip"
