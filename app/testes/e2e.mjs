// Ponta a ponta no Chrome, contra a API de verdade e o schema dbfolego_e2e (apagado a cada rodada).
// Antes: npm run build:web e dotnet build no backend. Uso: node testes/e2e.mjs [pasta das imagens]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const fotos = path.resolve(process.argv[2] ?? path.join(aqui, '..', '.expo', 'fotos'));
mkdirSync(fotos, { recursive: true });
const base = path.join(process.env.LOCALAPPDATA, 'Folego-dev');
const senhaBanco = /^APP=(.+)$/m.exec(readFileSync(path.join(base, 'senhas-dev.txt'), 'utf8'))[1].trim();
execFileSync(path.join(base, 'mariadb', 'bin', 'mariadb.exe'), ['-h127.0.0.1', '-P3307', '-ufolego', `-p${senhaBanco}`, '-e',
  'DROP DATABASE IF EXISTS dbfolego_e2e; CREATE DATABASE dbfolego_e2e CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;']);

const URL_APP = 'http://localhost:5096';
const projeto = path.join(aqui, '..', '..', 'backend', 'src', 'Folego.Api');
const correio = mkdtempSync(path.join(tmpdir(), 'folego-correio-'));
const servidor = spawn('dotnet', [path.join(projeto, 'bin', 'Debug', 'net10.0', 'Folego.Api.dll'), '--webroot', path.join(aqui, '..', 'dist')], {
  cwd: projeto,
  env: {
    ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', ASPNETCORE_URLS: URL_APP, Acesso__TentativasPorMinuto: '100', Acesso__RenovacoesPorMinuto: '1000', Cadastro__Codigo: 'convite-e2e', Email__De: 'folego@teste.local', Email__Pasta: correio,
    ConnectionStrings__Folego: `Server=127.0.0.1;Port=3307;Database=dbfolego_e2e;User ID=folego;Password=${senhaBanco}`,
  },
});
let log = '';
servidor.stdout.on('data', (d) => { log += d; });
servidor.stderr.on('data', (d) => { log += d; });

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const navegador = await chromium.launch({ channel: 'chrome' });
const errosPagina = [];
const problemas = [];

async function aparelho(opcoes) {
  const ctx = await navegador.newContext({ locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', ...opcoes });
  await ctx.clock.setFixedTime('2026-12-21T17:00:00Z');
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errosPagina.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET|Failed to load resource/.test(m.text())) errosPagina.push(m.text()); });
  return p;
}
async function foto(p, nome) {
  await p.waitForTimeout(350);
  await p.screenshot({ path: path.join(fotos, `${nome}.png`) });
  await p.evaluate(axe);
  const r = await p.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }));
  for (const v of r.violations) problemas.push(`${nome}: ${v.id} (${v.nodes.length}×) ${v.nodes[0].target} ${v.nodes[0].failureSummary?.split('\n')[1] ?? ''}`);
  // Alvos de toque menores que 44 px.
  const pequenos = await p.evaluate(() => [...document.querySelectorAll('[role=button],[role=link],[role=tab],[role=radio],[role=switch],[role=checkbox],input')]
    .filter((e) => e.checkVisibility()).map((e) => [e.getAttribute('aria-label') ?? e.textContent, e.getBoundingClientRect()])
    .filter(([, b]) => b.width > 0 && (b.height < 43.5 || b.width < 43.5)).map(([n, b]) => `${n} ${Math.round(b.width)}x${Math.round(b.height)}`));
  if (pequenos.length) problemas.push(`${nome}: alvo pequeno: ${pequenos.slice(0, 5).join(' | ')}`);
}
const botao = (p, name, exact = true) => p.getByRole('button', { name, exact }).last();
const opcao = (p, name) => p.getByRole('radio', { name, exact: true }).last();
const texto = (p, t) => p.getByText(t, { exact: false }).last();

