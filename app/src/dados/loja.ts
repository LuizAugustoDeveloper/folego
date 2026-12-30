import { completarRecorrentes } from '../dominio/acoes';
import { completarFaturas } from '../dominio/cartoes';
import { hojeLocal } from '../dominio/datas';
import { novoId } from '../dominio/ids';
import { dadosVazios, NOMES_TABELAS, type Alteracao, type Dados, type NomeTabela, type Registro } from '../dominio/tipos';
import { Recusado, SemConexao, SessaoEncerrada, type Api, type RespostaAcesso } from './api';
import type { Banco, Foto, Linha, Meta, Mudanca, Pendente } from './banco';

const LOTE = 400;

/** Os dois lados de uma transferência vão no mesmo envio: o servidor só aceita os dois juntos. */
export function proximoLote(fila: Pendente[], tamanho = LOTE): Pendente[] {
  const transferencia = (p?: Pendente) => (p?.tabela === 'movimentos' ? (p.dados as { transferenciaId: string | null }).transferenciaId : null);
  let fim = Math.min(tamanho, fila.length);
  while (fim < fila.length && transferencia(fila[fim]) && transferencia(fila[fim]) === transferencia(fila[fim - 1])) fim++;
  return fila.slice(0, fim);
}

export type Conexao = 'em-dia' | 'enviando' | 'offline' | 'entrar-de-novo';

export interface Estado {
  fase: 'abrindo' | 'fora' | 'dentro';
  /** Fica falso até a primeira descida completa: sem ela, "vazio" não quer dizer que não há contas. */
  carregado: boolean;
  dados: Dados;
  nome: string;
  conexao: Conexao;
  pendentes: number;
  /** Alterações que o servidor não aceitou; ficam à vista até a pessoa dispensar. */
  recusas: string[];
}

/** Dados em memória + aparelho + servidor. Toda tela lê daqui e toda gravação passa por `gravar`. */
export class Loja {
  estado: Estado = {
    fase: 'abrindo', carregado: false, dados: dadosVazios(), nome: '', conexao: 'em-dia', pendentes: 0, recusas: [],
  };
  private meta: Meta | null = null;
  private fila: Pendente[] = [];
  private fotos: Foto[] = [];
  private ouvintes = new Set<() => void>();
  private sincronizando: Promise<void> | null = null;
  private deNovo = false;

  constructor(private api: Api, private banco: Banco, private hoje: () => string = hojeLocal) {}

  ouvir = (f: () => void) => {
    this.ouvintes.add(f);
    return () => { this.ouvintes.delete(f); };
  };
  ler = () => this.estado;

  private mudar(p: Partial<Estado>) {
    this.estado = { ...this.estado, ...p, pendentes: this.fila.length + this.fotos.length };
    this.ouvintes.forEach((f) => f());
  }

  private comLinhas(linhas: Linha[], remover: Mudanca['remover'] = []): Dados {
    const mapas = { ...this.estado.dados } as Record<NomeTabela, ReadonlyMap<string, Registro>>;
    const copiadas = new Map<NomeTabela, Map<string, Registro>>();
    const mapa = (t: NomeTabela) => {
      let m = copiadas.get(t);
      if (!m) copiadas.set(t, m = new Map(mapas[t]));
      return m;
    };
    for (const l of linhas) mapa(l.tabela).set(l.dados.id, l.dados);
    for (const r of remover) mapa(r.tabela).delete(r.id);
    for (const [t, m] of copiadas) mapas[t] = m;
    return mapas as unknown as Dados;
  }

  async iniciar(): Promise<void> {
    const g = await this.banco.abrir();
    this.fila = g.fila;
    this.fotos = g.fotos;
    this.meta = g.meta;
    if (g.meta && this.banco.offline) {
      // No celular abre direto com o que está guardado, com ou sem rede.
      this.mudar({ fase: 'dentro', nome: g.meta.nome, dados: this.comLinhas(g.linhas), carregado: g.meta.cursor > 0 });
      void this.sincronizar();
      return;
    }
    try {
      await this.receber(await this.api.renovar());
    } catch (e) {
      this.mudar({ fase: 'fora', conexao: e instanceof SemConexao ? 'offline' : 'em-dia' });
    }
  }

  /** Depois de entrar, cadastrar ou renovar a sessão. */
  async receber(r: RespostaAcesso): Promise<void> {
    if (this.meta && this.meta.usuarioId !== r.usuarioId) {
      if (this.fila.length || this.fotos.length) throw new Error('Há lançamentos de outra pessoa neste aparelho esperando envio. Entre com a conta anterior para enviar.');
      await this.banco.limpar();
      this.meta = null;
      this.estado = { ...this.estado, dados: dadosVazios(), carregado: false };
    }
    this.meta = { usuarioId: r.usuarioId, nome: r.nome, cursor: this.meta?.cursor ?? 0 };
    await this.banco.aplicar({ meta: this.meta });
    // Na web, o que não subiu da última vez volta a aparecer já.
    this.mudar({ fase: 'dentro', nome: r.nome, conexao: 'em-dia', dados: this.comLinhas(this.fila as Linha[]) });
    await this.sincronizar();
  }

  /** Grava no aparelho, mostra na hora e envia em seguida. A foto é a do comprovante para o qual uma das alterações aponta. */
  async gravar(alteracoes: Alteracao[], foto?: Foto | null): Promise<void> {
    if (!alteracoes.length) return;
    const pendentes = alteracoes.map((a) => ({ ...a, id: novoId() }) as Pendente);
    const linhas = alteracoes as Linha[];
    await this.banco.aplicar({ linhas, enfileirar: pendentes, ...(foto ? { fotos: [foto] } : {}) });
    this.fila = [...this.fila, ...pendentes];
    if (foto) this.fotos = [...this.fotos, foto];
    this.mudar({ dados: this.comLinhas(linhas) });
    void this.sincronizar();
  }

