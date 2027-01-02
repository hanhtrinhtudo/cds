// Fail-closed backend selection. Netlify UI variables override
// netlify.toml, so a missing/wrong/unverified marker must never fall back
// to whatever (Production) values happen to be configured:
//   deploy-preview + verified-test -> pin TEST/catalog, block the rest
//   production + no isolation claim -> configured values pass through
//   anything else (missing/wrong/unverified/conflicting markers, unknown
//   context, unclassified source key) -> data sources and auth mode are
//   blocked (""); only non-source display hints pass. Production is
//   therefore explicit: netlify.toml sets VITE_DEPLOY_CONTEXT=production
//   for the production context, and no isolation marker may leak into it.
// WP-06 FIX-07: the TEST/catalog pins exist ONLY in a deploy-preview
// build. Vite statically replaces import.meta.env.VITE_DEPLOY_CONTEXT at
// build time, so a production (or branch-deploy / context-less) bundle
// dead-code-eliminates both endpoint literals — the TEST endpoint cannot
// leak into a Production candidate artifact, and a leaked isolation
// marker there resolves pinned sources to "" (blocked), never to TEST.
// This adds no new configuration dependency: resolvePreviewEnv already
// requires exactly this context marker in the bundle before pinning.
// Outside Vite (tsx unit tests) import.meta.env is undefined and both
// pins are "" — tests that need pin values pass synthetic pins to
// resolvePreviewEnv or verify the real bundles (wp06-release-gates).
const IS_DEPLOY_PREVIEW_BUILD =
  (import.meta as any).env?.VITE_DEPLOY_CONTEXT === "deploy-preview";
export const VERIFIED_TEST_BACKEND_URL = IS_DEPLOY_PREVIEW_BUILD
  ? "https://script.google.com/macros/s/AKfycbzVtehPtdPfwNEy-A_Raz_cul3NSLHRf_CjTaJA0O1urhueo_5cIW2jsCK3O-GAjQfS/exec"
  : "";
// Read-only materials catalog configured for Deploy Previews (Học tập
// deployment, distinct from Production's). The 966d779 bundle baked no
// VITE_LEARNING_API_URL/MATERIALS value at all, so getTopics() threw, the catalog
// was empty and Admin mandatory denominator collapsed to the single
// published lesson (List 0%, Quality 0/1). Pin it like auth/persistence;
// any other configured value is ignored on verified preview (fail-closed).
export const VERIFIED_PREVIEW_CATALOG_URL = IS_DEPLOY_PREVIEW_BUILD
  ? "https://script.google.com/macros/s/AKfycbwNiwcXOabEJQpfQ9XrTnfL5rolPg-Mq1wk-Gh4cUvEcVkAg25Be99YVyYfavsQgPz2/exec"
  : "";
// WP-06: Preview gọi đúng hai backend TEST độc lập đã deploy (Kiểm tra /
// Thi thử startAttempt phía máy chủ), không còn ghim luồng thi vào backend
// Auth TEST và không bao giờ gọi Production. Literal chỉ tồn tại trong
// build deploy-preview; Production dead-code-eliminate cả hai.
export const VERIFIED_TEST_OFFICIAL_EXAM_URL = IS_DEPLOY_PREVIEW_BUILD
  ? "https://script.google.com/macros/s/AKfycbw71CoTwRDRH19Rw8JEqj6sDMP_w9tlzLiLR6UrpVT_EE_ntZq5HZpAz0WFDLEyVRn7/exec"
  : "";
export const VERIFIED_TEST_MOCK_EXAM_URL = IS_DEPLOY_PREVIEW_BUILD
  ? "https://script.google.com/macros/s/AKfycbyDFGlBYHZqlzhNDQltcr4khIVubici_DwLNSpLn5o5ittONoGVs-FmZQyef-GzTupfkA/exec"
  : "";
const CATALOG_KEYS = new Set(["VITE_LEARNING_API_URL", "VITE_MATERIALS_API_URL"]);

const PINNED_KEYS = new Set([
  "VITE_LEGACY_AUTH_API_URL",
  "VITE_APPS_SCRIPT_API_URL",
  "VITE_PERSISTENCE_API_URL",
  // WP-06: official/mock exam sources route to their own pinned TEST
  // Apps Script deployments (startAttempt/submit server-graded). They are
  // never the Production exam/mock deployments, and the Drive bank folder
  // ids below stay blocked so no Production bank file can be selected.
  "VITE_EXAM_API_URL",
  "VITE_MOCK_EXAM_API_URL",
  "VITE_TRY_EXAM_API_URL",
  // WP-04 DISC-02: news/policy route to the same pinned TEST Apps Script,
  // which serves listNews/searchDocs from approved official RSS feeds
  // (Báo điện tử Chính phủ, Báo Nhân Dân, VnExpress Thời sự). The
  // configured (Production) news deployment is never used on Preview;
  // the legacy news/policy/CDS keys below stay blocked.
  "VITE_NEWS_API_URL",
]);
// Sources with no isolated TEST counterpart stay disabled on preview even
// if a Netlify UI variable reappears. This registry is intentionally
// exhaustive for browser-visible data-source variables: adding a VITE_*
// source without classifying it here fails scripts/wp02-ac.test.mts.
const BLOCKED_KEYS = new Set([
  "VITE_API_BASE_URL",
  "VITE_LEGACY_NEWS_API_URL", "VITE_LEGACY_POLICY_API_URL",
  "VITE_LEGACY_MATERIALS_API_URL", "VITE_RANKING_API_URL", "VITE_RESULTS_API_URL",
  "VITE_AI_GATEWAY_URL", "VITE_LEGACY_CDS_API_URL",
  // Drive folder identifiers select production content just as surely as a
  // URL does, so they are blocked rather than merely documented.
  "VITE_BANKS_FOLDER_ID", "VITE_MATERIALS_FOLDER_ID", "VITE_UPLOAD_FOLDER_ID",
  "VITE_BANK_DQTV", "VITE_BANK_LLTT",
]);

