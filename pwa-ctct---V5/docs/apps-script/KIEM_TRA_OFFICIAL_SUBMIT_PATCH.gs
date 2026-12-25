/**
 * PATCH cho project Apps Script "Kiểm tra" (VITE_EXAM_API_URL), KHÔNG thay toàn bộ code.
 * Source hiện tại của project Kiểm tra KHÔNG có trong repo này: chủ sở hữu
 * phải export/dán patch vào đúng project đang chạy rồi tự deploy (xem
 * docs/apps-script/README.md). Repo không tự deploy Apps Script.
 *
 * Cách gắn:
 * 1) Sao lưu source + bảng kết quả hiện tại (version history / Make a copy).
 * 2) Dán các hàm dưới đây vào project Kiểm tra hiện có.
 * 3) Trong doPost(e) hiện có, parse JSON rồi route TRƯỚC nhánh mặc định:
 *      if (body.action === 'submit') return officialExamJson_(handleOfficialExamSubmit_(body));
 *    Giữ nguyên kiểm tra bank đang mở/đã kết thúc (bank_not_found /
 *    bank_ended) của source hiện có TRƯỚC khi gọi handler này — patch không
 *    biết lịch kỳ kiểm tra nên không tự xác thực được bank còn mở hay không.
 *    Nếu project chưa có doPost, đổi tên officialExamDoPost_ thành doPost.
 * 4) Đặt OFFICIAL_EXAM_RESULT_SHEET_ đúng tên sheet mà action results/
 *    leaderboard đang đọc. Nếu results đọc từ file/folder khác, thay
 *    officialExamAppendResult_ bằng hàm lưu hiện có, giữ nguyên validate +
 *    idempotency ở handleOfficialExamSubmit_.
 * 5) Deploy > Manage deployments > Edit deployment đang dùng > New version,
 *    giữ nguyên URL. Kiểm thử bằng 1 lượt nộp thử rồi đối chiếu sheet.
 *
 * Hợp đồng:
 * - Request: {action:'submit', attemptId, bankId, userId, username, userName,
 *   userUnit, correct, wrong, skip, total, spentSec, device, answers, extra}
 *   (alias bank/examCode/name/unit/score được chấp nhận cho bản cũ).
 * - attemptId phải ổn định qua các lần thử lại của cùng một lượt làm
 *   (frontend hiện gửi activeAttempt.id). Thiếu attemptId vẫn ghi được
 *   nhưng trả idempotent:false và thử lại có thể tạo dòng trùng.
 * - Thành công: {ok:true, attemptId, ts, pct, duplicate?:true}. Gửi lại cùng
 *   attemptId + cùng bank/người: trả dòng cũ, không ghi thêm. Cùng attemptId
 *   nhưng khác bank/người: {ok:false,error:'attempt_id_conflict'}.
 * - Lỗi validate không ghi dòng nào: bank_not_found, invalid_submit_payload,
 *   result_spreadsheet_not_bound, result_sheet_header_mismatch.
 *
 * Sheet/privacy/rollback:
 * - Sheet chứa answersJson (kèm đáp án đúng) và định danh người làm: chỉ
 *   chia sẻ cho đầu mối quản trị; leaderboard/results không trả answersJson,
 *   userId hay username ra ngoài phạm vi cần thiết.
 * - Rollback: deploy lại version Apps Script trước; dòng ghi theo header
 *   hiện có nên bản cũ vẫn đọc được. Không xóa cột attemptId.
 */
var OFFICIAL_EXAM_RESULT_SHEET_ = 'Kết quả kiểm tra';
var OFFICIAL_EXAM_RESULT_HEADERS_ = ['attemptId','ts','bankId','title','target','userId','username','userName','userUnit',
  'correct','wrong','skip','total','pct','score10','spentSec','device','answersJson'];

function officialExamJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function officialExamText_(value, maxLength) {
  var text = String(value == null ? '' : value).trim().slice(0, maxLength || 300);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return text;
}

function officialExamInt_(value) {
  var number = Number(value);
  return isFinite(number) && Math.floor(number) === number ? number : NaN;
}

/**
 * Sheet trống: tạo header chuẩn. Sheet đã có header: chỉ THÊM cột còn thiếu
 * ở cuối, không đổi thứ tự cột cũ. Header lạ hoàn toàn: trả null để handler
 * từ chối ghi vào sheet của chức năng khác.
 */
