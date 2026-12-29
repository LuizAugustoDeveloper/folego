# Fôlego: proposta (21/12/2026)

## 1. Arquitetura

```
Folego/
  app/        Expo + expo-router + react-native-web + TypeScript (web, Android, iOS)
  backend/    .NET 10: Folego.Dominio, Folego.Infra, Folego.Api, testes
  contratos/  casos de teste do cálculo em JSON, lidos pelo C# e pelo TypeScript
  docs/
```

- **API**: ASP.NET Core em .NET 10 (LTS), EF Core 9 + Pomelo 9 (última versão estável do Pomelo;
  não há versão 10), MySQL/MariaDB. Dapper só se alguma consulta de histórico precisar.
- **Celular**: SQLite local. Toda tela lê do SQLite; toda gravação entra numa fila de envio e sobe
  quando houver rede.
- **Web**: online, direto na API. As telas são as mesmas; muda só a camada de dados.
- **Motor de cálculo** (disponível, projeção): existe em TypeScript, para funcionar offline, e em C#,
  para os avisos por push. Os dois rodam os mesmos casos de `contratos/`, para não divergirem.
- **Sincronização**: ids UUID v7 criados no aparelho; reenvio não duplica (`sync_mutacoes`);
  exclusão lógica; em conflito vale a última gravação por registro. Pagamentos são linhas próprias,
  então dois aparelhos não sobrescrevem o pagamento um do outro.
- **Segurança**: HTTPS, senha com hash Argon2id, token de acesso de 15 min e de renovação de 30 dias com
  rotação, guardado no Keychain/Keystore. A biometria destrava o app local. Cadastro fechado (só você).
- **Backup**: dump diário criptografado, 30 dias de retenção, com teste de restauração.
- **Valores**: `DECIMAL(14,2)` no banco e centavos inteiros no app; nunca ponto flutuante.

## 2. Modelo de dados

Toda tabela sincronizada tem também: `id` CHAR(36), `usuario_id`, `criado_em`, `atualizado_em`,
`excluido_em`, `seq_sync`.

```
usuarios 1─1 configuracoes
usuarios 1─N sessoes, dispositivos

contas ───────1─N movimentos N─0..1 lancamentos
series ───────1─N lancamentos
categorias ───1─N lancamentos, series, compras_cartao, movimentos
fontes ───────1─N lancamentos, series        (cliente que paga você)
cartoes ──────1─N faturas 1─1 lancamentos    (a fatura É uma conta a pagar)
cartoes ──────1─N compras_cartao 1─N compra_parcelas N─1 faturas
dividas ──0..1─1 series, contas              (parcela mensal / cheque especial)
importacoes ──1─N importacao_linhas 0..1─ lancamentos
```

### Núcleo (Fase 1)

| Tabela | Campos principais |
|---|---|
| `usuarios` | email (único), senha_hash, nome |
| `sessoes` | refresh_hash, dispositivo_id, expira_em, revogada_em |
| `dispositivos` | plataforma, push_token, ultimo_acesso |
| `configuracoes` | margem_seguranca, incluir_previstas, aporte_mensal, aporte_dia, reserva_meses (6), estrategia_divida, extra_divida, horario_avisos, tema |
| `contas` | nome, tipo (CORRENTE/CARTEIRA/RESERVA), saldo_inicial, saldo_inicial_em, limite_cheque_especial |
| `categorias` | nome, icone, cor, essencial, ordem, arquivada |
| `fontes` | nome, principal, observacao |
| `series` | natureza (PAGAR/RECEBER), tipo (RECORRENTE/PARCELADA), descricao, categoria_id, fonte_id, valor, valor_estimado (s/n), dia_vencimento, primeira_data, parcela_inicial, total_parcelas, encerrada_em |
| `lancamentos` | natureza, descricao, valor_previsto, vencimento, competencia, confirmado, serie_id, parcela_numero, categoria_id, fonte_id, fatura_id, cancelado_em |
| `movimentos` | conta_id, lancamento_id (opcional), tipo (PAGAMENTO/RECEBIMENTO/GASTO/AJUSTE/TRANSFERENCIA), valor com sinal, data, categoria_id, transferencia_id |
| `sync_mutacoes` | id da mutação, aplicada_em |

### Cartões e importação (Fase 2)

| Tabela | Campos principais |
|---|---|
| `cartoes` | nome, bandeira, cor, dia_fechamento, dia_vencimento, limite, conta_id |
| `faturas` | cartao_id, competencia, fecha_em, vence_em, valor_informado, fechada |
| `compras_cartao` | cartao_id, descricao, data, valor_total, parcelas, categoria_id |
| `compra_parcelas` | compra_id, fatura_id, numero, valor |
| `importacoes` | arquivo_nome, arquivo_hash, status |
| `importacao_linhas` | aba, linha, descricao, valor, dia, pago, parcela_n, parcela_m, categoria_sugerida, decisao, lancamento_id |
| `regras_categoria` | palavra_chave, categoria_id, prioridade |

### Dívidas, reserva e avisos (Fases 3 e 4)

