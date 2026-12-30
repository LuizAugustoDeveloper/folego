import type { Alteracao, NomeTabela, Registro } from '../dominio/tipos';

/** Alteração esperando para subir ao servidor. */
export type Pendente = Alteracao & { id: string };

/** Foto de comprovante esperando para subir: JPEG em base64. */
export interface Foto {
  id: string;
  imagem: string;
}

export interface Linha {
  tabela: NomeTabela;
  dados: Registro;
}

export interface Meta {
  usuarioId: string;
  nome: string;
  cursor: number;
}

export interface Guardado {
  meta: Meta | null;
  linhas: Linha[];
  fila: Pendente[];
  fotos: Foto[];
}

export interface Mudanca {
  meta?: Meta;
  linhas?: Linha[];
  /** Linhas que o servidor recusou e que não existem lá. */
  remover?: { tabela: NomeTabela; id: string }[];
  enfileirar?: Pendente[];
  desenfileirar?: string[];
  fotos?: Foto[];
  /** Fotos que já estão no servidor e não precisam mais ocupar o aparelho. */
  fotosEnviadas?: string[];
}

/** O que fica guardado no aparelho. Cada `aplicar` vale por inteiro ou não vale. */
export interface Banco {
  /** Falso na web: lá as linhas vêm sempre do servidor e só a fila é guardada. */
  offline: boolean;
  abrir(): Promise<Guardado>;
  aplicar(m: Mudanca): Promise<void>;
  limpar(): Promise<void>;
}
