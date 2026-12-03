import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: env.VITE_BASE_PATH || './',
    server: {
      port: 5173,
      strictPort: false,
    },
    build: {
      target: 'es2022',
    },
  };
});
