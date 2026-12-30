import type { Banco, Foto, Guardado, Meta, Mudanca, Pendente } from './banco';

/** Na web guarda só o que ainda não subiu; as linhas vêm do servidor a cada abertura. */
export class BancoWeb implements Banco {
  readonly offline = false;
  private meta: Meta | null = null;

  constructor(private area: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {}

  private lerFila(): { usuarioId: string; fila: Pendente[] } | null {
    const texto = this.area.getItem('folego.fila');
    return texto ? (JSON.parse(texto) as { usuarioId: string; fila: Pendente[] }) : null;
  }

  private lerFotos(): { usuarioId: string; fotos: Foto[] } | null {
    const texto = this.area.getItem('folego.fotos');
    return texto ? (JSON.parse(texto) as { usuarioId: string; fotos: Foto[] }) : null;
  }

  async abrir(): Promise<Guardado> {
    const g = this.lerFila();
    const f = this.lerFotos();
    const usuarioId = g?.usuarioId ?? f?.usuarioId;
    // Cursor zero: baixa tudo de novo.
    this.meta = usuarioId !== undefined ? { usuarioId, nome: '', cursor: 0 } : null;
    return { meta: this.meta, linhas: [], fila: g?.fila ?? [], fotos: f?.fotos ?? [] };
  }

  async aplicar(m: Mudanca): Promise<void> {
    if (m.meta) this.meta = m.meta;
    // Antes da fila: se a foto não couber no navegador, nada fica gravado pela metade.
    if (m.fotos?.length || m.fotosEnviadas?.length) {
      const enviadas = new Set(m.fotosEnviadas);
      const fotos = [...(this.lerFotos()?.fotos ?? []), ...(m.fotos ?? [])].filter((x) => !enviadas.has(x.id));
      if (fotos.length) this.area.setItem('folego.fotos', JSON.stringify({ usuarioId: this.meta?.usuarioId ?? '', fotos }));
      else this.area.removeItem('folego.fotos');
    }
    if (!m.enfileirar?.length && !m.desenfileirar?.length) return;
    const feitos = new Set(m.desenfileirar);
    const fila = [...(this.lerFila()?.fila ?? []), ...(m.enfileirar ?? [])].filter((p) => !feitos.has(p.id));
    if (fila.length) this.area.setItem('folego.fila', JSON.stringify({ usuarioId: this.meta?.usuarioId ?? '', fila }));
    else this.area.removeItem('folego.fila');
  }

  async limpar(): Promise<void> {
    this.meta = null;
    this.area.removeItem('folego.fila');
    this.area.removeItem('folego.fotos');
  }
}
