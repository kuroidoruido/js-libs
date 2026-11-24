import { defineConfig } from '@anthonypena/tsup-config';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'emitters/index': 'src/emitters/index.ts',
    'fetchers/index': 'src/fetchers/index.ts',
    triggers: 'src/triggers.ts',
  },
});
