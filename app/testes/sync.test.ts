import { DatabaseSync } from 'node:sqlite';
import { describe, expect, test } from 'vitest';
import { Api, Recusado, SemConexao, type Cofre } from '../src/dados/api';
import { BancoSqlite, type Sqlite } from '../src/dados/bancoSqlite';
import { BancoWeb } from '../src/dados/bancoWeb';
import { Loja, proximoLote } from '../src/dados/loja';
import { lancar, transferir, type NovoLancamento } from '../src/dominio/acoes';
import { comprar, idFatura, novoCartao } from '../src/dominio/cartoes';
import { montarVisao } from '../src/dominio/consultas';
import { gravar, type Conta, type Lancamento, type Registro } from '../src/dominio/tipos';

const HOJE = '2026-12-21';

/** Servidor em memória com as mesmas regras do Sincronizador.cs. */
class Servidor {
  ligado = true;
  sessaoValida = true;
  seq = 0;
  linhas = new Map<string, { tabela: string; dados: Registro; seq: number }>();
  aplicadas = new Set<string>();
  recusar = (_: Registro): string | null => null;
  /** Aplica o lote, mas a resposta se perde no caminho. */
  perderResposta = false;
  aoEnviar: (() => Promise<void>) | null = null;
  renovacoes = 0;
  fotos = new Map<string, string>();
  /** Resposta para o envio de fotos: 404 é o servidor de versão anterior. */
  respostaFoto = 204;

  fetch = (async (url: string, init: { body?: string }) => {
    if (!this.ligado) throw new TypeError('rede');
    const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
    const caminho = new URL(url).pathname;
    if (caminho === '/api/acesso/entrar' || caminho === '/api/acesso/renovar') {
      if (caminho.endsWith('renovar')) this.renovacoes++;
      if (!this.sessaoValida) return json({ mensagem: 'x' }, 401);
      return json({ acesso: 'a', expiraEmSegundos: 900, renovacao: `r${++this.seq}`, usuarioId: 'u1', nome: 'Luiz' });
    }
    if (caminho === '/api/acesso/sair') return new Response(null, { status: 204 });
    if (!this.sessaoValida) return json({ mensagem: 'x' }, 401);
    if (caminho === '/api/comprovantes') {
      const f = JSON.parse(init.body!) as { id: string; imagem: string };
      if (this.respostaFoto !== 204) return json({ mensagem: 'não serve.' }, this.respostaFoto);
      this.fotos.set(f.id, f.imagem);
      return new Response(null, { status: 204 });
    }
    if (caminho.startsWith('/api/comprovantes/')) {
      const imagem = this.fotos.get(caminho.split('/').at(-1)!);
      return imagem ? json({ imagem }) : json({ mensagem: 'x' }, 404);
    }
    if (init.body) {
      const lote = JSON.parse(init.body) as { id: string; tabela: string; op: string; dados: Registro }[];
      await this.aoEnviar?.();
      const saida = lote.map((m) => {
        if (this.aplicadas.has(m.id)) return { id: m.id, ok: true, erro: null, atual: null };
        const atual = this.linhas.get(m.dados.id);
        const erro = this.recusar(m.dados);
        if (erro) return { id: m.id, ok: false, erro, atual: atual?.dados ?? null };
        if (!atual || m.op === 'gravar') this.linhas.set(m.dados.id, { tabela: m.tabela, dados: m.dados, seq: ++this.seq });
        this.aplicadas.add(m.id);
        return { id: m.id, ok: true, erro: null, atual: null };
      });
      if (this.perderResposta) { this.perderResposta = false; throw new TypeError('rede'); }
      return json(saida);
    }
    const desde = Number(new URL(url).searchParams.get('desde'));
    const tabelas: Record<string, Registro[]> = {};
    for (const l of this.linhas.values()) if (l.seq > desde) (tabelas[l.tabela] ??= []).push(l.dados);
    return json({ cursor: this.seq, tabelas });
  }) as unknown as typeof fetch;
}

const cofreMemoria = (web = false): Cofre => {
  let t: string | null = null;
  return { web, ler: async () => t, guardar: async (x) => { t = x; } };
};

