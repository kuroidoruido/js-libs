import { defineConfig } from '@anthonypena/tsup-config';

export default defineConfig({
  format: ['cjs'],
  splitting: false,
  entry: {
    index: 'src/index.ts',
    'configs/index': 'src/configs/index.ts',
  },
});
