// WP-05 FINAL UI-F21 performance comparison under identical conditions.
// Usage:
//   node --experimental-strip-types scripts/wp05-perf-compare.mts \
//     --baseline-dist <dir> --final-dist <dir> [--runs 7] [--out file.json]
//
// Both builds are served from localhost in the same process/session and
// fetched interleaved (baseline, final, baseline, final, ...) after warmup,
// so machine drift affects both equally. It measures index + the JS/CSS
// assets index.html references (bytes + fetch time). This is a local static
// comparison only: it is NOT Preview/Apps Script latency and must be
// reported as such. Without a genuine baseline build directory the result
// is BLOCKED, never an inferred PASS.
import { createServer } from "node:http";
import { readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";

const args = process.argv.slice(2);
const argOf = (name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : "";
};
const baselineDir = argOf("--baseline-dist");
const finalDir = argOf("--final-dist") || "dist";
const runs = Math.max(5, Number(argOf("--runs")) || 7);
const outFile = argOf("--out");

const blocked = async (reason: string) => {
  const result = { status: "BLOCKED", criterion: "UI-F21", reason, baselineDir, finalDir, runs };
  console.log(JSON.stringify(result, null, 2));
  if (outFile) await writeFile(outFile, JSON.stringify(result, null, 2));
  process.exitCode = 2;
};

if (!baselineDir || !existsSync(join(baselineDir, "index.html"))) {
  await blocked("Thiếu thư mục build baseline thật (5124a67) để đo xen kẽ cùng điều kiện; không suy PASS từ số localhost của một bản.");
} else if (!existsSync(join(finalDir, "index.html"))) {
  await blocked(`Thiếu thư mục build final (${finalDir}/index.html); chạy npm run build trước.`);
} else {
  const mime: Record<string, string> = {
    ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
    ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
    ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2",
  };
  const serve = (root: string) => new Promise<{ port: number; close: () => void }>((resolve) => {
    const server = createServer(async (req, res) => {
      try {
        const path = normalize(decodeURIComponent((req.url || "/").split("?")[0]));
        const file = join(root, path === "/" ? "index.html" : path);
        if (!file.startsWith(normalize(root))) { res.writeHead(403).end(); return; }
        const body = await readFile(file);
        res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
        res.end(body);
      } catch { res.writeHead(404).end(); }
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as { port: number };
      resolve({ port: address.port, close: () => server.close() });
    });
  });

  const assetsOf = async (root: string): Promise<string[]> => {
    const html = await readFile(join(root, "index.html"), "utf8");
    const refs = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map(m => m[1]);
    return ["/", ...new Set(refs)];
  };
  const bytesOf = async (root: string, paths: string[]) => {
    let raw = 0; let gzip = 0;
    for (const path of paths) {
      const file = join(root, path === "/" ? "index.html" : path);
      const body = await readFile(file);
      raw += body.length;
      gzip += gzipSync(body, { level: 9 }).length;
      await stat(file);
    }
    return { raw, gzip };
  };
  const fetchAll = async (port: number, paths: string[]) => {
    const started = performance.now();
    for (const path of paths) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      if (!response.ok) throw new Error(`HTTP ${response.status} ${path}`);
      await response.arrayBuffer();
    }
    return performance.now() - started;
  };
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  const baselinePaths = await assetsOf(baselineDir);
  const finalPaths = await assetsOf(finalDir);
  const baselineServer = await serve(baselineDir);
  const finalServer = await serve(finalDir);
  try {
    // Warmup both, then interleave measured rounds in one session.
    await fetchAll(baselineServer.port, baselinePaths);
    await fetchAll(finalServer.port, finalPaths);
    const baselineTimes: number[] = [];
    const finalTimes: number[] = [];
    for (let round = 0; round < runs; round++) {
      baselineTimes.push(await fetchAll(baselineServer.port, baselinePaths));
      finalTimes.push(await fetchAll(finalServer.port, finalPaths));
    }
    const baselineBytes = await bytesOf(baselineDir, baselinePaths);
    const finalBytes = await bytesOf(finalDir, finalPaths);
    const baselineMedian = median(baselineTimes);
    const finalMedian = median(finalTimes);
    const result = {
      status: "MEASURED",
      criterion: "UI-F21",
      method: "localhost static index+JS+CSS, same process/session, interleaved rounds after warmup; not Preview/Apps Script latency",
      runs,
      baseline: { dir: baselineDir, assets: baselinePaths, timesMs: baselineTimes, medianMs: baselineMedian, bytes: baselineBytes },
      final: { dir: finalDir, assets: finalPaths, timesMs: finalTimes, medianMs: finalMedian, bytes: finalBytes },
      delta: {
        medianMsPercent: ((finalMedian - baselineMedian) / baselineMedian) * 100,
        rawBytesPercent: ((finalBytes.raw - baselineBytes.raw) / baselineBytes.raw) * 100,
        gzipBytesPercent: ((finalBytes.gzip - baselineBytes.gzip) / baselineBytes.gzip) * 100,
      },
      generatedAt: new Date().toISOString(),
    };
    console.log(JSON.stringify(result, null, 2));
    if (outFile) await writeFile(outFile, JSON.stringify(result, null, 2));
  } finally {
    baselineServer.close();
    finalServer.close();
  }
}