const sqlite = (db: DatabaseSync): Sqlite => ({
  execAsync: async (s) => { db.exec(s); },
  runAsync: async (s, p) => db.prepare(s).run(...p),
  getAllAsync: async <T,>(s: string) => db.prepare(s).all() as T[],
  withTransactionAsync: async (f) => {
    db.exec('BEGIN');
    try { await f(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  },
});

function celular(s: Servidor, arquivo = new DatabaseSync(':memory:'), cofre = cofreMemoria()) {
  const api = new Api('http://x', cofre, s.fetch);
  return { api, arquivo, cofre, loja: new Loja(api, new BancoSqlite(async () => sqlite(arquivo)), () => HOJE) };
}
async function dentro(s: Servidor) {
  const c = celular(s);
  await c.loja.iniciar();
  await c.loja.receber(await c.api.entrar('a', 'b'));
  return c;
}

const novo = (extra: Partial<NovoLancamento> = {}) => lancar({
  natureza: 'pagar', descricao: 'Energia', valor: 100, vencimento: '2026-12-22', confirmado: true, categoriaId: null,
  fonteId: null, repeticao: 'uma-vez', ...extra,
}, HOJE);
const lancs = (l: Loja) => [...l.estado.dados.lancamentos.values()];

describe('celular', () => {
  test('dois celulares sem rede lançam no mesmo cartão e chegam a uma fatura só', async () => {
    const s = new Servidor();
    const a = await dentro(s);
    const cartao = { ...novoCartao(), nome: 'Nubank', diaFechamento: 3, diaVencimento: 10 };
    await a.loja.gravar([gravar('cartoes', cartao)]);
    await a.loja.sincronizar();
    const b = await dentro(s);
    s.ligado = false;
    const compra = (l: Loja, descricao: string, valor: number) =>
      l.gravar(comprar(l.estado.dados, { cartao, descricao, data: HOJE, valorTotal: valor, parcelas: 1, parcelaInicial: 1, categoriaId: null }));
    await compra(a.loja, 'Mercado', 300_00);
    await compra(b.loja, 'Farmácia', 80_00);
    s.ligado = true;
    for (const c of [a, b, a]) await c.loja.sincronizar();
    const fatura = idFatura(cartao.id, '2027-01-01');
    expect([...s.linhas.values()].filter((l) => l.tabela === 'lancamentos').map((l) => l.dados.id)).toEqual([fatura]);
    for (const c of [a, b]) expect(montarVisao(c.loja.estado.dados, HOJE).porId.get(fatura)!.valor).toBe(380_00);
  });

  const comFoto = async (c: Awaited<ReturnType<typeof dentro>>) => {
    const cartao = { ...novoCartao(), nome: 'Nubank', diaFechamento: 3, diaVencimento: 10 };
    await c.loja.gravar([gravar('cartoes', cartao)]);
    const compra = comprar(c.loja.estado.dados, { cartao, descricao: 'Mercado', data: HOJE, valorTotal: 90_00, parcelas: 1, parcelaInicial: 1, categoriaId: null, comprovanteId: 'f1' });
    await c.loja.gravar(compra, { id: 'f1', imagem: '/9j/AAAA' });
  };

  test('compra com foto sem rede: sobrevive a fechar o app, sobe e outro aparelho vê', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.ligado = false;
    await comFoto(c);
    await c.loja.sincronizar();
    expect(c.loja.estado).toMatchObject({ conexao: 'offline', pendentes: 4 });

    const reaberto = celular(s, c.arquivo, c.cofre);
    await reaberto.loja.iniciar();
    expect(await reaberto.loja.foto('f1')).toBe('/9j/AAAA');
    s.ligado = true;
    await reaberto.loja.sincronizar();
    await reaberto.loja.sincronizar();
    expect(reaberto.loja.estado).toMatchObject({ conexao: 'em-dia', pendentes: 0, recusas: [] });
    expect(c.arquivo.prepare('SELECT COUNT(*) AS n FROM fotos').get()).toEqual({ n: 0 });

    const outro = await dentro(s);
    const compra = [...outro.loja.estado.dados.compras.values()][0]!;
    expect(await outro.loja.foto(compra.comprovanteId!)).toBe('/9j/AAAA');
  });

  test('foto recusada não leva a compra junto; servidor antigo não faz perder a foto', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.respostaFoto = 404;
    await comFoto(c);
    await c.loja.sincronizar();
    expect(c.loja.estado).toMatchObject({ conexao: 'em-dia', pendentes: 1, recusas: [] });
    s.respostaFoto = 413;
    await c.loja.sincronizar();
    expect(c.loja.estado).toMatchObject({ conexao: 'em-dia', pendentes: 0, recusas: ['Foto do comprovante: não serve.'] });
    expect(c.loja.estado.dados.compras.size).toBe(1);
  });

  test('sair com foto esperando envio avisa antes de perder', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.respostaFoto = 404;
    await comFoto(c);
    await c.loja.sincronizar();
    expect(await c.loja.sair()).toBe(1);
    expect(await c.loja.sair(true)).toBe(0);
    expect(c.arquivo.prepare('SELECT COUNT(*) AS n FROM fotos').get()).toEqual({ n: 0 });
  });

  test('lança sem rede, sobrevive a fechar o app e sobe quando a rede volta', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.ligado = false;
    await c.loja.gravar(novo());
    await c.loja.sincronizar();
    expect(c.loja.estado).toMatchObject({ conexao: 'offline', pendentes: 1 });

    const reaberto = celular(s, c.arquivo, c.cofre);
    await reaberto.loja.iniciar();
    expect(reaberto.loja.estado).toMatchObject({ fase: 'dentro', nome: 'Luiz', pendentes: 1 });
    expect(lancs(reaberto.loja)).toHaveLength(1);

    s.ligado = true;
    await reaberto.loja.sincronizar();
    await reaberto.loja.sincronizar();
    expect(reaberto.loja.estado).toMatchObject({ conexao: 'em-dia', pendentes: 0 });
    expect(s.linhas.size).toBe(1);

    const outro = await dentro(s);
    expect(lancs(outro.loja).map((l) => l.descricao)).toEqual(['Energia']);
  });

  test('resposta perdida: reenvia sem duplicar nem desfazer o que veio depois', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.perderResposta = true;
    await c.loja.gravar(novo());
    await c.loja.sincronizar();
    expect(c.loja.estado.pendentes).toBe(1);
    const linha = [...s.linhas.values()][0]!;
    linha.dados = { ...linha.dados, descricao: 'Editado na web' } as unknown as Registro;
    linha.seq = ++s.seq;
    await c.loja.sincronizar();
    expect(c.loja.estado.pendentes).toBe(0);
    expect(lancs(c.loja)[0]!.descricao).toBe('Editado na web');
  });

  test('recusa volta ao valor do servidor e fica à vista', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    await c.loja.gravar(novo());
    await c.loja.sincronizar();
    const l = lancs(c.loja)[0]!;
    s.recusar = (d) => ((d as Lancamento).valorPrevisto === 999 ? 'valor estranho.' : null);
    await c.loja.gravar([gravar('lancamentos', { ...l, valorPrevisto: 999 }), ...novo({ valor: 999, descricao: 'Nova' })]);
    await c.loja.sincronizar();
    expect(lancs(c.loja).map((x) => x.valorPrevisto)).toEqual([100]);
    expect(c.loja.estado.recusas).toEqual(['Energia: valor estranho.', 'Nova: valor estranho.']);
    expect(c.loja.estado.pendentes).toBe(0);
  });

  test('editar durante o envio: a edição mais nova vence', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.aoEnviar = async () => {
      s.aoEnviar = null;
      await c.loja.gravar([gravar('lancamentos', { ...lancs(c.loja)[0]!, descricao: 'Mais nova' })]);
    };
    await c.loja.gravar(novo());
    await c.loja.sincronizar();
    expect(lancs(c.loja)[0]!.descricao).toBe('Mais nova');
    expect([...s.linhas.values()].map((l) => (l.dados as Lancamento).descricao)).toEqual(['Mais nova']);
    expect(c.loja.estado.pendentes).toBe(0);
  });

  test('sessão encerrada não apaga nada; entrar de novo envia o que ficou', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.sessaoValida = false;
    await c.loja.gravar(novo());
    await c.loja.sincronizar();
    expect(c.loja.estado).toMatchObject({ fase: 'dentro', conexao: 'entrar-de-novo', pendentes: 1 });
    s.sessaoValida = true;
    await c.loja.receber(await c.api.entrar('a', 'b'));
    expect(c.loja.estado).toMatchObject({ conexao: 'em-dia', pendentes: 0 });
    expect(s.linhas.size).toBe(1);
  });

  test('dois aparelhos completam a mesma recorrência sem duplicar', async () => {
    const s = new Servidor();
    const a = await dentro(s);
    await a.loja.gravar(novo({ repeticao: 'todo-mes' }));
    await a.loja.sincronizar();
    const fevereiro = async () => {
      const arquivo = new DatabaseSync(':memory:');
      const api = new Api('http://x', cofreMemoria(), s.fetch);
      const loja = new Loja(api, new BancoSqlite(async () => sqlite(arquivo)), () => '2027-02-01');
      await loja.iniciar();
      await loja.receber(await api.entrar('a', 'b'));
      return loja;
    };
    const [x, y] = await Promise.all([fevereiro(), fevereiro()]);
    expect(lancs(x)).toHaveLength(15);
    expect(lancs(y)).toHaveLength(15);
    expect([...s.linhas.values()].filter((l) => l.tabela === 'lancamentos')).toHaveLength(15);
  });

  test('sair com pendências avisa antes de perder', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    s.ligado = false;
    await c.loja.gravar(novo());
    expect(await c.loja.sair()).toBe(1);
    expect(c.loja.estado.fase).toBe('dentro');
    expect(await c.loja.sair(true)).toBe(0);
    expect(c.loja.estado).toMatchObject({ fase: 'fora', pendentes: 0 });
  });

  test('uma série longa sobe em lotes e inteira', async () => {
    const s = new Servidor();
    const c = await dentro(s);
    await c.loja.gravar(novo({ repeticao: { parcelaInicial: 1, total: 600 } }));
    await c.loja.sincronizar();
    expect(s.linhas.size).toBe(601);
  });
});

