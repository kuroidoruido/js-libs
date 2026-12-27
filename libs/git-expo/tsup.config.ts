import { defineConfig } from '@anthonypena/tsup-config';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    fs: 'src/fs.ts',
    git: 'src/git.ts',
  },
  external: [/^@anthonypena\/.*/],
  noExternal: [],
});
