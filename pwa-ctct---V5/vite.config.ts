import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {readFileSync} from 'fs';
import {defineConfig} from 'vite';

// Build stamp: Netlify build env provides COMMIT_REF (exact HEAD built),
// DEPLOY_ID and CONTEXT; GitHub Actions provides GITHUB_SHA. Inject them
// (plus the package version, overridable via VITE_APP_VERSION) as compile
// -time constants so the bundle/manifest always match the deployed HEAD
// instead of a hardcoded baseline. No secret is involved: commit SHA,
// deploy id and context are already public on the PR/Preview.
const pkg = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8'));
const commitRef = (process.env.COMMIT_REF || process.env.GITHUB_SHA || '').trim();
const appVersion = (process.env.VITE_APP_VERSION || '').trim()
  || (commitRef ? `${pkg.version}+${commitRef.slice(0, 7)}` : `${pkg.version}+local`);

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    define: {
      __CDS_COMMIT_REF__: JSON.stringify(commitRef),
      __CDS_APP_VERSION__: JSON.stringify(appVersion),
      __CDS_DEPLOY_ID__: JSON.stringify((process.env.DEPLOY_ID || '').trim()),
      __CDS_BUILD_CONTEXT__: JSON.stringify((process.env.CONTEXT || '').trim()),
    },
    build: { rollupOptions: { output: { manualChunks: (id: string) => /node_modules\/(react|react-dom|scheduler)\//.test(id) ? "vendor" : undefined } } },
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
