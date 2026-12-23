import { expect, it } from 'vitest';
import { formatBytes } from '../shared/formatBytes';

it('formata tamanhos de arquivo', () => {
  expect([0, 512, 1536, 5 * 1024 ** 3].map(formatBytes)).toEqual(['0 B', '512 B', '1,5 KB', '5 GB']);
});