| Tabela | Campos principais |
|---|---|
| `dividas` | nome, tipo, saldo_devedor, saldo_em, juros_mes, parcela_minima, serie_id, conta_id, quitada_em |
| `divida_saldos` | divida_id, data, saldo |
| `reserva_marcos` | meses, atingido_em |
| `avisos_enviados` | tipo, referencia, data (não repete aviso) |

### Decisões do modelo

1. **Pagar e receber na mesma tabela** (`lancamentos.natureza`): a projeção vira uma consulta só.
2. **Saldo é sempre soma de movimentos.** Pagar cria um movimento; desfazer o exclui.
3. **Status é calculado, não gravado.** Atrasado, parcial e pago saem de vencimento, valor e
   movimentos. "Faltou receber R$ X" é valor_previsto menos o que entrou.
4. **"19/60" é número, não texto.** A série importada pode começar na parcela 19.
5. **Recorrentes são geradas 13 meses à frente**; ao editar, "só esta" ou "esta e as próximas". Dia 31
   em mês curto cai no último dia.
6. **Compra no cartão não mexe no caixa; só a fatura.** Se o valor informado for maior que as compras
   detalhadas, a diferença aparece como "não detalhado".
7. **A reserva é uma conta** do tipo RESERVA, fora do disponível. Aporte é transferência.
8. **Cheque especial**: o limite nunca conta como dinheiro disponível, e a dívida ligada à conta segue
   o saldo negativo, para não contar duas vezes.

## 3. Regra do "Disponível para gastar"

Para cada dia D, de hoje até a data X:

```
sobra(D) = saldo em conta + recebimentos confirmados até D − contas a pagar até D
           − aporte da reserva ainda não feito − margem de segurança

disponível(X) = a MENOR sobra entre hoje e X
por dia       = disponível ÷ dias até o fim do trecho mais apertado
```

**Diferença em relação ao pedido**: a fórmula original olha só a data X. No exemplo da tela abaixo ela
diria R$ 8.190 até 31/12, mas R$ 9.000 disso só entram no dia 28. Quem gastasse antes ficaria
negativo no dia 26. Pela menor sobra, o número é R$ 340. Quando o ponto mais baixo é o fim do
mês, as duas dão o mesmo resultado.

- Conta vencida e não paga conta como saída de hoje. Recebimento atrasado sai do cálculo até ganhar
  nova data.
- Semáforo: verde = disponível positivo e nenhum dia abaixo da margem nos 15 dias após X; amarelo =
  positivo, mas com menos de R$ 100/dia (configurável) ou aperto logo depois de X; vermelho = zero ou negativo.
- Disponível negativo aparece como R$ 0, com a frase do que dá para adiar.

## 4. Tela inicial (celular)

Segunda, 21/12. Saldo R$ 4.850, aporte R$ 300, margem R$ 500.

```
┌──────────────────────────────────────┐
│ Boa tarde, Luiz              (olho)  │
│                                      │
│       Disponível para gastar         │
│                                      │
│              R$ 340                  │
│          ● Vá com calma              │
│                                      │
│  Você pode gastar até R$ 48/dia até  │
│  domingo, 27. Na segunda alivia.     │
│                                      │
│   Hoje       Semana      Até dia 31  │
│   R$ 48      R$ 340      R$ 340      │
│                                      │
│  Em conta R$ 4.850 · Conferir saldo  │
│  Ver como calculamos              >  │
├──────────────────────────────────────┤
│ Próximos 7 dias                      │
│                                      │
│ Amanhã, 22                           │
│   ↓ Cliente Beta         + R$ 1.200  │
│   ↑ Energia (estimado)   −   R$ 380  │
│ Quarta, 23                           │
│   ↑ Fatura Inter         − R$ 2.640  │
│ Sábado, 26        dia mais apertado  │
│   ↑ Carro 19/60          − R$ 1.890  │
│                                      │
│   deslize para marcar como pago   →  │
├──────────────────────────────────────┤
│ Reserva   ▓▓░░░░░░░░  0,8 de 6 meses │
│ Dívidas   R$ 38.400 · fim em mar/29  │
│                                ( + ) │
├──────────────────────────────────────┤
│ Início   Pagar  Receber Reserva Mais │
└──────────────────────────────────────┘
```

Conferência: 4.850 − 300 − 500 = 4.050; dia 22: 4.870; dia 23: 2.230; dia 26: **340**;
dia 28 (+9.000 do cliente principal): 9.340; dia 29 (−1.150 empréstimo): 8.190.
R$ 340 ÷ 7 dias (21 a 27) = R$ 48. Reserva e dívidas são valores ilustrativos (entram na Fase 3).

**Web**: menu lateral; à esquerda o número e a frase, à direita a linha do tempo; abaixo, a tabela
do mês com edição na linha.

**Botão "+"**: (1) toca em "+", já com teclado numérico; (2) digita o valor e escolhe a descrição sugerida,
que traz categoria e tipo; (3) salva. Padrão: conta a pagar, hoje.

