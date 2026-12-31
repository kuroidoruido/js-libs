import { defineConfig } from '@anthonypena/tsup-config';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    expo: 'src/expo.ts',
  },
  external: [/^@anthonypena\/.*/],
  noExternal: [],
});
