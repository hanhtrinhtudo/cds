/**
 * THI THỬ DQTV/LLTT — bản TEST/PR#4 (WP-06), KHÔNG phải bản Production.
 * Nguồn: source gốc chủ sở hữu cấp (THI_THU_APPS_SCRIPT_DA_SUA.gs, 491 dòng)
 * đã tích hợp patch leaderboard LLTT; bản này giữ nguyên nghiệp vụ
 * listBanks/startAttempt/submitResult/myResults/leaderboard/materials/
 * topWrong và bổ sung bảo mật: cấp đề chỉ qua POST startAttempt có xác
 * thực phiên, máy chủ đóng băng bộ câu hỏi của từng lượt (sheet Attempts)
 * với định danh câu hỏi duy nhất; chế độ thi thử (mock, tính điểm/xếp
 * hạng) không trả đáp án/giải thích, chế độ tự luyện (practice) được xem
 * đáp án nhưng không vào xếp hạng; nộp bài phải khớp đúng bộ đề của lượt,
 * từ chối câu ngoài đề/trùng/tổng số sai; attemptId bắt buộc hợp lệ ràng
 * buộc tài khoản/examCode/bộ đề; DQTV/LLTT thống kê riêng; GET
 * questions/questionsXlsx/mixQuestions bị đóng (start_attempt_required).
 *
 * CẤU HÌNH TEST BẮT BUỘC (chủ sở hữu xác nhận khi deploy, không hardcode ID):
 * Project Settings > Script Properties đặt:
 *   THI_THU_AUTH_SHEET_ID     = ID spreadsheet Auth TEST ("Người dùng" +
 *                               "Phiên đăng nhập" của cùng môi trường đăng nhập)
 *   THI_THU_BANK_FOLDER_DQTV  = ID thư mục Drive TEST ngân hàng DQTV
 *                               (trùng VITE_BANK_DQTV của frontend TEST)
 *   THI_THU_BANK_FOLDER_LLTT  = ID thư mục Drive TEST ngân hàng LLTT
 *                               (trùng VITE_BANK_LLTT của frontend TEST)
 *   THI_THU_RESULT_SHEET_ID   = (tùy chọn) ID spreadsheet kết quả TEST;
 *                               bỏ trống = spreadsheet gắn với project TEST
 * Thiếu cấu hình: API trả lỗi *_not_configured (fail-closed), không ghi dữ liệu.
 * Cần bật Services > Drive API (Advanced) như bản gốc. Chỉ deploy vào
 * project TEST riêng; sao lưu source + spreadsheet kết quả trước khi thay;
 * deploy phiên bản mới giữ nguyên URL của project TEST đó.
 */
/**
 * CTĐ, CTCT – API PWA (bản chuẩn)
 * - Hỗ trợ đọc Google Sheets & Excel .xlsx (Shared Drive, Shortcut).
 * - Trộn đề theo thư mục.
 * - Ghi kết quả + bôi màu ĐÚNG/SAI.
 *
 * Cần bật: Services → Drive API (Advanced) & GCP → Google Drive API.
 */

/* WP-06 live-evidence build marker (TEST only; no secret). Ping/health of
 * all three TEST backends report this exact build/version string. */
const WP06_VERIFY_BUILD_ = 'WP06-live-evidence-v2';
function wp06Ping_(){
  return { ok:true, environment:'test', service:'thi_thu',
    build:WP06_VERIFY_BUILD_, version:WP06_VERIFY_BUILD_,
    actions:['ping','health','listBanks','startAttempt','submitResult','myResults','adminResults','leaderboard','topWrong','materials','wp06.verify.realBackupRestore'] };
}

const TZ = 'Asia/Ho_Chi_Minh';
const SHEET_QUESTIONS = 'Câu hỏi';

// Bảng điểm
const SUM_SHEET_NAME = 'Tổng hợp';
const DET_SHEET_NAME = 'Chi tiết';
const SUM_HEADERS = ['Thời gian','Mã đề','Họ và tên','Đơn vị','Chức vụ','Đối tượng','Điểm','Tổng số câu','attemptId','examCode','username','mode','Sai','Bỏ trống'];
const DET_HEADERS = ['Thời gian','Mã đề','Họ và tên','Đơn vị','Chức vụ','Đối tượng','Số thứ tự','Câu hỏi','Đáp án đã chọn','Đáp án đúng','Kết quả'];

/* =================== Helpers =================== */
/* ===== Cấu hình TEST + xác thực phiên + allowlist ngân hàng (WP-06) =====
 * ID không hardcode: chủ sở hữu đặt Script Properties khi deploy TEST.
 * Thiếu cấu hình -> lỗi *_not_configured, không đọc/ghi dữ liệu. */
