import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { addNetworkStateListener } from 'expo-network';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, useColorScheme } from 'react-native';
import { Api } from './dados/api';
import { Loja } from './dados/loja';
import { cofre, criarBanco, lerServidor } from './dados/plataforma';
import { montarVisao, type Visao } from './dominio/consultas';
import { hojeLocal } from './dominio/datas';
import { reais, reaisInteiros } from './dominio/dinheiro';
import { usarAleatorios } from './dominio/ids';
import type { Foto } from './dados/banco';
import type { Alteracao } from './dominio/tipos';
import { claro, escuro, type Cores } from './ui/tema';

usarAleatorios((n) => Crypto.getRandomBytes(n));

export const api = new Api('', cofre);
export const loja = new Loja(api, criarBanco());

export type Tema = 'sistema' | 'claro' | 'escuro';

interface Aviso {
  chave: number;
  texto: string;
  desfazer?: () => void;
}

interface Contexto {
  cores: Cores;
  noEscuro: boolean;
  tema: Tema;
  mudarTema(t: Tema): void;
  oculto: boolean;
  alternarOculto(): void;
  hoje: string;
  aviso: Aviso | null;
  avisar(texto: string, desfazer?: () => void): void;
  dispensarAviso(): void;
}

const Ctx = createContext<Contexto | null>(null);

export function Provedor({ children }: { children: ReactNode }) {
  const sistema = useColorScheme();
  const [tema, setTema] = useState<Tema>('sistema');
  const [oculto, setOculto] = useState(false);
  const [pronto, setPronto] = useState(false);
  const [hoje, setHoje] = useState(hojeLocal());
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const prazo = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    void (async () => {
      const [t, o] = await Promise.all([AsyncStorage.getItem('folego.tema'), AsyncStorage.getItem('folego.oculto')]);
      if (t === 'claro' || t === 'escuro') setTema(t);
      setOculto(o === '1');
      // Só mostra a tela depois de saber se é para esconder os valores.
      setPronto(true);
      api.base = await lerServidor();
      await loja.iniciar();
    })();
    const atualizar = () => {
      setHoje(hojeLocal());
      if (loja.estado.fase === 'dentro') void loja.sincronizar();
    };
    const relogio = setInterval(atualizar, 60_000);
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') atualizar(); });
    const rede = addNetworkStateListener((s) => { if (s.isConnected) atualizar(); });
    return () => { clearInterval(relogio); app.remove(); rede.remove(); };
  }, []);

  const dispensarAviso = useCallback(() => setAviso(null), []);
  const avisar = useCallback((texto: string, desfazer?: () => void) => {
    clearTimeout(prazo.current);
    setAviso({ chave: Date.now(), texto, ...(desfazer ? { desfazer } : {}) });
    prazo.current = setTimeout(() => setAviso(null), desfazer ? 8000 : 4000);
  }, []);

  const noEscuro = tema === 'escuro' || (tema === 'sistema' && sistema === 'dark');
  const valor = useMemo<Contexto>(() => ({
    cores: noEscuro ? escuro : claro, noEscuro, tema, oculto, hoje, aviso, avisar, dispensarAviso,
    mudarTema: (t) => { setTema(t); void AsyncStorage.setItem('folego.tema', t); },
    alternarOculto: () => { setOculto(!oculto); void AsyncStorage.setItem('folego.oculto', oculto ? '0' : '1'); },
  }), [noEscuro, tema, oculto, hoje, aviso, avisar, dispensarAviso]);

  return <Ctx.Provider value={valor}>{pronto ? children : null}</Ctx.Provider>;
}

export function useFolego(): Contexto {
  const c = useContext(Ctx);
  if (!c) throw new Error('Falta o Provedor.');
  return c;
}

export const useEstado = () => useSyncExternalStore(loja.ouvir, loja.ler, loja.ler);

const VisaoCtx = createContext<Visao | null>(null);

/** Calcula uma vez por mudança e reparte com todas as telas. */
export function ProvedorVisao({ children }: { children: ReactNode }) {
  const { dados } = useEstado();
  const { hoje } = useFolego();
  const visao = useMemo(() => montarVisao(dados, hoje), [dados, hoje]);
  return <VisaoCtx.Provider value={visao}>{children}</VisaoCtx.Provider>;
}

export function useVisao(): Visao {
  const v = useContext(VisaoCtx);
  if (!v) throw new Error('Falta o ProvedorVisao.');
  return v;
}

/** Formata dinheiro respeitando o modo privacidade. */
export function useValor() {
  const { oculto } = useFolego();
  return useMemo(() => ({
    cheio: (c: number, sinal = false) => (oculto ? 'R$ ••••' : reais(c, { sinal })),
    inteiro: (c: number) => (oculto ? 'R$ ••••' : reaisInteiros(c)),
  }), [oculto]);
}

/** Grava e avisa; se o aparelho não conseguir guardar, diz isso em vez de fingir que deu certo. */
export function useGravar() {
  const { avisar } = useFolego();
  return useCallback(async (alteracoes: Alteracao[], texto?: string, desfazer?: Alteracao[], foto?: Foto | null): Promise<boolean> => {
    try {
      await loja.gravar(alteracoes, foto);
      if (texto) avisar(texto, desfazer && (() => { void loja.gravar(desfazer).then(() => avisar('Desfeito.')); }));
      return true;
    } catch {
      avisar('Não consegui guardar neste aparelho. Tente de novo.');
      return false;
    }
  }, [avisar]);
}
