import type { Cofre } from './api';
import type { Banco } from './banco';
import { BancoWeb } from './bancoWeb';

// O token de renovação fica no cookie HttpOnly; aqui não há nada para guardar.
export const cofre: Cofre = { web: true, ler: async () => null, guardar: async () => undefined };

export const criarBanco = (): Banco => new BancoWeb(window.localStorage);

export const escolheServidor = false;
/** Publicado, o app e a API ficam no mesmo endereço. */
export const lerServidor = async () => process.env.EXPO_PUBLIC_API_URL ?? (__DEV__ ? 'http://localhost:5095' : '');
export const guardarServidor = async (_url: string) => undefined;
