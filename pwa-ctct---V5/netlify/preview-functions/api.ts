// Deploy Preview API proxy — fail-closed backend isolation.
//
// The preview may talk ONLY to the verified isolated TEST Apps Script
// deployment pinned in code below. Netlify UI variables override
// netlify.toml and context environment values may not reach the function
// runtime at all (health returned 503 BACKEND_ISOLATION_UNVERIFIED at
// HEAD 271377e despite CDS_PREVIEW_BACKEND_URL being declared in
// netlify.toml), so the pin — not the environment — is authoritative:
// a missing/empty configured value resolves to the pinned TEST backend,
// the exact pinned value is accepted, and ANY other configured value
// (wrong/unverified, including Production) keeps the API locked with
// 503 BACKEND_ISOLATION_UNVERIFIED. There is no Production fallback and
// no way to redirect the preview by configuration. The TEST deployment
// is backed by the separate spreadsheet
// PTKV3_AUTH_PHASE01_TEST_20261224 with synthetic accounts only; it does
// not contain the 574 real Production accounts.
const VERIFIED_TEST_BACKEND =
  "https://script.google.com/macros/s/AKfycbzVtehPtdPfwNEy-A_Raz_cul3NSLHRf_CjTaJA0O1urhueo_5cIW2jsCK3O-GAjQfS/exec";

type NetlifyEvent = {
  httpMethod: string;
  path: string;
  rawUrl?: string;
  headers?: Record<string, string>;
  body?: string | null;
  isBase64Encoded?: boolean;
};

function locked() {
  return {
    statusCode: 503,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
    body: JSON.stringify({
      ok: false,
      code: "BACKEND_ISOLATION_UNVERIFIED",
      error: "Chưa xác minh nguồn dữ liệu kiểm thử. API của bản xem trước đang tạm khóa.",
    }),
  };
}

export function resolvePreviewBackend(configured?: string): string | null {
  const value = String(configured ?? "").trim();
  // Missing/empty configuration uses the code-pinned verified TEST
  // backend; a present value must match the pin exactly or lock.
  if (value === "" || value === VERIFIED_TEST_BACKEND) return VERIFIED_TEST_BACKEND;
  return null;
}

export async function handler(event: NetlifyEvent) {
  const backend = resolvePreviewBackend(process.env.CDS_PREVIEW_BACKEND_URL);
  if (!backend) return locked();
  if (/\/ai\/(chat|status|preload|document-check|document-index|document-text|catalog-audit|document-status)/.test(String(event.path || ""))) {
    process.env.CONTEXT = "deploy-preview";
    process.env.CDS_PREVIEW_BACKEND_URL = backend;
    process.env.CDS_PREVIEW_CATALOG_URL = "https://script.google.com/macros/s/AKfycbwNiwcXOabEJQpfQ9XrTnfL5rolPg-Mq1wk-Gh4cUvEcVkAg25Be99YVyYfavsQgPz2/exec";
    const { handler: aiHandler } = await import("../functions/api");
    return aiHandler(event as any, null as any);
  }

  // Health probe used as isolation evidence: proves the preview API path
  // reaches the TEST backend end-to-end without exposing credentials.
  const path = String(event.path || "");
  const isHealth = /\/(system\/health|health)\/?$/.test(path);
  const body = isHealth
    ? JSON.stringify({ action: "system.health" })
    : event.body
      ? Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8").toString("utf8")
      : JSON.stringify({ action: "system.health" });

  try {
    const upstream = await fetch(backend, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=utf-8" },
      body,
      redirect: "follow",
      signal: AbortSignal.timeout(25_000),
    });
    const text = await upstream.text();
    return {
      statusCode: upstream.ok ? 200 : 502,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-cds-preview-backend": "apps-script-test-isolated",
      },
      body: text,
    };
  } catch {
    return {
      statusCode: 502,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
      body: JSON.stringify({
        ok: false,
        code: "TEST_BACKEND_UNREACHABLE",
        error: "Không kết nối được backend kiểm thử cách ly.",
      }),
    };
  }
}
