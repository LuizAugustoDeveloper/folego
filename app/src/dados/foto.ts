import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { descartar } from './arquivo';

export class SemCamera extends Error {
  constructor() { super('Para fotografar, libere a câmera para o Fôlego nos ajustes do aparelho.'); }
}

/**
 * Abre a câmera ou a galeria e devolve um JPEG em base64, pequeno mas legível; null se a pessoa desistir.
 * Regravar a imagem também tira dela o lugar e o aparelho em que foi feita.
 */
export async function pegarFoto(de: 'camera' | 'galeria'): Promise<string | null> {
  if (de === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new SemCamera();
  const abrir = de === 'camera' ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const r = await abrir({ mediaTypes: ['images'], quality: 1, exif: false });
  const original = r.canceled ? undefined : r.assets[0];
  if (!original) return null;
  const contexto = ImageManipulator.manipulate(original.uri, { maxWidth: 1200, maxHeight: 2400 });
  try {
    const pronta = await contexto.renderAsync();
    try {
      const jpeg = await pronta.saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
      descartar(jpeg.uri);
      if (!jpeg.base64) throw new Error('A foto veio vazia.');
      return jpeg.base64;
    } finally { pronta.release(); }
  } finally {
    contexto.release();
    descartar(original.uri);
  }
}
