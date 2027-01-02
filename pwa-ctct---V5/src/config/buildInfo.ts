// Build stamp injected by Vite at build time (vite.config.ts `define`).
// Netlify exposes COMMIT_REF / DEPLOY_ID / CONTEXT to the build command;
// vite.config.ts maps them into these constants so the Preview bundle and
// the WP-06 verifier manifest always carry the exact HEAD that was built,
// never a hardcoded baseline SHA. Outside a Vite build (unit tests) the
// globals are undefined and the stamp resolves to empty/local values.
declare const __CDS_COMMIT_REF__: string | undefined;
declare const __CDS_APP_VERSION__: string | undefined;
declare const __CDS_DEPLOY_ID__: string | undefined;
declare const __CDS_BUILD_CONTEXT__: string | undefined;

const injected = (value: string | undefined): string =>
  typeof value === "string" ? value.trim() : "";

export interface BuildInfo {
  commitRef: string;
  appVersion: string;
  deployId: string;
  buildContext: string;
}

export const BUILD_INFO: BuildInfo = {
  commitRef: injected(typeof __CDS_COMMIT_REF__ !== "undefined" ? __CDS_COMMIT_REF__ : undefined),
  appVersion: injected(typeof __CDS_APP_VERSION__ !== "undefined" ? __CDS_APP_VERSION__ : undefined),
  deployId: injected(typeof __CDS_DEPLOY_ID__ !== "undefined" ? __CDS_DEPLOY_ID__ : undefined),
  buildContext: injected(typeof __CDS_BUILD_CONTEXT__ !== "undefined" ? __CDS_BUILD_CONTEXT__ : undefined),
};
