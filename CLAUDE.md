# Fôlego: guia para o Claude

Finanças pessoais, com vários usuários por convite; cada um só vê os próprios dados. Tudo em pt-BR: código, textos e commits. Proposta e fases em `docs/00-proposta.md`;
comandos em `README.md`.

## Regras que não mudam
- **Disponível = menor sobra** entre hoje e o fim do mês, nunca a sobra do último dia. Casos em `contratos/disponivel.json`;
  a versão em C# (Fase 4, para os avisos por push) precisa passar pelos mesmos casos.
- Dinheiro é centavo inteiro no app e na API; DECIMAL(14,2) só no banco (`[Centavos]`).
- Saldo é soma de `movimentos`. Situação (atrasado, parcial, pago) é calculada, nunca gravada.
- Limite do cheque especial nunca conta como dinheiro. Conta do tipo reserva fica fora do disponível.
- **Fatura é um lançamento a pagar** com `cartaoId` e id derivado de (cartão, mês). `valorPrevisto` dela é o valor
  *informado* (pode ser 0); o valor que vale é calculado em `montarVisao`: informado, ou a soma das parcelas.
  Compra no cartão nunca mexe no saldo; parcelas são calculadas (`parcelasDe`), não gravadas.
- `NOMES_TABELAS` está em ordem de dependência e toda lista de alterações precisa respeitá-la: o servidor confere as
  referências na ordem do lote.
- Importação: a planilha é lida no aparelho (`dominio/xlsx.ts`, sobre `fflate`) e nunca enviada. Tudo o que ela cria
  leva `importacaoId`, para poder desfazer. "Pago" em branco: mês passado = feito; mês atual ou adiante = em aberto.
  Texto na coluna D que não é SIM/NÃO ("TOTAL MÊS", "SALDO") também é "em branco".
  Planilha real (feita à mão) erra o número da parcela: parcelado agrupa por descrição + total, mês a mês, e a numeração
  vale a da aba mais recente; "CARRO" sem número colado num "CARRO 9/60" de valor parecido entra no mesmo. Mês coberto
  pela planilha sem a conta vira lançamento excluído, nunca atraso. O que some antes da última aba para ali
  (`continua` = false), salvo se o usuário marcar na revisão. Bloco "CARTÃO X | VALOR" ao lado vira compras, só em
  cartão criado pela própria importação (compra não tem `importacaoId`; o desfazer leva pelas compras do cartão).
- Plano de quitação (`dominio/dividas.ts`) e `contratos/quitacao.py` são duas implementações independentes das mesmas
  regras; mudou uma regra, mude as duas e gere de novo `contratos/quitacao.json` (`python -I contratos/quitacao.py`).
  O saldo total pode subir e depois cair (quitou a cara, os juros caem): nunca parar a simulação só porque ele não caiu.
  O que não acaba fica com juros e pago `null`.
  Juros são inteiros em centésimos de ponto percentual (299 = 2,99% a.m.).
- Configuração gravada antes de um campo existir chega sem ele: `montarVisao` completa com `CONFIG_PADRAO`. Campo novo em
  `configuracoes` precisa de valor padrão na migration (senão as linhas antigas ficam com "" ou 0).
- Gasto essencial soma também as parcelas do cartão em categoria essencial, no mês da fatura, sem contar a fatura duas vezes.
  Categoria arquivada continua essencial no que já passou (`visao.essenciais`).
- Projeção (`dominio/projecao.ts`) usa as mesmas regras do disponível: até o fim do mês, o ponto mais baixo menos a margem é a
  `sobraMinima`, e há teste disso com meses sorteados. Mudou uma regra em `calculo.ts`, mude nela também. "O que preciso fazer hoje?" sai de `dominio/hoje.ts`.
- Textos acolhedores, sem culpa. Nada de "saldo negativo!".

## Arquitetura
- `app/src/dominio`: regras puras, sem React. `app/src/dados`: API, SQLite (celular), fila (web) e `loja.ts`, por onde passa
  toda gravação. `app/src/ui`: kit visual.
- Sincronização: op `gravar` substitui a linha; `criar` só insere (recorrências geradas em dois aparelhos têm o mesmo id,
  via `idDerivado`). Excluídos continuam na memória para não serem gerados de novo.
- Transferência são dois movimentos com o mesmo `transferenciaId`: o servidor aceita os dois ou nenhum, e `proximoLote` nunca os separa.
- Campo ausente em `gravar` mantém o valor do banco (aparelho com versão antiga); `null` explícito apaga.
- Foto do comprovante (`comprovantes`, fora da sincronização): sobe depois dos lançamentos e só desce quando alguém abre. A compra guarda `comprovanteId`
  sem chave estrangeira, porque a foto pode chegar depois; o servidor apaga as que nenhuma compra usa há mais de um dia.
  A foto é reduzida e regravada em JPEG no aparelho (`dados/foto.ts`), o que tira o local em que foi feita.
- `Protecao.cs`: política de conteúdo (nada de script ou serviço de fora sem liberar ali), limites e compressão. JSON da API não é comprimido, de propósito.
- Cadastro exige `Cadastro:Codigo` (convite). Sem ele, só o primeiro, e só em desenvolvimento.
- Recuperação de senha: código por e-mail (`Recuperacao.cs`), em memória. A resposta nunca revela se o e-mail tem acesso. Só aparece com `Email:De` configurado.
- Tela nova fora de `(abas)` precisa entrar em `INTERNAS`, no `_layout.tsx` raiz; senão abre sem sessão.
- Nenhuma tela monta antes da primeira carga (`carregado`): formulário com dados vazios gravaria por cima dos reais.

## Armadilhas
- `npx expo export` não regenera os tipos das rotas (`.expo/types/router.d.ts`); rota nova pede `expo start` uma vez.
- Planilhas de teste em `app/testes/planilhas` são fictícias (`montar.py` + `regravar-excel.ps1`, que abre um Excel
  separado e invisível). O `.gitignore` bloqueia qualquer outro `.xlsx`: a planilha real nunca entra no repositório.
- Expo 58: ler `app/AGENTS.md` e a documentação da versão antes de usar uma API.
- `asyncRoutes: false` é proposital: com telas sob demanda, a web quebra sem rede.
- Ícones só por `ui/icones.ts`; importar de `lucide-react-native` põe todos no pacote.
- Pomelo 9 com EF Core 9 sobre .NET 10: não subir o EF para 10 enquanto o Pomelo não tiver versão 10.
- Em produção, o Fôlego usa banco, site e pool só dele: nunca usar nem alterar os de outros sistemas. Dados do servidor ficam em
  `privado/` e `CLAUDE.local.md`, fora do Git: **este repositório é público**; domínio, IP, contas e caminhos do servidor nunca entram nele.
