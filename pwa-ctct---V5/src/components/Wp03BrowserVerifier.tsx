import React, { useMemo, useRef, useState } from "react";
import { legacyTestPreviewAction } from "../services/apiClient";
import { buildReportExportRows, buildUnifiedReport, type ReportFilters } from "../services/reportService";
import { registerCsv } from "../utils/cdsV2";
import { buildCsv } from "../utils/reportExport";
import { canonicalUnitName } from "../utils/unitCatalog";
import { registerUnitLabel } from "../utils/registerLock";
import { hasSyntheticMarker, isVerifiedSyntheticHckt } from "../utils/wp03SyntheticFixture";

const PERIOD = "2026-12";
const PREFIX = "TEST-WP03-B4-20261227013638";
const SLUG = PREFIX.toLowerCase();
const YEN = "Ban CHQS xã Yên Thế";
const HCKT = "Phòng HC-KT";
const DUPLICATE_EXAMS = ["exam_1798353191420", "exam_1798353196977"];

type Check = { id: string; status: "PASS" | "FAIL"; detail: string };
type Evidence = {
  result: string;
  generatedAt: string;
  environment: string;
  checks: Check[];
  fixture?: any;
  report?: any;
  csv?: { registerCsv: string; reportCsv: string; registerSha256: string; reportSha256: string };
  error?: string;
};

const parseJson = (value: any, fallback: any) => {
  try { return JSON.parse(String(value || "")) ?? fallback; } catch { return fallback; }
};
const refsOf = (row: any) => [...new Set([row?.payload?.sourceRef,
  ...parseJson(row?.payload?.sourceRefs, [])].filter(Boolean).map(String))];
