import { useState } from 'react';
import { Image, Platform, Pressable, View } from 'react-native';
import { loja, useFolego } from '../contexto';
import { pegarFoto, SemCamera } from '../dados/foto';
import { Camera, Eye, Image as Galeria, Trash2 } from './icones';
import { Botao, Cartao, Texto } from './kit';

// O navegador do celular já pergunta "câmera ou fotos?"; no app são dois botões.
const web = Platform.OS === 'web';

/** Abre a câmera e cuida dos avisos. Devolve null se a pessoa desistiu ou não deu certo. */
export function usePegarFoto() {
  const { avisar } = useFolego();
  const [ocupado, setOcupado] = useState(false);
  const pegar = async (de: 'camera' | 'galeria' = web ? 'galeria' : 'camera'): Promise<string | null> => {
    setOcupado(true);
    try {
      return await pegarFoto(de);
    } catch (e) {
      avisar(e instanceof SemCamera ? e.message : 'Não consegui usar esta foto. Tente outra.');
      return null;
    } finally {
      setOcupado(false);
    }
  };
  return { pegar, ocupado };
}

// A foto tirada no atalho do início, a caminho da tela de lançar (grande demais para ir no endereço).
let emMaos: string | null = null;
export const levarFoto = (imagem: string | null) => { emMaos = imagem; };
export const fotoEmMaos = () => emMaos;

/** Comprovante de uma compra: `nova` é a foto ainda não salva; `guardada`, o id da que já existe. */
export function CampoFoto({ nova, guardada, onNova, onTirar }: {
  nova: string | null; guardada?: string | null; onNova: (imagem: string) => void; onTirar: () => void;
}) {
  const { cores, avisar } = useFolego();
  const { pegar, ocupado } = usePegarFoto();
  const [aberta, setAberta] = useState<{ id: string; imagem: string } | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [grande, setGrande] = useState(false);
  const imagem = nova ?? (aberta && aberta.id === guardada ? aberta.imagem : null);

  const trocar = async (de?: 'camera' | 'galeria') => {
    const f = await pegar(de);
    if (f) onNova(f);
  };
  const abrir = async () => {
    setBuscando(true);
    try {
      setAberta({ id: guardada!, imagem: await loja.foto(guardada!) });
    } catch {
      avisar('A foto não está disponível agora. Confira a internet e tente de novo.');
    } finally {
      setBuscando(false);
    }
  };

  if (!nova && !guardada) {
    return (
      <View style={{ gap: 8 }}>
        <Botao tipo="suave" icone={Camera} titulo={web ? 'Adicionar foto do comprovante' : 'Fotografar o comprovante'} ocupado={ocupado} onPress={() => void trocar()} />
        {!web && <Botao tipo="texto" icone={Galeria} titulo="Escolher das minhas fotos" desligado={ocupado} onPress={() => void trocar('galeria')} />}
      </View>
    );
  }
  return (
    <Cartao>
      <Texto tipo="forte">Comprovante</Texto>
      {imagem ? (
        <Pressable role="button" aria-label={grande ? 'Diminuir a foto do comprovante' : 'Ampliar a foto do comprovante'} onPress={() => setGrande(!grande)}>
          <Image
            source={{ uri: `data:image/jpeg;base64,${imagem}` }} resizeMode="contain" alt="Foto do comprovante"
            style={{ width: '100%', height: grande ? 560 : 200, borderRadius: 12, backgroundColor: cores.fundo }}
          />
        </Pressable>
      ) : (
        <Botao tipo="suave" icone={Eye} titulo="Ver a foto" ocupado={buscando} onPress={() => void abrir()} />
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <View style={{ flexGrow: 1 }}><Botao tipo="texto" icone={Camera} titulo="Trocar" ocupado={ocupado} onPress={() => void trocar()} /></View>
        <View style={{ flexGrow: 1 }}><Botao tipo="texto" icone={Trash2} titulo="Remover foto" desligado={ocupado} onPress={onTirar} /></View>
      </View>
    </Cartao>
  );
}
