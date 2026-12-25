import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/app.ts'],
    format: ['esm'],
    target: 'es2022',
    platform: 'node',
    outDir: 'dist',
    clean: true,
    sourcemap: true,
    splitting: false,
    bundle: true,
    minify: false,
    shims: true,
    onSuccess: 'node scripts/copy-assets.mjs',
  },
]);