describe('web', () => {
  const area = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  };
  const web = (s: Servidor, a: ReturnType<typeof area>) => new Loja(new Api('http://x', cofreMemoria(true), s.fetch), new BancoWeb(a), () => HOJE);

  test('fechar a aba sem rede não perde o lançamento', async () => {
    const s = new Servidor();
    const a = area();
    const l1 = web(s, a);
    await l1.iniciar();
    s.ligado = false;
    await l1.gravar(novo());
    await l1.sincronizar();
    s.ligado = true;
    const l2 = web(s, a);
    await l2.iniciar();
    expect(l2.estado).toMatchObject({ pendentes: 0, conexao: 'em-dia' });
    expect(lancs(l2)).toHaveLength(1);
    expect(s.linhas.size).toBe(1);
    expect(a.getItem('folego.fila')).toBeNull();
  });

  test('fechar a aba sem rede não perde a foto, mesmo com a fila já enviada', async () => {
    const s = new Servidor();
    const a = area();
    const l1 = web(s, a);
    await l1.iniciar();
    s.respostaFoto = 404;
    await l1.gravar(novo(), { id: 'f1', imagem: '/9j/AAAA' });
    await l1.sincronizar();
    expect(a.getItem('folego.fila')).toBeNull();
    s.respostaFoto = 204;
    const l2 = web(s, a);
    await l2.iniciar();
    expect(l2.estado).toMatchObject({ pendentes: 0, conexao: 'em-dia' });
    expect(s.fotos.get('f1')).toBe('/9j/AAAA');
    expect(a.getItem('folego.fotos')).toBeNull();
  });

  test('sem sessão, vai para a entrada', async () => {
    const s = new Servidor();
    s.sessaoValida = false;
    const l = web(s, area());
    await l.iniciar();
    expect(l.estado.fase).toBe('fora');
  });
});

