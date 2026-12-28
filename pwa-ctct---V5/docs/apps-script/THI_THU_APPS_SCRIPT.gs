/**
 * THI THỬ DQTV/LLTT — bản TEST/PR#4 (WP-06), KHÔNG phải bản Production.
 * Nguồn: source gốc chủ sở hữu cấp (THI_THU_APPS_SCRIPT_DA_SUA.gs, 491 dòng)
 * đã tích hợp patch leaderboard LLTT; bản này giữ nguyên nghiệp vụ
 * listBanks/questions/questionsXlsx/mixQuestions/materials/topWrong/
 * submitResult/myResults/leaderboard và bổ sung bảo mật: xác thực phiên
 * đăng nhập cho submitResult/myResults/topWrong (không tra kết quả người
 * khác chỉ bằng họ tên + đơn vị), allowlist thư mục ngân hàng DQTV/LLTT,
 * chấm lại từ ngân hàng câu hỏi, chống nộp trùng theo attemptId.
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

const TZ = 'Asia/Ho_Chi_Minh';
const SHEET_QUESTIONS = 'Câu hỏi';

// Bảng điểm
const SUM_SHEET_NAME = 'Tổng hợp';
const DET_SHEET_NAME = 'Chi tiết';
const SUM_HEADERS = ['Thời gian','Mã đề','Họ và tên','Đơn vị','Chức vụ','Đối tượng','Điểm','Tổng số câu','attemptId','examCode','username'];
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
      role: iRole >= 0 ? String(uVals[u][iRole] || '').trim() : ''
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
  'bank_required','result_sheet_not_configured','result_sheet_header_mismatch','drive_copy_failed'];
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
    if(headerKey_(cur[i]) !== headerKey_(headers[i])) throw new Error('result_sheet_header_mismatch');
  }
  if(cur.length < headers.length){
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
    out.push({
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
  sum.appendRow([ ts, code, safeText_(data.name,200), safeText_(data.unit,200), safeText_(data.position,200), safeText_(data.topic,50), data.score||0, data.total||0, safeText_(data.attemptId,200), safeText_(data.examCode,300), safeText_(data.username,200) ]);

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
    if (!action || action === 'ping') {
      var diag = { ok: true, up: true };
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
        [scriptProperty_('THI_THU_BANK_FOLDER_DQTV'), scriptProperty_('THI_THU_BANK_FOLDER_LLTT')].filter(Boolean).forEach(fid => {
          const sub = doGet({ parameter: { action: 'listBanks', folderId: fid } });
          try { const parsed = JSON.parse(sub.getContent()); (parsed.banks || []).forEach(b => merged.push(b)); } catch (e2) {}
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
        banks.push({ id: f.getId(), title: f.getName(), type, origId: f.getId(), isShortcut: false, folderId });
      }
      return json_({ ok:true, banks });
    }

    // 2) Câu hỏi từ một Google Sheet trong thư mục ngân hàng
    if (action === 'questions') {
      const sheetId = (p.sheetId || '').trim();
      if (!sheetId) return json_({ ok:false, questions: [], error:'missing_sheetId' });
      requireBankFile_(sheetId);
      const tab = (p.tab || SHEET_QUESTIONS).trim();
      return json_({ ok:true, questions: readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(sheetId), tab) });
    }

    // 3) Câu hỏi từ một Excel .xlsx trong thư mục ngân hàng
    if (action === 'questionsXlsx') {
      const fileId = (p.fileId || '').trim();
      if (!fileId) return json_({ ok:false, questions: [], error:'missing_fileId' });
      requireBankFile_(fileId);
      const tab = (p.tab || SHEET_QUESTIONS).trim();
      try {
        const tmpId = copyXlsxToTempSheet_(fileId);
        try {
          return json_({ ok:true, questions: readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(tmpId), tab) });
        } finally {
          try { Drive.Files.trash(tmpId, { supportsAllDrives:true }); } catch(_){}
        }
      } catch(err) {
        return json_({ ok:false, questions: [], error:'drive_copy_failed' });
      }
    }

    // 4) Trộn đề từ thư mục ngân hàng đã cấu hình
    if (action === 'mixQuestions') {
      const folderId = (p.folderId || '').trim();
      if (!folderId) return json_({ ok:false, questions: [], error:'missing_folderId' });
      requireBankFolder_(folderId);
      const limit = Math.min(500, Math.max(1, parseInt(p.limit || '50', 10) || 50));
      const perFile = Math.max(0, parseInt(p.perFile || '0', 10) || 0);
      const tab = (p.tab || SHEET_QUESTIONS).trim();
      const folder = DriveApp.getFolderById(folderId);
      const pool = [];
      function pushSome(arr){
        if (!arr || !arr.length) return;
        shuffle_(arr);
        const take = perFile > 0 ? Math.min(perFile, arr.length) : arr.length;
        for (let i = 0; i < take; i++) pool.push(arr[i]);
      }
      const itSheets = folder.getFilesByType(MimeType.GOOGLE_SHEETS);
      while (itSheets.hasNext()){
        const f = itSheets.next();
        try { pushSome(readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(f.getId()), tab)); } catch(_){}
      }
      const itXlsx = folder.getFilesByType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      while (itXlsx.hasNext()){
        const f = itXlsx.next();
        try {
          const tmpId = copyXlsxToTempSheet_(f.getId());
          try { pushSome(readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(tmpId), tab)); }
          finally { try { Drive.Files.trash(tmpId, { supportsAllDrives:true }); } catch(_){} }
        } catch(_){}
      }
      shuffle_(pool);
      return json_({ ok:true, questions: pool.slice(0, Math.min(limit, pool.length)), totalPool: pool.length });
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
      name: actor.userName, unit: actor.userUnit,
      score: score, total: total,
      pct: total ? Math.round(score / total * 100) : 0
    });
  }
  out.sort((a,b) => String(b.ts).localeCompare(String(a.ts)));
  return { ok:true, rows: out.slice(0, 100), items: out.slice(0, 100) };
}

function doPost(e){
  try {
    const payload = (e && e.postData && e.postData.contents) ? JSON.parse(e.postData.contents) : {};
    const p = (e && e.parameter) || {};
    const action = String(p.action || payload.action || '').trim();
    if (action === 'submitResult') return json_(submitMockResult_(payload));
    if (action === 'myResults') return json_(myResults_(payload));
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
  const examCode = safeText_(payload.examCode || payload.bankId || payload.bank, 300);
  const match = examCode.match(/^mock_(DQTV|LLTT)_(.+)$/);
  if (!match) return { ok:false, error:'bank_not_found' };
  const target = match[1];
  const fileId = match[2];
  const topic = String(payload.topic || payload.target || '').trim().toUpperCase();
  if (topic && topic !== target) return { ok:false, error:'target_mismatch' };
  let bankFile;
  try { bankFile = requireBankFile_(fileId); }
  catch(e){ return { ok:false, error:publicError_(e) }; }
  if (bankFile.target !== target) return { ok:false, error:'target_mismatch' };

  const total = intOrNaN_(payload.total);
  const details = Array.isArray(payload.details) ? payload.details : null;
  if (!(total > 0) || total > 1000 || !details || details.length !== total) {
    return { ok:false, error:'invalid_submit_payload' };
  }
  if (JSON.stringify(details).length > 45000) return { ok:false, error:'invalid_submit_payload' };

  // Đọc ngân hàng để chấm lại: khớp theo nội dung câu hỏi duy nhất.
  let bankQuestions;
  const mime = bankFile.file.getMimeType();
  if (/spreadsheetml|xlsx/i.test(mime)) {
    const tmpId = copyXlsxToTempSheet_(fileId);
    try { bankQuestions = readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(tmpId), SHEET_QUESTIONS); }
    finally { try { Drive.Files.trash(tmpId, { supportsAllDrives:true }); } catch(_){} }
  } else {
    bankQuestions = readQuestionsFromSpreadsheet_(SpreadsheetApp.openById(fileId), SHEET_QUESTIONS);
  }
  const answerByQuestion = {};
  const duplicateQuestion = {};
  (bankQuestions || []).forEach(q => {
    const key = foldText_(q.question);
    var answer = String(q.answer || '').toUpperCase();
    // Câu trùng nội dung nhưng cùng đáp án vẫn chấm xác định được; khác đáp án
    // thì không xác định được câu nào nên từ chối thay vì chấm sai.
    if (answerByQuestion[key] && answerByQuestion[key] !== answer) duplicateQuestion[key] = true;
    answerByQuestion[key] = answer;
  });
  let score = 0;
  const gradedDetails = [];
  for (let i = 0; i < details.length; i++){
    const d = details[i] || {};
    const key = foldText_(d.question);
    const correct = answerByQuestion[key];
    if (!key || !correct || duplicateQuestion[key]) return { ok:false, error:'invalid_submit_payload' };
    const chosen = String(d.chosen || '').trim().toUpperCase();
    if (chosen && ['A','B','C','D'].indexOf(chosen) < 0) return { ok:false, error:'invalid_submit_payload' };
    if (chosen && chosen === correct) score++;
    gradedDetails.push({
      index: intOrNaN_(d.index) || (i + 1),
      question: safeText_(d.question, 2000),
      chosen: chosen, correct: correct,
      explanation: safeText_(d.explanation, 1000)
    });
  }

  const clientAttemptId = safeText_(payload.attemptId, 200);
  const attemptId = clientAttemptId || ('mock_' + Utilities.getUuid());
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = resultSpreadsheet_();
    const sum = getOrCreateSheet(ss, SUM_SHEET_NAME);
    const det = getOrCreateSheet(ss, DET_SHEET_NAME);
    ensureHeaders(sum, SUM_HEADERS);
    ensureHeaders(det, DET_HEADERS);
    if (clientAttemptId && sum.getLastRow() > 1) {
      const rows = sum.getRange(2, 1, sum.getLastRow() - 1, SUM_HEADERS.length).getValues();
      for (let r = 0; r < rows.length; r++) {
        if (String(rows[r][8] || '') !== attemptId) continue;
        const sameBank = String(rows[r][9] || '') === examCode;
        const rowUsername = String(rows[r][10] || '');
        const sameUser = rowUsername
          ? rowUsername.toLowerCase() === String(actor.username || '').toLowerCase()
          : String(rows[r][2] || '') === actor.userName;
        if (!sameBank || !sameUser) return { ok:false, error:'attempt_id_conflict' };
        const storedScore = Number(rows[r][6] || 0);
        const storedTotal = Number(rows[r][7] || 0);
        return { ok:true, attemptId:attemptId, duplicate:true, ts:String(rows[r][0] || ''),
          correct:storedScore, total:storedTotal,
          pct: storedTotal ? Math.round(storedScore / storedTotal * 100) : 0, target:target };
      }
    }
    const code = genExamCode4_();
    const ts = nowVN();
    appendResultBlock_(sum, det, ts, code, {
      name: actor.userName, unit: actor.userUnit, username: actor.username,
      position: safeText_(payload.position, 200), topic: target,
      score: score, total: total, attemptId: attemptId, examCode: examCode,
      details: gradedDetails
    });
    const result = { ok:true, attemptId:attemptId, ts:ts, correct:score, total:total,
      pct: Math.round(score / total * 100), target:target };
    if (!clientAttemptId) result.idempotent = false;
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
    if (!name || !(total > 0)) return;
    if (bank && examCode !== bank) {
      if (!examCode && target && rowTarget === target) legacyRowsIncluded++;
      else return;
    }
    var pct = Math.round(score / total * 100);
    var key = name.toLowerCase() + '|' + unit.toLowerCase();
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
