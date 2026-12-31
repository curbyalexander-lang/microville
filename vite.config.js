import { rmSync } from 'node:fs';
import { defineConfig } from 'vite';

// GitHub Pages serves the top level of the main branch, so the finished site
// is built there: index.html, icon.svg and assets/. Edit web/, never those.
const here = import.meta.dirname;

export default defineConfig(({ command, mode }) => {
  const live = command === 'build' && mode !== 'emulator';
  if (live) rmSync(`${here}/assets`, { recursive: true, force: true });
  return {
    root: `${here}/web`,
    base: './', // works at github.io/microville/ and anywhere else
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    build: { outDir: live ? here : `${here}/dist-e2e`, emptyOutDir: !live, target: 'es2022', chunkSizeWarningLimit: 900 },
  };
});
