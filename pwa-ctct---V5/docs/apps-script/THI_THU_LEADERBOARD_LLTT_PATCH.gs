/**
 * PATCH Thi thử: submitResult + myResults + leaderboard (gồm đối tượng LLTT).
 *
 * Source Apps Script Thi thử (VITE_MOCK_EXAM_API_URL / VITE_TRY_EXAM_API_URL)
 * KHÔNG có trong repo này. Đây là patch/hợp đồng để chủ sở hữu dán vào đúng
 * project đang chạy (giữ nguyên listBanks/questions/questionsXlsx hiện có),
 * đối chiếu tên sheet/cột thật rồi tự deploy. Repo không tự deploy.
 * Xem docs/apps-script/README.md trước khi gắn.
 *
 * Frontend đang gọi:
 * - POST ?action=submitResult
 *   {action:'submitResult', attemptId, examCode:'mock_LLTT_<fileId>' |
 *    'mock_DQTV_<fileId>', name, unit, position, score:<số câu đúng>, total,
 *    details:[{index,question,chosen,correct,explanation}], topic:'LLTT'|'DQTV',
 *    timestamp}
 * - GET  ?action=myResults&name=<họ tên>&unit=<đơn vị>
 * - GET  ?action=leaderboard&bank=mock_LLTT_<fileId>&scope=user|unit&limit=50
 *
 * LLTT = Lực lượng thường trực, DQTV = Dân quân tự vệ. Hai đối tượng dùng
 * folder ngân hàng riêng (VITE_BANK_LLTT / VITE_BANK_DQTV ở frontend) và
 * bankId chứa tiền tố mock_LLTT_ / mock_DQTV_. Leaderboard lọc đúng examCode;
 * dòng cũ thiếu examCode chỉ được tính khi topic khớp đối tượng của bank và
 * được đếm ở legacyRowsIncluded để chủ sở hữu đối chiếu, tránh trộn LLTT/DQTV.
 *
 * Sheet: đặt MOCK_RESULT_SHEET_ đúng sheet submitResult hiện đang ghi.
 * Cột chuẩn (thêm ở cuối nếu thiếu, không đổi thứ tự cột cũ):
 * attemptId, ts, examCode, target, name, unit, position, score, total, pct,
 * detailsJson. Dòng cũ dùng tên cột khác (bankId/userName/userUnit/correct/
 * timestamp/topic) vẫn đọc được qua alias ở mockResultRow_().
 * Sheet không tồn tại hoặc header không nhận diện được:
 * {ok:false,error:'mock_result_sheet_not_configured'} — không trả rỗng giả
 * vờ thành công. Chủ sở hữu phải tạo/đổi tên sheet hoặc sửa hằng số trên.
 *
 * Idempotency/privacy/rollback:
 * - attemptId ổn định qua thử lại: trùng attemptId + cùng examCode/người
 *   trả duplicate:true, không ghi thêm; khác examCode/người:
 *   attempt_id_conflict. Thiếu attemptId: vẫn ghi, idempotent:false.
 * - leaderboard chỉ trả rank/name/unit/pct/attempts (scope=unit: unit/pct/
 *   attempts/people). Không trả detailsJson/đáp án/position. myResults chỉ
 *   trả tóm tắt của đúng name+unit được hỏi; API Thi thử không có token nên
 *   đây là định danh yếu — không mở thêm trường nhạy cảm qua hai action này,
 *   và sheet kết quả chỉ chia sẻ cho đầu mối quản trị.
 * - Rollback: deploy lại version trước; cột thêm ở cuối nên bản cũ vẫn đọc
 *   được. Không xóa cột attemptId/examCode.
 */
var MOCK_RESULT_SHEET_ = 'Kết quả thi thử';
var MOCK_RESULT_HEADERS_ = ['attemptId','ts','examCode','target','name','unit','position','score','total','pct','detailsJson'];

function mockExamJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function mockExamText_(value, maxLength) {
  var text = String(value == null ? '' : value).trim().slice(0, maxLength || 300);
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return text;
}

function mockExamFold_(value) {
  return String(value == null ? '' : value).trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ');
}

/** Đối tượng từ bankId/topic: 'LLTT' | 'DQTV' | ''. */
function mockExamTarget_(bankId, topic) {
  var bank = String(bankId || '').toUpperCase();
  if (bank.indexOf('MOCK_LLTT_') === 0 || bank === 'LLTT') return 'LLTT';
  if (bank.indexOf('MOCK_DQTV_') === 0 || bank === 'DQTV') return 'DQTV';
  var folded = mockExamFold_(topic);
  if (folded === 'lltt' || folded.indexOf('luc luong thuong truc') >= 0) return 'LLTT';
  if (folded === 'dqtv' || folded.indexOf('dan quan tu ve') >= 0) return 'DQTV';
  return '';
}

function mockResultSheet_(createIfMissing) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return null;
  var sheet = ss.getSheetByName(MOCK_RESULT_SHEET_);
  if (!sheet && createIfMissing) sheet = ss.insertSheet(MOCK_RESULT_SHEET_);
  return sheet;
}

