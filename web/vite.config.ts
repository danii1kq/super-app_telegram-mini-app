import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';

// The version lives in package.json only: the profile reads it from here, so a
// bump cannot leave the screen showing an old number.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
      '/bot': 'http://localhost:8080',
      // Docgen is a separate service; in production Caddy routes this path.
      '/docgen': 'http://localhost:8081',
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
