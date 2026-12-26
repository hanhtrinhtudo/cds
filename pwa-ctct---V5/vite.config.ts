import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const preview = process.env.CONTEXT === 'deploy-preview' ||
    process.env.VITE_DEPLOY_CONTEXT === 'deploy-preview';
  return {
    // The legacy clients call Apps Script directly, bypassing Netlify Functions.
    // Never embed inherited backend URLs in a preview bundle.
    ...(preview && { envPrefix: ['VITE_DEPLOY_CONTEXT', 'VITE_BACKEND_ISOLATION'] }),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