async function lancar(p, { tipo, valor, descricao, dia, cliente, estimado, parcela, categoria }) {
  await p.goto(`${URL_APP}/novo`);
  if (tipo) await opcao(p, tipo).click();
  await p.getByRole('textbox', { name: 'Valor', exact: true }).fill(String(valor));
  await p.getByRole('textbox', { name: 'Descrição' }).fill(descricao);
  if (dia === 'amanha') await opcao(p, 'Amanhã').click();
  else if (dia) { await opcao(p, 'Outro dia').click(); await botao(p, dia).click(); }
  if (parcela) {
    await opcao(p, 'Parcelado').click();
    await p.getByRole('textbox', { name: 'Parcela atual' }).fill(String(parcela[0]));
    await p.getByRole('textbox', { name: 'Total de parcelas' }).fill(String(parcela[1]));
  }
  if (tipo === 'A receber') await p.getByRole('switch', { name: 'Já está confirmado' }).click();
  if (estimado) await p.getByRole('switch', { name: 'O valor é certo' }).click();
  if (cliente) await p.getByRole('textbox', { name: 'Novo cliente (opcional)' }).fill(cliente);
  if (categoria) await opcao(p, categoria).click();
  await botao(p, 'Salvar').click();
  await texto(p, `${descricao} lançado.`).waitFor();
}
const passo = async (nome, f) => { await f(); console.log('ok ', nome); };

