// Deploy Preview must never silently fall back to Production or to the
// Express /api path. Netlify UI variables override netlify.toml, so an
// empty/missing UI value previously produced a bundle with no Apps Script
// URL and no legacy auth mode, crashing after Ctrl+F5. When (and only
// when) the build is the verified isolated preview, pin the TEST backend.
export const VERIFIED_TEST_BACKEND_URL =
  "https://script.google.com/macros/s/AKfycbzVtehPtdPfwNEy-A_Raz_cul3NSLHRf_CjTaJA0O1urhueo_5cIW2jsCK3O-GAjQfS/exec";

const PINNED_KEYS = new Set([
  "VITE_LEGACY_AUTH_API_URL",
  "VITE_APPS_SCRIPT_API_URL",
  "VITE_PERSISTENCE_API_URL",
]);

export function resolvePreviewEnv(
  env: Record<string, string | undefined>,
  key: string,
): string {
  const value = String(env[key] || "").trim();
  const verifiedPreview =
    env.VITE_DEPLOY_CONTEXT === "deploy-preview" &&
    env.VITE_BACKEND_ISOLATION === "verified-test";
  if (!verifiedPreview) return value;
  if (key === "VITE_AUTH_MODE") return "legacy_apps_script";
  if (PINNED_KEYS.has(key)) return VERIFIED_TEST_BACKEND_URL;
  return value;
}

export const previewEnvValue = (key: string): string =>
  resolvePreviewEnv(((import.meta as any).env || {}) as Record<string, string | undefined>, key);
