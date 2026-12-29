import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync } from 'expo-sqlite';
import type { Cofre } from './api';
import type { Banco } from './banco';
import { BancoSqlite, type Sqlite } from './bancoSqlite';

// Versão do celular; a da web está em plataforma.web.ts.
const CHAVE = 'folego.renovacao';
const SERVIDOR = 'folego.servidor';

export const cofre: Cofre = {
  web: false,
  ler: () => SecureStore.getItemAsync(CHAVE),
  guardar: (t) => (t
    ? SecureStore.setItemAsync(CHAVE, t, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY })
    : SecureStore.deleteItemAsync(CHAVE)),
};

export const criarBanco = (): Banco => new BancoSqlite(() => openDatabaseAsync('folego.db') as Promise<Sqlite>);

export const escolheServidor = true;
export const lerServidor = async () =>
  (await AsyncStorage.getItem(SERVIDOR)) ?? process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:5095';
export const guardarServidor = (url: string) => AsyncStorage.setItem(SERVIDOR, url);
