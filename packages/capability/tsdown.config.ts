import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  hash: false,
  clean: true,
  fixedExtension: false,
  sourcemap: true,
  treeshake: true,
  // Hermes / React Native friendly output: no Node-specific target or globals.
  target: 'es2022',
  platform: 'neutral',
  outDir: 'dist',
});