test('os dois lados de uma transferência vão sempre no mesmo lote', () => {
  const conta = (id: string) => ({ id }) as Conta;
  const fila = [...transferir(conta('a'), conta('b'), 1, HOJE), ...transferir(conta('a'), conta('b'), 2, HOJE)].map((a, i) => ({ ...a, id: String(i) }));
  expect([1, 2, 3, 4, 9].map((n) => proximoLote(fila, n).length)).toEqual([2, 2, 4, 4, 4]);
  expect(proximoLote([], 5)).toEqual([]);
});

describe('api', () => {
  test('pedidos simultâneos renovam a sessão uma vez só', async () => {
    const s = new Servidor();
    const cofre = cofreMemoria();
    await cofre.guardar('r');
    const api = new Api('http://x', cofre, s.fetch);
    await Promise.all([api.baixar(0), api.baixar(0), api.baixar(0)]);
    expect(s.renovacoes).toBe(1);
  });
  test('erro do servidor é falta de conexão; recusa traz a mensagem', async () => {
    const com = (status: number, corpo: unknown) => new Api('http://x', cofreMemoria(), (async () => new Response(JSON.stringify(corpo), { status })) as unknown as typeof fetch);
    await expect(com(503, {}).entrar('a', 'b')).rejects.toBeInstanceOf(SemConexao);
    await expect(com(401, { mensagem: 'E-mail ou senha não conferem.' }).entrar('a', 'b')).rejects.toThrow(new Recusado('E-mail ou senha não conferem.', 401));
  });
});
