import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: here + 'dist',
    emptyOutDir: true,
    lib: {
      entry: here + 'web/main.tsx',
      name: 'CompagnonContinuityPOC',
      formats: ['iife'],
      fileName: () => 'poc.js',
      cssFileName: 'poc',
    },
  },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
});
