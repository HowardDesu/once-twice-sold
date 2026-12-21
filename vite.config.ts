import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { modernArtWsPlugin } from './server/viteWsPlugin';

export default defineConfig({
  plugins: [react(), modernArtWsPlugin()],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
});
