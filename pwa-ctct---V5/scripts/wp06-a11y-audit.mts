// WP-06 FIX-05 a11y DOM audit (dev-only, local).
//
// axe-core/jsdom are NOT in node_modules and no Production dependency may
// be added for this, so this is a static JSX/DOM-source audit with
// axe-style severity classification (Critical/Serious/Moderate), not a
// rendered-DOM axe run. Limits: it cannot see composed DOM across
// components, runtime conditional branches, real focus order, computed
// contrast (covered separately by wp05 token checks), or screen-reader
// behaviour. Findings are candidates: Critical = likely blocks a
// keyboard/screen-reader user if rendered as written; Serious = likely
// WCAG failure; Moderate = review. Exit 1 only on Critical findings.
//
// Run: npx tsx scripts/wp06-a11y-audit.mts [--json]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

type Severity = "Critical" | "Serious" | "Moderate";
interface Finding { severity: Severity; rule: string; file: string; line: number; snippet: string }

const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(tsx|jsx)$/.test(name)) files.push(path);
  }
};
walk("src");
files.push("index.html");

const findings: Finding[] = [];
const add = (severity: Severity, rule: string, file: string, src: string, index: number) => {
  const line = src.slice(0, index).split("\n").length;
  const snippet = src.slice(index, index + 110).replace(/\s+/g, " ").trim();
  findings.push({ severity, rule, file, line, snippet });
};

