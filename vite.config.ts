import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: env.VITE_BASE_PATH || './',
    test: {
      include: ['tests/**/*.test.ts'],
    },
    server: {
      port: 5173,
      strictPort: false,
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          // Rolldown (Vite 8) takes only the function form
          manualChunks(id: string) {
            if (id.includes('node_modules/three/')) return 'three';
            if (id.includes('node_modules/@dimforge/rapier3d-compat/')) return 'rapier';
            return undefined;
          },
        },
      },
    },
  };
});