function officialExamEnsureHeaders_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(OFFICIAL_EXAM_RESULT_HEADERS_);
    sheet.setFrozenRows(1);
  }
  var width = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, width).getValues()[0]
    .map(function (value) { return String(value || '').trim(); });
  var known = headers.filter(function (header) {
    return OFFICIAL_EXAM_RESULT_HEADERS_.indexOf(header) >= 0;
  });
  if (known.length === 0) return null;
  var missing = OFFICIAL_EXAM_RESULT_HEADERS_.filter(function (header) {
    return headers.indexOf(header) < 0;
  });
  if (missing.length) {
    sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
    headers = headers.concat(missing);
  }
  var map = {};
  headers.forEach(function (header, index) { if (header) map[header] = index; });
  return { headers: headers, map: map };
}

function officialExamAppendResult_(sheet, headerInfo, record) {
  var row = headerInfo.headers.map(function (header) {
    return record[header] == null ? '' : record[header];
  });
  sheet.appendRow(row);
}

function handleOfficialExamSubmit_(body) {
  body = body || {};
  var bankId = officialExamText_(body.bankId || body.bank || body.examCode, 200);
  var userName = officialExamText_(body.userName || body.name, 200);
  var userUnit = officialExamText_(body.userUnit || body.unit, 200);
  var total = officialExamInt_(body.total);
  var correct = officialExamInt_(body.correct != null ? body.correct : body.score);
  var wrong = body.wrong == null ? NaN : officialExamInt_(body.wrong);
  var skip = body.skip == null ? NaN : officialExamInt_(body.skip);
  var spentSec = body.spentSec == null ? 0 : officialExamInt_(body.spentSec);
  var answers = Array.isArray(body.answers) ? body.answers : null;

  if (!bankId) return { ok: false, error: 'bank_not_found' };
  if (!userName || !(total > 0) || total > 1000 || !(correct >= 0) || correct > total) {
    return { ok: false, error: 'invalid_submit_payload' };
  }
  if (!isNaN(wrong) && (wrong < 0 || wrong > total)) return { ok: false, error: 'invalid_submit_payload' };
  if (!isNaN(skip) && (skip < 0 || skip > total)) return { ok: false, error: 'invalid_submit_payload' };
  if (!isNaN(wrong) && !isNaN(skip) && correct + wrong + skip !== total) {
    return { ok: false, error: 'invalid_submit_payload' };
  }
  if (isNaN(spentSec) || spentSec < 0 || spentSec > 86400) {
    return { ok: false, error: 'invalid_submit_payload' };
  }
  if (answers && answers.length > 1000) return { ok: false, error: 'invalid_submit_payload' };
  var answersJson = answers ? JSON.stringify(answers) : '[]';
  if (answersJson.length > 45000) return { ok: false, error: 'invalid_submit_payload' };

  var clientAttemptId = officialExamText_(body.attemptId, 200);
  var attemptId = clientAttemptId || ('official_' + Utilities.getUuid());
  var pct = Math.round(correct / total * 100);

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return { ok: false, error: 'result_spreadsheet_not_bound' };
    var sheet = ss.getSheetByName(OFFICIAL_EXAM_RESULT_SHEET_) || ss.insertSheet(OFFICIAL_EXAM_RESULT_SHEET_);
    var headerInfo = officialExamEnsureHeaders_(sheet);
    if (!headerInfo) return { ok: false, error: 'result_sheet_header_mismatch' };
    var map = headerInfo.map;

    if (sheet.getLastRow() > 1) {
      var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headerInfo.headers.length).getValues();
      for (var i = 0; i < values.length; i++) {
        if (String(values[i][map.attemptId]) !== attemptId) continue;
        var sameBank = String(values[i][map.bankId] || '') === bankId;
        var sameUser = String(values[i][map.userName] || '') === userName;
        if (!sameBank || !sameUser) return { ok: false, error: 'attempt_id_conflict' };
        return {
          ok: true, attemptId: attemptId, duplicate: true,
          ts: String(values[i][map.ts] || new Date().toISOString()),
          pct: Number(values[i][map.pct]) || pct
        };
      }
    }

    var ts = new Date().toISOString();
    officialExamAppendResult_(sheet, headerInfo, {
      attemptId: attemptId,
      ts: ts,
      bankId: bankId,
      title: officialExamText_(body.title || (body.extra && body.extra.title), 300),
      target: officialExamText_(body.target || (body.extra && body.extra.target), 100),
      userId: officialExamText_(body.userId, 200),
      username: officialExamText_(body.username, 200),
      userName: userName,
      userUnit: userUnit,
      correct: correct,
      wrong: isNaN(wrong) ? '' : wrong,
      skip: isNaN(skip) ? '' : skip,
      total: total,
      pct: pct,
      score10: Math.round(correct / total * 100) / 10,
      spentSec: spentSec,
      device: officialExamText_(body.device, 50),
      answersJson: answersJson
    });
    var result = { ok: true, attemptId: attemptId, ts: ts, pct: pct };
    if (!clientAttemptId) result.idempotent = false;
    return result;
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
