import { readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const script = new URL("../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs", import.meta.url);
const entry = new URL("../src/utils/educationQualityRecords.ts", import.meta.url);
const { outputFiles } = await build({
  stdin: {
    contents: 'export { qualityKey, qualityRecordForClient, qualitySubjectId, normalizeQualityRecord, canReadQualityRecord, canRollbackQualityRecord, isQualityManager, sameQualityContent } from "./educationQualityRecords";',
    resolveDir: new URL(".", entry).pathname
  },
  bundle: true, format: "iife", globalName: "CDSQualityPolicy",
  target: "es2022", platform: "neutral", write: false, charset: "utf8"
});
const source = readFileSync(script, "utf8");
const begin = "// BEGIN GENERATED QUALITY POLICY";
const end = "// END GENERATED QUALITY POLICY";
const a = source.indexOf(begin);
const b = source.indexOf(end);
if (a < 0 || b <= a) throw new Error("Missing Apps Script quality policy markers");
const next = source.slice(0, a) + begin + "\n" + outputFiles[0].text + end + source.slice(b + end.length);
if (process.argv.includes("--check")) {
  if (next !== source) throw new Error("Apps Script quality policy is out of date");
} else {
  writeFileSync(script, next);
}
