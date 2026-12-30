# Fôlego (nome provisório)

App de finanças pessoais para web, Android e iOS. Responde quanto dá para gastar sem se apertar.
A proposta aprovada está em [docs/00-proposta.md](docs/00-proposta.md). **Fases 1 a 3 implementadas.**

## Rodar

```powershell
.\scripts\banco-dev.ps1                                        # MariaDB local, 127.0.0.1:3307
cd backend; dotnet run --project src\Folego.Api                # API em http://localhost:5095
cd app; npm run web                                            # web em http://localhost:8084
```

Na primeira vez a tela pede para criar o acesso. Para outras pessoas, defina `Cadastro:Codigo`: a entrada mostra "Tenho um convite".

**Celular Android por USB**: instale `app\android\app\build\outputs\apk\debug\app-debug.apk`, rode
`npm start` em `app` e ligue as portas com `adb reverse tcp:8084 tcp:8084` e `adb reverse tcp:5095 tcp:5095`.
Para recompilar: `npx expo prebuild --platform android` e, em `app\android`,
`.\gradlew.bat :app:assembleDebug "-PreactNativeArchitectures=arm64-v8a"`, com `JAVA_HOME` apontando para
`C:\Program Files\Android\Android Studio\jbr`.

## Testar

```powershell
cd backend; dotnet test                      # API contra o schema dbfolego_testes
cd app; npm test; npm run typecheck          # cálculo, séries, sincronização
python -I contratos/quitacao.py              # gera de novo os casos do plano de quitação (cálculo independente)
cd app; npm run build:web; node testes/e2e.mjs   # navegador de ponta a ponta, schema dbfolego_e2e
```

## Banco e segredos

- MariaDB 10.11 portátil em `%LOCALAPPDATA%\Folego-dev` (não é serviço do Windows). Senhas geradas em `senhas-dev.txt`, nessa pasta.
- Conexão e chave do JWT ficam no user-secrets de `Folego.Api`; nunca no `appsettings.json`.
- Pacote de produção: `scripts/publicar.ps1`. Backup criptografado: `scripts/servidor/backup.ps1`; restauração: `scripts/restaurar.ps1`.
- O passo a passo com os dados do servidor fica em `privado/`, fora do Git.
- Em produção: definir `ConnectionStrings__Folego`, `Jwt__Chave` e `Cadastro__Codigo` (convite, exigido em todo
  cadastro; trocar o código invalida os convites antigos), usar HTTPS e publicar `app/dist` em `wwwroot`. `Banco:AplicarMigrations` fica desligado.
- Recuperação de senha (opcional): `Email__De`, `Email__Servidor`, `Email__Porta` (587, com TLS), `Email__Usuario` e `Email__Senha`.
