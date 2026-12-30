import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

export interface ArquivoEscolhido {
  nome: string;
  bytes: Uint8Array;
}

/** Apaga a cópia temporária de uma foto. O original da galeria fica fora do cache e nunca é tocado. */
export function descartar(uri: string): void {
  if (!/\/caches?\//i.test(uri)) return;
  try { new File(uri).delete(); } catch { /* já não existe */ }
}

const TIPOS_XLSX = ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'];

/** Abre o seletor do sistema; devolve null se a pessoa desistir. A planilha é lida no aparelho e não é enviada. */
export async function escolherPlanilha(): Promise<ArquivoEscolhido | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: TIPOS_XLSX, copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const arquivo = new File(a.uri);
  try {
    return { nome: a.name, bytes: new Uint8Array(await arquivo.arrayBuffer()) };
  } finally {
    // A cópia no cache não precisa ficar: a planilha tem dados financeiros.
    try { arquivo.delete(); } catch { /* já não existe */ }
  }
}
