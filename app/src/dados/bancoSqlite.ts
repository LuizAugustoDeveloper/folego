import type { Banco, Foto, Guardado, Linha, Meta, Mudanca, Pendente } from './banco';

/** O pedaço do expo-sqlite que usamos; nos testes entra o SQLite do Node. */
export interface Sqlite {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, parametros: (string | number)[]): Promise<unknown>;
  getAllAsync<T>(sql: string): Promise<T[]>;
  withTransactionAsync(tarefa: () => Promise<void>): Promise<void>;
}

export class BancoSqlite implements Banco {
  readonly offline = true;
  private db: Promise<Sqlite> | null = null;
  // As transações do expo-sqlite não se isolam entre si: uma gravação espera a outra acabar.
  private vez: Promise<unknown> = Promise.resolve();

  constructor(private conectar: () => Promise<Sqlite>) {}

  private conexao(): Promise<Sqlite> {
    this.db ??= (async () => {
      const db = await this.conectar();
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS registros (tabela TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (tabela, id));
        CREATE TABLE IF NOT EXISTS fila (ordem INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, json TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS fotos (id TEXT PRIMARY KEY, imagem TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS meta (chave TEXT PRIMARY KEY, json TEXT NOT NULL);
      `);
      return db;
    })();
    return this.db;
  }

  private emOrdem<T>(tarefa: (db: Sqlite) => Promise<T>): Promise<T> {
    const proxima = this.vez.then(async () => tarefa(await this.conexao()));
    this.vez = proxima.catch(() => undefined);
    return proxima;
  }

  abrir(): Promise<Guardado> {
    return this.emOrdem(async (db) => {
      const metas = await db.getAllAsync<{ json: string }>(`SELECT json FROM meta WHERE chave = 'meta'`);
      const linhas = await db.getAllAsync<{ tabela: string; json: string }>('SELECT tabela, json FROM registros');
      const fila = await db.getAllAsync<{ json: string }>('SELECT json FROM fila ORDER BY ordem');
      const fotos = await db.getAllAsync<Foto>('SELECT id, imagem FROM fotos ORDER BY id');
      return {
        fotos,
        meta: metas[0] ? (JSON.parse(metas[0].json) as Meta) : null,
        linhas: linhas.map((l) => ({ tabela: l.tabela, dados: JSON.parse(l.json) }) as Linha),
        fila: fila.map((f) => JSON.parse(f.json) as Pendente),
      };
    });
  }

  aplicar(m: Mudanca): Promise<void> {
    return this.emOrdem((db) => db.withTransactionAsync(async () => {
      for (const l of m.linhas ?? [])
        await db.runAsync('INSERT OR REPLACE INTO registros (tabela, id, json) VALUES (?, ?, ?)', [l.tabela, l.dados.id, JSON.stringify(l.dados)]);
      for (const r of m.remover ?? [])
        await db.runAsync('DELETE FROM registros WHERE tabela = ? AND id = ?', [r.tabela, r.id]);
      for (const p of m.enfileirar ?? [])
        await db.runAsync('INSERT INTO fila (id, json) VALUES (?, ?)', [p.id, JSON.stringify(p)]);
      for (const id of m.desenfileirar ?? [])
        await db.runAsync('DELETE FROM fila WHERE id = ?', [id]);
      for (const f of m.fotos ?? [])
        await db.runAsync('INSERT OR REPLACE INTO fotos (id, imagem) VALUES (?, ?)', [f.id, f.imagem]);
      for (const id of m.fotosEnviadas ?? [])
        await db.runAsync('DELETE FROM fotos WHERE id = ?', [id]);
      if (m.meta)
        await db.runAsync(`INSERT OR REPLACE INTO meta (chave, json) VALUES ('meta', ?)`, [JSON.stringify(m.meta)]);
    }));
  }

  limpar(): Promise<void> {
    return this.emOrdem((db) => db.execAsync('DELETE FROM registros; DELETE FROM fila; DELETE FROM fotos; DELETE FROM meta;'));
  }
}
