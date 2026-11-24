import { defineConfig } from '@anthonypena/tsup-config';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    basic: 'src/basic.ts',
    clone: 'src/clone.ts',
    equality: 'src/equality.ts',
    predicates: 'src/predicates.ts',
  },
});