/** Như patch Kiểm tra: thêm cột thiếu ở cuối; header lạ hoàn toàn -> null. */
function mockResultEnsureHeaders_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(MOCK_RESULT_HEADERS_);
    sheet.setFrozenRows(1);
  }
  var width = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, width).getValues()[0]
    .map(function (value) { return String(value || '').trim(); });
  var aliases = ['bankId','userName','userUnit','correct','timestamp','topic','answersJson'];
  var known = headers.filter(function (header) {
    return MOCK_RESULT_HEADERS_.indexOf(header) >= 0 || aliases.indexOf(header) >= 0;
  });
  if (known.length === 0) return null;
  var missing = MOCK_RESULT_HEADERS_.filter(function (header) {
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

function mockResultPick_(row, map, names) {
  for (var i = 0; i < names.length; i++) {
    if (map[names[i]] != null && row[map[names[i]]] !== '') return row[map[names[i]]];
  }
  return '';
}

/** Chuẩn hóa một dòng sheet (kể cả cột alias cũ) thành bản ghi tóm tắt. */
function mockResultRow_(row, map) {
  var examCode = String(mockResultPick_(row, map, ['examCode','bankId','bank']) || '');
  var topic = String(mockResultPick_(row, map, ['target','topic']) || '');
  var score = Number(mockResultPick_(row, map, ['score','correct']));
  var total = Number(mockResultPick_(row, map, ['total']));
  var pctRaw = Number(mockResultPick_(row, map, ['pct','percent']));
  var pct = isFinite(pctRaw) && pctRaw > 0 ? pctRaw
    : (total > 0 && isFinite(score) ? Math.round(score / total * 100) : NaN);
  return {
    attemptId: String(mockResultPick_(row, map, ['attemptId']) || ''),
    ts: String(mockResultPick_(row, map, ['ts','timestamp','submittedAt']) || ''),
    examCode: examCode,
    target: mockExamTarget_(examCode, topic),
    name: String(mockResultPick_(row, map, ['name','userName','fullName']) || ''),
    unit: String(mockResultPick_(row, map, ['unit','userUnit','unitName']) || ''),
    score: isFinite(score) ? score : 0,
    total: isFinite(total) ? total : 0,
    pct: pct
  };
}

function mockResultReadAll_() {
  var sheet = mockResultSheet_(false);
  if (!sheet) return null;
  var headerInfo = mockResultEnsureHeaders_(sheet);
  if (!headerInfo) return null;
  if (sheet.getLastRow() < 2) return { rows: [], headerInfo: headerInfo, sheet: sheet };
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headerInfo.headers.length).getValues();
  var rows = values.map(function (row) { return mockResultRow_(row, headerInfo.map); })
    .filter(function (row) { return row.name && isFinite(row.pct); });
  return { rows: rows, headerInfo: headerInfo, sheet: sheet };
}

function handleMockSubmitResult_(body) {
  body = body || {};
  var examCode = mockExamText_(body.examCode || body.bankId || body.bank, 300);
  var name = mockExamText_(body.name || body.userName, 200);
  var unit = mockExamText_(body.unit || body.userUnit, 200);
  var total = Number(body.total);
  var score = Number(body.score != null ? body.score : body.correct);
  if (!examCode) return { ok: false, error: 'bank_not_found' };
  if (!name || !(total > 0) || total > 1000 || Math.floor(total) !== total ||
      !(score >= 0) || score > total || Math.floor(score) !== score) {
    return { ok: false, error: 'invalid_submit_payload' };
  }
  var detailsJson = JSON.stringify(Array.isArray(body.details) ? body.details : []);
  if (detailsJson.length > 45000) return { ok: false, error: 'invalid_submit_payload' };
  var clientAttemptId = mockExamText_(body.attemptId, 200);
  var attemptId = clientAttemptId || ('mock_' + Utilities.getUuid());
  var pct = Math.round(score / total * 100);
  var target = mockExamTarget_(examCode, body.topic || body.target);

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sheet = mockResultSheet_(true);
    if (!sheet) return { ok: false, error: 'mock_result_sheet_not_configured' };
    var headerInfo = mockResultEnsureHeaders_(sheet);
    if (!headerInfo) return { ok: false, error: 'mock_result_sheet_not_configured' };
    var existing = mockResultReadAll_();
    var rows = existing ? existing.rows : [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].attemptId !== attemptId) continue;
      if (rows[i].examCode !== examCode || mockExamFold_(rows[i].name) !== mockExamFold_(name)) {
        return { ok: false, error: 'attempt_id_conflict' };
      }
      return { ok: true, attemptId: attemptId, duplicate: true, ts: rows[i].ts, pct: rows[i].pct };
    }
    var ts = new Date().toISOString();
    var record = {
      attemptId: attemptId, ts: ts, examCode: examCode, target: target,
      name: name, unit: unit, position: mockExamText_(body.position, 200),
      score: score, total: total, pct: pct, detailsJson: detailsJson
    };
    sheet.appendRow(headerInfo.headers.map(function (header) {
      return record[header] == null ? '' : record[header];
    }));
    var result = { ok: true, attemptId: attemptId, ts: ts, pct: pct, target: target };
    if (!clientAttemptId) result.idempotent = false;
    return result;
  } finally {
    lock.releaseLock();
  }
}