  /** Uma sincronização por vez; se algo for gravado durante, roda de novo no fim. */
  sincronizar(): Promise<void> {
    if (this.sincronizando) {
      this.deNovo = true;
      return this.sincronizando;
    }
    this.sincronizando = (async () => {
      do {
        this.deNovo = false;
        await this.rodada();
      } while (this.deNovo && this.estado.conexao === 'em-dia');
    })().finally(() => { this.sincronizando = null; });
    return this.sincronizando;
  }

  private async rodada(): Promise<void> {
    if (!this.meta) return;
    try {
      if (this.fila.length) this.mudar({ conexao: 'enviando' });
      await this.enviarFila();
      await this.baixar();
      const faltando = [...completarRecorrentes(this.estado.dados, this.hoje()), ...completarFaturas(this.estado.dados)];
      if (faltando.length) {
        const pendentes = faltando.map((a) => ({ ...a, id: novoId() }) as Pendente);
        await this.banco.aplicar({ linhas: faltando as Linha[], enfileirar: pendentes });
        this.fila = [...this.fila, ...pendentes];
        this.mudar({ dados: this.comLinhas(faltando as Linha[]) });
        await this.enviarFila();
      }
      // As fotos vão por último: são pesadas e não podem segurar os lançamentos.
      this.mudar({ carregado: true });
      await this.enviarFotos();
      this.mudar({ conexao: 'em-dia' });
    } catch (e) {
      // Qualquer outra falha também deixa a fila intacta e será tentada de novo.
      this.mudar({ conexao: e instanceof SessaoEncerrada ? 'entrar-de-novo' : 'offline' });
    }
  }

  private async enviarFila(): Promise<void> {
    while (this.fila.length) {
      const lote = proximoLote(this.fila);
      const resultados = new Map((await this.api.enviar(lote)).map((r) => [r.id, r]));
      const linhas: Linha[] = [];
      const remover: { tabela: NomeTabela; id: string }[] = [];
      const recusas: string[] = [];
      const respondidos = lote.filter((p) => resultados.has(p.id)).map((p) => p.id);
      if (!respondidos.length) throw new SemConexao();
      const aindaNaFila = this.fila.filter((p) => !respondidos.includes(p.id));
      for (const p of lote) {
        const r = resultados.get(p.id);
        if (!r || r.ok) continue;
        const d = p.dados as { descricao?: string | null; nome?: string };
        recusas.push(`${d.descricao ?? d.nome ?? 'Alteração'}: ${r.erro ?? 'não foi aceita.'}`);
        // Volta ao que está no servidor, a menos que já exista uma edição mais nova na fila.
        if (aindaNaFila.some((q) => q.tabela === p.tabela && q.dados.id === p.dados.id)) continue;
        if (r.atual) linhas.push({ tabela: p.tabela, dados: r.atual as Registro });
        else remover.push({ tabela: p.tabela, id: p.dados.id });
      }
      await this.banco.aplicar({ linhas, remover, desenfileirar: respondidos });
      const feitos = new Set(respondidos);
      this.fila = this.fila.filter((p) => !feitos.has(p.id));
      this.mudar({ dados: this.comLinhas(linhas, remover), recusas: [...this.estado.recusas, ...recusas] });
    }
  }

  private async enviarFotos(): Promise<void> {
    for (const f of this.fotos) {
      const recusas: string[] = [];
      try {
        await this.api.enviarFoto(f);
      } catch (e) {
        if (!(e instanceof Recusado)) throw e;
        // Só desiste quando o servidor diz que esta foto não serve; servidor de versão anterior não conhece a rota.
        if (e.status !== 400 && e.status !== 413) continue;
        recusas.push(`Foto do comprovante: ${e.message}`);
      }
      await this.banco.aplicar({ fotosEnviadas: [f.id] });
      this.fotos = this.fotos.filter((x) => x.id !== f.id);
      this.mudar({ recusas: [...this.estado.recusas, ...recusas] });
    }
  }

  /** JPEG em base64: do aparelho, se ainda não subiu, ou do servidor. */
  foto = async (id: string): Promise<string> => this.fotos.find((f) => f.id === id)?.imagem ?? this.api.foto(id);

  private async baixar(): Promise<void> {
    const r = await this.api.baixar(this.meta!.cursor);
    // O que ainda está na fila vale mais que a versão do servidor.
    const pendentes = new Set(this.fila.map((p) => `${p.tabela}/${p.dados.id}`));
    const linhas = NOMES_TABELAS.flatMap((tabela) =>
      ((r.tabelas[tabela] ?? []) as Registro[])
        .filter((dados) => !pendentes.has(`${tabela}/${dados.id}`))
        .map((dados) => ({ tabela, dados })));
    this.meta = { ...this.meta!, cursor: r.cursor };
    await this.banco.aplicar({ linhas, meta: this.meta });
    if (linhas.length) this.mudar({ dados: this.comLinhas(linhas) });
  }

  dispensarRecusas = () => this.mudar({ recusas: [] });

  /** Devolve quantas alterações se perderiam; nesse caso só sai se `mesmoAssim`. */
  async sair(mesmoAssim = false): Promise<number> {
    if (this.estado.pendentes) await this.sincronizar();
    if (this.estado.pendentes && !mesmoAssim) return this.estado.pendentes;
    await this.api.sair();
    await this.banco.limpar();
    this.meta = null;
    this.fila = [];
    this.fotos = [];
    this.mudar({ fase: 'fora', carregado: false, dados: dadosVazios(), nome: '', conexao: 'em-dia', recusas: [] });
    return 0;
  }
}