try {
  for (let i = 0; ; i++) {
    if (await fetch(`${URL_APP}/api/saude`).then((r) => r.ok, () => false)) break;
    if (i > 60) throw new Error(`API não subiu:\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  const cel = await aparelho({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'light' });

  await passo('primeiro acesso e primeiros passos', async () => {
    await cel.goto(URL_APP);
    await cel.getByRole('textbox', { name: 'Seu nome' }).fill('Luiz Teste');
    await cel.getByRole('textbox', { name: 'E-mail' }).fill('luiz@teste.local');
    await cel.getByRole('textbox', { name: 'Código de convite' }).fill('convite-e2e');
    await cel.getByLabel('Senha').fill('curta');
    await botao(cel, 'Criar acesso').click();
    await texto(cel, 'pelo menos 10 caracteres').waitFor();
    await foto(cel, '01-entrar');
    await cel.getByLabel('Senha').fill('fôlego-teste-1');
    await botao(cel, 'Criar acesso').click();
    await cel.getByRole('textbox', { name: 'Qual conta você mais usa?' }).fill('Inter');
    await cel.getByRole('textbox', { name: 'Quanto tem nela agora?' }).fill('485000');
    await cel.getByRole('textbox', { name: 'Quanto você quer sempre ver sobrando?' }).fill('50000');
    await foto(cel, '02-primeiros-passos');
    await botao(cel, 'Começar').click();
    await texto(cel, 'Semana livre').waitFor();
    await texto(cel, 'R$ 4.350').waitFor();
  });

  await passo('exemplo da proposta: R$ 340 e R$ 48/dia', async () => {
    await cel.goto(`${URL_APP}/ajustes`);
    await cel.getByRole('textbox', { name: 'Guardar na reserva por mês' }).fill('30000');
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Ajustes salvos.').waitFor();
    await lancar(cel, { tipo: 'A receber', valor: 120000, descricao: 'Mensalidade Beta', dia: 'amanha', cliente: 'Cliente Beta' });
    await lancar(cel, { valor: 38000, descricao: 'Energia', dia: 'amanha', estimado: true, categoria: 'Moradia' });
    await lancar(cel, { valor: 264000, descricao: 'Fatura Inter', dia: 'Quarta, 23', categoria: 'Cartões' });
    await lancar(cel, { valor: 189000, descricao: 'Carro', dia: 'Sábado, 26', parcela: [19, 60], categoria: 'Transporte/Carro' });
    await lancar(cel, { tipo: 'A receber', valor: 900000, descricao: 'Contrato principal', dia: 'Segunda, 28', cliente: 'Cliente Principal' });
    await lancar(cel, { valor: 115000, descricao: 'Empréstimo', dia: 'Terça, 29', categoria: 'Empréstimos e financiamentos' });
    await cel.goto(URL_APP);
    await texto(cel, 'Você pode gastar até R$ 48/dia até domingo, 27. Na segunda alivia.').waitFor();
    assert.ok(await cel.getByText('R$ 340', { exact: true }).count() >= 2);
    await texto(cel, 'Carro 19/60').waitFor();
    await cel.getByRole('link', { name: /^Energia\s*Vence amanhã, estimado em R\$ 380,00/ }).waitFor();
    await foto(cel, '03-inicio');
    await texto(cel, 'Ver como calculamos').click();
    await texto(cel, 'a sobra seria R$ 8.190,00').waitFor();
    await foto(cel, '04-calculo');
  });

  await passo('pagar com um toque e desfazer', async () => {
    await cel.goto(URL_APP);
    await botao(cel, 'Marcar como paga: Energia').click();
    await texto(cel, 'Paga: Energia (Inter)').waitFor();
    await texto(cel, 'Em conta R$ 4.470,00').waitFor();
    // O disponível não muda: a conta já estava prevista.
    await texto(cel, 'até R$ 48/dia').waitFor();
    await botao(cel, 'Desfazer').click();
    await texto(cel, 'Em conta R$ 4.850,00').waitFor();
  });

  await passo('recebimento parcial fica em aberto', async () => {
    await cel.goto(`${URL_APP}/receber`);
    await cel.getByRole('link', { name: /Abrir Mensalidade Beta/ }).click();
    await botao(cel, 'Registrar recebimento').click();
    await cel.getByRole('textbox', { name: 'Quanto entrou' }).fill('70000');
    await texto(cel, 'Fica em aberto: R$ 500,00').waitFor();
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Faltou receber R$ 500,00').waitFor();
    await foto(cel, '05-parcial');
    await botao(cel, 'Desfazer R$ 700,00').click();
    await texto(cel, 'Desfeito.').waitFor();
  });

  await passo('lançar em 3 toques com sugestão', async () => {
    await cel.goto(URL_APP);
    await botao(cel, 'Adicionar lançamento').click();
    await cel.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Valor', null, { timeout: 2000 });
    await foto(cel, '06-lancar');
    await opcao(cel, 'Energia · R$ 380').click();
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Energia lançado.').waitFor();
    await cel.goto(`${URL_APP}/pagar`);
    await cel.getByRole('link', { name: /Abrir Energia/ }).first().click();
    await botao(cel, 'Excluir').click();
    await botao(cel, 'Excluir').click();
    await texto(cel, 'Energia excluído.').waitFor();
  });

  await passo('sem rede: lança, guarda e sobe depois; outro aparelho vê', async () => {
    await cel.goto(URL_APP);
    await texto(cel, 'até R$ 48/dia').waitFor();
    await cel.context().setOffline(true);
    await botao(cel, 'Adicionar lançamento').click();
    await cel.getByRole('textbox', { name: 'Valor', exact: true }).fill('9990');
    await cel.getByRole('textbox', { name: 'Descrição' }).fill('Internet');
    await botao(cel, 'Salvar').click();
    await texto(cel, '1 alteração guardada sobe quando a rede voltar').waitFor();
    await foto(cel, '07-sem-rede');
    await cel.context().setOffline(false);
    await cel.goto(URL_APP);
    await cel.getByRole('link', { name: /Abrir Internet/ }).waitFor();
    assert.equal(await cel.getByText('Sem conexão agora').count(), 0);
  });

  const web = await aparelho({ viewport: { width: 1360, height: 860 }, colorScheme: 'dark' });
  await passo('web larga: menu lateral, tabela e valor editado na linha', async () => {
    await web.goto(URL_APP);
    await web.getByRole('textbox', { name: 'E-mail' }).fill('luiz@teste.local');
    await web.getByLabel('Senha').fill('fôlego-teste-1');
    await botao(web, 'Entrar').click();
    await web.getByRole('link', { name: /Abrir Internet/ }).waitFor();
    await foto(web, '08-web-inicio');
    await web.getByRole('tab', { name: 'Pagar' }).click();
    await web.getByRole('table').waitFor();
    await botao(web, /Mudar valor de Energia/).click();
    await web.getByRole('textbox', { name: 'Novo valor de Energia' }).fill('41237');
    await web.keyboard.press('Enter');
    await botao(web, 'Mudar valor de Energia: R$ 412,37').waitFor();
    await foto(web, '09-web-pagar');
  });

  await passo('início novo: o que fazer hoje e projeção de 30, 60 e 90 dias', async () => {
    for (const [p, nome, largura] of [[cel, 'celular', 390], [web, 'web', 1360]]) {
      await p.goto(URL_APP);
      await p.setViewportSize({ width: largura, height: nome === 'web' ? 1300 : 2300 });
      await texto(p, 'R$ 99,90 para pagar').waitFor();
      await foto(p, `53-inicio-${nome}`);
      // O ponto mais baixo menos a reserva já separada e a margem é o disponível da tela: R$ 240.
      await texto(p, 'Ponto mais baixo').waitFor();
      await p.getByRole('img', { name: /Ponto mais baixo: R\$ 7\d\d,\d\d, Domingo, 27/ }).waitFor();
      await opcao(p, '90 dias').click();
      await texto(p, 'Daqui a 90 dias').waitFor();
      const grafico = p.getByRole('img', { name: /Saldo previsto por 90 dias/ });
      const caixa = await grafico.boundingBox();
      // Segundo dia (amanhã): entra Beta, sai Energia.
      await grafico.click({ position: { x: (caixa.width / 91) * 1.5, y: 60 } });
      await texto(p, 'entra R$ 1.200,00 · sai').waitFor();
      await foto(p, `54-projecao-${nome}`);
      await botao(p, 'Ver dia a dia em lista').click();
      await p.getByRole('list', { name: 'Projeção dia a dia' }).waitFor();
      await botao(p, 'Fechar lista').click();
    }
    await cel.setViewportSize({ width: 390, height: 844 });
    await web.setViewportSize({ width: 1360, height: 860 });
  });

  await passo('conferir saldo pergunta o que já aconteceu', async () => {
    await cel.goto(`${URL_APP}/conferir`);
    await cel.getByRole('textbox', { name: 'Quanto o banco mostra agora' }).fill('440000');
    await cel.getByRole('checkbox', { name: 'Energia' }).click();
    await texto(cel, 'Vou lançar R$ 37,63 como gastos do dia a dia.').waitFor();
    await foto(cel, '10-conferir');
    await botao(cel, 'Salvar').click();
    await cel.goto(URL_APP);
    await texto(cel, 'Em conta R$ 4.400,00').waitFor();
  });

  await passo('campo de valor: o primeiro dígito troca, os outros somam, apagar funciona', async () => {
    await cel.goto(`${URL_APP}/ajustes`);
    const campo = cel.getByRole('textbox', { name: 'Margem de segurança' });
    assert.equal(await campo.inputValue(), 'R$ 500,00');
    await campo.click();
    await cel.keyboard.type('12345', { delay: 30 });
    assert.equal(await campo.inputValue(), 'R$ 123,45');
    await cel.keyboard.press('Backspace');
    assert.equal(await campo.inputValue(), 'R$ 12,34');
    await cel.getByRole('textbox', { name: 'Guardar na reserva por mês' }).click();
    await campo.click();
    await cel.keyboard.press('Backspace');
    assert.equal(await campo.inputValue(), 'R$ 1,23');
  });

  await passo('mês apertado, sem culpa', async () => {
    await cel.goto(`${URL_APP}/ajustes`);
    await cel.getByRole('textbox', { name: 'Margem de segurança' }).fill('300000');
    await botao(cel, 'Salvar').click();
    await cel.goto(URL_APP);
    await texto(cel, 'Mês apertado à vista: faltam R$ 2.329 até domingo, 27').waitFor();
    await foto(cel, '11-apertado');
  });

  await passo('modo privacidade continua ligado ao reabrir', async () => {
    await botao(cel, 'Esconder valores').click();
    await cel.goto(URL_APP);
    await botao(cel, 'Mostrar valores').waitFor();
    await texto(cel, 'R$ ••••').waitFor();
    assert.doesNotMatch(await cel.locator('body').innerText(), /R\$ \d/);
    await foto(cel, '12-privado');
    await botao(cel, 'Mostrar valores').click();
  });

  await passo('demais telas abrem', async () => {
    for (const [rota, t] of [['reserva', 'Seu colchão começa aqui'], ['mais', 'Tudo salvo no servidor'], ['categorias', 'Essencial'], ['clientes', 'Cliente Beta'], ['contas', 'Inter'], ['senha', 'Senha atual'], ['pagar', 'Falta pagar']]) {
      await cel.goto(`${URL_APP}/${rota}`);
      await texto(cel, t).waitFor();
      await foto(cel, `20-${rota}`);
    }
    await cel.getByRole('link', { name: /Abrir Carro/ }).click();
    await texto(cel, 'Parcela 19 de 60').click();
    await texto(cel, 'Faltam 42 de 60 parcelas').waitFor();
    await foto(cel, '21-serie');
  });

  await passo('cartão: compra em 3x vira fatura, valor do banco mostra o não detalhado', async () => {
    await cel.goto(`${URL_APP}/cartoes`);
    await texto(cel, 'Nenhum cartão ainda').waitFor();
    await botao(cel, 'Cadastrar cartão').click();
    await cel.getByRole('textbox', { name: 'Nome do cartão' }).fill('Nubank');
    await cel.getByRole('textbox', { name: 'Dia do fechamento' }).fill('3');
    await cel.getByRole('textbox', { name: 'Dia do vencimento' }).fill('10');
    await texto(cel, 'fecha em 03/01').waitFor();
    await foto(cel, '30-cartao-novo');
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Nubank cadastrado.').waitFor();
    await botao(cel, 'Lançar compra neste cartão').click();
    await cel.getByRole('textbox', { name: 'Valor da compra', exact: true }).fill('30000');
    await cel.getByRole('textbox', { name: 'O que comprou?' }).fill('Geladeira');
    await opcao(cel, '3x').click();
    await texto(cel, '3 × R$ 100,00, a primeira na fatura de janeiro de 2027, que vence em 10/01.').waitFor();
    await foto(cel, '31-compra');
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Geladeira lançada no Nubank.').waitFor();
    await cel.goto(`${URL_APP}/cartoes`);
    // Hoje (21/12) a fatura aberta já é a de janeiro, que fecha em 03/01.
    await texto(cel, 'Fatura de janeiro de 2027 (aberta)').waitFor();
    await foto(cel, '32-cartoes');
    await cel.getByRole('link', { name: 'Abrir Nubank' }).click();
    await texto(cel, 'Geladeira 1/3').waitFor();
    await botao(cel, 'Próxima fatura').click();
    await texto(cel, 'Geladeira 2/3').waitFor();
    await botao(cel, 'Fatura anterior').click();
    await foto(cel, '33-fatura');
    await botao(cel, 'Pagar ou informar o valor do banco').click();
    await botao(cel, 'Informar o valor do app do banco').click();
    await cel.getByRole('textbox', { name: 'Valor da fatura no app do banco' }).fill('12345');
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Não detalhado: R$ 23,45').waitFor();
    await texto(cel, 'R$ 123,45').waitFor();
    await foto(cel, '34-fatura-informada');
  });

  await passo('comprovante: foto no início, compra no cartão, sem rede, ver depois e remover', async () => {
    // Um cupom inventado, maior que o limite, para conferir a redução.
    const papel = await (await navegador.newContext({ viewport: { width: 1600, height: 2600 } })).newPage();
    await papel.setContent('<body style="margin:0;background:#fff;font:64px monospace;padding:120px"><h1>PADARIA EXEMPLO</h1><p>Pão francês ........ 12,00<p>Café ............... 25,50<p>Bolo ............... 50,00<h2>TOTAL R$ 87,50</h2><p>CRÉDITO À VISTA');
    const cupom = { name: 'cupom.jpg', mimeType: 'image/jpeg', buffer: await papel.screenshot({ type: 'jpeg', quality: 95 }) };
    await papel.context().close();

    await cel.goto(URL_APP);
    await botao(cel, 'Usei o cartão: fotografar').waitFor();
    await foto(cel, '34b-inicio-cartao');
    await cel.context().setOffline(true);
    const [seletor] = await Promise.all([cel.waitForEvent('filechooser'), botao(cel, 'Usei o cartão: fotografar').click()]);
    await seletor.setFiles(cupom);
    await cel.getByRole('textbox', { name: 'Valor da compra', exact: true }).fill('8750');
    await cel.getByRole('textbox', { name: 'O que comprou?' }).fill('Padaria');
    await cel.getByRole('button', { name: 'Ampliar a foto do comprovante' }).waitFor();
    await foto(cel, '34c-comprovante');
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Padaria lançada no Nubank.').waitFor();
    await cel.waitForFunction(() => localStorage.getItem('folego.fotos'));
    await cel.context().setOffline(false);
    await cel.waitForFunction(() => !localStorage.getItem('folego.fotos') && !localStorage.getItem('folego.fila'));

    await cel.goto(`${URL_APP}/cartoes`);
    await cel.getByRole('link', { name: 'Abrir Nubank' }).click();
    await cel.getByRole('link', { name: 'Abrir compra Padaria' }).click();
    const [resposta] = await Promise.all([cel.waitForResponse(/api\/comprovantes\//), botao(cel, 'Ver a foto').click()]);
    const jpeg = Buffer.from((await resposta.json()).imagem, 'base64');
    assert.ok(jpeg.length < 600_000, `foto de ${jpeg.length} bytes`);
    await botao(cel, 'Ampliar a foto do comprovante').click();
    assert.deepEqual(await cel.evaluate(async (b) => { const i = new Image(); i.src = `data:image/jpeg;base64,${b}`; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, jpeg.toString('base64')), [1200, 1950]);
    await foto(cel, '34d-ver-comprovante');
    await botao(cel, 'Remover foto').click();
    await botao(cel, 'Adicionar foto do comprovante').waitFor();
    await botao(cel, 'Salvar').click();
    await texto(cel, 'Compra salva.').waitFor();
    // Sai da fatura para não mudar os números dos próximos passos.
    await cel.getByRole('link', { name: 'Abrir compra Padaria' }).click();
    await botao(cel, 'Adicionar foto do comprovante').waitFor();
    await botao(cel, 'Excluir compra').click();
    await botao(cel, 'Excluir').click();
    await texto(cel, 'Padaria excluída.').waitFor();
  });

  const planilha = path.join(aqui, 'planilhas', 'contas-excel.xlsx');
  async function escolherPlanilha() {
    await cel.goto(`${URL_APP}/importar`);
    const [seletor] = await Promise.all([cel.waitForEvent('filechooser'), botao(cel, 'Escolher planilha (.xlsx)').click()]);
    await seletor.setFiles(planilha);
    await texto(cel, 'Conferir antes de importar').waitFor();
  }

  await passo('importar a planilha do Excel: revisar, conferir cada mês, desfazer e refazer', async () => {
    await cel.goto(`${URL_APP}/importar`);
    await foto(cel, '35-importar');
    await escolherPlanilha();
    await texto(cel, 'linhas em 3 meses, agrupadas em 10 itens').waitFor();
    await texto(cel, 'A linha TOTAL da aba dá R$ 8.632,27, mas as contas somam R$ 9.866,83').waitFor();
    await texto(cel, '17/60 até 60/60 · dia 26').waitFor();
    await foto(cel, '36-revisar');
    await cel.getByRole('button', { name: /^Dentista,/ }).click();
    await cel.getByRole('radio', { name: 'Deixar de fora', exact: true }).click();
    await texto(cel, 'Deixados de fora (1)').waitFor();
    await botao(cel, 'Importar 9 itens').click();
    await texto(cel, 'Cada mês bate com a planilha.').waitFor();
    await texto(cel, 'R$ 350,00 você deixou de fora').waitFor();
    await texto(cel, 'Contas na planilha R$ 9.866,83 · no Fôlego R$ 9.516,83').waitFor();
    await foto(cel, '37-importado');
    await botao(cel, 'Desfazer esta importação').click();
    await botao(cel, 'Desfazer importação').click();
    await texto(cel, 'Importação desfeita.').waitFor();
    // Desfeita, a mesma planilha entra de novo sem aviso de repetida e sem colidir com o que saiu.
    await escolherPlanilha();
    assert.equal(await cel.getByText('já foi importada', { exact: false }).count(), 0);
    await botao(cel, 'Importar 10 itens').click();
    await texto(cel, 'Cada mês bate com a planilha.').waitFor();
    await escolherPlanilha();
    await texto(cel, 'Esta planilha já foi importada').waitFor();
    await cel.goto(`${URL_APP}/cartoes`);
    await texto(cel, 'Cartão Nubank').waitFor();
  });

  await passo('dívidas: plano avalanche × bola de neve bate com o cálculo independente', async () => {
    await cel.goto(`${URL_APP}/dividas`);
    await texto(cel, 'Nenhuma dívida no plano').waitFor();
    await cel.getByRole('link', { name: /^Colocar Carro no plano: 41 parcelas/ }).last().waitFor();
    await foto(cel, '40-dividas');
    const nova = async (nome, saldo, juros, parcela, tipo) => {
      await cel.goto(`${URL_APP}/divida/novo`);
      await cel.getByRole('textbox', { name: 'Nome' }).fill(nome);
      if (tipo) await opcao(cel, tipo).click();
      await cel.getByRole('textbox', { name: 'Quanto falta' }).fill(saldo);
      await cel.getByRole('textbox', { name: 'Juros ao mês (%)' }).fill(juros);
      await cel.getByRole('textbox', { name: 'Parcela mínima por mês' }).fill(parcela);
      await botao(cel, 'Colocar no plano').click();
      await texto(cel, `${nome} no plano.`).waitFor();
    };
    await nova('Cartão Loja', '900000', '6,5', '45000', 'Cartão (rotativo ou parcelado)');
    // Sozinha, a parcela de R$ 450 não cobre os R$ 585 de juros.
    await texto(cel, 'os juros consomem o pagamento').waitFor();
    await foto(cel, '41-divida');
    await nova('Loja', '80000', '1,5', '10000');
    await cel.goto(`${URL_APP}/plano`);
    await texto(cel, 'não fecha').waitFor();
    await cel.getByRole('textbox', { name: 'Extra por mês, além das parcelas' }).fill('20000');
    await botao(cel, 'Guardar este extra no plano').click();
    await texto(cel, 'Extra guardado.').waitFor();
    // Valores de contratos/quitacao.py para as mesmas dívidas, a partir de dezembro de 2026.
    await texto(cel, 'Juros até lá: R$ 11.711,56').waitFor();
    await texto(cel, 'A avalanche paga R$ 570,24 a menos de juros; a bola de neve quita a primeira dívida 6 meses antes.').waitFor();
    await foto(cel, '42-plano');
    await opcao(cel, 'Bola de neve').click();
    await texto(cel, 'Juros até lá: R$ 12.281,80').waitFor();
    await cel.goto(URL_APP);
    await texto(cel, 'fim em jun/29').waitFor();
  });

  await passo('reserva: meta pelos essenciais, simulador e comemoração do marco', async () => {
    await cel.goto(`${URL_APP}/reserva`);
    await texto(cel, 'Seu colchão começa aqui').waitFor();
    await texto(cel, 'Seus gastos essenciais').waitFor();
    await botao(cel, 'Criar conta de reserva').click();
    await botao(cel, 'Salvar').click();
    await cel.goto(`${URL_APP}/reserva`);
    await texto(cel, 'Simulador').waitFor();
    await cel.getByRole('textbox', { name: 'Quanto mover' }).fill('3000000');
    await botao(cel, 'Guardar').click();
    await texto(cel, 'de fôlego!').waitFor();
    await foto(cel, '43-reserva');
    await botao(cel, 'Obrigado!').click();
    await cel.getByText('de fôlego!', { exact: false }).waitFor({ state: 'detached' });
    await cel.goto(URL_APP);
    await cel.getByRole('link', { name: /^Reserva/ }).last().scrollIntoViewIfNeeded();
    await foto(cel, '44-inicio-resumo');
    await cel.setViewportSize({ width: 390, height: 2600 });
    await cel.getByRole('img', { name: /Ponto mais baixo: − R\$/ }).waitFor();
    await foto(cel, '55-projecao-faltando');
    await cel.setViewportSize({ width: 390, height: 844 });
  });

  await passo('sair encerra a sessão', async () => {
    await cel.goto(`${URL_APP}/mais`);
    await botao(cel, /Sair da conta/).click();
    await botao(cel, 'Entrar').waitFor();
    await cel.goto(URL_APP);
    await botao(cel, 'Entrar').waitFor();
  });

  await passo('convite: outra pessoa cria o acesso e não vê nada da primeira', async () => {
    const outra = await aparelho({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'light' });
    await outra.goto(URL_APP);
    await botao(outra, 'Tenho um convite').click();
    await foto(outra, '50-convite');
    await outra.getByRole('textbox', { name: 'Seu nome' }).fill('Ana Teste');
    await outra.getByRole('textbox', { name: 'E-mail' }).fill('ana@teste.local');
    await outra.getByLabel('Senha').fill('fôlego-teste-2');
    await outra.getByRole('textbox', { name: 'Código de convite' }).fill('errado');
    await botao(outra, 'Criar acesso').click();
    await texto(outra, 'Confira o código de convite').waitFor();
    await outra.getByRole('textbox', { name: 'Código de convite' }).fill('convite-e2e');
    await botao(outra, 'Criar acesso').click();
    await outra.getByRole('textbox', { name: 'Qual conta você mais usa?' }).waitFor();
    // Abrindo de novo, a web baixa tudo o que existe para esta pessoa: só o que nasce com o cadastro.
    const descida = outra.waitForResponse((r) => r.url().includes('/api/sync?desde=0'));
    await outra.goto(`${URL_APP}/dividas`);
    assert.deepEqual(Object.keys((await (await descida).json()).tabelas).sort(), ['categorias', 'configuracoes']);
    await texto(outra, 'Cadastre empréstimos').waitFor();
  });

  await passo('esqueci a senha: o código chega por e-mail e cria uma nova', async () => {
    const p = await aparelho({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'light' });
    await p.goto(URL_APP);
    await botao(p, 'Esqueci minha senha').click();
    await foto(p, '51-esqueci');
    await p.getByRole('textbox', { name: 'E-mail' }).fill('ana@teste.local');
    await botao(p, 'Enviar código').click();
    await p.getByRole('textbox', { name: 'Código do e-mail' }).waitFor();
    await foto(p, '52-senha-nova');
    let codigo;
    for (let i = 0; !codigo && i < 40; i++) {
      const [arquivo] = readdirSync(correio);
      const corpo = arquivo && readFileSync(path.join(correio, arquivo), 'utf8').split(/\r?\n\r?\n/).slice(1).join('');
      codigo = corpo && /\b\d{8}\b/.exec(Buffer.from(corpo, 'base64').toString('utf8'))?.[0];
      if (!codigo) await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(codigo, 'o e-mail não saiu');
    await p.getByRole('textbox', { name: 'Código do e-mail' }).fill(codigo);
    await p.getByLabel('Senha nova').fill('fôlego-teste-3');
    await botao(p, 'Salvar e entrar').click();
    await p.getByRole('textbox', { name: 'Qual conta você mais usa?' }).waitFor();
  });

  await passo('arquivos comprimidos e guardados; página sempre conferida', async () => {
    const pagina = await fetch(URL_APP);
    assert.match(pagina.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(pagina.headers.get('cache-control'), 'no-cache');
    const js = await fetch(new URL(/src="([^"]+\.js)"/.exec(await pagina.text())[1], URL_APP), { headers: { 'Accept-Encoding': 'br' } });
    assert.equal(js.headers.get('content-encoding'), 'br');
    assert.match(js.headers.get('cache-control'), /immutable/);
  });

  console.log(`\nErros no navegador: ${errosPagina.length}`);
  [...new Set(errosPagina)].slice(0, 10).forEach((e) => console.log('  -', e.slice(0, 300)));
  console.log(`Acessibilidade: ${problemas.length} problema(s)`);
  problemas.forEach((x) => console.log('  -', x.slice(0, 300)));
  if (errosPagina.length || problemas.length) process.exitCode = 1;
} catch (e) {
  process.exitCode = 1;
  console.error(e.message.slice(0, 1500));
  for (const c of navegador.contexts()) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: path.join(fotos, `falha-${navegador.contexts().indexOf(c)}-${i}.png`) }).catch(() => {});
  console.error([...new Set(errosPagina)].slice(0, 5).join('\n').slice(0, 1500));
} finally {
  await navegador.close();
  servidor.kill();
  rmSync(correio, { recursive: true, force: true });
}
