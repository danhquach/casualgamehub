import react from '@vitejs/plugin-react';
import { DEFAULT_SERVER_PORT, HEALTH_PATH, SOCKET_PATH } from '@hub/protocol';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      [HEALTH_PATH]: `http://localhost:${DEFAULT_SERVER_PORT}`,
      [SOCKET_PATH]: { target: `http://localhost:${DEFAULT_SERVER_PORT}`, ws: true },
    },
  },
});
