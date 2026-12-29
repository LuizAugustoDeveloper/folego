// expo-crypto entra por aqui (ver dados/loja.ts); nos testes vale o Web Crypto do Node.
let aleatorios = (n: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(n));
export const usarAleatorios = (f: (n: number) => Uint8Array) => { aleatorios = f; };

const formatar = (b: Uint8Array): string => {
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/** UUID v7: começa pelo horário, então fica em ordem de criação no banco. */
export function novoId(agora = Date.now()): string {
  const b = aleatorios(16);
  for (let i = 0; i < 6; i++) b[i] = Math.floor(agora / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  return formatar(b);
}

/** O mesmo id sempre que a base e a chave forem as mesmas (UUID v8, FNV-1a em quatro variações). */
export function idDerivado(base: string, chave: string): string {
  const texto = `${base}/${chave}`;
  const b = new Uint8Array(16);
  for (let parte = 0; parte < 4; parte++) {
    let h = 0x811c9dc5 ^ Math.imul(parte + 1, 0x9e3779b1);
    for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
    // Mistura final do murmur3, para chaves parecidas ("2026-01", "2026-02") darem ids bem diferentes.
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    for (let i = 0; i < 4; i++) b[parte * 4 + i] = (h >>> (8 * i)) & 0xff;
  }
  b[6] = (b[6]! & 0x0f) | 0x80;
  b[8] = (b[8]! & 0x3f) | 0x80;
  return formatar(b);
}
