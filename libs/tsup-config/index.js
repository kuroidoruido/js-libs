/** @type {import('tsup').Options} */
export const baseConfig = {
  entry: ['src/index.ts'],
  splitting: true,
  sourcemap: true,
  format: ['esm'],
  clean: true,
  dts: true,
  bundle: true,
  noExternal: [/^@anthonypena\/.*/],
};

/** @param {import('tsup').Options} [overrides] @returns {import('tsup').Options} */
export function defineConfig(overrides = {}) {
  return { ...baseConfig, ...overrides };
}
