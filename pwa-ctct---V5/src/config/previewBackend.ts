// Deploy Preview must never silently fall back to Production or to the
// Express /api path. Netlify UI variables override netlify.toml, so an
// empty/missing UI value previously produced a bundle with no Apps Script
// URL and no legacy auth mode, crashing after Ctrl+F5. When (and only
// when) the build is the verified isolated preview, pin the TEST backend.
export const VERIFIED_TEST_BACKEND_URL =
  "https://script.google.com/macros/s/AKfycbzVtehPtdPfwNEy-A_Raz_cul3NSLHRf_CjTaJA0O1urhueo_5cIW2jsCK3O-GAjQfS/exec";
// Read-only materials catalog configured for Deploy Previews (Học tập
// deployment, distinct from Production's). The 966d779 bundle baked no
// VITE_LEARNING/MATERIALS value at all, so getTopics() threw, the catalog
// was empty and Admin mandatory denominator collapsed to the single
// published lesson (List 0%, Quality 0/1). Pin it like auth/persistence;
// any other configured value is ignored on verified preview (fail-closed).
export const VERIFIED_PREVIEW_CATALOG_URL =
  "https://script.google.com/macros/s/AKfycbwNiwcXOabEJQpfQ9XrTnfL5rolPg-Mq1wk-Gh4cUvEcVkAg25Be99YVyYfavsQgPz2/exec";
const CATALOG_KEYS = new Set(["VITE_LEARNING_API_URL", "VITE_MATERIALS_API_URL"]);

const PINNED_KEYS = new Set([
  "VITE_LEGACY_AUTH_API_URL",
  "VITE_APPS_SCRIPT_API_URL",
  "VITE_PERSISTENCE_API_URL",
]);
// Sources with no isolated TEST counterpart stay disabled on preview even
// if a Netlify UI variable reappears.
const BLOCKED_KEYS = new Set([
  "VITE_EXAM_API_URL", "VITE_MOCK_EXAM_API_URL", "VITE_TRY_EXAM_API_URL",
  "VITE_NEWS_API_URL", "VITE_LEGACY_NEWS_API_URL", "VITE_LEGACY_POLICY_API_URL",
  "VITE_AI_GATEWAY_URL", "VITE_LEGACY_CDS_API_URL",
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
  if (CATALOG_KEYS.has(key)) return VERIFIED_PREVIEW_CATALOG_URL;
  if (BLOCKED_KEYS.has(key)) return "";
  return value;
}

export const previewEnvValue = (key: string): string =>
  resolvePreviewEnv(((import.meta as any).env || {}) as Record<string, string | undefined>, key);
