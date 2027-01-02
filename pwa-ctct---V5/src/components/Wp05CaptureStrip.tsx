import React, { useEffect, useState } from "react";
import { BUILD_INFO } from "../config/buildInfo";
import { WP05_RESPONSIVE_WIDTHS } from "../utils/wp05Responsive";

/**
 * TEST-only screenshot evidence strip (Deploy Preview only, ?wp05_capture=
 * <width>). It proves inside the captured image that the browser viewport
 * really was the requested width, for which role and build. It never
 * renders on Production or without the explicit capture parameter.
 */
export default function Wp05CaptureStrip({ role }: { role: string }) {
  const [actual, setActual] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setActual(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const requested = Number(new URLSearchParams(location.search).get("wp05_capture"));
  if (location.hostname !== "deploy-preview-4--cdspct.netlify.app"
      || !(WP05_RESPONSIVE_WIDTHS as readonly number[]).includes(requested)) return null;
  const ok = actual === requested;
  return (
    <div role="status" data-wp05-capture={ok ? "exact" : "mismatch"}
      className="fixed inset-x-0 top-0 z-[100] flex min-h-7 flex-wrap items-center justify-center gap-x-3 px-2 py-1 text-center text-[11px] font-extrabold"
      style={{ background: ok ? "#14532d" : "#7f1d1d", color: "#ffffff" }}>
      <span>WP05 CAPTURE TEST</span>
      <span>requested={requested}</span>
      <span>actual={actual}</span>
      <span>role={role === "member" ? "learner" : "admin"}</span>
      <span>commit={BUILD_INFO.commitRef.slice(0, 7) || "unknown"}</span>
      <span>{ok ? "EXACT" : "MISMATCH — không dùng làm bằng chứng"}</span>
    </div>
  );
}
