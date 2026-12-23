import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { canReadQualityRecord, canRollbackQualityRecord, normalizeQualityRecord, qualityPayload, sameQualityContent } from "../src/utils/educationQualityRecords";

execFileSync(process.execPath, ["scripts/sync-apps-script-quality.mjs", "--check"]);
const learner = { id: "learner", role: "member", unit: "Ban CHQS xã Yên Thế", fullName: "Học viên" };
const officer = { id: "officer", role: "political_officer", unit: learner.unit };
const outside = { id: "outside", role: "political_officer", unit: "Phòng Chính trị" };
const reflection = {
  id: "reflection", type: "reflection", learnerId: learner.id,
  payload: { topicId: "t1", situationResponse: "Liên hệ", commitment: "Ôn tập" }
};
const record = normalizeQualityRecord(learner, reflection, learner, undefined, "batch");
assert.equal(record.payload.userName, learner.fullName);
assert.equal(canReadQualityRecord(learner, record), true);
assert.equal(canReadQualityRecord(officer, record), true);
assert.equal(canReadQualityRecord(outside, record), false);
assert.equal(canRollbackQualityRecord(officer, record), true);
assert.equal(canRollbackQualityRecord(outside, record), false);
const changed = normalizeQualityRecord(learner, { ...reflection, payload: { ...reflection.payload, commitment: "Đọc lại" } }, learner, record);
assert.equal(changed.version, 2);
assert.equal(canRollbackQualityRecord(officer, changed), false);
assert.equal(sameQualityContent(record, changed), false);
assert.deepEqual(qualityPayload("assessment", { learnerId: "learner", attitude: 4, behavior: 5, learningScore: 8 }), { learnerId: "learner", learningScore: 8 });
console.log("Quality policy checks passed, including Apps Script source parity.");