## 5. Mapa de telas

```
Entrar → Primeiros passos (saldo, margem, importar planilha)
Início   → Como calculamos · Conferir saldo · Projeção 60 dias (F4)
Pagar    → mês / vencidas · Detalhe · Série (parcelas) · Editar
Receber  → por data / por cliente · Detalhe · Recebimento parcial · Cliente
Reserva  → progresso e marcos · Simulador · Aporte (F3)
Mais     → Cartões > Fatura > Compra (F2) · Dívidas > Plano de quitação (F3)
           Mês e histórico (F4) · Importar planilha (F2)
           Contas · Categorias · Avisos · Segurança · Aparência
"+"      → A pagar · A receber · Gasto de hoje · Compra no cartão (F2)
```

## 6. Fases

| Fase | Entra | Pronto quando |
|---|---|---|
| **1** | login, contas, categorias, pagar e receber (avulsa, recorrente, parcelada, parcial), tela inicial, offline e sincronização, modo privacidade, claro/escuro | lanço sem rede no celular, aparece na web; o disponível bate com os casos de teste |
| **2** | cartões, compras, faturas, importação com revisão | sua planilha real importada e cada mês conferido com o total da aba |
| **3** | reserva, simulador, dívidas, avalanche × bola de neve | juros e data de quitação conferidos contra cálculo independente |
| **4** | projeção de 60 dias, push, gráficos, biometria, acessibilidade, backup em produção | aviso chega no aparelho; contraste AA e fonte ampliada verificados |

## 7. Decisões pendentes

1. Regra da menor sobra (seção 3) no lugar da fórmula original. *Recomendado: sim.*
2. Gastos do dia a dia (mercado, combustível), que não estavam no pedido. *Recomendado: registrar é opcional; "Conferir saldo"
   recebe o saldo real do banco e lança a diferença como ajuste.*
3. Banco. Não há servidor MySQL nesta máquina. *Recomendado: MariaDB local para desenvolver e, em produção, schema e usuário
   próprios, separados dos bancos de outros sistemas.*

## 8. Como a Fase 2 ficou (22/12/2026)

Mudanças em relação ao modelo da seção 2, todas para ter menos coisa gravada e menos conflito entre aparelhos:

1. **Sem tabela `faturas`**: a fatura é um `lancamento` com `cartao_id`, id calculado a partir do cartão e do mês.
   O valor informado fica em `valor_previsto` (0 = usar a soma das compras); "fechada" é calculada pela data.
2. **Sem `compra_parcelas`**: a compra guarda total, parcelas, parcela inicial e o mês da primeira fatura; as parcelas
   são calculadas (centavos que sobram vão para a primeira). Mudar o fechamento do cartão não move compras antigas.
3. **Sem `importacao_linhas` e `regras_categoria`**: a revisão acontece na tela, antes de gravar; a categoria sugerida
   vem primeiro do que você já usou para a mesma descrição e depois de palavras-chave. Cada registro importado aponta
   para a `importacao`, e "Desfazer" tira tudo de uma vez.
4. **Conferência exata**: cada mês compara a soma das linhas da aba com o que entrou no Fôlego, mais o que você deixou
   de fora e o que virou "a receber". A linha TOTAL da aba só gera aviso, porque o `SUM` do Excel ignora valor
   digitado como texto.


## 9. Como a Fase 3 ficou (22/12/2026)

1. **Sem `divida_saldos`**: a dívida guarda o último saldo informado e a data dele (`saldo_devedor`, `saldo_em`). O histórico
   para gráficos fica para a Fase 4, se fizer falta. Cheque especial não tem saldo digitado: segue o saldo negativo da conta.
2. **Sem `reserva_marcos`**: `configuracoes.reserva_marco` guarda o maior marco já comemorado (1, 3, 6 meses ou a meta),
   para a comemoração aparecer uma vez só, em qualquer aparelho.
3. **Juros em centésimos de ponto percentual** (`juros_mes` inteiro: 2,99% = 299), para não haver arredondamento de ponto flutuante.
4. **Plano de quitação**: começa no mês que vem (o saldo informado já desconta o pagamento deste mês). Mês a mês: juros sobre o
   saldo, parcela mínima de todas, o resto do orçamento (mínimas + extra) para a dívida da vez; a parcela de quem acaba continua
   no orçamento. Se num mês o saldo total não cai, a simulação para e a dívida aparece como "não acaba com este orçamento".
   Conferido contra `contratos/quitacao.py`, escrito à parte com frações exatas (`contratos/quitacao.json`), e contra a fórmula
   da tabela Price para uma dívida só.
5. **O extra das dívidas é plano, não reserva de caixa**: não sai do disponível (as parcelas mínimas já estão nas contas a pagar).
   Quando adiantar, a pessoa atualiza o saldo da dívida.
6. **Gasto essencial** = contas a pagar e gastos do dia a dia das categorias marcadas como essenciais, média dos 3 últimos meses
   fechados que têm algum; sem histórico, o previsto para este mês e os 2 seguintes. Meta padrão: 6 meses.
