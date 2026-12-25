import assert from "node:assert/strict";
import { apiClient } from "../src/services/apiClient";
import { draftStorageKey, educationQualityService, QualitySaveError } from "../src/services/educationQualityService";

const entries = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem: (key: string, value: string) => entries.set(key, value),
  removeItem: (key: string) => entries.delete(key)
} });
const setOrigin = (origin: string) => Object.defineProperty(globalThis, "location", { configurable: true, value: { origin } });
setOrigin("https://test-one.example");
entries.set("current_user", JSON.stringify({ id: "learner" }));
const key = draftStorageKey("learner");
assert.notEqual(draftStorageKey("second"), key);
setOrigin("https://test-two.example");
assert.notEqual(draftStorageKey("learner"), key);
setOrigin("https://test-one.example");

const legacyKey = "cdspct_education_quality_v1";
const legacyDraftKey = "cdspct_education_quality_drafts_v1";
const records = [
  { id: "my_old_reflection", userId: "learner", topicId: "t1", situationResponse: "Archive", commitment: "Practice" },
  { id: "other_old_reflection", userId: "second", topicId: "t1", situationResponse: "Other archive", commitment: "Practice" }
];
const legacy = JSON.stringify({ reflections: records });
entries.set(legacyKey, legacy);
entries.set(legacyDraftKey, '["retained"]');
globalThis.fetch = async () => Response.json({ records: [] });
await educationQualityService.loadRemote();
assert.equal(entries.get(legacyKey), legacy);
assert.equal(entries.get(legacyDraftKey), '["retained"]');

apiClient.setAuthToken("session-for-test");
globalThis.fetch = async () => Response.json({ error: "Offline" }, { status: 503 });
await assert.rejects(educationQualityService.saveRecord("learner", "reflection", records[0]),
  (error: unknown) => error instanceof QualitySaveError && error.draftSaved);
assert.equal(educationQualityService.listDrafts("learner").length, 1);
assert.equal(educationQualityService.listDrafts("second").length, 0);
setOrigin("https://test-two.example");
assert.equal(educationQualityService.listDrafts("learner").length, 0);
setOrigin("https://test-one.example");

globalThis.fetch = async (_url, options) => {
  const request = JSON.parse(String(options?.body));
  assert.equal(request.confirmed, true);
  assert.deepEqual(request.records.map((record: any) => record.id), ["my_old_reflection"]);
  return Response.json({ created: 1, skipped: 0, errors: [] });
};
await assert.rejects(educationQualityService.migrateLegacyReflections("learner", "unconfirmed_batch"));
await assert.rejects(educationQualityService.migrateLegacyReflections("second", "other_batch", true));
assert.equal(educationQualityService.listDrafts("second").length, 0);
entries.delete("current_user");
await assert.rejects(educationQualityService.migrateLegacyReflections("learner", "anonymous_batch", true));
await assert.rejects(educationQualityService.saveRecord("learner", "reflection", records[0]));
entries.set("current_user", JSON.stringify({ id: "learner" }));
assert.deepEqual(await educationQualityService.migrateLegacyReflections("learner", "my_batch", true), { created: 1, skipped: 0, failed: 0 });
assert.equal(entries.get(legacyKey), legacy);
assert.equal(entries.get(legacyDraftKey), '["retained"]');
console.log("PASS account/site draft isolation, legacy retention and reviewed owner-only migration");
