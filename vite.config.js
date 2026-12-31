import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // works at github.io/microville/ and anywhere else
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
