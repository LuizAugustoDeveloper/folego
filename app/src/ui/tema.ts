export interface Cores {
  fundo: string; cartao: string; suave: string; linha: string;
  texto: string; apoio: string;
  marca: string; sobreMarca: string; marcaSuave: string;
  verde: string; verdeSuave: string;
  amarelo: string; amareloSuave: string;
  vermelho: string; vermelhoSuave: string;
  /** O cartão principal da tela inicial. */
  destaque: string; sobreDestaque: string; apoioDestaque: string; linhaDestaque: string;
}

export const claro: Cores = {
  fundo: '#F3F7F6', cartao: '#FFFFFF', suave: '#E8EFED', linha: '#D8E2DF',
  texto: '#17302D', apoio: '#4C625E',
  marca: '#1B675E', sobreMarca: '#FFFFFF', marcaSuave: '#DCEDE9',
  verde: '#23694A', verdeSuave: '#DDF0E5',
  amarelo: '#7A5200', amareloSuave: '#FBEFD0',
  vermelho: '#A23A2E', vermelhoSuave: '#FBE5E0',
  destaque: '#175A52', sobreDestaque: '#FFFFFF', apoioDestaque: '#CBE4DF', linhaDestaque: '#3B766F',
};

export const escuro: Cores = {
  fundo: '#0F1817', cartao: '#182422', suave: '#22312E', linha: '#2D3F3B',
  texto: '#E9F1EF', apoio: '#A3B7B2',
  marca: '#82D3C4', sobreMarca: '#0B2622', marcaSuave: '#1F3A36',
  verde: '#8FD8AF', verdeSuave: '#1C3629',
  amarelo: '#F0CB7C', amareloSuave: '#3A2F17',
  vermelho: '#F2A99D', vermelhoSuave: '#43251F',
  destaque: '#1A413B', sobreDestaque: '#F1F8F6', apoioDestaque: '#B5D2CB', linhaDestaque: '#35605A',
};

/** Cor das categorias: [claro, escuro]. */
export const CORES_CATEGORIA: Record<string, [string, string]> = {
  azul: ['#2F62A3', '#9CC2F2'], rosa: ['#A33A6B', '#F2A7C8'], lilas: ['#6A4BA3', '#C6B1F2'],
  petroleo: ['#1F6675', '#8FD0DF'], terra: ['#85512B', '#E3B48F'], indigo: ['#4450A8', '#AFB8F5'],
  ambar: ['#7A5600', '#EBC56B'], verde: ['#2C6B45', '#93D6AD'], coral: ['#A8432F', '#F3AE9F'],
  cinza: ['#50605D', '#B4C3BF'],
};

export const FONTE = {
  normal: 'Nunito_400Regular', media: 'Nunito_600SemiBold', forte: 'Nunito_700Bold', pesada: 'Nunito_800ExtraBold',
};

/** Largura a partir da qual a web usa menu lateral e tabela. */
export const LARGO = 900;
