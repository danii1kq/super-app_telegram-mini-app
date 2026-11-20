import config from './vite.config.ts';

export default {
  ...config,
  define: {
    ...config.define,
    'import.meta.env.VITE_STORY_SIMULATION': JSON.stringify('1'),
  },
  server: {
    ...config.server,
    host: '127.0.0.1',
    port: 5185,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8099' },
  },
};