export type DataSourcePreviewPolicy = "pinned-test" | "pinned-catalog" | "blocked" | "non-source";
export const DATA_SOURCE_PREVIEW_POLICIES: Readonly<Record<string, DataSourcePreviewPolicy>> = Object.freeze({
  ...Object.fromEntries([...PINNED_KEYS].map(key => [key, "pinned-test" as const])),
  ...Object.fromEntries([...CATALOG_KEYS].map(key => [key, "pinned-catalog" as const])),
  ...Object.fromEntries([...BLOCKED_KEYS].map(key => [key, "blocked" as const])),
  // Mode/context and display hints do not select a backend by themselves.
  VITE_AUTH_MODE: "non-source",
  VITE_BACKEND_ISOLATION: "non-source",
  VITE_DEPLOY_CONTEXT: "non-source",
  VITE_APP_VERSION: "non-source",
  VITE_AI_PROVIDER: "non-source",
  VITE_AI_MODEL: "non-source",
});

export interface PreviewBackendPins {
  testBackendUrl: string; previewCatalogUrl: string;
  officialExamUrl?: string; mockExamUrl?: string;
}

export function resolvePreviewEnv(
  env: Record<string, string | undefined>,
  key: string,
  pins: PreviewBackendPins = {
    testBackendUrl: VERIFIED_TEST_BACKEND_URL,
    previewCatalogUrl: VERIFIED_PREVIEW_CATALOG_URL,
    officialExamUrl: VERIFIED_TEST_OFFICIAL_EXAM_URL,
    mockExamUrl: VERIFIED_TEST_MOCK_EXAM_URL,
  },
): string {
  const value = String(env[key] || "").trim();
  const context = String(env.VITE_DEPLOY_CONTEXT || "").trim();
  const isolation = String(env.VITE_BACKEND_ISOLATION || "").trim();
  if (context === "deploy-preview" && isolation === "verified-test") {
    if (key === "VITE_AUTH_MODE") return "legacy_apps_script";
    if (key === "VITE_EXAM_API_URL") return pins.officialExamUrl ?? pins.testBackendUrl;
    if (key === "VITE_MOCK_EXAM_API_URL" || key === "VITE_TRY_EXAM_API_URL")
      return pins.mockExamUrl ?? pins.testBackendUrl;
    if (PINNED_KEYS.has(key)) return pins.testBackendUrl;
    if (CATALOG_KEYS.has(key)) return pins.previewCatalogUrl;
    if (BLOCKED_KEYS.has(key)) return "";
    // Unclassified keys fail closed too; only known non-source hints pass.
    return DATA_SOURCE_PREVIEW_POLICIES[key] === "non-source" ? value : "";
  }
  if (context === "production" && isolation === "") return value;
  // Missing/wrong/unverified/conflicting markers: never the configured
  // (possibly Production) value. Display hints select no backend.
  if (key !== "VITE_AUTH_MODE" && DATA_SOURCE_PREVIEW_POLICIES[key] === "non-source") return value;
  return "";
}

export function isVerifiedTestPreview(env: Record<string,string|undefined> = ((import.meta as any).env||{})): boolean { return String(env.VITE_DEPLOY_CONTEXT||"").trim()==="deploy-preview" && String(env.VITE_BACKEND_ISOLATION||"").trim()==="verified-test"; }
export const previewEnvValue = (key: string): string =>
  resolvePreviewEnv(((import.meta as any).env || {}) as Record<string, string | undefined>, key);

/** Environment a lesson-file backend must report. Anything other than a
 * verified TEST preview or explicit Production has no expected environment,
 * so lesson-file upload/download fail closed instead of trusting whichever
 * backend answered. */
export function expectedLessonFileEnvironment(
  env: Record<string, string | undefined>,
): "test" | "production" | "" {
  const context = String(env.VITE_DEPLOY_CONTEXT || "").trim();
  const isolation = String(env.VITE_BACKEND_ISOLATION || "").trim();
  if (context === "deploy-preview" && isolation === "verified-test") return "test";
  if (context === "production" && isolation === "") return "production";
  return "";
}