const resultIdOf = (r: any) => String(r?.ResultID || r?.resultId || "");
const attemptIdOf = (r: any) => String(r?.AttemptID || r?.id || "");
const randomHex = (bytes = 12) => [...crypto.getRandomValues(new Uint8Array(bytes))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (text: string) => [...new Uint8Array(
  await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");

export default function Wp03BrowserVerifier({ currentUser }: { currentUser: any }) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [evidence, setEvidence] = useState<Evidence | null>(() => {
    try { return JSON.parse(sessionStorage.getItem("wp03-browser-evidence") || "null"); }
    catch { return null; }
  });
  const secrets = useRef(new Set<string>());
  const allowed = useMemo(() => location.hostname === "deploy-preview-4--cdspct.netlify.app"
    && new URLSearchParams(location.search).get("wp03_verify") === "1", []);

  const clean = (value: unknown) => {
    let out = String(value ?? "");
    for (const secret of secrets.current) if (secret) out = out.split(secret).join("[redacted]");
    return out.replace(/token[\"']?\s*[:=]\s*[\"'][^\"']+/gi, "token=[redacted]");
  };

  const run = async () => {
    if (running) return;
    setRunning(true);
    setLog([]);
    const checks: Check[] = [];
    const say = (line: string) => setLog((old) => [...old, clean(line)]);
    const check = (id: string, condition: unknown, detail: string) => {
      const ok = Boolean(condition);
      checks.push({ id, status: ok ? "PASS" : "FAIL", detail: clean(detail) });
      say(`${ok ? "PASS" : "FAIL"} ${id}: ${detail}`);
      if (!ok) throw new Error(`${id}: ${detail}`);
    };
    const call = async (action: string, payload: any = {}, token?: string | null) => {
      try {
        return await legacyTestPreviewAction(action, payload, token);
      } catch (error: any) {
        error.message = clean(error?.message || error);
        throw error;
      }
    };
    const expectFail = async (id: string, promise: Promise<any>, pattern: RegExp) => {
      try {
        const value = await promise;
        check(id, false, `expected rejection, got success ${JSON.stringify(value).slice(0, 240)}`);
      } catch (error: any) {
        const message = clean(error?.message || error);
        check(id, pattern.test(message), `rejected: ${message}`);
        return message;
      }
    };
    const allPages = async (action: string, payload: any = {}, token?: string | null) => {
      const items: any[] = [];
      let total = 0;
      for (let page = 1; page <= 100; page++) {
        const r = await call(action, { ...payload, page, pageSize: 100 }, token);
        items.push(...(r.items || []));
        total = Number(r.total ?? items.length);
        if (items.length >= total || !(r.items || []).length) return { items, total, raw: r };
      }
      throw new Error(`${action}: pagination did not terminate`);
    };

    try {
      check("ENV-TEST-ONLY", allowed, "exact Deploy Preview host + wp03_verify=1; pinned TEST backend");
      check("ENV-ADMIN", ["admin", "political_officer"].includes(String(currentUser?.role || "")),
        `saved browser session role=${currentUser?.role || "unknown"}`);
      const health = await call("system.health", {}, null);
      check("ENV-HEALTH", health.ok === true && (health.actions || []).includes("assessment_exam_upsert"),
        `system.health ok, actions=${(health.actions || []).length}, build=${health.build || "unknown"}`);
      const me = await call("me");
      check("E2E04-F-SESSION", String(me.user?.id || me.id || "") === String(currentUser.id),
        "saved Admin session is live in browser; token was not exported");

      const snapshot = async () => {
        const [quality, exams, official, users, assignments] = await Promise.all([
          call("quality_records_list"),
          call("assessment_exams"),
          allPages("assessment_results", { assessmentType: "official" }),
          call("admin_list_users"),
          allPages("admin_assignment_report"),
        ]);
        const duplicateResults: Record<string, any> = {};
        for (const examId of DUPLICATE_EXAMS) {
          duplicateResults[examId] = await allPages("assessment_results",
            { assessmentType: "official", examId });
        }
        return {
          records: quality.records || [], qualityCounts: quality.counts || null,
          exams: exams.items || [], official, users: users.users || [],
          assignments, duplicateResults,
        };
      };
      const unitOf = (row: any, users: any[]) => {
        const learner = users.find((u) => String(u.id) === String(row?.learnerId || row?.payload?.learnerId || ""));
        return canonicalUnitName(registerUnitLabel(row,
          learner?.organizationName || learner?.unit || learner?.unitId || ""));
      };
      const fixtureOf = (data: any) => {
        const byId = new Map<string, any>(data.records.map((r: any) => [r.id, r]));
        const yen = ["a", "b", "c", "d"].map((k) => byId.get(`${SLUG}-register-${k}`));
        check("FIXTURE-YEN", yen.every(Boolean)
          && yen.every((r: any) => unitOf(r, data.users) === YEN
            && String(r.payload?.period) === PERIOD && r.status === "open"),
        `Yên Thế A-D registers=${yen.filter(Boolean).length}/4, all open`);
        const b = yen[1];
        const aggregate = parseJson(b.payload?.aggregate, {});
        const resultByKey = new Map<string, any>();
        for (const r of data.official.items) {
          if (resultIdOf(r)) resultByKey.set(resultIdOf(r), r);
          if (attemptIdOf(r)) resultByKey.set(attemptIdOf(r), r);
        }
        const bRefs = refsOf(b);
        const bResults = bRefs.map((ref) => resultByKey.get(ref)).filter(Boolean);
        check("REG02-FIXTURE-B", aggregate.averageScore === 5
          && JSON.stringify((aggregate.results || []).map((r: any) => Number(r.score))) === "[0,10]"
          && bRefs.length === 2 && bResults.length === 2
          && JSON.stringify(bResults.map((r: any) => Number(r.score)).sort()) === "[0,10]",
        `B original/retest=${bResults.map((r: any) => r.score).sort().join("/")}, average=${aggregate.averageScore}`);
        const hcktLocked = data.records.filter((r: any) => r.type === "register"
          && r.status === "locked" && unitOf(r, data.users) === HCKT
          && String(r.payload?.period) === PERIOD);
        check("FIXTURE-HCKT-LOCKED", hcktLocked.length >= 1,
          `HC-KT ${PERIOD} locked registers=${hcktLocked.length}`);
        const hckt = hcktLocked[0];
        const hcktResult = resultByKey.get(String(hckt.payload?.sourceRef || ""));
        check("FIXTURE-HCKT-SOURCE", Boolean(hcktResult)
          && DUPLICATE_EXAMS.includes(String(hcktResult.examId || hcktResult.ExamID)),
        `locked source exam=${hcktResult?.examId || hcktResult?.ExamID || "missing"}`);
        const duplicateExams = DUPLICATE_EXAMS.map((id) => data.exams.find((e: any) => e.id === id));
        check("FIX01-EXISTING", duplicateExams.every(Boolean),
          duplicateExams.map((e: any) => `${e?.id}:${e?.title}:${e?.lifecycleStatus || e?.status}:results=${data.duplicateResults[e?.id]?.total}`).join("; "));
        const appeal = byId.get(`${SLUG}-appeal-b`);
        const phucTra = byId.get(`${SLUG}-phuc-tra`);
        check("FIXTURE-INSPECTION", appeal?.payload?.kind === "appeal" && appeal.status === "closed"
          && phucTra?.payload?.kind === "inspection" && phucTra.status === "closed" && !phucTra.learnerId,
        `appeal=${appeal?.status}, phúc tra=${phucTra?.status}`);
        return { yen, b, bRefs, bResults, hcktLocked, hckt, hcktResult, duplicateExams, appeal, phucTra };
      };

      const initial = await snapshot();
      const fixture = fixtureOf(initial);
      const userById = new Map<string, any>(initial.users.map((u: any) => [String(u.id), u]));
      const syntheticUser = (learnerId: string, label: string) => {
        const user = userById.get(String(learnerId));
        const username = String(user?.username || "");
        const verified = label === "HCKT"
          ? isVerifiedSyntheticHckt({ user, register: fixture.hckt,
            result: fixture.hcktResult, duplicateExamIds: DUPLICATE_EXAMS, period: PERIOD })
          : Boolean(user?.id && username && hasSyntheticMarker(user));
        check(`SYNTHETIC-${label}`, verified,
          label === "HCKT"
            ? `HCKT account verified by locked-register + official-result + TEST-HC-KT exam linkage (${username || "missing username"})`
            : `${label} account is verified synthetic (${username || "missing username"})`);
        return user;
      };
      const loginSynthetic = async (user: any, label: string) => {
        const temporary = `Wp03${randomHex(9)}a1`;
        const finalPassword = `Wp03${randomHex(12)}b2`;
        secrets.current.add(temporary); secrets.current.add(finalPassword);
        await call("admin_reset_password", { id: user.id, temporaryPassword: temporary });
        await call("admin_confirm_handover", { id: user.id, identityVerified: true });
        const temp = await call("login", { username: user.username, account: user.username, password: temporary }, null);
        secrets.current.add(temp.token);
        await call("change_password", { currentPassword: temporary, newPassword: finalPassword }, temp.token);
        const session = await call("login", { username: user.username, account: user.username, password: finalPassword }, null);
        secrets.current.add(session.token);
        check(`SYNTHETIC-LOGIN-${label}`, String(session.user?.id) === String(user.id)
          && session.user?.role === "member",
        `${label} synthetic learner session created in browser memory only`);
        return { token: session.token as string, user: session.user, password: finalPassword };
      };
      const dUser = syntheticUser(fixture.yen[3].learnerId, "D");
      const hcktUser = syntheticUser(fixture.hckt.learnerId, "HCKT");
      const learnerD = await loginSynthetic(dUser, "D");
      const learnerHckt = await loginSynthetic(hcktUser, "HCKT");

      // FIX-01 live: 5 concurrent identical creates, retry, conflict, and a
      // legitimate independent same-title exam.
      const runId = `${Date.now()}-${randomHex(4)}`;
      const topicIds = fixture.duplicateExams[0].topicIds || fixture.duplicateExams[0].topicId
        ? (fixture.duplicateExams[0].topicIds || [fixture.duplicateExams[0].topicId]) : ["topic1"];
      const examPayload = {
        id: `exam_fix01_verify_${runId}`, operationId: `exam_create_fix01_verify_${runId}`,
        title: `TEST-FIX01-VERIFY-${runId}`, description: "WP-03 FIX-01 browser verification",
        topicIds, durationMinutes: 30, questionCount: 1, assessmentType: "official",
        allowReview: true, startDate: new Date(Date.now() - 3600e3).toISOString(),
        endDate: new Date(Date.now() + 86400e3).toISOString(),
        assignmentScope: "users", assignedUserIds: [String(fixture.b.learnerId)],
        assignedVillageIds: [], assignedMilitiaCategories: [],
      };
      const concurrentExams = await Promise.all(Array.from({ length: 5 }, () =>
        call("assessment_exam_upsert", examPayload)));
      check("FIX01-F04-CONCURRENT", concurrentExams.every((r) => r.item?.id === examPayload.id),
        `5 concurrent same operation -> ${new Set(concurrentExams.map((r) => r.item?.id)).size} exam id`);
      const retryExam = await call("assessment_exam_upsert", examPayload);
      check("FIX01-F03-F05-RETRY", retryExam.item?.id === examPayload.id && retryExam.idempotent === true,
        "retry after presumed lost response returned existing exam idempotent=true");
      await expectFail("FIX01-F06-CONFLICT",
        call("assessment_exam_upsert", { ...examPayload, title: `${examPayload.title}-KHAC` }),
        /OPERATION_CONFLICT/);
      const independentPayload = { ...examPayload,
        id: `exam_fix01_verify_independent_${runId}`,
        operationId: `exam_create_fix01_verify_independent_${runId}` };
      const independent = await call("assessment_exam_upsert", independentPayload);
      check("FIX01-F07-SAME-TITLE", independent.item?.id === independentPayload.id
        && independent.item?.title === examPayload.title,
      "independent same-title exam is allowed with a distinct operation");
      const examsAfterFix = (await call("assessment_exams")).items || [];
      check("FIX01-F01-F08-READBACK",
        examsAfterFix.filter((e: any) => e.id === examPayload.id).length === 1
        && examsAfterFix.filter((e: any) => e.id === independentPayload.id).length === 1,
      "read-back has exactly one row for each operation");
      for (const id of [examPayload.id, independentPayload.id]) {
        try {
          await call("assessment_exam_approve", { id });
          await call("assessment_exam_publish", { id });
          await call("assessment_exam_archive", { id });
        } catch (error: any) {
          say(`FIX-01 cleanup note for ${id}: ${clean(error?.message || error)} (synthetic draft remains in TEST)`);
        }
      }

      // REG-02 live concurrent/retry on open Yên Thế B.
      const bRetest = fixture.bResults.find((r: any) => Number(r.score) === 10);
      const bOriginal = fixture.bResults.find((r: any) => Number(r.score) === 0);
      const registerProbe = (id: string, sourceRef: string) => call("quality_record_upsert", {
        record: { id, type: "register", learnerId: fixture.b.learnerId, status: "open",
          payload: { learnerId: fixture.b.learnerId, sourceRef } },
      });
      const sequential = [];
      for (let i = 0; i < 5; i++) {
        sequential.push(await registerProbe(`${SLUG}-register-b-browser-same-op`, resultIdOf(bRetest)));
      }
      check("REG02-B-SEQUENTIAL", sequential.every((r) => r.record?.id === fixture.b.id),
        "5 sequential retries returned the existing B register");
      const concurrent = await Promise.all(Array.from({ length: 10 }, () =>
        registerProbe(`${SLUG}-register-b-browser-same-op`, resultIdOf(bRetest))));
      check("REG02-C-CONCURRENT", concurrent.every((r) => r.record?.id === fixture.b.id),
        "10 concurrent same-operation retries returned one B register");
      const aliasRefs = [resultIdOf(bRetest), attemptIdOf(bRetest), attemptIdOf(bOriginal)];
      const differentOps = await Promise.all(aliasRefs.map((sourceRef, i) =>
        registerProbe(`${SLUG}-register-b-browser-alias-${i + 1}`, sourceRef)));
      check("REG02-D-E-ALIAS", differentOps.every((r) => r.record?.id === fixture.b.id),
        "different record ids + ResultID/AttemptID aliases deduped to B register");

      // REG-03 / INS-03 forbidden writes into locked HC-KT.
      const hckt = fixture.hckt;
      await expectFail("REG03-A-ADJUST-LOCKED", call("quality_record_upsert", {
        record: { id: hckt.id, type: "register", learnerId: hckt.learnerId, status: "locked",
          payload: { ...hckt.payload, result: hckt.payload?.result === "Giỏi" ? "Đạt" : "Giỏi",
            adjustmentBasis: "browser verify quyết định muộn" } },
        expectedVersion: hckt.version,
      }), /REGISTER_LOCKED|đã khóa/);
      await expectFail("REG03-B-REAGGREGATE-LOCKED", call("quality_record_upsert", {
        record: { id: `browser-verify-hckt-reaggregate-${runId}`, type: "register",
          learnerId: hckt.learnerId, status: "open",
          payload: { learnerId: hckt.learnerId, sourceRef: hckt.payload?.sourceRef } },
      }), /REGISTER_LOCKED|đã khóa/);
      await expectFail("REG03-C-ASSESSMENT-LOCKED", call("quality_record_upsert", {
        record: { id: `browser-verify-hckt-assessment-${runId}`, type: "assessment",
          learnerId: hckt.learnerId, status: "recorded",
          payload: { learnerId: hckt.learnerId, period: PERIOD, mission: 5,
            evidence: "browser verify biên bản muộn" } },
      }), /REGISTER_LOCKED|đã khóa/);
      const migrate = await call("quality_records_migrate", {
        batchId: `browser-verify-locked-${runId}`, confirmed: true,
        records: [{ id: `browser-verify-hckt-import-${runId}`, type: "assessment",
          learnerId: hckt.learnerId, status: "recorded",
          payload: { learnerId: hckt.learnerId, period: PERIOD, mission: 5,
            evidence: "browser verify import muộn" } }],
      });
      check("REG03-E-IMPORT-LOCKED", migrate.created === 0
        && /REGISTER_LOCKED|đã khóa/.test(JSON.stringify(migrate.errors || [])),
      `batch import created=${migrate.created}, errors=${JSON.stringify(migrate.errors || [])}`);
      await expectFail("INS03-D-APPEAL-MISMATCH", call("quality_record_upsert", {
        record: { id: `browser-verify-hckt-appeal-${runId}`, type: "inspection",
          learnerId: hckt.learnerId, status: "prepared",
          payload: { kind: "appeal", learnerId: hckt.learnerId,
            linkedRef: resultIdOf(bOriginal), period: PERIOD,
            basis: "browser verify phúc khảo sai liên kết" } },
      }), /INSPECTION_SOURCE_MISMATCH|INSPECTION_SOURCE_NOT_FOUND|FORBIDDEN|không thuộc|phạm vi/i);
      await expectFail("INS03-F-OFFICIAL-SUBMIT-LOCKED", call("assessment_submit", {
        examId: String(fixture.hcktResult.examId || fixture.hcktResult.ExamID),
        attemptId: `browser-verify-hckt-after-lock-${runId}`, answers: {},
      }, learnerHckt.token), /REGISTER_LOCKED|đã khóa/);

      // INS-03 learner-side negatives.
      await expectFail("INS03-A-LEARNER-ADJUST", call("quality_record_upsert", {
        record: { id: fixture.yen[3].id, type: "register", learnerId: fixture.yen[3].learnerId,
          status: "open", payload: { ...fixture.yen[3].payload, result: "Giỏi",
            adjustmentBasis: "browser verify tự điều chỉnh" } },
        expectedVersion: fixture.yen[3].version,
      }, learnerD.token), /FORBIDDEN|quản lý|quyền|phạm vi/i);
      await expectFail("INS03-B-APPEAL-OTHER", call("quality_record_upsert", {
        record: { id: `browser-verify-appeal-other-${runId}`, type: "inspection",
          learnerId: fixture.yen[3].learnerId, status: "prepared",
          payload: { kind: "appeal", learnerId: fixture.yen[3].learnerId,
            linkedRef: resultIdOf(bOriginal), period: PERIOD,
            basis: "browser verify phúc khảo kết quả người khác" } },
      }, learnerD.token), /INSPECTION_SOURCE_MISMATCH|FORBIDDEN|không thuộc|quản lý|quyền|phạm vi/i);
      await expectFail("INS03-C-NO-BASIS", call("quality_record_upsert", {
        record: { id: fixture.b.id, type: "register", learnerId: fixture.b.learnerId,
          status: "open", payload: { ...fixture.b.payload, result: "Giỏi", adjustmentBasis: "" } },
        expectedVersion: fixture.b.version,
      }), /ADJUSTMENT_BASIS_REQUIRED|căn cứ/i);

      // E2E-04 RBAC/session/cross-unit.
      await expectFail("E2E04-C-LEARNER-ADMIN-API",
        call("admin_list_militia", {}, learnerD.token), /FORBIDDEN|quyền|phạm vi/i);
      await expectFail("E2E04-E-INVALID-TOKEN",
        call("me", {}, `browser-verify-invalid-${runId}`), /phiên|SESSION|hết hạn|không hợp lệ/i);
      const dRecords = (await call("quality_records_list", {}, learnerD.token)).records || [];
      const hcktRecords = (await call("quality_records_list", {}, learnerHckt.token)).records || [];
      check("E2E04-D-CROSS-UNIT",
        !dRecords.some((r: any) => r.id === hckt.id)
        && !hcktRecords.some((r: any) => r.id === fixture.b.id),
      "learner quality lists do not expose the other unit register");
      const relogin = await call("login", { username: dUser.username, account: dUser.username,
        password: learnerD.password }, null);
      secrets.current.add(relogin.token);
      const reloginMe = await call("me", {}, relogin.token);
      check("E2E04-F-RELOGIN", String(reloginMe.user?.id || reloginMe.id || "") === String(dUser.id),
        "synthetic learner logout/login-equivalent fresh session preserved identity");

      // Reflection self-review: create a fresh synthetic submitted reflection
      // for D, prove self-review is rejected without mutation, then Admin
      // reviews it legitimately.
      const existingReflection = initial.records.find((r: any) => r.type === "reflection"
        && String(r.learnerId) === String(dUser.id));
      check("E2E04-REFLECTION-FIXTURE", Boolean(existingReflection),
        `existing D reflection=${existingReflection?.id || "missing"}`);
      const reflectionId = `${SLUG}-refl-d-browser-${runId}`;
      const reflectionPayload = { ...existingReflection.payload,
        situationResponse: `${PREFIX} browser verify liên hệ thực tiễn`,
        commitment: `${PREFIX} browser verify cam kết` };
      delete reflectionPayload.reviewNote; delete reflectionPayload.history;
      const submitted = await call("quality_record_upsert", {
        record: { id: reflectionId, type: "reflection", learnerId: dUser.id,
          status: "submitted", payload: reflectionPayload },
      }, learnerD.token);
      check("E2E04-REFLECTION-SUBMIT", submitted.record?.status === "submitted",
        `synthetic reflection ${reflectionId} submitted`);
      await expectFail("E2E04-A-SELF-REVIEW", call("quality_record_upsert", {
        record: { id: reflectionId, type: "reflection", learnerId: dUser.id,
          status: "reviewed", payload: submitted.record.payload },
        expectedVersion: submitted.record.version,
      }, learnerD.token), /REFLECTION_SELF_REVIEW_FORBIDDEN/);
      const afterSelf = ((await call("quality_records_list", {}, learnerD.token)).records || [])
        .find((r: any) => r.id === reflectionId);
      check("E2E04-A-UNCHANGED", afterSelf?.status === "submitted"
        && afterSelf?.version === submitted.record.version,
      "self-review rejection did not overwrite status/version");
      const reviewed = await call("quality_record_upsert", {
        record: { id: reflectionId, type: "reflection", learnerId: dUser.id,
          status: "reviewed", payload: { ...submitted.record.payload,
            reviewNote: `${PREFIX} browser verify đạt` } },
        expectedVersion: submitted.record.version,
      });
      check("E2E04-B-MANAGER-REVIEW", reviewed.record?.status === "reviewed",
        "authorized Admin reviewed the synthetic reflection");

      // REG-04 report + actual CSV builders used by the UI.
      const reportFor = (unitName: string) => {
        const filters: ReportFilters = { period: "custom", customFrom: "2026-12-01",
          customTo: "2026-12-31", kind: "register_inspection", unitName };
        const report = buildUnifiedReport({ users: initial.users,
          qualityRecords: initial.records, filters,
          sources: { quality: { state: "ok" } }, now: new Date("2026-12-27T12:00:00+07:00") });
        const section = report.sections.find((s) => s.id === "register_inspection");
        const metric = (label: string) => section?.metrics.find((m) => m.label === label)?.value;
        return { filters, report, section, metrics: {
          registers: metric("Bản ghi sổ đăng ký"),
          lockedUnitPeriods: metric("Đơn vị/kỳ đã khóa sổ"),
          inspections: metric("Hồ sơ kiểm tra lại / phúc khảo / phúc tra"),
          appeal: metric("Phúc khảo"), phucTra: metric("Phúc tra"),
          closed: metric("Hồ sơ đã đóng"),
        } };
      };
      const yenReport = reportFor(YEN);
      const hcktReport = reportFor(HCKT);
      const allReport = reportFor("__all__");
      const fixtureYenIds = new Set(fixture.yen.map((r: any) => String(r.learnerId)));
      const yenSectionRows = yenReport.section?.rows || [];
      const hcktSectionRows = hcktReport.section?.rows || [];
      check("REG04-B-YEN-REPORT", Number(yenReport.metrics.registers) >= 4
        && yenReport.metrics.lockedUnitPeriods === 0
        && !yenSectionRows.some((row) => row.join(" ").includes(HCKT)),
      `Yên Thế report=${JSON.stringify(yenReport.metrics)}`);
      check("REG04-C-HCKT-REPORT", Number(hcktReport.metrics.registers) >= 1
        && hcktReport.metrics.lockedUnitPeriods === 1
        && hcktSectionRows.some((row) => row.join(" ").includes(HCKT)),
      `HC-KT report=${JSON.stringify(hcktReport.metrics)}`);
      check("REG04-D-ALL-REPORT",
        Number(allReport.metrics.registers) >= Number(yenReport.metrics.registers) + Number(hcktReport.metrics.registers)
        && allReport.metrics.lockedUnitPeriods === 1,
      `all-unit report=${JSON.stringify(allReport.metrics)}`);
      const names = new Map(initial.users.map((u: any) => [String(u.id), u.fullName || u.name || ""]));
      const csvRows = [...fixture.yen, ...fixture.hcktLocked].map((r: any) => ({
        ...r.payload, learnerName: names.get(String(r.learnerId)) || "",
        status: r.status === "locked" ? "Đã khóa kỳ" : "Đang mở",
      }));
      const registerCsvText = registerCsv(csvRows);
      const reportCsvText = buildCsv(buildReportExportRows(allReport.report, allReport.filters));
      check("REG04-E-K-CSV", registerCsvText.includes("Đã khóa kỳ")
        && registerCsvText.includes(String(fixture.hckt.payload?.sourceRef || ""))
        && reportCsvText.includes(HCKT) && reportCsvText.includes("Bản ghi sổ đăng ký"),
      `register CSV lines=${registerCsvText.split("\n").length}, report CSV lines=${reportCsvText.split("\r\n").length}`);
      check("REG04-F-G-CSV-VALUES", registerCsvText.includes(resultIdOf(bOriginal))
        && registerCsvText.includes(resultIdOf(bRetest))
        && /Điều chỉnh|adjustment/i.test(registerCsvText),
      "CSV preserves B original+retest source refs and adjustment trace fields");
      const errorReport = buildUnifiedReport({ users: initial.users, qualityRecords: [],
        filters: { period: "custom", customFrom: "2026-12-01", customTo: "2026-12-31",
          kind: "register_inspection", unitName: YEN },
        sources: { quality: { state: "error", message: "browser verify load error" } } });
      const errorSection = errorReport.sections.find((s) => s.id === "register_inspection");
      check("REG04-I-LOAD-ERROR", errorSection?.state === "error"
        && errorSection.metrics.every((m) => m.value === null),
      "load error is distinct from empty/zero");

      const after = await snapshot();
      const afterFixture = fixtureOf(after);
      check("REG02-A-I-READBACK",
        after.records.filter((r: any) => r.type === "register"
          && String(r.learnerId) === String(fixture.b.learnerId)
          && String(r.payload?.period) === PERIOD).length === 1
        && afterFixture.b.version === fixture.b.version,
      "exactly one B register and version unchanged after retries");
      check("REG03-J-LOCKED-UNCHANGED", afterFixture.hckt.version === fixture.hckt.version
        && afterFixture.hckt.payload?.result === fixture.hckt.payload?.result
        && afterFixture.hckt.status === "locked",
      "locked HC-KT register unchanged after forbidden probes");
      check("INS03-H-J-ORIGINAL", afterFixture.bResults.some((r: any) => Number(r.score) === 0)
        && afterFixture.bResults.some((r: any) => Number(r.score) === 10),
      "B original 0 and retest 10 both preserved");
      check("FIX01-F09-F10-LINKS", DUPLICATE_EXAMS.every((id) =>
        after.duplicateResults[id].total === initial.duplicateResults[id].total),
      `duplicate exam result counts unchanged: ${DUPLICATE_EXAMS.map((id) => `${id}=${after.duplicateResults[id].total}`).join(", ")}`);
      check("E2E04-G-L-RELOAD-OPEN", afterFixture.yen.every((r: any) => r.status === "open"),
        "Yên Thế remains open after all probes; reload read-back is this fresh snapshot");

      const out: Evidence = {
        result: "WP03 BROWSER VERIFY PASS",
        generatedAt: new Date().toISOString(),
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        checks,
        fixture: {
          yenRegisters: fixture.yen.map((r: any) => ({ id: r.id, learnerId: r.learnerId,
            status: r.status, result: r.payload?.result, version: r.version })),
          learnerB: { refs: fixture.bRefs,
            scores: fixture.bResults.map((r: any) => Number(r.score)).sort(),
            average: parseJson(fixture.b.payload?.aggregate, {}).averageScore },
          hcktLocked: fixture.hcktLocked.map((r: any) => ({ id: r.id, learnerId: r.learnerId,
            status: r.status, result: r.payload?.result, sourceRef: r.payload?.sourceRef,
            version: r.version })),
          duplicateExams: fixture.duplicateExams.map((e: any) => ({ id: e.id, title: e.title,
            lifecycleStatus: e.lifecycleStatus || e.status,
            officialResults: initial.duplicateResults[e.id].total })),
          reflectionId,
        },
        report: { yen: yenReport.metrics, hckt: hcktReport.metrics, all: allReport.metrics },
        csv: { registerCsv: registerCsvText, reportCsv: reportCsvText,
          registerSha256: await sha256(registerCsvText),
          reportSha256: await sha256(reportCsvText) },
      };
      sessionStorage.setItem("wp03-browser-evidence", JSON.stringify(out));
      setEvidence(out);
      say(out.result);
    } catch (error: any) {
      const out: Evidence = { result: "WP03 BROWSER VERIFY FAIL",
        generatedAt: new Date().toISOString(),
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        checks, error: clean(error?.message || error) };
      sessionStorage.setItem("wp03-browser-evidence", JSON.stringify(out));
      setEvidence(out);
      say(`${out.result}: ${out.error}`);
    } finally {
      setRunning(false);
    }
  };

  const download = (name: string, text: string, type: string) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  if (!allowed) return <main className="p-6 font-bold">Kiểm chứng WP-03 chỉ mở trên Deploy Preview TEST.</main>;
  return (
    <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
      <h1 className="text-2xl font-extrabold">Kiểm chứng WP-03 trên TEST</h1>
      <p className="text-sm leading-relaxed">
        Dùng phiên Admin đã đăng nhập trong trình duyệt và dữ liệu synthetic hiện hữu.
        Không khóa Yên Thế, không mở khóa Phòng HC-KT, không chạm Production.
        Mật khẩu/token học viên synthetic chỉ nằm trong bộ nhớ của lượt chạy và không xuất vào bằng chứng.
      </p>
      <button type="button" disabled={running} onClick={() => void run()}
        className="min-h-11 rounded-xl bg-[#2f5233] px-4 font-extrabold text-white disabled:opacity-60">
        {running ? "Đang kiểm chứng WP-03…" : "Chạy kiểm chứng WP-03"}
      </button>
      {log.length > 0 && <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-950 p-4 text-xs text-white">{log.join("\n")}</pre>}
      {evidence && <>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="min-h-11 rounded-xl border px-4 font-bold"
            onClick={() => download("wp03-browser-evidence.json", JSON.stringify(evidence, null, 2), "application/json")}>
            Tải bằng chứng JSON
          </button>
          {evidence.csv && <>
            <button type="button" className="min-h-11 rounded-xl border px-4 font-bold"
              onClick={() => download("wp03-register.csv", evidence.csv!.registerCsv, "text/csv;charset=utf-8")}>
              Tải CSV sổ đăng ký
            </button>
            <button type="button" className="min-h-11 rounded-xl border px-4 font-bold"
              onClick={() => download("wp03-report.csv", evidence.csv!.reportCsv, "text/csv;charset=utf-8")}>
              Tải CSV báo cáo
            </button>
          </>}
        </div>
        <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-xl border p-4 text-xs">
          {JSON.stringify(evidence, null, 2)}
        </pre>
      </>}
    </main>
  );
}