/** Opening tags with balanced braces/quotes: returns [tag, attrs, index, selfClosing]. */
function* openingTags(src: string): Generator<[string, string, number, boolean]> {
  const re = /<([a-z][a-zA-Z0-9]*)(\s|>|\/>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + 1 + m[1].length;
    let depth = 0; let quote = "";
    for (; i < src.length; i++) {
      const c = src[i];
      if (quote) { if (c === quote && src[i - 1] !== "\\") quote = ""; continue; }
      if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const attrs = src.slice(m.index + 1 + m[1].length, i);
    yield [m[1], attrs, m.index, /\/\s*$/.test(attrs)];
    re.lastIndex = i;
  }
}
const hasAttr = (attrs: string, name: string) =>
  new RegExp(`(^|\\s)${name}(\\s|=|/|$)`).test(attrs);
const attrValue = (attrs: string, name: string) =>
  attrs.match(new RegExp(`${name}="([^"]*)"`))?.[1];

for (const file of files) {
  const src = readFileSync(file, "utf8");
  const labelFors = new Set([...src.matchAll(/htmlFor="([^"]+)"/g)].map(x => x[1]));
  const literalIds = new Map<string, number>();
  const headings: Array<[number, number]> = [];

  for (const [tag, attrs, index, selfClosing] of openingTags(src)) {
    const closeIdx = selfClosing ? index : src.indexOf(`</${tag}>`, index);
    const inner = closeIdx > index ? src.slice(index, Math.min(closeIdx, index + 600)) : "";
    const innerText = inner.replace(/<[^>]*>/g, " ").replace(/\{[^}]*\}/g, " ").trim();
    const hasName = hasAttr(attrs, "aria-label") || hasAttr(attrs, "aria-labelledby") || hasAttr(attrs, "title");

    if (tag === "img" && !hasAttr(attrs, "alt"))
      add("Critical", "image-alt: <img> without alt", file, src, index);
    if (tag === "button" && !hasName && !innerText && !/\{[^}]*[A-Za-z]/.test(inner))
      add("Critical", "button-name: icon-only <button> without accessible name", file, src, index);
    // Implicit label: nearest <label> before the control is still open,
    // or the control is built into a variable later wrapped in <label>
    // (renderField pattern), or props spread/id-expression label pairing
    // cannot be resolved statically (ui/Input, ConfirmDialog).
    const before = src.slice(Math.max(0, index - 4000), index);
    const labelOpen = before.lastIndexOf("<label");
    // Label text may sit before or after the control (checkbox/radio
    // pattern) and may be a string-bearing expression.
    const labelClose = src.indexOf("</label>", index);
    const labelSegment = labelOpen > before.lastIndexOf("</label>") && labelClose > index
      ? src.slice(Math.max(0, index - 4000) + labelOpen, labelClose)
          .replace(/<[^>]*>/g, " ")
          .replace(/\{[^}]*"([^"]+)"[^}]*\}/g, " $1 ")
          .replace(/\{[^}]*\}/g, " ").trim() : "";
    const implicitLabel = labelSegment.length > 0;
    const wrappedVar = /\bcontrol\s*=\s*(<>\s*)?$/.test(before.trimEnd()) &&
      /<label[\s\S]{0,300}\{control\}/.test(src.slice(index));
    const idExpr = attrs.match(/\bid=\{([^}]+)\}/)?.[1]?.trim();
    const exprLabel = Boolean(idExpr && src.includes(`htmlFor={${idExpr}}`));
    if (["input", "select", "textarea"].includes(tag) && !hasName && !implicitLabel && !wrappedVar && !exprLabel &&
        !attrs.includes("{...") &&
        !(attrValue(attrs, "id") && labelFors.has(attrValue(attrs, "id")!)) &&
        !["hidden", "submit", "button"].includes(attrValue(attrs, "type") || "")) {
      if (hasAttr(attrs, "placeholder"))
        add("Serious", "label: form control named by placeholder only", file, src, index);
      else
        add("Critical", "label: form control without label/aria-label", file, src, index);
    }
    if (["div", "span", "li", "section", "article", "p"].includes(tag) && hasAttr(attrs, "onClick") &&
        !hasAttr(attrs, "role"))
      add("Critical", "clickable-noninteractive: onClick without role/keyboard", file, src, index);
    if (attrValue(attrs, "role") === "button" &&
        (!hasAttr(attrs, "tabIndex") || (!hasAttr(attrs, "onKeyDown") && !hasAttr(attrs, "onKeyUp"))))
      add("Serious", "role-button: role=button without tabIndex/key handler", file, src, index);
    if (tag === "a" && (!hasAttr(attrs, "href") || attrValue(attrs, "href") === "#" ||
        (attrValue(attrs, "href") || "").startsWith("javascript:")))
      add("Serious", "link-href: <a> without usable href", file, src, index);
    if (tag === "a" && !hasName && !innerText && !/\{[^}]*[A-Za-z]/.test(inner))
      add("Critical", "link-name: <a> without accessible name", file, src, index);
    const tab = attrs.match(/tabIndex=\{?(-?\d+)\}?/)?.[1];
    if (tab && Number(tab) > 0)
      add("Serious", "tabindex: positive tabIndex breaks natural order", file, src, index);
    if (hasAttr(attrs, "autoFocus"))
      add("Moderate", "autofocus: autoFocus moves focus on render", file, src, index);
    if (/aria-hidden="true"|\{true\}/.test(attrs) && hasAttr(attrs, "aria-hidden") &&
        (["button", "a", "input", "select", "textarea"].includes(tag) || hasAttr(attrs, "onClick")))
      add("Serious", "aria-hidden-focusable: focusable element aria-hidden", file, src, index);
    const cls = attrValue(attrs, "className") || "";
    if (/(^|\s)(focus:)?outline-none/.test(cls) && !/focus(-visible)?:(ring|outline|border)/.test(cls) &&
        ["button", "a", "input", "select", "textarea", "summary"].includes(tag))
      add("Moderate", "focus-visible: outline-none without focus ring in className", file, src, index);
    const id = attrValue(attrs, "id");
    if (id) {
      if (literalIds.has(id)) add("Moderate", `duplicate-id: id="${id}" repeated in file (may be exclusive branches)`, file, src, index);
      literalIds.set(id, index);
    }
    const h = tag.match(/^h([1-6])$/);
    if (h) headings.push([Number(h[1]), index]);
  }
  // Heading skips within one file are review-only: components compose,
  // so the rendered order may differ.
  for (let i = 1; i < headings.length; i++)
    if (headings[i][0] > headings[i - 1][0] + 1)
      add("Moderate", `heading-order: h${headings[i - 1][0]} -> h${headings[i][0]} in same file (composition may fix)`, file, src, headings[i][1]);
}

const html = readFileSync("index.html", "utf8");
if (!/<html[^>]*lang="/.test(html)) add("Serious", "html-lang: <html> without lang", "index.html", html, 0);
if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/.test(html))
  add("Serious", "viewport-zoom: zoom disabled", "index.html", html, html.search(/viewport/));

const order: Severity[] = ["Critical", "Serious", "Moderate"];
const counts = Object.fromEntries(order.map(s => [s, findings.filter(f => f.severity === s).length]));
if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ counts, filesScanned: files.length, findings }, null, 1));
} else {
  console.log(`A11Y static audit: ${files.length} files, Critical=${counts.Critical} Serious=${counts.Serious} Moderate=${counts.Moderate}`);
  for (const sev of order)
    for (const f of findings.filter(x => x.severity === sev))
      console.log(`[${sev}] ${f.file}:${f.line} ${f.rule} :: ${f.snippet}`);
  console.log("LIMIT: static JSX audit (no axe-core/jsdom in node_modules); not a rendered-DOM/screen-reader verdict.");
}
process.exit(counts.Critical > 0 ? 1 : 0);
