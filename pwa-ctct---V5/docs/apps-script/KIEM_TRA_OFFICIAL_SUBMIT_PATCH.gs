/**
 * PATCH cho project Apps Script "Kiểm tra" (VITE_EXAM_API_URL), KHÔNG thay toàn bộ code.
 * 1) Dán các hàm dưới đây vào project Kiểm tra hiện có.
 * 2) Trong doPost(e) hiện có, parse JSON rồi route:
 *      if (body.action === 'submit') return officialExamJson_(handleOfficialExamSubmit_(body));
 *    Nếu project chưa có doPost, tạo doPost theo mẫu officialExamDoPost_ ở cuối và đổi tên thành doPost.
 * 3) Đặt OFFICIAL_EXAM_RESULT_SHEET_ đúng tên sheet mà action results/leaderboard đang đọc.
 *    Nếu results đọc từ file/folder khác, thay officialExamAppendResult_ bằng hàm lưu hiện có.
 * 4) Deploy > Manage deployments > Edit deployment đang dùng > New version, giữ nguyên URL.
 */
var OFFICIAL_EXAM_RESULT_SHEET_ = 'Kết quả kiểm tra';

function officialExamJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function handleOfficialExamSubmit_(body) {
  body = body || {};
  var bankId = String(body.bankId || body.bank || body.examCode || '').trim();
  var userName = String(body.userName || body.name || '').trim();
  var userUnit = String(body.userUnit || body.unit || '').trim();
  var total = Number(body.total || 0);
  var correct = Number(body.correct != null ? body.correct : body.score || 0);
  if (!bankId) return { ok: false, error: 'bank_not_found' };
  if (!userName || !total || correct < 0 || correct > total) {
    return { ok: false, error: 'invalid_submit_payload' };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return { ok: false, error: 'result_spreadsheet_not_bound' };
    var sheet = ss.getSheetByName(OFFICIAL_EXAM_RESULT_SHEET_) || ss.insertSheet(OFFICIAL_EXAM_RESULT_SHEET_);
    var headers = ['attemptId','ts','bankId','title','target','userId','username','userName','userUnit',
      'correct','wrong','skip','total','pct','score10','spentSec','device','answersJson'];
    if (sheet.getLastRow() === 0) sheet.appendRow(headers);

    var attemptId = String(body.attemptId || ('official_' + Utilities.getUuid()));
    var existing = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().flat().map(String)
      : [];
    if (existing.indexOf(attemptId) >= 0) {
      return { ok: true, attemptId: attemptId, ts: new Date().toISOString(),
        pct: Math.round(correct / total * 100), duplicate: true };
    }

    var ts = new Date().toISOString();
    var pct = Math.round(correct / total * 100);
    sheet.appendRow([attemptId, ts, bankId, String(body.title || (body.extra && body.extra.title) || ''),
      String(body.target || (body.extra && body.extra.target) || ''), String(body.userId || ''),
      String(body.username || ''), userName, userUnit, correct, Number(body.wrong || 0),
      Number(body.skip || 0), total, pct, Math.round(correct / total * 100) / 10,
      Number(body.spentSec || 0), String(body.device || ''), JSON.stringify(body.answers || [])]);
    return { ok: true, attemptId: attemptId, ts: ts, pct: pct };
  } finally {
    lock.releaseLock();
  }
}

/* Chỉ dùng khi project Kiểm tra chưa có doPost: đổi tên hàm này thành doPost. */
function officialExamDoPost_(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'submit') return officialExamJson_(handleOfficialExamSubmit_(body));
    return officialExamJson_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return officialExamJson_({ ok: false, error: String(err && err.message || err) });
  }
}
