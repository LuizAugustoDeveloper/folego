/** Falha de rede ou do servidor: dá para tentar de novo depois, nada se perde. */
export class SemConexao extends Error {
  constructor() { super('Sem conexão agora.'); }
}
/** A sessão acabou: é preciso entrar de novo. Os dados do aparelho continuam nele. */
export class SessaoEncerrada extends Error {
  constructor() { super('Entre de novo para continuar.'); }
}
/** O servidor respondeu e recusou, com uma mensagem para a pessoa. */
export class Recusado extends Error {
  constructor(mensagem: string, public status = 400) { super(mensagem); }
}

export interface RespostaAcesso {
  acesso: string;
  expiraEmSegundos: number;
  renovacao: string | null;
  usuarioId: string;
  nome: string;
}

/** Onde fica o token de renovação. Na web ele vive num cookie HttpOnly e este cofre não guarda nada. */
export interface Cofre {
  web: boolean;
  ler(): Promise<string | null>;
  guardar(token: string | null): Promise<void>;
}

export class Api {
  private acesso: string | null = null;
  private expiraEm = 0;
  private renovando: Promise<RespostaAcesso> | null = null;

  constructor(
    public base: string,
    private cofre: Cofre,
    private buscar: typeof fetch = (...a) => fetch(...a),
  ) {}

  private async pedir(caminho: string, init: { method?: string; corpo?: unknown; acesso?: string; prazo?: number } = {}): Promise<Response> {
    const controle = new AbortController();
    const prazo = setTimeout(() => controle.abort(), init.prazo ?? 20_000);
    try {
      const r = await this.buscar(this.base + caminho, {
        method: init.method ?? 'GET',
        credentials: 'include',
        signal: controle.signal,
        headers: {
          ...(init.corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(init.acesso ? { Authorization: `Bearer ${init.acesso}` } : {}),
          ...(this.cofre.web ? { 'X-Cliente': 'web' } : {}),
        },
        ...(init.corpo === undefined ? {} : { body: JSON.stringify(init.corpo) }),
      });
      if (r.status >= 500) throw new SemConexao();
      return r;
    } catch {
      throw new SemConexao();
    } finally {
      clearTimeout(prazo);
    }
  }

  private static async ler<T>(r: Response): Promise<T> {
    if (r.ok) return (r.status === 204 ? undefined : await r.json()) as T;
    const corpo = (await r.json().catch(() => null)) as { mensagem?: string } | null;
    throw new Recusado(corpo?.mensagem ?? 'Não deu certo desta vez. Tente de novo.', r.status);
  }

  private async aceitar(r: RespostaAcesso): Promise<RespostaAcesso> {
    // Primeiro guarda, depois usa: se o aparelho desligar aqui, a sessão não se perde.
    if (r.renovacao) await this.cofre.guardar(r.renovacao);
    this.acesso = r.acesso;
    this.expiraEm = Date.now() + (r.expiraEmSegundos - 60) * 1000;
    return r;
  }

  async estado(): Promise<{ precisaCadastro: boolean; pedeCodigo: boolean; aceitaConvite?: boolean; recuperaSenha?: boolean }> {
    return Api.ler(await this.pedir('/api/acesso/estado'));
  }

  async entrar(email: string, senha: string): Promise<RespostaAcesso> {
    return this.aceitar(await Api.ler(await this.pedir('/api/acesso/entrar', { method: 'POST', corpo: { email, senha } })));
  }

  async cadastrar(p: { nome: string; email: string; senha: string; codigo?: string }): Promise<RespostaAcesso> {
    return this.aceitar(await Api.ler(await this.pedir('/api/acesso/cadastrar', { method: 'POST', corpo: p })));
  }

  async pedirCodigo(email: string): Promise<void> {
    await Api.ler(await this.pedir('/api/acesso/recuperar', { method: 'POST', corpo: { email } }));
  }

  async redefinirSenha(p: { email: string; codigo: string; senha: string }): Promise<RespostaAcesso> {
    return this.aceitar(await Api.ler(await this.pedir('/api/acesso/redefinir', { method: 'POST', corpo: p })));
  }

  async trocarSenha(atual: string, nova: string): Promise<void> {
    const acesso = await this.token();
    await this.aceitar(await Api.ler(await this.pedir('/api/acesso/senha', { method: 'POST', corpo: { atual, nova }, acesso })));
  }

  /** Uma renovação por vez: duas ao mesmo tempo invalidariam uma à outra. */
  renovar(): Promise<RespostaAcesso> {
    this.renovando ??= (async () => {
      const token = await this.cofre.ler();
      if (!this.cofre.web && !token) throw new SessaoEncerrada();
      const r = await this.pedir('/api/acesso/renovar', { method: 'POST', corpo: { token } });
      if (r.status === 401) throw new SessaoEncerrada();
      // Servidor ocupado não é sessão encerrada: tenta de novo depois.
      if (r.status === 429) throw new SemConexao();
      return this.aceitar(await Api.ler(r));
    })().finally(() => { this.renovando = null; });
    return this.renovando;
  }

  async sair(): Promise<void> {
    const token = await this.cofre.ler();
    this.acesso = null;
    await this.pedir('/api/acesso/sair', { method: 'POST', corpo: { token } }).catch(() => undefined);
    await this.cofre.guardar(null);
  }

  private async token(): Promise<string> {
    if (!this.acesso || Date.now() >= this.expiraEm) await this.renovar();
    return this.acesso!;
  }

  private async autenticado<T>(caminho: string, corpo?: unknown, prazo?: number): Promise<T> {
    const init = { ...(corpo === undefined ? {} : { method: 'POST', corpo }), ...(prazo ? { prazo } : {}) };
    let r = await this.pedir(caminho, { ...init, acesso: await this.token() });
    if (r.status === 401) {
      this.acesso = null;
      r = await this.pedir(caminho, { ...init, acesso: await this.token() });
      if (r.status === 401) throw new SessaoEncerrada();
    }
    if (r.status === 429) throw new SemConexao();
    return Api.ler<T>(r);
  }

  baixar = (desde: number) =>
    this.autenticado<{ cursor: number; tabelas: Record<string, unknown[]> }>(`/api/sync?desde=${desde}`);

  /** Foto é bem maior que um lançamento: em rede fraca precisa de mais tempo. */
  enviarFoto = (foto: { id: string; imagem: string }) => this.autenticado<void>('/api/comprovantes', foto, 90_000);

  foto = async (id: string) => (await this.autenticado<{ imagem: string }>(`/api/comprovantes/${id}`, undefined, 60_000)).imagem;

  enviar = (mutacoes: unknown[]) =>
    this.autenticado<{ id: string; ok: boolean; erro: string | null; atual: unknown }[]>('/api/sync', mutacoes);
}