function scriptProperty_(name){
  try { return String(PropertiesService.getScriptProperties().getProperty(name) || '').trim(); }
  catch(e){ return ''; }
}
const AUTH_SHEET_ID = scriptProperty_('THI_THU_AUTH_SHEET_ID');
const BANK_FOLDER_DQTV = scriptProperty_('THI_THU_BANK_FOLDER_DQTV');
const BANK_FOLDER_LLTT = scriptProperty_('THI_THU_BANK_FOLDER_LLTT');
const RESULT_SHEET_ID = scriptProperty_('THI_THU_RESULT_SHEET_ID');
function resultSpreadsheet_(){
  var ss = RESULT_SHEET_ID ? SpreadsheetApp.openById(RESULT_SHEET_ID)
                           : SpreadsheetApp.getActiveSpreadsheet();
  if(!ss) throw new Error('result_sheet_not_configured');
  return ss;
}
function allowedBankFolders_(){
  var folders = [];
  if(BANK_FOLDER_DQTV) folders.push({ target:'DQTV', folderId:BANK_FOLDER_DQTV });
  if(BANK_FOLDER_LLTT) folders.push({ target:'LLTT', folderId:BANK_FOLDER_LLTT });
  return folders;
}
function requireBankFolder_(folderId){
  var folders = allowedBankFolders_();
  if(!folders.length) throw new Error('bank_folder_not_configured');
  var hit = folders.filter(function(f){ return f.folderId === String(folderId || '').trim(); })[0];
  if(!hit) throw new Error('folder_not_allowed');
  return hit;
}
/** File chỉ được đọc khi nằm trực tiếp trong thư mục ngân hàng DQTV/LLTT đã cấu hình. */
function requireBankFile_(fileId){
  var folders = allowedBankFolders_();
  if(!folders.length) throw new Error('bank_folder_not_configured');
  var file;
  try { file = DriveApp.getFileById(String(fileId || '').trim()); }
  catch(e){ throw new Error('bank_not_found'); }
  var parents = file.getParents();
  while(parents.hasNext()){
    var parentId = parents.next().getId();
    var hit = folders.filter(function(f){ return f.folderId === parentId; })[0];
    if(hit) return { file:file, target:hit.target, folderId:parentId };
  }
  throw new Error('folder_not_allowed');
}
function safeText_(value, maxLength){
  var text = String(value == null ? '' : value).trim().slice(0, maxLength || 300);
  if(/^[=+\-@]/.test(text)) text = "'" + text;
  return text;
}
function intOrNaN_(value){
  var n = Number(value);
  return isFinite(n) && Math.floor(n) === n ? n : NaN;
}
function foldText_(value){
  return String(value || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
}
function headerKey_(value){ return foldText_(value).replace(/[^a-z0-9]/g, ''); }
function headerIndex_(headers, aliases){
  var keys = headers.map(headerKey_);
  for(var i = 0; i < aliases.length; i++){
    var j = keys.indexOf(aliases[i]);
    if(j >= 0) return j;
  }
  return -1;
}
/**
 * Xác thực token phiên đăng nhập qua spreadsheet Auth cùng môi trường
 * ("Phiên đăng nhập" + "Người dùng"). Danh tính từ máy chủ; họ tên/đơn vị
 * client gửi không còn là căn cứ tra kết quả.
 */
function authUserFromToken_(token){
  if(!AUTH_SHEET_ID) throw new Error('identity_not_configured');
  token = String(token || '').trim();
  if(!token) return null;
  var ss = SpreadsheetApp.openById(AUTH_SHEET_ID);
  var sessions = ss.getSheetByName('Phiên đăng nhập') || ss.getSheetByName('Sessions');
  var users = ss.getSheetByName('Người dùng') || ss.getSheetByName('Users');
  if(!sessions || !users) throw new Error('identity_not_configured');
  var sVals = sessions.getDataRange().getValues();
  if(sVals.length < 2) return null;
  var sHead = sVals[0].map(String);
  var iTok = headerIndex_(sHead, ['token','sessiontoken']);
  var iUid = headerIndex_(sHead, ['userid','id']);
  var iExp = headerIndex_(sHead, ['hethan','expire','expiresat','expiry']);
  if(iTok < 0 || iUid < 0) throw new Error('identity_not_configured');
  var userId = '';
  for(var r = 1; r < sVals.length; r++){
    if(String(sVals[r][iTok] || '') !== token) continue;
    if(iExp >= 0){
      var exp = new Date(sVals[r][iExp]);
      if(!isNaN(exp) && exp.getTime() < Date.now()) return null;
    }
    userId = String(sVals[r][iUid] || '');
    break;
  }
  if(!userId) return null;
  var uVals = users.getDataRange().getValues();
  if(uVals.length < 2) return null;
  var uHead = uVals[0].map(String);
  var iId = headerIndex_(uHead, ['id','userid']);
  var iUser = headerIndex_(uHead, ['taikhoan','username','account','email']);
  var iName = headerIndex_(uHead, ['hovaten','hoten','fullname','name']);
  var iUnit = headerIndex_(uHead, ['donvi','unit']);
  var iRole = headerIndex_(uHead, ['vaitro','role']);
  var iStatus = headerIndex_(uHead, ['trangthai','status']);
  var iTarget = headerIndex_(uHead, ['doituong','target','audience','nhomdoituong']);
  var iForce = headerIndex_(uHead, ['forcestatus','trangthailucluong']);
  if(iId < 0) throw new Error('identity_not_configured');
  for(var u = 1; u < uVals.length; u++){
    if(String(uVals[u][iId] || '') !== userId) continue;
    var status = iStatus >= 0 ? headerKey_(uVals[u][iStatus]) : 'active';
    if(status && ['active','approved','daduyet','hoatdong'].indexOf(status) < 0) return null;
    return {
      userId: userId,
      username: iUser >= 0 ? String(uVals[u][iUser] || '').trim() : '',
      userName: iName >= 0 ? String(uVals[u][iName] || '').trim() : '',
      userUnit: iUnit >= 0 ? String(uVals[u][iUnit] || '').trim() : '',
      role: iRole >= 0 ? String(uVals[u][iRole] || '').trim() : '',
      target: iTarget >= 0 ? String(uVals[u][iTarget] || '').trim() : '',
      forceStatus: iForce >= 0 ? String(uVals[u][iForce] || '').trim() : ''
    };
  }
  return null;
}
function requireAuth_(token){
  var user = authUserFromToken_(token);
  if(!user || !user.userName) throw new Error('auth_required');
  return user;
}
var KNOWN_ERRORS_ = ['unknown_action','missing_folderId','missing_fileId','missing_sheetId',
  'bank_not_found','folder_not_allowed','bank_folder_not_configured','identity_not_configured',
  'auth_required','forbidden','invalid_submit_payload','attempt_id_conflict','target_mismatch',
  'bank_required','result_sheet_not_configured','result_sheet_header_mismatch','drive_copy_failed',
  'start_attempt_required','invalid_attempt_id','attempt_not_found','attempt_already_submitted',
  'invalid_bank','question_not_in_attempt','duplicate_question','invalid_mode','learner_left_force'];
function validAttemptId_(value){
  return /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/.test(String(value || ''));
}
function requireAttemptId_(value){
  var id = String(value || '').trim();
  if(!validAttemptId_(id)) throw new Error('invalid_attempt_id');
  return id;
}
function hashText_(raw){
  var h = 5381;
  raw = String(raw || '');
  for(var i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
function answersFingerprint_(pairs){
  var raw = pairs.slice().sort().join('|');
  return 'fp' + hashText_(raw) + '_' + raw.length;
}
function publicError_(err){
  var msg = String(err && err.message || err || '');
  for(var i = 0; i < KNOWN_ERRORS_.length; i++) if(msg.indexOf(KNOWN_ERRORS_[i]) >= 0) return KNOWN_ERRORS_[i];
  return 'internal_error';
}
function errorJson_(err){ return json_({ ok:false, error:publicError_(err) }); }

function nowVN(){ return Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss'); }
function json_(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function text_(s){ return ContentService.createTextOutput(String(s)).setMimeType(ContentService.MimeType.TEXT); }
function getOrCreateSheet(ss, name){ return ss.getSheetByName(name) || ss.insertSheet(name); }
function ensureHeaders(sh, headers){
  var width = Math.max(sh.getLastColumn(), 1);
  var cur = sh.getLastRow() ? sh.getRange(1,1,1,width).getValues()[0].map(function(v){ return String(v||'').trim(); }) : [];
  while(cur.length && !cur[cur.length-1]) cur.pop();
  if(!cur.length){ sh.getRange(1,1,1,headers.length).setValues([headers]); sh.setFrozenRows(1); return; }
  // Chỉ bổ sung cột còn thiếu ở cuối khi tiêu đề hiện có là tiền tố đúng
  // thứ tự; header lạ/khác thứ tự -> từ chối thay vì ghi đè làm sai dữ liệu cũ.
  for(var i = 0; i < Math.min(cur.length, headers.length); i++){
    if(headerKey_(cur[i]) !== headerKey_(headers[i])) throw new Error('result_sheet_header_mismatch:' + sh.getName() + ':col' + (i+1) + ':expected=' + headers[i] + ':actual=' + cur[i]);
  }
  if(cur.length < headers.length){
    // R07: sao lưu bản sao bảng trước migration, idempotent khi đã đủ cột.
    var ss = sh.getParent();
    var stamp = Utilities.formatDate(new Date(), TZ, 'yyyyMMddHHmmss');
    var base = ('Backup_' + sh.getName() + '_' + stamp).slice(0, 95);
    var bname = base, bi = 2;
    while(ss.getSheetByName(bname)) bname = (base + '_' + (bi++)).slice(0, 100);
    sh.copyTo(ss).setName(bname);
    sh.getRange(1, cur.length+1, 1, headers.length-cur.length).setValues([headers.slice(cur.length)]);
  }
}
function shuffle_(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }

function normHeader_(s){
  s = String(s || '').toLowerCase().trim();
  const map = { á:'a',à:'a',ạ:'a',ả:'a',ã:'a',ă:'a',ắ:'a',ằ:'a',ặ:'a',ẳ:'a',ẵ:'a',â:'a',ấ:'a',ầ:'a',ậ:'a',ẩ:'a',ẫ:'a',
    é:'e',è:'e',ẹ:'e',ẻ:'e',ẽ:'e',ê:'e',ế:'e',ề:'e',ệ:'e',ể:'e',ễ:'e', í:'i',ì:'i',ị:'i',ỉ:'i',ĩ:'i',
    ó:'o',ò:'o',ọ:'o',ỏ:'o',õ:'o',ô:'o',ố:'o',ồ:'o',ộ:'o',ổ:'o',ỗ:'o',ơ:'o',ớ:'o',ờ:'o',ợ:'o',ở:'o',ỡ:'o',
    ú:'u',ù:'u',ụ:'u',ủ:'u',ũ:'u',ư:'u',ứ:'u',ừ:'u',ự:'u',ử:'u',ữ:'u', ý:'y',ỳ:'y',ỵ:'y',ỷ:'y',ỹ:'y', đ:'d' };
  s = s.replace(/[áàạảãăắằặẳẵâấầậẩẫéèẹẻẽêếềệểễíìịỉĩóòọỏõôốồộổỗơớờợởỡúùụủũưứừựửữýỳỵỷỹđ]/g,c=>map[c]||c);
  return s.replace(/\s+/g,'');
}
function colIndexBy_(headerRow, labels){
  const normHeader = headerRow.map(normHeader_);
  for (const lab of labels){
    const i = normHeader.indexOf(normHeader_(lab));
    if (i >= 0) return i + 1;
  }
  return -1;
}

/* ============== Đọc câu hỏi từ Spreadsheet ============== */
function readQuestionsFromSpreadsheet_(ss, tabName){
  const sh = ss.getSheetByName(tabName) || ss.getSheets()[0];
  const values = sh.getDataRange().getValues();
  if (!values || !values.length) return [];

  // dò header theo tên cột linh hoạt
  const header = values[0];
  const iQ   = colIndexBy_(header, ['Câu hỏi','Cau hoi','Question']) - 1;
  const iA   = colIndexBy_(header, ['A','PA A','Đáp án A','Phương án A','Phuong an A']) - 1;
  const iB   = colIndexBy_(header, ['B','PA B','Đáp án B','Phương án B','Phuong an B']) - 1;
  const iC   = colIndexBy_(header, ['C','PA C','Đáp án C','Phương án C','Phuong an C']) - 1;
  const iD   = colIndexBy_(header, ['D','PA D','Đáp án D','Phương án D','Phuong an D']) - 1;
  const iAns = colIndexBy_(header, ['Đáp án','Dap an','Answer','Correct','Đáp án đúng']) - 1;
  const iExp = colIndexBy_(header, ['Giải thích','Giai thich','Explanation','Explain']) - 1;
  const iId  = colIndexBy_(header, ['ID','Mã câu','Ma cau','QuestionId','qid']) - 1;

  const startRow = 1; // có header ở hàng 1
  const out = [];
  for (let r=startRow; r<values.length; r++){
    const row = values[r];
    const q = String((iQ>=0?row[iQ]:row[0]) || '').trim();
    if (!q) continue;
    const A = String((iA>=0?row[iA]:row[1]) || '');
    const B = String((iB>=0?row[iB]:row[2]) || '');
    const C = String((iC>=0?row[iC]:row[3]) || '');
    const D = String((iD>=0?row[iD]:row[4]) || '');
    const ans = String((iAns>=0?row[iAns]:row[5]) || '').replace(/\./g,'').trim().toUpperCase();
    if (!['A','B','C','D'].includes(ans)) continue;
    const declaredId = iId >= 0 ? String(row[iId] || '').trim() : '';
    out.push({
      id: declaredId || ('q_' + hashText_(foldText_(q) + '|' + A + '|' + B + '|' + C + '|' + D)),
      question: q,
      options: { A,B,C,D },
      answer: ans,
      explanation: String((iExp>=0?row[iExp]:row[6]) || '')
    });
  }
  return out;
}

function copyXlsxToTempSheet_(fileId) {
  // Thử copy trực tiếp trước
  try {
    const tmp = Drive.Files.copy(
      { title: 'tmp_' + fileId, mimeType: MimeType.GOOGLE_SHEETS },
      fileId,
      { supportsAllDrives: true, supportsTeamDrives: true }
    );
    return tmp.id;
  } catch (e) {
    // Nếu fail, có thể là shortcut → resolve realId rồi copy lại
    const meta = Drive.Files.get(fileId, { supportsAllDrives: true });
    const realId =
      (meta.mimeType === 'application/vnd.google-apps.shortcut' && meta.shortcutDetails?.targetId)
        ? meta.shortcutDetails.targetId
        : fileId;

    const tmp = Drive.Files.copy(
      { title: 'tmp_' + realId, mimeType: MimeType.GOOGLE_SHEETS },
      realId,
      { supportsAllDrives: true, supportsTeamDrives: true }
    );
    return tmp.id;
  }
}


/* ============== Mã đề 4 chữ số ============== */
function genExamCode4_(){
  const ss  = resultSpreadsheet_();
  const det = ss.getSheetByName(DET_SHEET_NAME) || ss.insertSheet(DET_SHEET_NAME);
  for (let tries=0; tries<20; tries++){
    const code=('0000'+Math.floor(Math.random()*10000)).slice(-4);
    const hit = det.createTextFinder(code).matchEntireCell(true).findNext();
    if (!hit) return code;
  }
  return Utilities.formatDate(new Date(), TZ, 'HHmm');
}

/* ============== Ghi kết quả + bôi màu ĐÚNG/SAI ============== */
function appendResultBlock_(sum, det, ts, code, data) {
  // Tổng hợp
  sum.appendRow([ ts, code, safeText_(data.name,200), safeText_(data.unit,200), safeText_(data.position,200), safeText_(data.topic,50), data.score||0, data.total||0, safeText_(data.attemptId,200), safeText_(data.examCode,300), safeText_(data.username,200), safeText_(data.mode || 'mock',20), data.wrong||0, data.skip||0 ]);

  // Chi tiết
  const details = Array.isArray(data.details) ? data.details : [];
  if (!details.length) return;

  const rows = details.map((d,i) => [
    i===0?ts:'', i===0?code:'', i===0?safeText_(data.name,200):'', i===0?safeText_(data.unit,200):'', i===0?safeText_(data.position,200):'', i===0?safeText_(data.topic,50):'',
    d.index||'', safeText_(d.question,2000), safeText_(d.chosen,10), safeText_(d.correct,10), '' // Kết quả
  ]);

  const startRow = det.getLastRow() + 1;
  det.getRange(startRow,1,rows.length,rows[0].length).setValues(rows);

  // Tìm cột
  const headers = det.getRange(1,1,1,det.getLastColumn()).getValues()[0] || [];
  const colQues    = colIndexBy_(headers, ['Câu hỏi','Cau hoi','Question']);
  const colChosen  = colIndexBy_(headers, ['Đáp án đã chọn','Dap an da chon','Chosen']);
  const colCorrect = colIndexBy_(headers, ['Đáp án đúng','Dap an dung','Correct']);
  const colResult  = colIndexBy_(headers, ['Kết quả','Ket qua','Result']);

  // Wrap câu hỏi
  try{
    if (colQues>0){
      const n = Math.max(0, det.getLastRow()-1);
      if (n>0) det.getRange(2,colQues,n,1).setWrap(true).setVerticalAlignment('top') 
      .setHorizontalAlignment('left');
      det.autoResizeColumn(colQues);
    }
  }catch(_){}

  // Điền ĐÚNG/SAI + tô màu
  if (colChosen>0 && colCorrect>0 && colResult>0){
    const chosenVals  = det.getRange(startRow, colChosen,  details.length, 1).getValues();
    const correctVals = det.getRange(startRow, colCorrect, details.length, 1).getValues();

    const GREEN='#16A34A', RED='#DC2626', WHITE='#FFFFFF';
    const texts=[], bgs=[], fgs=[], fws=[], aligns=[];
    for (let i=0;i<details.length;i++){
      const chosen  = String(chosenVals[i][0]||'').trim().toUpperCase();
      const correct = String(correctVals[i][0]||'').trim().toUpperCase();
      const ok = chosen && correct && chosen===correct;
      texts.push([ ok?'ĐÚNG':'SAI' ]);
      bgs.push([ ok?GREEN:RED ]);
      fgs.push([ WHITE ]);
      fws.push([ 'bold' ]);
      aligns.push([ 'center' ]);
    }
    det.getRange(startRow, colResult, details.length, 1)
       .setValues(texts)
       .setBackgrounds(bgs)
       .setFontColors(fgs)
       .setFontWeights(fws)
       .setHorizontalAlignments(aligns);
  }
}

/* =================== API =================== */
function doGet(e){
  const p = (e && e.parameter) || {};
  const action = (p.action || '').trim();
  try {
    if (!action || action === 'ping' || action === 'health') {
      var diag = Object.assign(wp06Ping_(), { up: true });
      try {
        diag.dqtvConfigured = Boolean(scriptProperty_('THI_THU_BANK_FOLDER_DQTV'));
        diag.llttConfigured = Boolean(scriptProperty_('THI_THU_BANK_FOLDER_LLTT'));
        diag.resultConfigured = Boolean(scriptProperty_('THI_THU_RESULT_SHEET_ID'));
        diag.authConfigured = Boolean(scriptProperty_('THI_THU_AUTH_SHEET_ID'));
        diag.dqtvFiles = diag.dqtvConfigured ? DriveApp.getFolderById(scriptProperty_('THI_THU_BANK_FOLDER_DQTV')).getFiles().hasNext() : false;
        diag.llttFiles = diag.llttConfigured ? DriveApp.getFolderById(scriptProperty_('THI_THU_BANK_FOLDER_LLTT')).getFiles().hasNext() : false;
      } catch (e3) { diag.diagError = String(e3 && e3.message || e3); }
      return json_(diag);
    }

    // 1) Ngân hàng trong thư mục DQTV/LLTT đã cấu hình (allowlist)
    if (action === 'listBanks' || action === 'banks') {
      const folderId = (p.folderId || '').trim();
      if (!folderId) {
        const merged = [];
        [['DQTV', scriptProperty_('THI_THU_BANK_FOLDER_DQTV')],
         ['LLTT', scriptProperty_('THI_THU_BANK_FOLDER_LLTT')]].filter(pair => pair[1]).forEach(pair => {
          const fid = pair[1];
          const sub = doGet({ parameter: { action: 'listBanks', folderId: fid } });
          try { const parsed = JSON.parse(sub.getContent()); (parsed.banks || []).forEach(b => { b.target = pair[0]; merged.push(b); }); } catch (e2) {}
        });
        return json_({ ok: true, banks: merged });
      }
      requireBankFolder_(folderId);
      const banks = [];
      const fileIt = DriveApp.getFolderById(folderId).getFiles();
      while (fileIt.hasNext()) {
        const f = fileIt.next();
        if (f.isTrashed()) continue;
        const mime = f.getMimeType();
        const type = mime === MimeType.GOOGLE_SHEETS ? 'gsheet'
          : /spreadsheetml\.sheet/i.test(mime) ? 'xlsx' : 'other';
        if (type === 'other') continue;
        // R01: đếm câu hợp lệ thực tế từ sheet ngân hàng; không đọc được/
        // trống/trùng mã xung đột -> questionCount null/0 + valid=false để
        // frontend hiện trung thực và khóa mở, không mặc định 50 câu.
        var counted = countBankQuestions_(f.getId(), { file: f });
        banks.push({ id: f.getId(), title: f.getName(), type, origId: f.getId(), isShortcut: false, folderId,
          questionCount: counted.count, totalOverride: counted.count,
          actualQuestionCount: counted.count, configuredQuestionCount: counted.count,
          eligibleQuestionCount: counted.count, questionCountValid: counted.valid });
      }
      return json_({ ok:true, banks });
    }

    // 2) Cấp đề chỉ qua POST startAttempt có xác thực; GET câu hỏi bị đóng
    // để đáp án không lộ qua URL không xác thực.
    if (action === 'questions' || action === 'questionsXlsx' || action === 'mixQuestions') {
      return json_({ ok:false, questions: [], error:'start_attempt_required' });
    }

    // 5) Câu sai nhiều nhất: chỉ vai trò quản lý/giảng dạy đã đăng nhập
    if (action === 'topWrong') {
      const actor = requireAuth_(p.token);
      const role = foldText_(actor.role).replace(/[\s-]+/g, '_');
      if (['admin','political_officer','instructor','leader','chi_huy','commander'].indexOf(role) < 0) {
        return json_({ ok:false, items: [], error:'forbidden' });
      }
      const topic = (p.topic || '').trim().toUpperCase();
      if (topic && topic !== 'DQTV' && topic !== 'LLTT') return json_({ ok:false, items: [], error:'target_mismatch' });
      const limit = Math.min(100, Math.max(1, parseInt(p.limit || '5', 10) || 5));
      const ss = resultSpreadsheet_();
      const det = ss.getSheetByName(DET_SHEET_NAME);
      if (!det) return json_({ ok:false, items: [], error:'result_sheet_not_configured' });
      const data = det.getDataRange().getValues();
      if (data.length < 2) return json_({ ok:true, items: [] });
      const H = data[0].map(normHeader_);
      const iTopic = H.indexOf(normHeader_('Đối tượng'));
      const iQues = H.indexOf(normHeader_('Câu hỏi'));
      const iChosen = H.indexOf(normHeader_('Đáp án đã chọn'));
      const iCorrect = H.indexOf(normHeader_('Đáp án đúng'));
      if ([iTopic,iQues,iChosen,iCorrect].some(i => i < 0)) {
        return json_({ ok:false, items: [], error:'result_sheet_header_mismatch' });
      }
      // Chi tiết ghi đối tượng ở dòng đầu mỗi lượt; kế thừa cho các dòng sau.
      const stat = {};
      let currentTopic = '';
      for (let r = 1; r < data.length; r++){
        const row = data[r];
        const t = String(row[iTopic] || '').trim().toUpperCase();
        if (t) currentTopic = t;
        const q = String(row[iQues] || '').trim();
        const ch = String(row[iChosen] || '').trim().toUpperCase();
        const co = String(row[iCorrect] || '').trim().toUpperCase();
        if (!q) continue;
        if (topic && currentTopic !== topic) continue;
        if (!stat[q]) stat[q] = { total:0, wrong:0 };
        stat[q].total++;
        if (ch && co && ch !== co) stat[q].wrong++;
      }
      const items = Object.keys(stat).map(q => {
        const st = stat[q];
        return { question:q, wrong:st.wrong, total:st.total, rate: st.total ? st.wrong / st.total : 0 };
      }).filter(x => x.total > 0)
        .sort((a,b) => (b.rate - a.rate) || (b.total - a.total))
        .slice(0, limit);
      return json_({ ok:true, items });
    }

    // 6) Tài liệu PDF trong thư mục ngân hàng đã cấu hình
    if (action === 'materials') {
      const folderId = (p.folderId || '').trim();
      if (!folderId) return json_({ ok:false, files: [], error:'missing_folderId' });
      requireBankFolder_(folderId);
      const folder = DriveApp.getFolderById(folderId);
      const it = folder.getFiles();
      const files = [];
      while (it.hasNext()){
        const f = it.next();
        if (f.getMimeType() !== MimeType.PDF) continue;
        files.push({ id:f.getId(), title:f.getName(), url:'https://drive.google.com/file/d/' + f.getId() + '/preview', updated:f.getLastUpdated() });
      }
      files.sort((a,b) => new Date(b.updated) - new Date(a.updated));
      return json_({ ok:true, files });
    }

    // 'myResults' chỉ qua POST body để token phiên không nằm trên URL.

    if (action === 'leaderboard') return json_(mockLeaderboard_(p));
    return json_({ ok:false, error:'unknown_action' });
  } catch(err) {
    return errorJson_(err);
  }
}

function lookupUser_(userIdOrUsername){
  try{
    if(!AUTH_SHEET_ID) return {};
    var ss = SpreadsheetApp.openById(AUTH_SHEET_ID);
    var sh = ss.getSheetByName('Người dùng') || ss.getSheetByName('Users');
    if(!sh) return {};
    var vals = sh.getDataRange().getValues();
    if(vals.length < 2) return {};
    var head = vals[0].map(String);
    var iId = headerIndex_(head, ['id','userid']);
    var iUser = headerIndex_(head, ['taikhoan','username','account','email']);
    var iName = headerIndex_(head, ['hovaten','hoten','fullname','name']);
    var iUnit = headerIndex_(head, ['donvi','unit']);
    var iForce = headerIndex_(head, ['forcestatus','trangthailucluong']);
    for(var r = 1; r < vals.length; r++){
      var row = vals[r];
      var hit = (iId >= 0 && String(row[iId]) === String(userIdOrUsername)) ||
        (iUser >= 0 && String(row[iUser]).trim() === String(userIdOrUsername).trim());
      if(hit) return { userId: iId >= 0 ? String(row[iId]) : '',
        username: iUser >= 0 ? String(row[iUser]).trim() : '',
        userName: iName >= 0 ? String(row[iName]).trim() : '',
        userUnit: iUnit >= 0 ? String(row[iUnit]).trim() : '',
        forceStatus: iForce >= 0 ? String(row[iForce] || '').trim() : '' };
    }
  }catch(e){}
  return {};
}
function isManagerRole_(role){
  var r = String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ['admin','political_officer','instructor','leader','chi_huy','commander','manager'].indexOf(r) >= 0;
}
function isLeftForce_(user){
  var f = foldText_(user && user.forceStatus || '');
  return f === 'left_force' || f.indexOf('ra khoi') >= 0;
}
/** API Admin truy vấn kết quả thi thử/tự luyện theo đúng phạm vi quản
 *  lý (admin toàn phạm vi, quản lý khác chỉ đơn vị mình), dedupe theo
 *  attemptId, mode rõ mock/practice, lịch sử người đã ra khỏi lực lượng
 *  giữ nguyên kèm forceStatus. Thi thử không vào sổ chính thức. */
function adminResults_(p){
  p = p || {};
  var actor = requireAuth_(p.token);
  if(!isManagerRole_(actor.role)) throw new Error('forbidden');
  var bank = String(p.bank || p.bankId || p.examCode || '').trim();
  var wantUser = String(p.userId || p.username || '').trim().toLowerCase();
  var ss = resultSpreadsheet_();
  var sum = ss.getSheetByName(SUM_SHEET_NAME);
  if(!sum) return { ok:true, attempts: [], rows: [], total: 0 };
  var data = sum.getDataRange().getValues();
  if(data.length < 2) return { ok:true, attempts: [], rows: [], total: 0 };
  var H = data[0].map(normHeader_);
  var ix = function(label){ return H.indexOf(normHeader_(label)); };
  var iTime = ix('Thời gian'), iCode = ix('Mã đề'), iName = ix('Họ và tên'),
    iUnit = ix('Đơn vị'), iTopic = ix('Đối tượng'), iScore = ix('Điểm'),
    iTotal = ix('Tổng số câu'), iAttempt = ix('attemptId'),
    iExamCode = ix('examCode'), iUsername = ix('username'), iMode = ix('mode'),
    iWrong = ix('Sai'), iSkip = ix('Bỏ trống');
  if([iTime,iName,iUnit,iScore,iTotal].some(function(i){ return i < 0; }))
    throw new Error('result_sheet_header_mismatch');
  var isAdmin = String(actor.role || '').trim().toLowerCase() === 'admin';
  var out = [], seen = {};
  for(var r = 1; r < data.length; r++){
    var row = data[r];
    var examCode = iExamCode >= 0 ? String(row[iExamCode] || '').trim() : '';
    if(bank && examCode !== bank) continue;
    var username = iUsername >= 0 ? String(row[iUsername] || '').trim() : '';
    var learner = username ? lookupUser_(username) : {};
    var unit = String(row[iUnit] || '').trim() || learner.userUnit || '';
    if(!isAdmin && (!actor.userUnit || !unit ||
       foldText_(actor.userUnit) !== foldText_(unit))) continue;
    if(wantUser && wantUser !== username.toLowerCase() &&
       wantUser !== String(learner.userId || '').toLowerCase()) continue;
    var attemptId = iAttempt >= 0 ? String(row[iAttempt] || '').trim() : '';
    var key = attemptId || ('legacy_tt_' + r);
    if(seen[key]) continue;
    var total = Number(row[iTotal] || 0);
    if(!(total > 0)) continue;
    seen[key] = true;
    var correct = Number(row[iScore] || 0);
    out.push({
      attemptId: attemptId || key, examCode: examCode, bankId: examCode,
      code: iCode >= 0 ? row[iCode] : '',
      userId: learner.userId || '', username: username,
      userName: String(row[iName] || '').trim(), name: String(row[iName] || '').trim(),
      unit: unit, userUnit: unit,
      target: iTopic >= 0 ? String(row[iTopic] || '') : '',
      mode: iMode >= 0 ? String(row[iMode] || 'mock') : 'mock',
      assessmentType: 'mock',
      correct: correct, total: total,
      wrong: iWrong >= 0 && row[iWrong] !== '' ? Number(row[iWrong] || 0) : null,
      skip: iSkip >= 0 && row[iSkip] !== '' ? Number(row[iSkip] || 0) : null,
      score: total ? Math.round(correct / total * 100) / 10 : 0,
      score10: total ? Math.round(correct / total * 100) / 10 : 0,
      ts: row[iTime], submittedAt: row[iTime],
      forceStatus: learner.forceStatus || '',
      retakeEligible: !isLeftForce_(learner)
    });
  }
  out.sort(function(a,b){ return String(b.ts).localeCompare(String(a.ts)); });
  return { ok:true, scope: isAdmin ? 'all' : 'unit', unit: actor.userUnit || '',
    attempts: out.slice(0, 500), rows: out.slice(0, 500), total: out.length };
}

/** myResults: chỉ lượt của tài khoản trong token; name/unit client gửi bị bỏ qua. */
function myResults_(p){
  const actor = requireAuth_(p.token);
  const bank = String(p.bank || p.bankId || p.examCode || '').trim();
  const ss = resultSpreadsheet_();
  const sum = ss.getSheetByName(SUM_SHEET_NAME);
  if (!sum) return { ok:false, rows: [], items: [], error:'result_sheet_not_configured' };
  const data = sum.getDataRange().getValues();
  if (data.length < 2) return { ok:true, rows: [], items: [] };
  const H = data[0].map(normHeader_);
  const iTime = H.indexOf(normHeader_('Thời gian'));
  const iCode = H.indexOf(normHeader_('Mã đề'));
  const iName = H.indexOf(normHeader_('Họ và tên'));
  const iUnit = H.indexOf(normHeader_('Đơn vị'));
  const iTopic = H.indexOf(normHeader_('Đối tượng'));
  const iScore = H.indexOf(normHeader_('Điểm'));
  const iTotal = H.indexOf(normHeader_('Tổng số câu'));
  const iAttempt = H.indexOf(normHeader_('attemptId'));
  const iExamCode = H.indexOf(normHeader_('examCode'));
  const iUsername = H.indexOf(normHeader_('username'));
  const iMode = H.indexOf(normHeader_('mode'));
  const iWrong = H.indexOf(normHeader_('Sai'));
  const iSkip = H.indexOf(normHeader_('Bỏ trống'));
  if ([iTime,iName,iUnit,iScore,iTotal].some(i => i < 0)) {
    return { ok:false, rows: [], items: [], error:'result_sheet_header_mismatch' };
  }
  const out = [];
  for (let r = 1; r < data.length; r++){
    const row = data[r];
    const rowUsername = iUsername >= 0 ? String(row[iUsername] || '').trim() : '';
    // Dòng mới khớp username máy chủ ghi; dòng cũ thiếu username chỉ khớp
    // khi họ tên + đơn vị trùng tuyệt đối với chính tài khoản đăng nhập.
    const mine = (actor.username && rowUsername && rowUsername.toLowerCase() === actor.username.toLowerCase()) ||
      (!rowUsername && foldText_(row[iName]) === foldText_(actor.userName) &&
       foldText_(row[iUnit]) === foldText_(actor.userUnit));
    if (!mine) continue;
    const examCode = iExamCode >= 0 ? String(row[iExamCode] || '').trim() : '';
    if (bank && examCode !== bank) continue;
    const score = Number(row[iScore] || 0);
    const total = Number(row[iTotal] || 0);
    out.push({
      userId: actor.userId, username: actor.username,
      time: row[iTime], ts: row[iTime],
      code: iCode >= 0 ? row[iCode] : '',
      attemptId: iAttempt >= 0 ? String(row[iAttempt] || '') : '',
      examCode: examCode,
      target: iTopic >= 0 ? String(row[iTopic] || '') : '',
      mode: iMode >= 0 ? String(row[iMode] || 'mock') : 'mock',
      name: actor.userName, unit: actor.userUnit,
      score: score, correct: score, total: total,
      wrong: iWrong >= 0 && row[iWrong] !== '' ? Number(row[iWrong] || 0) : null,
      skip: iSkip >= 0 && row[iSkip] !== '' ? Number(row[iSkip] || 0) : null,
      score10: total ? Math.round(score / total * 100) / 10 : 0,
      pct: total ? Math.round(score / total * 100) : 0
    });
  }
  out.sort((a,b) => String(b.ts).localeCompare(String(a.ts)));
  return { ok:true, rows: out.slice(0, 100), items: out.slice(0, 100) };
}

/* ===== Lượt thi thử/tự luyện phía máy chủ (WP-06) ===== */
var TT_ATTEMPT_HEADERS_ = ['attemptId','username','userId','examCode','target','mode',
  'questionIds','snapshot','startedAt','status','submittedAt','fingerprint'];
function ensureTtAttempts_(){
  var ss = resultSpreadsheet_();
  var sh = getOrCreateSheet(ss, 'Attempts');
  ensureHeaders(sh, TT_ATTEMPT_HEADERS_);
  return sh;
}
function readTtAttempts_(sh){
  if(sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, TT_ATTEMPT_HEADERS_.length).getValues()
    .map(function(row, i){ return { rowIndex: i + 2, attemptId: String(row[0] || ''),
      username: String(row[1] || ''), userId: String(row[2] || ''), examCode: String(row[3] || ''),
      target: String(row[4] || ''), mode: String(row[5] || ''), snapshotJson: String(row[7] || ''),
      startedAt: String(row[8] || ''), status: String(row[9] || ''), fingerprint: String(row[11] || '') }; });
}
function loadBankQuestions_(fileId, bankFile){
  var mime = bankFile.file.getMimeType();
  if (/spreadsheetml|xlsx/i.test(mime)) {
    var tmpId = copyXlsxToTempSheet_(fileId);
    try { return readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(tmpId), SHEET_QUESTIONS); }
    finally { try { Drive.Files.trash(tmpId, { supportsAllDrives:true }); } catch(_){} }
  }
  return readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(fileId), SHEET_QUESTIONS);
}
/** Câu hợp lệ sẽ cấp: đủ nội dung + 4 phương án A-D + đáp án A-D, mã duy
 *  nhất (trùng mã khác nội dung/đáp án là ngân hàng không hợp lệ). */
function validBankQuestions_(bankQuestions){
  var seen = {}, unique = [];
  (bankQuestions || []).forEach(function(q){
    var opts = q && q.options || {};
    if(!q || !String(q.question || '').trim() ||
       ['A','B','C','D'].some(function(k){ return !String(opts[k] || '').trim(); }) ||
       ['A','B','C','D'].indexOf(q.answer) < 0) throw new Error('invalid_bank');
    if(seen[q.id]){
      if(seen[q.id].answer !== q.answer || foldText_(seen[q.id].question) !== foldText_(q.question)) {
        throw new Error('invalid_bank');
      }
      return;
    }
    seen[q.id] = q; unique.push(q);
  });
  if(!unique.length || unique.length > 1000) throw new Error('invalid_bank');
  return unique;
}
/** Đếm câu thực tế của một file ngân hàng cho listBanks (cache theo phiên
 *  bản file: file sửa -> lastUpdated đổi -> đếm lại). */
function countBankQuestions_(fileId, bankFile){
  var cache = null, cacheKey = '';
  try {
    if(typeof CacheService !== 'undefined'){
      cache = CacheService.getScriptCache();
      var updated = bankFile.file.getLastUpdated ? bankFile.file.getLastUpdated().getTime() : 0;
      cacheKey = 'tt_qcount_' + fileId + '_' + updated;
      var hit = cache.get(cacheKey);
      if(hit) return JSON.parse(hit);
    }
  } catch(e) { cache = null; }
  var out;
  try {
    var unique = validBankQuestions_(loadBankQuestions_(fileId, bankFile));
    out = { count: unique.length, valid: true };
  } catch(e) {
    out = { count: null, valid: false };
  }
  try { if(cache) cache.put(cacheKey, JSON.stringify(out), 300); } catch(e) {}
  return out;
}
function seededShuffle_(arr, seed){
  var a = arr.slice();
  var st = 0;
  String(seed).split('').forEach(function(c){ st = ((st << 5) - st + c.charCodeAt(0)) | 0; });
  st = st >>> 0;
  function rnd(){ st = (1664525 * st + 1013904223) >>> 0; return (st & 0xfffffff) / 0x10000000; }
  for(var i = a.length - 1; i > 0; i--){ var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
function ttAttemptResponse_(attempt, snapshot){
  var practice = attempt.mode === 'practice';
  return { ok:true, attemptId: attempt.attemptId, examCode: attempt.examCode,
    bankId: attempt.examCode, target: attempt.target, mode: attempt.mode,
    startedAt: attempt.startedAt, total: snapshot.length,
    questions: snapshot.map(function(q){
      var out = { id: q.id, question: q.question, options: q.options };
      if(practice){ out.answer = q.answer; out.explanation = q.explanation || ''; }
      else { out.correct = -1; }
      return out;
    }) };
}
/** Mở/tiếp tục lượt: mock không trả đáp án; practice được xem đáp án, không xếp hạng. */
function startTtAttempt_(payload){
  payload = payload || {};
  var actor = requireAuth_(payload.token);
  var attemptId = requireAttemptId_(payload.attemptId);
  var mode = String(payload.mode || 'mock').trim().toLowerCase();
  if(mode !== 'mock' && mode !== 'practice') throw new Error('invalid_mode');
  var examCode = safeText_(payload.examCode || payload.bankId || payload.bank, 300);
  var match = examCode.match(/^mock_(DQTV|LLTT)_(.+)$/);
  if(!match) throw new Error('bank_not_found');
  var target = match[1], fileId = match[2];
  var topic = String(payload.topic || payload.target || '').trim().toUpperCase();
  if(topic && topic !== target) throw new Error('target_mismatch');
  var actorTarget = String(actor.target || '').trim().toUpperCase();
  if(actorTarget && actorTarget !== target) throw new Error('target_mismatch');
  var bankFile = requireBankFile_(fileId);
  if(bankFile.target !== target) throw new Error('target_mismatch');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ensureTtAttempts_();
    var attempts = readTtAttempts_(sh);
    var byId = attempts.filter(function(a){ return a.attemptId === attemptId; })[0];
    if(byId){
      if(byId.username.toLowerCase() !== String(actor.username || '').toLowerCase() ||
         byId.examCode !== examCode || byId.mode !== mode) throw new Error('attempt_id_conflict');
      if(byId.status === 'submitted') throw new Error('attempt_already_submitted');
      return ttAttemptResponse_(byId, JSON.parse(byId.snapshotJson));
    }
    var inProgress = attempts.filter(function(a){
      return a.username.toLowerCase() === String(actor.username || '').toLowerCase() &&
        a.examCode === examCode && a.mode === mode && a.status === 'in_progress';
    })[0];
    if(inProgress) return ttAttemptResponse_(inProgress, JSON.parse(inProgress.snapshotJson));
    var unique = validBankQuestions_(loadBankQuestions_(fileId, bankFile) || []);
    // R01: số câu thẻ đã hiện (expectedQuestionCount) và mọi limit gửi kèm
    // phải khớp đúng số câu thực tế sẽ cấp/chấm; lệch -> không mở lượt.
    var expected = payload.expectedQuestionCount === undefined || payload.expectedQuestionCount === null
      ? null : intOrNaN_(payload.expectedQuestionCount);
    if(expected !== null && expected !== unique.length) throw new Error('invalid_bank');
    var limit = payload.limit === undefined || payload.limit === null ? null : intOrNaN_(payload.limit);
    if(limit !== null && limit !== unique.length) throw new Error('invalid_bank');
    var snapshot = seededShuffle_(unique, examCode + '_' + attemptId);
    var startedAt = nowVN();
    sh.appendRow([attemptId, actor.username, actor.userId, examCode, target, mode,
      snapshot.map(function(q){ return q.id; }).join(','), JSON.stringify(snapshot),
      startedAt, 'in_progress', '', '']);
    return ttAttemptResponse_({ attemptId: attemptId, examCode: examCode, target: target,
      mode: mode, startedAt: startedAt }, snapshot);
  } finally { lock.releaseLock(); }
}


function wp06Sha256_(text){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(text),Utilities.Charset.UTF_8).map(function(b){return ('0'+(b&0xff).toString(16)).slice(-2);}).join('');}

/* WP-06 real TEST backup: copy the whole source spreadsheet in Drive,
 * restore only inside that isolated copy, and return aggregate evidence.
 * The live TEST spreadsheet is never overwritten. */
function wp06RealBackupHash_(text) { return wp06Sha256_(String(text)); }
function wp06RealBackupCell_(v) {
  return v instanceof Date ? v.toISOString() : String(v == null ? '' : v);
}
function wp06RealBackupInventory_(ss) {
  const sheets = ss.getSheets().slice().sort(function(a,b){return a.getName().localeCompare(b.getName());});
  const out=[]; let totalRows=0,totalCells=0,lockedRows=0,retakeRows=0,baselineLinks=0,remediationLinks=0;
  sheets.forEach(function(sheet){
    const rows=Math.max(sheet.getLastRow(),0), cols=Math.max(sheet.getLastColumn(),0);
    const values=rows&&cols?sheet.getRange(1,1,rows,cols).getValues():[];
    const headers=values.length?values[0].map(wp06RealBackupCell_):[];
    const body=values.slice(1);
    const idColumns={};
    headers.forEach(function(h,i){
      if (!/(^id$|id$|attemptid|userid|resultid|baselineattemptid|authorizationid|remediationassignmentid)/i.test(h.replace(/[^a-z0-9]/gi,''))) return;
      const vals=body.map(function(r){return wp06RealBackupCell_(r[i]).trim();}).filter(Boolean);
      idColumns[h]={count:vals.length,unique:new Set(vals).size,checksum:wp06RealBackupHash_(vals.slice().sort().join('\n'))};
      if (/baselineattemptid/i.test(h)) baselineLinks+=vals.length;
      if (/remediationassignmentid/i.test(h)) remediationLinks+=vals.length;
    });
    body.forEach(function(r){
      const joined=r.map(wp06RealBackupCell_).join(' ').toLowerCase();
      if (/(^|[^a-z])(locked|register_locked|da_khoa|đã khóa)([^a-z]|$)/.test(joined)) lockedRows++;
      if (/retake|kiem tra lai|kiểm tra lại/.test(joined)) retakeRows++;
    });
    totalRows+=Math.max(rows-1,0); totalCells+=rows*cols;
    out.push({name:sheet.getName(),rows:Math.max(rows-1,0),columns:cols,
      schemaChecksum:wp06RealBackupHash_(JSON.stringify(headers)),
      checksum:wp06RealBackupHash_(JSON.stringify(values.map(function(r){return r.map(wp06RealBackupCell_);}))),
      idColumns:idColumns});
  });
  return {sheetCount:out.length,totalRows:totalRows,totalCells:totalCells,
    lockedRows:lockedRows,retakeRows:retakeRows,baselineLinks:baselineLinks,
    remediationLinks:remediationLinks,sheets:out,
    checksum:wp06RealBackupHash_(JSON.stringify(out.map(function(s){return [s.name,s.rows,s.columns,s.schemaChecksum,s.checksum];})))};
}
function wp06RealBackup_(body) {
  if(String(body.confirm||'')!=='WP06_VERIFY_REAL_BACKUP_RESTORE') throw new Error('forbidden');
  const actor=requireAuth_(body.token);
  if(String(actor.role||'').toLowerCase()!=='admin') throw new Error('forbidden');
  const runId=String(body.runId||'').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(runId)) throw new Error('WP06_REAL_BACKUP_RUN_ID_INVALID');
  const source=resultSpreadsheet_();
  const sourceName=String(source.getName()||'');
  if (!/TEST/i.test(sourceName)) throw new Error('WP06_REAL_BACKUP_TEST_SOURCE_REQUIRED');
  const lock=LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const backupName=(sourceName+'_WP06_BACKUP_'+runId).slice(0,180);
    const existing=DriveApp.getFilesByName(backupName);
    let backupFile=existing.hasNext()?existing.next():null;
    const existed=!!backupFile;
    const startedMs=Date.now();
    const sourceBefore=wp06RealBackupInventory_(source);
    let sourceUpdatedMs=startedMs;
    try { sourceUpdatedMs=DriveApp.getFileById(source.getId()).getLastUpdated().getTime(); } catch(e) {}
    if (!backupFile) backupFile=DriveApp.getFileById(source.getId()).makeCopy(backupName);
    const backupCreatedMs=Date.now();
    const copy=SpreadsheetApp.openById(backupFile.getId());
    if (!/TEST/i.test(String(copy.getName()||''))) throw new Error('WP06_REAL_BACKUP_TEST_COPY_REQUIRED');
    const copyBefore=wp06RealBackupInventory_(copy);
    if (copyBefore.checksum!==sourceBefore.checksum) throw new Error('WP06_REAL_BACKUP_CHECKSUM_MISMATCH');
    // Mutate then restore one cell in the isolated copy only.
    const sheets=copy.getSheets();
    if (!sheets.length) throw new Error('WP06_REAL_BACKUP_EMPTY');
    const sheet=sheets[0], row=Math.max(sheet.getLastRow()+1,2);
    const restoreStartMs=Date.now();
    sheet.getRange(row,1).setValue('WP06_REAL_BACKUP_MUTATION_'+runId);
    if (typeof SpreadsheetApp.flush==='function') SpreadsheetApp.flush();
    const mutated=wp06RealBackupInventory_(copy);
    sheet.getRange(row,1).setValue('');
    if (typeof SpreadsheetApp.flush==='function') SpreadsheetApp.flush();
    const restored=wp06RealBackupInventory_(copy);
    const restoreMs=Date.now()-restoreStartMs;
    if (mutated.checksum===copyBefore.checksum || restored.checksum!==copyBefore.checksum)
      throw new Error('WP06_REAL_BACKUP_RESTORE_MISMATCH');
    const sourceAfter=wp06RealBackupInventory_(source);
    return {ok:true,environment:'test',service:'thi_thu',build:WP06_VERIFY_BUILD_,
      action:'wp06.verify.realBackupRestore',status:'completed',existing:existed,runId:runId,
      sourceName:sourceName,backupName:backupName,backupCreatedAt:new Date(backupCreatedMs).toISOString(),
      completedAt:new Date().toISOString(),sourceUnchanged:sourceAfter.checksum===sourceBefore.checksum,
      sourceChecksum:sourceBefore.checksum,backupChecksum:copyBefore.checksum,
      restoredChecksum:restored.checksum,sheetCount:sourceBefore.sheetCount,
      totalRows:sourceBefore.totalRows,totalCells:sourceBefore.totalCells,
      lockedRows:sourceBefore.lockedRows,retakeRows:sourceBefore.retakeRows,
      baselineLinks:sourceBefore.baselineLinks,remediationLinks:sourceBefore.remediationLinks,
      sheets:sourceBefore.sheets,rtoMs:restoreMs,
      rpoMs:Math.max(0,startedMs-sourceUpdatedMs),
      rollbackScope:'isolated-copy-only; live TEST spreadsheet not overwritten'};
  } finally { lock.releaseLock(); }
}

function doPost(e){
  try {
    const payload = (e && e.postData && e.postData.contents) ? JSON.parse(e.postData.contents) : {};
    const p = (e && e.parameter) || {};
    const action = String(p.action || payload.action || '').trim();
    if (action === 'ping' || action === 'health') return json_(wp06Ping_());
    if (action === 'startAttempt') return json_(startTtAttempt_(payload));
    if (action === 'submitResult') return json_(submitMockResult_(payload));
    if (action === 'myResults') return json_(myResults_(payload));
    if (action === 'adminResults') return json_(adminResults_(payload));
    if (action === 'wp06.verify.realBackupRestore') return json_(wp06RealBackup_(payload));
    return json_({ ok:false, error:'unknown_action' });
  } catch(err) {
    return errorJson_(err);
  }
}

/**
 * Nộp thi thử: danh tính từ token phiên; examCode phải thuộc thư mục
 * DQTV/LLTT tương ứng; điểm chấm lại từ ngân hàng câu hỏi theo câu hỏi +
 * đáp án đã chọn (không tin score/correct client gửi); attemptId chống trùng.
 */
function submitMockResult_(payload){
  payload = payload || {};
  let actor;
  try { actor = requireAuth_(payload.token); }
  catch(e){ return { ok:false, error:publicError_(e) }; }
  let attemptId;
  try { attemptId = requireAttemptId_(payload.attemptId); }
  catch(e){ return { ok:false, error:publicError_(e) }; }
  const examCode = safeText_(payload.examCode || payload.bankId || payload.bank, 300);
  const match = examCode.match(/^mock_(DQTV|LLTT)_(.+)$/);
  if (!match) return { ok:false, error:'bank_not_found' };
  const target = match[1];
  const topic = String(payload.topic || payload.target || '').trim().toUpperCase();
  if (topic && topic !== target) return { ok:false, error:'target_mismatch' };
  try {
    const bankFile = requireBankFile_(match[2]);
    if (bankFile.target !== target) return { ok:false, error:'target_mismatch' };
  } catch(e){ return { ok:false, error:publicError_(e) }; }
  const details = Array.isArray(payload.details) ? payload.details : null;
  if (!details || details.length > 1000) return { ok:false, error:'invalid_submit_payload' };
  if (JSON.stringify(details).length > 45000) return { ok:false, error:'invalid_submit_payload' };

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const attemptSheet = ensureTtAttempts_();
    const attempt = readTtAttempts_(attemptSheet).filter(a => a.attemptId === attemptId)[0];
    if (!attempt) return { ok:false, error:'attempt_not_found' };
    if (attempt.username.toLowerCase() !== String(actor.username || '').toLowerCase() ||
        attempt.examCode !== examCode || attempt.target !== target) {
      return { ok:false, error:'attempt_id_conflict' };
    }
    const mode = attempt.mode === 'practice' ? 'practice' : 'mock';
    if (payload.mode && String(payload.mode).toLowerCase() !== mode) {
      return { ok:false, error:'attempt_id_conflict' };
    }
    let snapshot;
    try { snapshot = JSON.parse(attempt.snapshotJson); }
    catch(e){ return { ok:false, error:'invalid_bank' }; }
    if (!Array.isArray(snapshot) || !snapshot.length) return { ok:false, error:'invalid_bank' };
    const total = intOrNaN_(payload.total);
    if (total !== snapshot.length || details.length !== snapshot.length) {
      return { ok:false, error:'invalid_submit_payload' };
    }
    const byId = {}, byQuestion = {};
    snapshot.forEach(q => { byId[String(q.id)] = q; byQuestion[foldText_(q.question)] = q; });
    const seenQid = {};
    const pairs = [];
    let score = 0, wrong = 0, skip = 0;
    const gradedDetails = [];
    for (let i = 0; i < details.length; i++){
      const d = details[i] || {};
      const q = (d.qid != null && byId[String(d.qid)]) ||
        (!d.qid && d.question ? byQuestion[foldText_(d.question)] : null);
      if (!q) return { ok:false, error:'question_not_in_attempt' };
      if (seenQid[String(q.id)]) return { ok:false, error:'duplicate_question' };
      seenQid[String(q.id)] = true;
      const chosen = String(d.chosen || '').trim().toUpperCase();
      if (chosen && ['A','B','C','D'].indexOf(chosen) < 0) return { ok:false, error:'invalid_submit_payload' };
      if (!chosen) skip++;
      else if (chosen === q.answer) score++;
      else wrong++;
      pairs.push(String(q.id) + '=' + chosen);
      gradedDetails.push({
        index: i + 1, qid: q.id, question: q.question,
        chosen: chosen, correct: q.answer, explanation: q.explanation || ''
      });
    }
    if (Object.keys(seenQid).length !== snapshot.length) {
      return { ok:false, error:'invalid_submit_payload' };
    }
    const fingerprint = answersFingerprint_(pairs);

    const ss = resultSpreadsheet_();
    const sum = getOrCreateSheet(ss, SUM_SHEET_NAME);
    const det = getOrCreateSheet(ss, DET_SHEET_NAME);
    ensureHeaders(sum, SUM_HEADERS);
    ensureHeaders(det, DET_HEADERS);
    if (sum.getLastRow() > 1) {
      const rows = sum.getRange(2, 1, sum.getLastRow() - 1, SUM_HEADERS.length).getValues();
      for (let r = 0; r < rows.length; r++) {
        if (String(rows[r][8] || '') !== attemptId) continue;
        const sameBank = String(rows[r][9] || '') === examCode;
        const rowUsername = String(rows[r][10] || '');
        const sameUser = rowUsername
          ? rowUsername.toLowerCase() === String(actor.username || '').toLowerCase()
          : String(rows[r][2] || '') === actor.userName;
        if (!sameBank || !sameUser) return { ok:false, error:'attempt_id_conflict' };
        if (attempt.fingerprint && attempt.fingerprint !== fingerprint) {
          return { ok:false, error:'attempt_id_conflict' };
        }
        const storedScore = Number(rows[r][6] || 0);
        const storedTotal = Number(rows[r][7] || 0);
        return { ok:true, attemptId:attemptId, duplicate:true, ts:String(rows[r][0] || ''),
          correct:storedScore, wrong:wrong, skip:skip, total:storedTotal, mode:mode,
          pct: storedTotal ? Math.round(storedScore / storedTotal * 100) : 0, target:target };
      }
    }
    if (attempt.status === 'submitted') return { ok:false, error:'attempt_id_conflict' };
    const code = genExamCode4_();
    const ts = nowVN();
    appendResultBlock_(sum, det, ts, code, {
      name: actor.userName, unit: actor.userUnit, username: actor.username,
      position: safeText_(payload.position, 200), topic: target, mode: mode,
      score: score, wrong: wrong, skip: skip, total: snapshot.length, attemptId: attemptId, examCode: examCode,
      details: gradedDetails
    });
    attemptSheet.getRange(attempt.rowIndex, 10, 1, 3)
      .setValues([['submitted', ts, fingerprint]]);
    const result = { ok:true, attemptId:attemptId, ts:ts, correct:score, wrong:wrong, skip:skip,
      total:snapshot.length,
      pct: Math.round(score / snapshot.length * 100), target:target, mode:mode, idempotent:true };
    if (mode === 'practice') {
      result.review = gradedDetails.map(d => ({ qid:d.qid, chosen:d.chosen, correct:d.correct,
        explanation:d.explanation }));
    }
    return result;
  } finally {
    lock.releaseLock();
  }
}


