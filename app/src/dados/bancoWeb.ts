import type { Banco, Guardado, Meta, Mudanca, Pendente } from './banco';

/** Na web guarda só o que ainda não subiu; as linhas vêm do servidor a cada abertura. */
export class BancoWeb implements Banco {
  readonly offline = false;
  private meta: Meta | null = null;

  constructor(private area: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {}

  private lerFila(): { usuarioId: string; fila: Pendente[] } | null {
    const texto = this.area.getItem('folego.fila');
    return texto ? (JSON.parse(texto) as { usuarioId: string; fila: Pendente[] }) : null;
  }

  async abrir(): Promise<Guardado> {
    const g = this.lerFila();
    // Cursor zero: baixa tudo de novo.
    this.meta = g ? { usuarioId: g.usuarioId, nome: '', cursor: 0 } : null;
    return { meta: this.meta, linhas: [], fila: g?.fila ?? [] };
  }

  async aplicar(m: Mudanca): Promise<void> {
    if (m.meta) this.meta = m.meta;
    if (!m.enfileirar?.length && !m.desenfileirar?.length) return;
    const feitos = new Set(m.desenfileirar);
    const fila = [...(this.lerFila()?.fila ?? []), ...(m.enfileirar ?? [])].filter((p) => !feitos.has(p.id));
    if (fila.length) this.area.setItem('folego.fila', JSON.stringify({ usuarioId: this.meta?.usuarioId ?? '', fila }));
    else this.area.removeItem('folego.fila');
  }

  async limpar(): Promise<void> {
    this.meta = null;
    this.area.removeItem('folego.fila');
  }
}
