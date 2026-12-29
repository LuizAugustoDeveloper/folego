import * as DocumentPicker from 'expo-document-picker';
import type { ArquivoEscolhido } from './arquivo';

export type { ArquivoEscolhido };

/** No navegador o arquivo é lido na própria página; nada vai para o servidor. */
export async function escolherPlanilha(): Promise<ArquivoEscolhido | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: '.xlsx', multiple: false, base64: false });
  const a = r.canceled ? undefined : r.assets[0];
  if (!a?.file) return null;
  try {
    return { nome: a.name, bytes: new Uint8Array(await a.file.arrayBuffer()) };
  } finally {
    URL.revokeObjectURL(a.uri);
  }
}