/* =================== BẢNG XẾP HẠNG THI THỬ (đọc sheet Tổng hợp) =================== */
function mockLeaderboard_(p) {
  p = p || {};
  var bank = String(p.bank || p.bankId || p.examCode || '').trim();
  var scope = String(p.scope || 'user').toLowerCase() === 'unit' ? 'unit' : 'user';
  var limit = Math.min(200, Math.max(1, Number(p.limit) || 50));
  var target = bank.indexOf('mock_LLTT_') === 0 ? 'LLTT' : (bank.indexOf('mock_DQTV_') === 0 ? 'DQTV' : '');
  if (!bank || !target) return { ok:false, scope:scope, bank:bank, items:[], error:'bank_required' };
  var ss = resultSpreadsheet_();
  var sum = ss.getSheetByName(SUM_SHEET_NAME);
  if (!sum) return { ok:false, scope:scope, bank:bank, items:[], error:'result_sheet_not_configured' };
  if (sum.getLastRow() < 2) return { ok:true, scope:scope, bank:bank, items:[] };
  var rows = sum.getRange(2, 1, sum.getLastRow() - 1, SUM_HEADERS.length).getValues();
  var best = {};
  var legacyRowsIncluded = 0;
  rows.forEach(function(row) {
    var name = String(row[2] || '').trim();
    var unit = String(row[3] || '').trim();
    var rowTarget = String(row[5] || '').trim().toUpperCase();
    var score = Number(row[6] || 0);
    var total = Number(row[7] || 0);
    var examCode = String(row[9] || '').trim();
    var rowMode = String(row[11] || '').trim().toLowerCase();
    if (rowMode === 'practice') return; // tự luyện không vào xếp hạng thi thử
    if (!name || !(total > 0)) return;
    if (bank && examCode !== bank) {
      if (!examCode && target && rowTarget === target) legacyRowsIncluded++;
      else return;
    }
    var pct = Math.round(score / total * 100);
    var rowUsername = String(row[10] || '').trim();
    var key = rowUsername ? 'u:' + rowUsername.toLowerCase() : name.toLowerCase() + '|' + unit.toLowerCase();
    if (!best[key]) best[key] = { name:name, unit:unit, pct:pct, attempts:1 };
    else { best[key].attempts++; if (pct > best[key].pct) best[key].pct = pct; }
  });
  var people = Object.keys(best).map(function(k) { return best[k]; });
  var items;
  if (scope === 'unit') {
    var byUnit = {};
    people.forEach(function(person) {
      var key = person.unit.toLowerCase() || '(chưa ghi đơn vị)';
      if (!byUnit[key]) byUnit[key] = { name:person.unit || '(chưa ghi đơn vị)', unit:person.unit || '(chưa ghi đơn vị)', pctTotal:0, people:0, attempts:0 };
      byUnit[key].pctTotal += person.pct;
      byUnit[key].people++;
      byUnit[key].attempts += person.attempts;
    });
    items = Object.keys(byUnit).map(function(k) {
      var x = byUnit[k];
      return { name:x.name, unit:x.unit, pct:Math.round(x.pctTotal / x.people), attempts:x.attempts, people:x.people };
    });
  } else {
    items = people;
  }
  items.sort(function(a,b) { return b.pct - a.pct || b.attempts - a.attempts || a.name.localeCompare(b.name, 'vi'); });
  items = items.slice(0, limit).map(function(item, index) { item.rank = index + 1; return item; });
  return { ok:true, scope:scope, bank:bank, target:target, items:items, legacyRowsIncluded:legacyRowsIncluded };
}
