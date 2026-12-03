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
    fs: {
      allow: ['./', '../shared/miniapp.ts', '../shared/fonts.css', '../shared/fonts', '../backend/internal/apps/skid/sections.json'].map(path =>
        fileURLToPath(new URL(path, import.meta.url))),
    },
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
    rollupOptions: {
      output: {
        // Vendor code changes once a release; app code changes every commit. Split
        // them so a returning visitor re-downloads only the part that moved.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-dom') || id.includes('/react/')) return 'react';
          if (id.includes('react-router')) return 'router';
          if (id.includes('@tanstack')) return 'query';
          return 'vendor';
        },
      },
    },
  },
});
