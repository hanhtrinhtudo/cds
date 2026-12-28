// WP-06 FIX-05 business-performance measurement (dev-only, local).
//
// 5 runs per scenario, median/min/max reported. Layers are separated:
//   frontend  = real imported derive/aggregate utils on synthetic data
//               sized like production (23 bài/12 bắt buộc, 574 người);
//   api       = real apiClient.get over a stubbed fetch (no network);
//   upstream  = the stub's injected latency, measured on its own so
//               client overhead = api total - upstream mock.
// Baseline c748a86 archive (/tmp/cds-baseline.zip, /tmp/cds-c748a86.zip)
// no longer exists locally, so no baseline delta is claimed here;
// PERF-01 bundle numbers in docs/wp06-acceptance-matrix.md stand.
// Limits: Node on this VM, synthetic data, mock upstream -- these are
// regression-smoke numbers, NOT real-network/Apps Script/Preview
// business latency, and localhost static serving is not used at all.
//
// Run: npx tsx scripts/wp06-perf-local.mts
const storage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) },
});
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: (globalThis as any).localStorage });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://app.example" } });

const { dedupeTopics, requiredTopicProgress } = await import("../src/utils/learnerHome");
const { normalizeSearchText } = await import("../src/utils/display");
const { aggregatePracticeEvents } = await import("../src/utils/practiceStats");
const { learningLoadDisplay, successState } = await import("../src/utils/loadState");
const { apiClient, clearApiCache } = await import("../src/services/apiClient");

const RUNS = 5;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const report = (name: string, layer: string, xs: number[], unit = "ms") =>
  console.log(`${name} [${layer}] median=${median(xs).toFixed(3)}${unit} min=${Math.min(...xs).toFixed(3)} max=${Math.max(...xs).toFixed(3)} runs=[${xs.map(x => x.toFixed(2)).join(", ")}]`);

// Synthetic production-sized data.
const topics = Array.from({ length: 23 }, (_, i) => ({
  id: `topic_${i}`, title: `Bài học chính trị số ${i + 1}`, description: "Nội dung giáo dục chính trị",
  category: "Chính trị", tags: ["câu hỏi"], required: i < 12, editorialStatus: "published",
}));
const progressByTopic = new Map(topics.map((t, i) => [t.id, { status: i < 3 ? "COMPLETED" : "NOT_STARTED" }]));
const practiceEvents = Array.from({ length: 574 * 6 }, (_, i) => ({
  id: `att_${i}`, userId: `learner_${i % 574}`, topicId: `topic_${i % 23}`,
  score: i % 11, eventType: "QUIZ_SUBMIT", submittedAt: "2026-12-20T08:00:00.000Z", kind: "practice",
}));

// FE-1: Học tập list derive (dedupe + search filter + required progress
// + load display), 200 iterations per run, reported per iteration.
{
  const xs: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) {
      const list = dedupeTopics(topics as any).filter((t: any) =>
        normalizeSearchText(`${t.title} ${t.description} ${t.category}`).includes("chinh tri"));
      requiredTopicProgress(list, progressByTopic);
      learningLoadDisplay([successState(topics), successState([] as any[])], list.length);
    }
    xs.push((performance.now() - t0) / 200);
  }
  report("FE-1 learning-list derive (23 bài)", "frontend", xs);
}
// FE-2: practice aggregate over 574 learners x 6 attempts.
{
  const xs: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const t0 = performance.now();
    const agg = aggregatePracticeEvents(practiceEvents as any);
    if (agg.count !== practiceEvents.length) throw new Error("aggregate count mismatch");
    xs.push(performance.now() - t0);
  }
  report("FE-2 practice aggregate (574 người x 6 lượt)", "frontend", xs);
}
// API + upstream: stubbed fetch with 30ms injected upstream latency and
// a topics-sized payload; unique endpoint per run (no cache), then a
// repeat call for the cache path.
const UPSTREAM_MS = 30;
const payload = JSON.stringify({ topics, progress: [...progressByTopic.values()] });
let fetchCalls = 0;
globalThis.fetch = (async () => {
  fetchCalls++;
  await new Promise(r => setTimeout(r, UPSTREAM_MS));
  return new Response(payload, { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;
apiClient.setAuthToken("synthetic-token-perf");
{
  const upstream: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const t0 = performance.now();
    await (globalThis.fetch as any)("/mock");
    upstream.push(performance.now() - t0);
  }
  report("UP-1 mock upstream latency (injected 30ms)", "upstream-mock", upstream);
  const totals: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    clearApiCache();
    const t0 = performance.now();
    const data: any = await apiClient.get(`/api/perf/topics?run=${run}`);
    if (data.topics.length !== 23) throw new Error("payload mismatch");
    totals.push(performance.now() - t0);
  }
  report("API-1 apiClient.get topics (uncached)", "api+upstream", totals);
  report("API-1 client overhead (total - upstream median)", "api-client",
    totals.map(x => x - median(upstream)));
  const cached: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const t0 = performance.now();
    await apiClient.get("/api/perf/topics?run=4");
    cached.push(performance.now() - t0);
  }
  report(`API-2 apiClient.get repeat same endpoint (fetchCalls=${fetchCalls}, no client cache hit at this layer)`, "api+upstream", cached);
}
console.log("LIMIT: synthetic data + mock upstream on local Node; no baseline archive present; not real-network/Preview latency.");
