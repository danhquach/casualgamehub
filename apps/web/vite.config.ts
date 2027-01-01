import react from '@vitejs/plugin-react';
import { DEFAULT_SERVER_PORT, SOCKET_PATH } from '@hub/protocol';
import { defineConfig, type Plugin } from 'vite';

/**
 * What the built page may load and connect to, in case someone finds a way to put HTML into it.
 * GitHub Pages cannot send this as a header.
 */
function contentSecurityPolicy(serverUrl: string | undefined): Plugin {
  const server = serverUrl ? ` ${serverUrl.replace(/^http/, 'ws')}` : '';
  const content = [
    "default-src 'self'",
    `connect-src 'self'${server}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  const attrs = { 'http-equiv': 'Content-Security-Policy', content };
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs, injectTo: 'head-prepend' }],
  };
}

export default defineConfig(({ command, isPreview }) => ({
  // Where GitHub Pages serves this repository.
  base: command === 'build' || isPreview ? '/casualgamehub/' : '/',
  // The content security policy does not allow images inside of the styles.
  build: { assetsInlineLimit: 0 },
  plugins: [react(), contentSecurityPolicy(process.env.VITE_SERVER_URL)],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      [SOCKET_PATH]: { target: `http://localhost:${DEFAULT_SERVER_PORT}`, ws: true },
    },
  },
}));
