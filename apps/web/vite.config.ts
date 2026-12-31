import react from '@vitejs/plugin-react';
import { DEFAULT_SERVER_PORT, SOCKET_PATH } from '@hub/protocol';
import { defineConfig } from 'vite';

export default defineConfig(({ command, isPreview }) => ({
  // Where GitHub Pages serves this repository.
  base: command === 'build' || isPreview ? '/casualgamehub/' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      [SOCKET_PATH]: { target: `http://localhost:${DEFAULT_SERVER_PORT}`, ws: true },
    },
  },
}));
