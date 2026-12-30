// WP-05 FINAL responsive evidence contract: exact widths for Admin and
// Learner, measured on the real app (same build/session) in exact-width
// same-origin frames by the TEST-only verifier. A width only counts when
// the frame's actual innerWidth equals the requested width.
export const WP05_RESPONSIVE_WIDTHS = [320, 375, 390, 768, 1024, 1280, 1440, 1920] as const;

export interface Wp05FrameMeasurement {
  role: "admin" | "learner";
  route: string;
  width: number;
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  controls: number;
  smallTouch: number;
  unnamed: number;
  fieldsNoLabel: number;
  h1Count: number;
  renderedTextLength: number;
  overflowOffenders: string[];
}

export function wp05ResponsiveProblems(rows: Wp05FrameMeasurement[]): string[] {
  const problems: string[] = [];
  for (const width of WP05_RESPONSIVE_WIDTHS) {
    const row = rows.find(r => r.width === width);
    if (!row) { problems.push(`${width}:missing`); continue; }
    if (row.innerWidth !== width) problems.push(`${width}:inner=${row.innerWidth}`);
    if (row.scrollWidth > row.innerWidth + 1) problems.push(`${width}:scroll=${row.scrollWidth}`);
    if (row.overflowOffenders.length) problems.push(`${width}:offenders=${row.overflowOffenders.join("|")}`);
    if (row.smallTouch > 0) problems.push(`${width}:smallTouch=${row.smallTouch}`);
    if (row.unnamed > 0) problems.push(`${width}:unnamed=${row.unnamed}`);
    if (row.fieldsNoLabel > 0) problems.push(`${width}:fieldsNoLabel=${row.fieldsNoLabel}`);
    if (row.h1Count !== 1) problems.push(`${width}:h1=${row.h1Count}`);
    if (row.controls === 0 || row.renderedTextLength < 20) problems.push(`${width}:not-rendered`);
  }
  return problems;
}

/** Screenshot evidence plan: one capture per role at a phone and a desktop
 *  width, taken with the browser viewport set to the exact width while the
 *  TEST-only capture strip (?wp05_capture=<width>) proves width/role/build
 *  inside the image itself. */
export const WP05_CAPTURE_PLAN = [
  { role: "admin", width: 390, route: "#/quan-tri", file: "wp05-admin-390.png" },
  { role: "admin", width: 1440, route: "#/quan-tri", file: "wp05-admin-1440.png" },
  { role: "learner", width: 390, route: "#/trang-chu", file: "wp05-learner-390.png" },
  { role: "learner", width: 1440, route: "#/trang-chu", file: "wp05-learner-1440.png" },
] as const;

export const wp05CaptureUrl = (origin: string, pathname: string, width: number, route: string) =>
  `${origin}${pathname}?wp05_capture=${width}${route}`;
