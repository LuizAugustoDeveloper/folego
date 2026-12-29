import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

test('toda tela está declarada na raiz, dentro ou fora da proteção', () => {
  const app = path.join(import.meta.dirname, '..', 'src', 'app');
  const raiz = readFileSync(path.join(app, '_layout.tsx'), 'utf8');
  const telas = readdirSync(app, { recursive: true, encoding: 'utf8' })
    .map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.tsx') && !f.startsWith('(abas)') && f !== '_layout.tsx')
    .map((f) => f.replace('.tsx', ''));
  expect(telas.length).toBeGreaterThan(10);
  for (const t of telas) expect(raiz, t).toMatch(new RegExp(`['"]${t.replace(/[[\]]/g, '\\$&')}['"]`));
});
