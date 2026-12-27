import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Real Smart HTTP integration tests spawn the system Git and a local
    // server; pure and fake-LegacyFS tests are unaffected by the higher cap.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