/** GET ?action=myResults&name=&unit= — chỉ tóm tắt, không details/đáp án. */
function handleMockMyResults_(params) {
  params = params || {};
  var data = mockResultReadAll_();
  if (!data) return { ok: false, error: 'mock_result_sheet_not_configured' };
  var name = mockExamFold_(params.name || params.user || '');
  var unit = mockExamFold_(params.unit || '');
  if (!name) return { ok: false, error: 'invalid_my_results_query' };
  var items = data.rows.filter(function (row) {
    return mockExamFold_(row.name) === name && (!unit || mockExamFold_(row.unit) === unit);
  }).sort(function (a, b) { return String(b.ts).localeCompare(String(a.ts)); })
    .slice(0, 100)
    .map(function (row) {
      return {
        attemptId: row.attemptId, ts: row.ts, examCode: row.examCode,
        target: row.target, name: row.name, unit: row.unit,
        score: row.score, total: row.total, pct: row.pct
      };
    });
  return { ok: true, items: items };
}

/**
 * GET ?action=leaderboard&bank=mock_LLTT_<fileId>&scope=user|unit&limit=50
 * scope=user: điểm % cao nhất của mỗi người (name+unit) trong đúng bank.
 * scope=unit: % trung bình của lượt tốt nhất mỗi người, theo đơn vị.
 */
function handleMockLeaderboard_(params) {
  params = params || {};
  var bank = String(params.bank || params.bankId || params.examCode || '').trim();
  var scope = String(params.scope || 'user').trim().toLowerCase() === 'unit' ? 'unit' : 'user';
  var limit = Math.min(200, Math.max(1, Number(params.limit) || 50));
  var data = mockResultReadAll_();
  if (!data) return { ok: false, error: 'mock_result_sheet_not_configured' };
  var target = mockExamTarget_(bank, params.target || params.topic);
  var legacyRowsIncluded = 0;
  var rows = data.rows.filter(function (row) {
    if (!bank) return true;
    if (row.examCode === bank) return true;
    // Dòng cũ thiếu examCode: chỉ tính khi đối tượng khớp bank LLTT/DQTV.
    if (!row.examCode && target && row.target === target) { legacyRowsIncluded++; return true; }
    return false;
  });

  var bestByPerson = {};
  rows.forEach(function (row) {
    var key = mockExamFold_(row.name) + '|' + mockExamFold_(row.unit);
    var current = bestByPerson[key];
    if (!current) {
      bestByPerson[key] = { name: row.name, unit: row.unit, pct: row.pct, attempts: 1, ts: row.ts };
    } else {
      current.attempts++;
      if (row.pct > current.pct) { current.pct = row.pct; current.ts = row.ts; }
    }
  });
  var people = Object.keys(bestByPerson).map(function (key) { return bestByPerson[key]; });

  var items;
  if (scope === 'unit') {
    var byUnit = {};
    people.forEach(function (person) {
      var key = mockExamFold_(person.unit) || '(chưa ghi đơn vị)';
      if (!byUnit[key]) byUnit[key] = { unit: person.unit || '(chưa ghi đơn vị)', pctTotal: 0, people: 0, attempts: 0 };
      byUnit[key].pctTotal += person.pct;
      byUnit[key].people++;
      byUnit[key].attempts += person.attempts;
    });
    items = Object.keys(byUnit).map(function (key) {
      var row = byUnit[key];
      return {
        name: row.unit, unit: row.unit,
        pct: Math.round(row.pctTotal / row.people),
        attempts: row.attempts, people: row.people
      };
    });
  } else {
    items = people.map(function (person) {
      return { name: person.name, unit: person.unit, pct: person.pct, attempts: person.attempts };
    });
  }
  items.sort(function (a, b) {
    return b.pct - a.pct || b.attempts - a.attempts || String(a.name).localeCompare(String(b.name), 'vi');
  });
  items = items.slice(0, limit).map(function (item, index) {
    item.rank = index + 1;
    return item;
  });
  return {
    ok: true, scope: scope, bank: bank, target: target,
    items: items, legacyRowsIncluded: legacyRowsIncluded
  };
}

/**
 * Route mẫu — gắn vào doGet/doPost hiện có, giữ nguyên các action cũ:
 *   doGet:  if (action === 'leaderboard') return mockExamJson_(handleMockLeaderboard_(e.parameter));
 *           if (action === 'myResults')   return mockExamJson_(handleMockMyResults_(e.parameter));
 *   doPost: if (body.action === 'submitResult') return mockExamJson_(handleMockSubmitResult_(body));
 */
function mockExamRouteGet_(e) {
  var action = String(e && e.parameter && e.parameter.action || '');
  if (action === 'leaderboard') return mockExamJson_(handleMockLeaderboard_(e.parameter));
  if (action === 'myResults') return mockExamJson_(handleMockMyResults_(e.parameter));
  return null;
}

function mockExamRoutePost_(body) {
  if (body && body.action === 'submitResult') return mockExamJson_(handleMockSubmitResult_(body));
  return null;
}
