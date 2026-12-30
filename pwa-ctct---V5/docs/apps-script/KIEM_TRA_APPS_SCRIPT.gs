/**
 * KIỂM TRA CHÍNH THỨC — bản TEST/PR#4 (WP-06), KHÔNG phải bản Production.
 * Nguồn: source gốc chủ sở hữu cấp (KIEM_TRA_APPS_SCRIPT_DA_SUA.gs, 1252 dòng)
 * đã tích hợp patch nộp bài chính thức; bản này giữ nguyên nghiệp vụ
 * listBanks/startAttempt/submit/results/leaderboard và bổ sung bảo mật:
 * cấp đề chỉ qua POST startAttempt có xác thực phiên/đối tượng/phạm vi,
 * KHÔNG trả đáp án đúng/giải thích về frontend, máy chủ quản lý lượt làm
 * bài (sheet Attempts, snapshot bộ đề đóng băng) và chấm điểm, attemptId
 * bắt buộc hợp lệ ràng buộc tài khoản/bankId/bộ đề, đáp án chỉ công bố
 * sau nộp khi chính sách kỳ (revealAnswers) cho phép, không route admin
 * scan qua HTTP, không trả folderId ngân hàng ra ngoài. GET questions bị
 * đóng (start_attempt_required) để đáp án không lộ qua URL không xác thực.
 *
 * CẤU HÌNH TEST BẮT BUỘC (chủ sở hữu xác nhận khi deploy, không hardcode ID):
 * Project Settings > Script Properties đặt:
 *   KIEM_TRA_SHEET_ID          = ID spreadsheet TEST (Banks/Results_SUM/Results_DET/Units)
 *   KIEM_TRA_PARENT_FOLDER_ID  = ID thư mục Drive TEST chứa folder ngân hàng
 *   KIEM_TRA_AUTH_SHEET_ID     = ID spreadsheet Auth TEST (sheet "Người dùng"
 *                                + "Phiên đăng nhập" của cùng môi trường đăng nhập)
 * Thiếu cấu hình: API trả lỗi *_not_configured (fail-closed), không ghi dữ liệu.
 * Chỉ deploy vào project TEST riêng; sao lưu source + spreadsheet trước khi
 * thay; deploy phiên bản mới giữ nguyên URL của project TEST đó.
 */
/* WP-06 live-evidence build marker (TEST only; no secret). Ping/health of
 * all three TEST backends report this exact build/version string. */
const WP06_VERIFY_BUILD_ = 'WP06-live-evidence-v2';
function wp06Ping_(){
  return { ok:true, environment:'test', service:'kiem_tra',
    build:WP06_VERIFY_BUILD_, version:WP06_VERIFY_BUILD_,
    actions:['ping','health','listBanks','startAttempt','grantRetake','submit','results','adminResults','leaderboard','wp06.verify.realBackupRestore'],
    time: nowISO_() };
}

/* =================== CONFIG =================== */
const CFG = {
  SHEET_ID: scriptProperty_('KIEM_TRA_SHEET_ID'),
  PARENT_FOLDER_ID: scriptProperty_('KIEM_TRA_PARENT_FOLDER_ID'),

  SHEET_BANKS: 'Banks',
  SHEET_SUM: 'Results_SUM',
  SHEET_DET: 'Results_DET',

  // ✅ NEW: sheet quân số đơn vị
  SHEET_UNITS: 'Units',

  DEFAULT_DURATION: 30 * 60,
  CORS: '*',
  TZ: 'Asia/Ho_Chi_Minh'
};

const DEFAULT_DURATION_SEC = CFG.DEFAULT_DURATION;

// AUTH source để tra Họ&Tên/Tài khoản/Đơn vị
const AUTH_SHEET_ID = scriptProperty_('KIEM_TRA_AUTH_SHEET_ID');
const AUTH_SHEET_USERS = 'Người dùng';

/* ===== Cấu hình TEST + xác thực phiên (WP-06) =====
 * ID không hardcode: chủ sở hữu đặt Script Properties khi deploy TEST.
 * Thiếu cấu hình -> lỗi *_not_configured, không đọc/ghi dữ liệu. */
function scriptProperty_(name){
  try { return String(PropertiesService.getScriptProperties().getProperty(name) || '').trim(); }
  catch(e){ return ''; }
}
function openExamSpreadsheet_(){
  if(!CFG.SHEET_ID) throw new Error('exam_sheet_not_configured');
  return SpreadsheetApp.openById(CFG.SHEET_ID);
}
function examParentFolder_(){
  if(!CFG.PARENT_FOLDER_ID) throw new Error('exam_bank_folder_not_configured');
  return DriveApp.getFolderById(CFG.PARENT_FOLDER_ID);
}
function safeText_(value, maxLength){
  var text = String(value == null ? '' : value).trim().slice(0, maxLength || 300);
  if(/^[=+\-@]/.test(text)) text = "'" + text; // chống formula injection khi ghi Sheets
  return text;
}
function intOrNaN_(value){
  var n = Number(value);
  return isFinite(n) && Math.floor(n) === n ? n : NaN;
}
function headerKey_(value){
  return String(value || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '');
}
function headerIndex_(headers, aliases){
  var keys = headers.map(headerKey_);
  for(var i = 0; i < aliases.length; i++){
    var j = keys.indexOf(aliases[i]);
    if(j >= 0) return j;
  }
  return -1;
}
/**
 * Xác thực token phiên đăng nhập (cùng spreadsheet Auth cấp token):
 * sheet "Phiên đăng nhập" (Token/UserID/Hết hạn) + "Người dùng".
 * Trả null khi token thiếu/sai/hết hạn/tài khoản không active;
 * ném identity_not_configured khi chưa đặt KIEM_TRA_AUTH_SHEET_ID.
 * Danh tính lấy từ máy chủ, không tin họ tên/đơn vị client gửi.
 */
function authUserFromToken_(token){
  if(!AUTH_SHEET_ID) throw new Error('identity_not_configured');
  token = String(token || '').trim();
  if(!token) return null;
  var ss = SpreadsheetApp.openById(AUTH_SHEET_ID);
  var sessions = ss.getSheetByName('Phiên đăng nhập') || ss.getSheetByName('Sessions');
  var users = ss.getSheetByName(AUTH_SHEET_USERS) || ss.getSheetByName('Users');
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
      var exp = parseTs_(sVals[r][iExp]) || new Date(sVals[r][iExp]);
      if(exp && !isNaN(exp) && exp.getTime() < Date.now()) return null;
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
  var iCategory = headerIndex_(uHead, ['militiacategory','nhomluc luong','nhomlaucluong','category']);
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
      militiaCategory: iCategory >= 0 ? String(uVals[u][iCategory] || '').trim() : '',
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
var KNOWN_ERRORS_ = ['unknown_action','missing_bank','bank_not_found','bank_not_started',
  'bank_ended','questions_file_not_found','invalid_submit_payload','attempt_id_conflict',
  'auth_required','identity_not_configured','exam_sheet_not_configured',
  'exam_bank_folder_not_configured','result_sheet_header_mismatch','forbidden',
  'start_attempt_required','invalid_attempt_id','attempt_not_found','attempt_expired',
  'attempt_already_submitted','official_attempt_already_completed','retake_not_authorized',
  'target_not_allowed','unit_not_allowed','invalid_bank','user_not_found',
  'question_not_in_attempt','duplicate_question','learner_left_force'];
function validAttemptId_(value){
  return /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/.test(String(value || ''));
}
function requireAttemptId_(value){
  var id = String(value || '').trim();
  if(!validAttemptId_(id)) throw new Error('invalid_attempt_id');
  return id;
}
function answersFingerprint_(chosenByQid){
  var keys = Object.keys(chosenByQid).sort();
  var raw = keys.map(function(k){ return k + '=' + chosenByQid[k]; }).join('|');
  var h = 5381;
  for(var i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) >>> 0;
  return 'fp' + h.toString(36) + '_' + raw.length;
}
function publicError_(err){
  var msg = String(err && err.message || err || '');
  for(var i = 0; i < KNOWN_ERRORS_.length; i++) if(msg.indexOf(KNOWN_ERRORS_[i]) >= 0) return KNOWN_ERRORS_[i];
  return 'internal_error';
}

/* =================== UTILITIES =================== */
function ok_(obj){ return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
function err_(msg){ return ok_({ ok:false, error:publicError_(msg) }); }
function nowISO_(){ return Utilities.formatDate(new Date(), CFG.TZ, "yyyy-MM-dd'T'HH:mm:ssXXX"); }
function uuidShort_(){ return Utilities.getUuid().replace(/-/g,'').slice(0,12); }

function ensureSheet_(name, headers){
  const ss = openExamSpreadsheet_();
  let sh = ss.getSheetByName(name);
  if(!sh){ sh = ss.insertSheet(name); }
  if(headers && headers.length){
    const have = sh.getLastRow() ? sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0] : [];
    if(!have || have.filter(Boolean).length===0){
      sh.getRange(1,1,1,headers.length).setValues([headers]);
    }
  }
  return sh;
}

/** Ép ghi lại hàng tiêu đề (việt hoá) mỗi lần gọi */

function parseTs_(v){
  // R03: không ghi/không hợp lệ/sentinel (epoch, năm > 2100) -> null,
  // hiển thị "Không giới hạn", không hiện năm tối đa của JS.
  var d = parseTsRaw_(v);
  return d && d.getTime() > 0 && d.getFullYear() <= 2100 ? d : null;
}
function parseTsRaw_(v){
  if (!v) return null;
  if (Object.prototype.toString.call(v) === "[object Date]" && !isNaN(v)) return v;
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?([+-]\d{2}:?\d{2})?$/);
  if (m){
    const [_, Y, M, D, h, mi, se, off] = m;
    if (off){
      const norm = off.includes(':') ? off : (off.slice(0,3)+':'+off.slice(3));
      return new Date(`${Y.padStart(4,'0')}-${String(M).padStart(2,'0')}-${String(D).padStart(2,'0')}T${String(h).padStart(2,'0')}:${mi}:${(se||'00')}${norm}`);
    }
    var naive = new Date(Number(Y), Number(M)-1, Number(D), Number(h), Number(mi), Number(se||0));
    return naive.getFullYear() === Number(Y) && naive.getMonth() === Number(M)-1 &&
      naive.getDate() === Number(D) && naive.getHours() === Number(h) &&
      naive.getMinutes() === Number(mi) ? naive : null;
  }
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (m){
    var vi = new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0));
    return vi.getFullYear() === +m[3] && vi.getMonth() === +m[2]-1 &&
      vi.getDate() === +m[1] ? vi : null;
  }
  const d = new Date(s);
  return isNaN(d) ? null : d;
}
function bool_(v){ const s=String(v||'').trim().toLowerCase(); return s==='1'||s==='true'||s==='yes'||s==='y'||s==='x'; }
function shuffle_(arr, seed){
  let a = arr.slice();
  let rnd = Math.random;
  if(seed){
    let st = String(seed).split('').reduce((h,c)=>((h<<5)-h + c.charCodeAt(0))|0, 0) >>> 0;
    rnd = ()=> (st = (1664525*st + 1013904223) >>> 0, (st & 0xfffffff)/0x10000000);
  }
  for(let i=a.length-1;i>0;i--){ const j=Math.floor(rnd()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
  return a;
}
function slugIdFromName_(name){
  const s=String(name||'').trim();
  let m=s.match(/^[\[\(]{0,1}\s*([A-Za-z0-9\-_]+)\s*[\]\)]{0,1}(\s|—|-|:|$)/);
  if(m) return m[1];
  return s.replace(/[^\w\-]/g,'').slice(0,24) || 'BANK_' + Utilities.getUuid().slice(0,8);
}

/** Tính điểm thang 10 từ số câu đúng / tổng số câu */
function calcScore10_(correct, total){
  correct = Number(correct || 0);
  total   = Number(total   || 0);
  if (total <= 0) return 0;
  var raw = 10 * correct / total;           // 0–10
  return Math.round(raw * 10) / 10;         // làm tròn 1 chữ số thập phân
}

/* ===== Tra thông tin người dùng từ file AUTH ===== */
function lookupUser_(userIdOrUsername){
  try{
    if(!AUTH_SHEET_ID) return {};
    const ss = SpreadsheetApp.openById(AUTH_SHEET_ID);
    const sh = ss.getSheetByName(AUTH_SHEET_USERS);
    if(!sh) return {};
    const vals = sh.getDataRange().getValues();
    if(vals.length<2) return {};
    const head = vals[0].map(String);
    const iId   = headerIndex_(head, ['id','userid']);
    const iUser = headerIndex_(head, ['taikhoan','username','account','email']);
    const iName = headerIndex_(head, ['hovaten','hoten','fullname','name']);
    const iUnit = headerIndex_(head, ['donvi','unit']);
    const iRole = headerIndex_(head, ['vaitro','role']);
    const iStatus = headerIndex_(head, ['trangthai','status']);
    const iTarget = headerIndex_(head, ['doituong','target','audience','nhomdoituong']);
    const iCategory = headerIndex_(head, ['militiacategory','category']);
    const iForce = headerIndex_(head, ['forcestatus','trangthailucluong']);

    for(let r=1;r<vals.length;r++){
      const row = vals[r];
      const hit = (iId>=0 && String(row[iId])===String(userIdOrUsername)) ||
                  (iUser>=0 && String(row[iUser]).trim()===String(userIdOrUsername).trim());
      if(hit){
        return {
          userId:   iId>=0? String(row[iId])   : '',
          username: iUser>=0? String(row[iUser]): '',
          userName: iName>=0? String(row[iName]): '',
          userUnit: iUnit>=0? String(row[iUnit]): '',
          role: iRole>=0? String(row[iRole]||'').trim(): '',
          status: iStatus>=0? String(row[iStatus]||'').trim(): '',
          target: iTarget>=0? String(row[iTarget]||'').trim(): '',
          militiaCategory: iCategory>=0? String(row[iCategory]||'').trim(): '',
          forceStatus: iForce>=0? String(row[iForce]||'').trim(): ''
        };
      }
    }
  }catch(e){}
  return {};
}

/** Chuẩn hoá tên đơn vị về đúng 3 phòng để xếp hạng tập thể (bản hoàn chỉnh) */
function normalizeUnitName_(u){
  if (!u) return '(Không rõ đơn vị)';
  var base = String(u).trim()
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'') // bỏ dấu
    .replace(/[–—−]/g, '-')                         // các loại gạch ngang
    .replace(/\s+/g, ' ')
    .trim();
  if (
    base.indexOf('chinh tri') >= 0 ||
    /\bpct\b/.test(base)
  ) {
    return 'Phòng Chính trị';
  }
  if (
    base.indexOf('tham muu') >= 0 ||
    /\bptm\b/.test(base)
  ) {
    return 'Phòng Tham mưu';
  }
  if (
    base.indexOf('hc-kt')   >= 0 ||
    base.indexOf('hc kt')   >= 0 ||
    base.indexOf('hckt')    >= 0 ||
    (base.indexOf('hau can') >= 0 && (base.indexOf('ky thuat') >= 0 || base.indexOf('kt') >= 0))
  ) {
    return 'Phòng Hậu cần - Kỹ thuật';
  }
  return String(u).trim();
}
// Chuẩn hoá text: bỏ dấu, thường hoá, gộp khoảng trắng
function normText_(s){
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // bỏ dấu
    .replace(/\s+/g, ' ')
    .trim();
}

// Đọc quân số từng đơn vị từ sheet Units
function loadUnitSizes_(){
  const ss = openExamSpreadsheet_();
  const sh = ss.getSheetByName(CFG.SHEET_UNITS);
  if (!sh) return {};

  const vals = sh.getDataRange().getValues();
  if (vals.length < 2) return {};

  const head = vals[0].map(h => String(h || '').trim());
  const idx = function() {
    const names = Array.prototype.slice.call(arguments);
    for (var i = 0; i < names.length; i++) {
      var j = head.indexOf(names[i]);
      if (j >= 0) return j;
    }
    return -1;
  };

  const iUnit = idx('Đơn vị', 'Unit', 'Tên đơn vị');
  const iSize = idx('Quân số', 'Quy mô', 'Size');

  if (iUnit < 0 || iSize < 0) return {};

  const map = {};
  for (var r = 1; r < vals.length; r++) {
    const row = vals[r];
    const name = String(row[iUnit] || '').trim();
    const size = Number(row[iSize] || 0);
    if (!name || !size) continue;

    const norm = normalizeUnitName_(name);
    map[norm] = size;
  }
  return map;
}

/* =================== BANKS =================== */
function scanParent_(){
  const parent = examParentFolder_();
  const it = parent.getFolders(); const list = [];
  while(it.hasNext()){
    const folder = it.next();
    const bankId = slugIdFromName_(folder.getName());

    let meta = {};
    const bj = folder.getFilesByName('bank.json');
    if(bj.hasNext()){
      try{ meta = JSON.parse(bj.next().getBlob().getDataAsString('UTF-8')) || {}; }catch(e){}
    }
    list.push({ bankId, folderId: folder.getId(), folderName: folder.getName(), metaFromBankJson: meta });
  }
  return list;
}

function readBanksSheet_(){
  const ss = openExamSpreadsheet_();
  const sh = ss.getSheetByName(CFG.SHEET_BANKS);
  if(!sh) return {};
  const vals = sh.getDataRange().getValues();
  if(vals.length<2) return {};
  const head = vals[0].map(h=>String(h||'').trim());
  const map = {};
  for(let i=1;i<vals.length;i++){
    const o={}; head.forEach((k,j)=>o[k]=vals[i][j]);
    const id = String(o.bankId||'').trim(); if(id) map[id]=o;
  }
  return map;
}

function ensureBanks_(){
  return ensureSheet_(CFG.SHEET_BANKS, [
    'bankId','title','folderId','mode','startAt','endAt','durationSec','totalOverride','disabled','questionCount'
  ]);
}

/* ======= HỖ TRỢ NHIỀU ĐỐI TƯỢNG — CSV/JSON ======= */

/** Câu hợp lệ sẽ cấp: mã duy nhất, đủ nội dung/phương án, đáp án trong
 *  phạm vi phương án. Ngân hàng trống/trùng mã/thiếu phương án -> invalid. */
function validQuestions_(all){
  const seen = {};
  (all || []).forEach(q => {
    const key = String(q && q.id);
    if(seen[key]) throw new Error('invalid_bank');
    seen[key] = true;
    if(!q || !String(q.text || '').trim() || !Array.isArray(q.opts) || q.opts.length < 2 ||
       q.opts.some(o => !String(o || '').trim()) ||
       !(Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.opts.length)) {
      throw new Error('invalid_bank');
    }
  });
  if(!all || !all.length || all.length > 1000) throw new Error('invalid_bank');
  return all;
}
/** Số câu hợp lệ thực tế của một diện; không đọc được/không hợp lệ -> null. */
function countValidQuestions_(fid, target){
  try { return validQuestions_(loadQuestionsFromFolder_(fid, target)).length; }
  catch(e){ return null; }
}
/** Cấu hình totalOverride: rỗng -> null; có ghi phải là số nguyên 1..1000. */
function parseTotalOverride_(raw){
  if(raw === undefined || raw === null || String(raw).trim() === '') {
    return { configured: null, valid: true };
  }
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 1000
    ? { configured: n, valid: true }
    : { configured: null, valid: false };
}
/**
 * Phân giải số câu sẽ cấp của một ngân hàng (R01):
 * - targets[].questionCount = số câu sẽ cấp cho diện đó (cấu hình
 *   totalOverride nếu ngân hàng đủ câu, ngược lại null = không mở được);
 * - targets[].eligibleQuestionCount = số câu hợp lệ thực tế của diện;
 * - questionCount cấp kỳ = số sẽ cấp khi mọi diện như nhau, khác nhau
 *   theo diện -> null (frontend phân giải theo diện đã chọn);
 * - questionCountValid=false khi trống/lệch cấu hình/không đọc được.
 * Không cộng số câu các diện, không dùng questionCount lưu sẵn trong sheet.
 */
function resolveBankQuestionCount_(fid, totalOverrideRaw){
  const parsed = parseTotalOverride_(totalOverrideRaw);
  const targets = detectTargetsInFolder_(fid).map(t => {
    const eligible = t.eligibleQuestionCount;
    const deliverable = parsed.valid && eligible !== null &&
      (parsed.configured === null || eligible >= parsed.configured)
      ? (parsed.configured === null ? eligible : parsed.configured)
      : null;
    return { key: t.key, label: t.label, questionCount: deliverable,
      eligibleQuestionCount: eligible };
  });
  const deliverables = targets.map(t => t.questionCount);
  const valid = parsed.valid && targets.length > 0 &&
    deliverables.every(c => c !== null && c >= 1);
  const distinct = [...new Set(deliverables.filter(c => c !== null))];
  return {
    targets,
    configured: parsed.configured,
    configuredValid: parsed.valid,
    questionCount: valid && distinct.length === 1 ? distinct[0] : null,
    eligibleQuestionCount: targets.length === 1 ? targets[0].eligibleQuestionCount : null,
    valid,
  };
}

/**
 * Quét folder ngân hàng câu hỏi để tìm các "đối tượng"
 * - questions.csv                   -> Đối tượng chung "Cán bộ, QNCN"
 * - questions_sq.csv                -> Đối tượng Sĩ quan  (key: SQ)
 * - questions_qncn.csv              -> Đối tượng QNCN     (key: QNCN)
 * - (tuỳ chọn) questions.json, questions_sq.json ... -> vẫn đọc được
 * Mỗi diện đếm câu hợp lệ thực tế đúng file sẽ cấp cho diện đó
 * (ưu tiên CSV như loadQuestionsFromFolder_), không đếm dòng thô.
 */
function detectTargetsInFolder_(fid){
  const f = DriveApp.getFolderById(fid);
  const LABELS = { sq: 'Sĩ quan', qncn: 'QNCN' };
  const keys = [];
  let hasCsvFallback = false;
  const it = f.getFiles();
  while(it.hasNext()){
    const name = String(it.next().getName() || '').toLowerCase();
    if(name === 'questions.csv' || name === 'questions.json'){
      if(keys.indexOf('') < 0) keys.push('');
      continue;
    }
    const m = name.match(/^questions_([a-z0-9]+)\.(csv|json)$/);
    if(m){
      const key = m[1].toUpperCase();
      if(keys.indexOf(key) < 0) keys.push(key);
      continue;
    }
    if(name.endsWith('.csv')) hasCsvFallback = true;
  }
  if(!keys.length && hasCsvFallback) keys.push('');
  return keys.map(key => ({
    key,
    label: key === '' ? 'Cán bộ, QNCN' : (LABELS[key.toLowerCase()] || key),
    eligibleQuestionCount: countValidQuestions_(fid, key),
  }));
}

/* ================== ADMIN SCAN BANKS (tự đồng bộ SHEET) ================== */
function admin_scanBanks() {
  const driveBanks = scanParent_();        // danh sách folder trong Drive
  const sh = ensureBanks_();
  const range = sh.getDataRange();
  const vals  = range.getValues();
  const head  = vals.length ? vals[0].map(h => String(h || '').trim()) : [];
  const idxBankId = head.indexOf('bankId');
  const rowById = {};
  if (idxBankId >= 0) {
    for (let r = 1; r < vals.length; r++) {
      const id = String(vals[r][idxBankId] || '').trim();
      if (id) rowById[id] = r;
    }
  }
  driveBanks.forEach(row => {
    const bankId = row.bankId;
    const bj     = row.metaFromBankJson || {};
    let current = {};
    const rowIdx = rowById[bankId];
    if (rowIdx != null) {
      head.forEach((name, c) => { current[name] = vals[rowIdx][c]; });
    }
    function pick(name, fallback) {
      const vSheet = current[name];
      const vJson  = bj[name];
      if (vSheet !== undefined && String(vSheet).trim() !== '') return vSheet;
      if (vJson  !== undefined && String(vJson ).trim() !== '') return vJson;
      return (fallback !== undefined ? fallback : '');
    }
    const title        = pick('title', row.folderName || bankId);
    const modeStr      = String(pick('mode','exam')).toLowerCase() === 'mock' ? 'mock' : 'exam';
    const startAt      = pick('startAt','');
    const endAt        = pick('endAt','');
    const durationSec  = Number(pick('durationSec', CFG.DEFAULT_DURATION)) || CFG.DEFAULT_DURATION;
    const totalOverride= pick('totalOverride','');
    const disabled     = pick('disabled','');
    // Ghi lại số câu sẽ cấp thực tế (null -> 0 trong sheet); API listBanks
    // luôn đếm lại từ ngân hàng, không tin số lưu sẵn này.
    const resolvedCount = resolveBankQuestionCount_(row.folderId, totalOverride);
    const qCount = resolvedCount.questionCount === null ? 0 : resolvedCount.questionCount;
    const rowValues = [
      bankId,
      title,
      row.folderId,
      modeStr,
      startAt,
      endAt,
      durationSec,
      totalOverride,
      disabled,
      qCount
    ];
    if (rowIdx != null) {
      sh.getRange(rowIdx + 1, 1, 1, rowValues.length).setValues([rowValues]);
    } else {
      sh.appendRow(rowValues);
    }
  });
  return { ok:true, message:'scan_done', total: driveBanks.length };
}

/* =================== BANKS → API (đa đối tượng) =================== */
function getBanks_() {
  // listBanks chỉ đọc: không tự ghi sheet Banks khi GET. Chủ sở hữu chạy
  // admin_scanBanks() trong editor sau khi thêm/sửa folder ngân hàng.
  const driveBanks = scanParent_();
  const sheetMap   = readBanksSheet_();
  const merged = driveBanks.map(row => {
    const sheet = sheetMap[row.bankId] || {};
    const bjson = row.metaFromBankJson || {};
    const title = String(
      (sheet.title || '').toString().trim() ||
      (bjson.title || '').toString().trim() ||
      row.folderName ||
      row.bankId
    );
    const modeRaw = (sheet.mode || bjson.mode || 'exam');
    const mode    = String(modeRaw).toLowerCase()==='mock' ? 'mock' : 'exam';
    const start = parseTs_(sheet.startAt || bjson.startAt);
    const end   = parseTs_(sheet.endAt   || bjson.endAt);
    const durationSec   = Number(sheet.durationSec || bjson.durationSec || CFG.DEFAULT_DURATION);
    const totalOverrideRaw = sheet.totalOverride !== undefined && String(sheet.totalOverride).trim() !== ''
      ? sheet.totalOverride : bjson.totalOverride;
    const disabled      = bool_(sheet.disabled || bjson.disabled);
    const allowedUnitsRaw = sheet.allowedUnits || sheet.units || bjson.allowedUnits || bjson.units || '';
    const allowedUnits = (Array.isArray(allowedUnitsRaw) ? allowedUnitsRaw : String(allowedUnitsRaw).split(/[,;|]/))
      .map(x => String(x || '').trim()).filter(Boolean);
    const revealAnswers = bool_(sheet.revealAnswers || sheet.allowReview || bjson.revealAnswers || bjson.allowReview);
    let status = 'open';
    let statusLabel = 'ĐANG DIỄN RA';
    const now = new Date();
    if (disabled) {
      status = 'closed';
      statusLabel = 'ĐÃ KẾT THÚC';
    } else if (start && now < start) {
      status = 'upcoming';
      statusLabel = 'SẮP DIỄN RA';
    } else if (end && now > end) {
      status = 'closed';
      statusLabel = 'ĐÃ KẾT THÚC';
    }
    const startAtLocal = start ? Utilities.formatDate(start, CFG.TZ, "HH:mm dd/MM/yyyy") : "Không giới hạn";
    const endAtLocal   = end   ? Utilities.formatDate(end,   CFG.TZ, "HH:mm dd/MM/yyyy") : "Không giới hạn";
    // R01: đếm câu hợp lệ thực tế theo diện + đối chiếu cấu hình; bỏ qua
    // questionCount lưu sẵn trong sheet Banks (có thể cũ/lệch ngân hàng).
    const resolved = resolveBankQuestionCount_(row.folderId, totalOverrideRaw);
    return {
      bankId: row.bankId,
      title,
      folderId: row.folderId,
      mode,
      status,
      statusLabel,
      startAt: start ? start.toISOString() : "",
      endAt:   end   ? end.toISOString()   : "",
      startAtLocal,
      endAtLocal,
      durationSec,
      totalOverride: resolved.configured,
      configuredQuestionCount: resolved.configured,
      questionCount: resolved.questionCount,
      actualQuestionCount: resolved.questionCount,
      eligibleQuestionCount: resolved.eligibleQuestionCount,
      questionCountValid: resolved.valid,
      targets: resolved.targets,
      allowedUnits,
      revealAnswers
    };
  });

  merged.sort((a,b)=> (b.startAt||'').localeCompare(a.startAt||'') || a.title.localeCompare(b.title,'vi'));
  return { ok:true, banks: merged };
}

/* =================== QUESTIONS =================== */
function normalizeQs_(a){
  return (a||[]).map((q,i)=>({
    id: Number(q.id || (i+1)),
    text: String(q.text||''),
    opts: (q.opts || q.options || []).map(String),
    correct: Number(q.correct||0),
    topic: String(q.topic||'')
  }));
}

/**
 * Đọc câu hỏi trong folder
 * - Ưu tiên file theo đối tượng: questions_sq.csv/json, questions_qncn.csv/json,...
 * - Sau đó là questions.csv / questions.json
 * - Cuối cùng fallback bất kỳ file .csv nào
 */
function loadQuestionsFromFolder_(fid, target){
  const f = DriveApp.getFolderById(fid);
  const tgt = String(target || '').toUpperCase();

  let qFile = null;

  // 1) file theo đối tượng
  if (tgt){
    const base = 'questions_' + tgt.toLowerCase();
    const fCsv = f.getFilesByName(base + '.csv');
    if(fCsv.hasNext()) qFile = { file:fCsv.next(), type:'csv' };
    else{
      const fJson = f.getFilesByName(base + '.json');
      if(fJson.hasNext()) qFile = { file:fJson.next(), type:'json' };
    }
  }

  // 2) file chung
  if(!qFile){
    let fCsv = f.getFilesByName('questions.csv');
    if(fCsv.hasNext()) qFile = { file:fCsv.next(), type:'csv' };
    else{
      const fJson = f.getFilesByName('questions.json');
      if(fJson.hasNext()) qFile = { file:fJson.next(), type:'json' };
    }
  }

  // 3) fallback: bất kỳ CSV nào
  if(!qFile){
    const it = f.getFiles();
    while(it.hasNext()){
      const ff = it.next();
      const name = String(ff.getName()||'').toLowerCase();
      if(name.endsWith('.csv')){
        qFile = { file:ff, type:'csv' };
        break;
      }
    }
  }

  if(qFile){
    if(qFile.type === 'json'){
      try{
        const parsed = JSON.parse(qFile.file.getBlob().getDataAsString('UTF-8'));
        const arr = Array.isArray(parsed) ? parsed
                  : (Array.isArray(parsed.questions) ? parsed.questions : []);
        return normalizeQs_(arr);
      }catch(e){}
    }else{
      const rows = Utilities.parseCsv(qFile.file.getBlob().getDataAsString('UTF-8'));
      if(rows && rows.length>1){
        const head = rows[0].map(s=>String(s||'').trim());
        const arr=[];
        for(let i=1;i<rows.length;i++){
          const r=rows[i]; if(!r||!r.length) continue;
          const o={}; head.forEach((k,idx)=>o[k]=r[idx]);
          const id = Number(o.id || i);
          const text = String(o.text||'').trim();
          let opts = [];
          if(o.opts){ try{ const tmp=JSON.parse(o.opts); if(Array.isArray(tmp)) opts=tmp.map(String);}catch(e){} }
          if(!opts.length){
            // Giữ đúng vị trí phương án: lọc bỏ ô trống ở giữa sẽ dịch
            // chỉ số đáp án đúng; câu thiếu phương án bị validQuestions_ loại.
            const named=[o.optA,o.optB,o.optC,o.optD];
            const lettered=[o.A,o.B,o.C,o.D];
            opts=(named.some(v=>v!==undefined&&String(v).trim()!=='') ? named : lettered)
              .map(v=>String(v===undefined||v===null?'':v));
            while(opts.length && opts[opts.length-1].trim()==='') opts.pop();
          }
          const correct = Number(o.correct || 0);
          const topic = String(o.topic||'').trim();
          if(text && opts.length){ arr.push({ id, text, opts, correct, topic }); }
        }
        return normalizeQs_(arr);
      }
    }
  }

  throw new Error('questions_file_not_found');
}

function buildAttemptSnapshot_(bank, target, attemptId, expectedQuestionCount){
  const tgt = String(target || '').toUpperCase();
  let all;
  try { all = validQuestions_(loadQuestionsFromFolder_(bank.folderId, tgt)); }
  catch(e){ throw new Error('invalid_bank'); }
  // R01: cấu hình totalOverride vượt số câu thực tế, hoặc số câu thẻ đã
  // hiện lệch số sẽ cấp, đều không mở lượt — không cấp ít hơn cấu hình
  // rồi chấm trên mẫu số khác.
  const parsed = parseTotalOverride_(bank.totalOverride);
  if(!parsed.valid) throw new Error('invalid_bank');
  if(parsed.configured !== null && all.length < parsed.configured) {
    throw new Error('invalid_bank');
  }
  let qs = shuffle_(all, bank.bankId + '_' + (tgt || 'bank') + '_' + attemptId);
  if(parsed.configured !== null) qs = qs.slice(0, parsed.configured);
  if(expectedQuestionCount !== undefined && expectedQuestionCount !== null &&
     Number(expectedQuestionCount) !== qs.length) throw new Error('invalid_bank');
  if(!qs.length || qs.length > 1000) throw new Error('invalid_bank');
  return qs.map(q => {
    const idxs = q.opts.map((_, i) => i);
    const perm = shuffle_(idxs, bank.bankId + '_' + attemptId + '_' + q.id);
    const opts = perm.map(i => q.opts[i]);
    return { id: q.id, text: q.text, opts: opts, correct: perm.indexOf(q.correct), topic: q.topic || '' };
  });
}
function publicQuestions_(snapshot){
  // Không đáp án đúng, không giải thích: correct=-1 là dấu hiệu máy chủ giữ đáp án.
  return snapshot.map(q => ({ id: q.id, text: q.text, opts: q.opts, correct: -1, topic: q.topic || '' }));
}
function targetKind_(t){
  // R02 mirror of src/utils/examEligibility.ts: empty key is the common
  // question file ({key:'',label:'Cán bộ, QNCN'}) — label never restricts.
  var key = String((t && t.key) || '').trim().toUpperCase();
  if(!key) return '';
  var text = normText_(key + ' ' + String((t && t.label) || ''));
  if(text.indexOf('dqtv') >= 0 || text.indexOf('dan quan') >= 0) return 'dqtv';
  if(['SQ','QNCN','CB','LLTT'].indexOf(key) >= 0 || text.indexOf('qncn') >= 0 ||
     text.indexOf('can bo') >= 0 || text.indexOf('si quan') >= 0 ||
     text.indexOf('luc luong thuong truc') >= 0) return 'regular';
  return '';
}
function actorTargetKind_(actor){
  var category = String(actor.militiaCategory || '').trim().toLowerCase();
  if(category === 'ban_chqs_standing') return 'regular';
  if(['first_year','mobile','on_site','specialist','standing_militia'].indexOf(category) >= 0) return 'dqtv';
  var text = normText_(String(actor.target || ''));
  if(!text) return '';
  if(text.indexOf('dqtv') >= 0 || text.indexOf('dan quan') >= 0) return 'dqtv';
  if(text.indexOf('qncn') >= 0 || text.indexOf('can bo') >= 0 ||
     text.indexOf('si quan') >= 0 || text === 'sq' || text === 'lltt' ||
     text.indexOf('luc luong thuong truc') >= 0) return 'regular';
  return '';
}
function checkEligibility_(actor, bank, target){
  const tgt = String(target || '').trim().toUpperCase();
  const bankTargets = bank.targets || [];
  const keys = bankTargets.map(t => String(t.key || '').trim().toUpperCase());
  // Selected target must be one the kỳ actually declares (incl. the
  // common '' file); previously '' was filtered out, so any invented
  // key (e.g. SQ) passed a common-file kỳ.
  if(bankTargets.length && keys.indexOf(tgt) < 0) throw new Error('target_not_allowed');
  const actorTarget = String(actor.target || '').trim().toUpperCase();
  if(actorTarget && tgt && actorTarget !== tgt && keys.indexOf(actorTarget) >= 0) throw new Error('target_not_allowed');
  // Diện gate: a keyed restricted target needs a matching force group;
  // an account with no recorded group cannot prove diện. Common/neutral
  // targets stay open. At least one declared target must be eligible.
  const kind = actorTargetKind_(actor);
  if(bankTargets.length){
    const eligible = bankTargets.filter(function(t){
      var tk = targetKind_(t);
      return tk === '' || (kind !== '' && tk === kind);
    });
    if(!eligible.length) throw new Error('target_not_allowed');
    if(tgt){
      const chosen = bankTargets.filter(function(t){ return String(t.key || '').trim().toUpperCase() === tgt; })[0];
      const chosenKind = chosen ? targetKind_(chosen) : '';
      if(chosenKind && chosenKind !== kind) throw new Error('target_not_allowed');
    }
  }
  const allowedUnits = bank.allowedUnits || [];
  if(allowedUnits.length){
    const mine = normText_(normalizeUnitName_(actor.userUnit));
    const okUnit = allowedUnits.some(u => normText_(normalizeUnitName_(u)) === mine);
    if(!okUnit) throw new Error('unit_not_allowed');
  }
}
var ATTEMPT_HEADERS_ = ['attemptId','username','userId','bankId','target','questionIds',
  'snapshot','startedAt','expiresAt','status','submittedAt','fingerprint','kind','authorizationId'];
/** R07 migration schema an toàn: chỉ bổ sung cột thiếu ở cuối khi tiêu đề
 *  hiện có là tiền tố CHÍNH XÁC của schema mới (vd RetakeAuthorizations cũ
 *  11 cột -> thêm baselineAttemptId cột 12). Sao lưu bản sao bảng trước khi
 *  sửa, không ghi đè/xóa/dịch dữ liệu; schema lạ dừng an toàn kèm bảng/cột.
 *  Idempotent: schema đã đủ cột thì không sao lưu, không sửa gì. */
function backupSheetBeforeMigration_(sh){
  var ss = sh.getParent();
  var stamp = Utilities.formatDate(new Date(), CFG.TZ, 'yyyyMMddHHmmss');
  var base = ('Backup_' + sh.getName() + '_' + stamp).slice(0, 95);
  var name = base, i = 2;
  while(ss.getSheetByName(name)) name = (base + '_' + (i++)).slice(0, 100);
  sh.copyTo(ss).setName(name);
  return name;
}
function migrateSheetHeaders_(sh, headers){
  if(sh.getLastRow() === 0) return sh;
  var width = Math.max(sh.getLastColumn(), 1);
  var cur = sh.getRange(1,1,1,width).getValues()[0]
    .map(function(v){ return String(v || '').trim(); });
  while(cur.length && !cur[cur.length - 1]) cur.pop();
  if(!cur.length){
    sh.getRange(1,1,1,headers.length).setValues([headers]);
    return sh;
  }
  for(var i = 0; i < Math.min(cur.length, headers.length); i++){
    if(headerKey_(cur[i]) !== headerKey_(headers[i]))
      throw new Error('result_sheet_header_mismatch:' + sh.getName() +
        ':col' + (i + 1) + ':expected=' + headers[i] + ':actual=' + cur[i]);
  }
  if(cur.length < headers.length){
    backupSheetBeforeMigration_(sh);
    sh.getRange(1, cur.length + 1, 1, headers.length - cur.length)
      .setValues([headers.slice(cur.length)]);
  }
  return sh;
}
function ensureAttempts_(){
  // Sheet cũ 12 cột: migration R07 bổ sung kind/authorizationId có sao lưu.
  var sh = migrateSheetHeaders_(ensureSheet_('Attempts', ATTEMPT_HEADERS_), ATTEMPT_HEADERS_);
  assertResultHeaders_(sh, ATTEMPT_HEADERS_);
  return sh;
}
var RETAKE_HEADERS_ = ['authorizationId','username','userId','bankId','target','status',
  'createdAt','createdBy','reason','usedAttemptId','usedAt','baselineAttemptId'];
function ensureRetakeAuthorizations_(){
  // Bảng cũ 11 cột: migration R07 thêm baselineAttemptId (cột 12), có sao lưu.
  var sh = migrateSheetHeaders_(
    ensureSheet_('RetakeAuthorizations', RETAKE_HEADERS_), RETAKE_HEADERS_);
  assertResultHeaders_(sh, RETAKE_HEADERS_);
  return sh;
}
function readRetakeAuthorizations_(sh){
  if(sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, RETAKE_HEADERS_.length).getValues()
    .map(function(row, i){ return { rowIndex: i + 2, authorizationId: String(row[0] || ''),
      username: String(row[1] || ''), userId: String(row[2] || ''), bankId: String(row[3] || ''),
      target: String(row[4] || ''), status: String(row[5] || ''), createdAt: String(row[6] || ''),
      createdBy: String(row[7] || ''), reason: String(row[8] || ''),
      usedAttemptId: String(row[9] || ''), usedAt: String(row[10] || ''),
      baselineAttemptId: String(row[11] || '') }; });
}
function isManagerRole_(role){
  var r = String(role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ['admin','political_officer','instructor','leader','chi_huy','commander','manager'].indexOf(r) >= 0;
}
/** Đã ra khỏi lực lượng: lịch sử kết quả giữ nguyên để tra cứu, nhưng
 *  điều kiện thi lại kiểm tra riêng — không cấp phép, không mở lượt lại. */
function isLeftForce_(user){
  var f = normText_(user && user.forceStatus || '');
  return f === 'left_force' || f.indexOf('ra khoi') >= 0;
}
function managerScopeAllows_(actor, learnerUnit){
  if(String(actor.role || '').trim().toLowerCase() === 'admin') return true;
  if(!actor.userUnit || !learnerUnit) return false;
  return normText_(normalizeUnitName_(actor.userUnit)) ===
    normText_(normalizeUnitName_(learnerUnit));
}
/** API Admin truy vấn kết quả kiểm tra chính thức + kiểm tra lại theo
 *  đúng phạm vi quản lý: admin toàn phạm vi, quản lý khác chỉ đơn vị
 *  mình; ngoài phạm vi không lộ dòng nào. Dedupe theo attemptId, loại
 *  lượt rõ (original/retake), người đã ra khỏi lực lượng vẫn hiện lịch
 *  sử kèm forceStatus và retakeEligible=false. */
function adminResults_(p){
  p = p || {};
  var actor = requireAuth_(p.token);
  if(!isManagerRole_(actor.role)) throw new Error('forbidden');
  var bankParam = safeText_(p.bank || p.bankId || '', 200);
  var wantUser = safeText_(p.userId || p.username || '', 200).toLowerCase();
  var wantAttempt = safeText_(p.attemptId || '', 200);
  var sh = ensureResultsSUM_();
  var vals = sh.getDataRange().getValues();
  var attempts = [], seen = {};
  for(var r = 1; r < vals.length; r++){
    var row = vals[r];
    var attemptId = String(row[0] || '').trim();
    if(!attemptId || seen[attemptId]) continue;
    if(wantAttempt && attemptId !== wantAttempt) continue;
    var meta = {};
    try { meta = JSON.parse(String(row[14] || '{}')) || {}; } catch(e){}
    if(bankParam && String(meta.bankId || '') !== bankParam &&
       String(row[2] || '').trim() !== bankParam) continue;
    var username = String(row[4] || '').trim();
    var learner = lookupUser_(meta.userId || username);
    var unit = String(row[5] || '').trim() || learner.userUnit || '';
    if(!managerScopeAllows_(actor, unit)) continue;
    if(wantUser && wantUser !== username.toLowerCase() &&
       wantUser !== String(meta.userId || learner.userId || '').toLowerCase()) continue;
    var total = Number(row[9] || 0);
    if(!(total > 0)) continue;
    seen[attemptId] = true;
    var left = isLeftForce_(learner);
    attempts.push({
      attemptId: attemptId, bankId: String(meta.bankId || ''),
      bankTitle: String(row[2] || ''), title: String(row[2] || ''),
      userId: String(meta.userId || learner.userId || ''), username: username,
      userName: String(row[3] || '').trim(), unit: unit, userUnit: unit,
      kind: String(meta.kind || 'original'), assessmentType: 'official',
      authorizationId: String(meta.authorizationId || ''),
      baselineAttemptId: String(meta.baselineAttemptId || ''),
      correct: Number(row[6] || 0), wrong: Number(row[7] || 0),
      skip: Number(row[8] || 0), total: total,
      score: Number(row[10] || 0), score10: Number(row[10] || 0),
      ts: String(row[1] || ''), submittedAt: String(row[1] || ''),
      forceStatus: learner.forceStatus || '',
      retakeEligible: !left
    });
  }
  attempts.sort(function(a,b){ return b.ts.localeCompare(a.ts); });
  return { ok:true, scope: String(actor.role).toLowerCase() === 'admin' ? 'all' : 'unit',
    unit: actor.userUnit || '', attempts: attempts.slice(0, 500), total: attempts.length };
}
/** Quản lý cấp phép kiểm tra lại: nhiệm vụ/quyết định ghi ở backend, người
 *  học không tự cấp cho mình; mỗi phép chỉ dùng cho đúng một lượt kiểm tra lại. */
function grantRetake_(body){
  body = body || {};
  var actor = requireAuth_(body.token);
  if(!isManagerRole_(actor.role)) throw new Error('forbidden');
  var bankId = safeText_(body.bankId || body.bank || body.examCode, 200);
  if(!bankId) throw new Error('missing_bank');
  var bank = (getBanks_().banks || []).filter(function(b){ return b.bankId === bankId; })[0];
  if(!bank) throw new Error('bank_not_found');
  // Nhiệm vụ/quyết định hợp lệ: bắt buộc ghi căn cứ, không cấp phép trống.
  var reason = safeText_(body.reason || body.taskId || body.decisionRef, 500);
  if(!reason) throw new Error('retake_not_authorized');
  if(body.remediationConfirmed !== true) throw new Error('retake_not_authorized');
  var username = safeText_(body.username, 200);
  var userId = safeText_(body.userId, 200);
  if(!username && !userId) throw new Error('retake_not_authorized');
  var found = lookupUser_(userId || username);
  // Tài khoản không tồn tại/không hoạt động: không cấp phép ma.
  if(!found || (!found.username && !found.userId)) throw new Error('user_not_found');
  if(found.status){
    var st = headerKey_(found.status);
    if(['active','approved','daduyet','hoatdong'].indexOf(st) < 0) throw new Error('user_not_found');
  }
  if(isLeftForce_(found)) throw new Error('learner_left_force');
  username = found.username || username;
  userId = found.userId || userId;
  // Không tự cấp phép, kể cả admin.
  if((userId && String(userId) === String(actor.userId)) ||
     (username && username.toLowerCase() === String(actor.username || '').toLowerCase()))
    throw new Error('forbidden');
  // Phạm vi đơn vị: quản lý thường chỉ cấp cho người học cùng đơn vị;
  // admin cấp toàn phạm vi. Thiếu đơn vị hai phía = ngoài phạm vi (fail-closed).
  var actorRole = String(actor.role || '').trim().toLowerCase();
  if(actorRole !== 'admin'){
    var actorUnit = normText_(normalizeUnitName_(actor.userUnit));
    var learnerUnit = normText_(normalizeUnitName_(found.userUnit));
    if(!actor.userUnit || !found.userUnit || actorUnit !== learnerUnit)
      throw new Error('forbidden');
  }
  var target = safeText_(body.target, 50).toUpperCase();
  if(target){
    var bankTargets = (bank.targets || []).map(function(t){ return String(t.key || '').toUpperCase(); }).filter(Boolean);
    if(bankTargets.length && bankTargets.indexOf(target) < 0) throw new Error('target_not_allowed');
    var learnerTarget = String(found.target || '').trim().toUpperCase();
    if(learnerTarget && learnerTarget !== target) throw new Error('target_not_allowed');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // Chỉ cấp kiểm tra lại khi đã có kết quả gốc hoàn thành; kết quả gốc
    // giữ nguyên, phép cấp ghi nhật ký RetakeAuthorizations dùng một lượt.
    var attempts = readAttempts_(ensureAttempts_());
    var completed = completedOfficialAttempts_(
      { userId: userId, username: username }, bankId, attempts);
    if(!completed.length) throw new Error('retake_not_authorized');
    var sh = ensureRetakeAuthorizations_();
    var existing = readRetakeAuthorizations_(sh).filter(function(a){
      return a.bankId === bankId && a.status === 'approved' &&
        ((username && a.username.toLowerCase() === username.toLowerCase()) ||
         (userId && a.userId === userId));
    })[0];
    if(existing) return { ok:true, duplicate:true, authorizationId: existing.authorizationId,
      username: existing.username, userId: existing.userId, bankId: bankId, status: 'approved' };
    var authorizationId = 'retake_' + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    sh.appendRow([authorizationId, username, userId, bankId, target, 'approved',
      nowISO_(), actor.username || actor.userId, reason, '', '',
      completed[0] ? completed[0].attemptId : '']);
    return { ok:true, authorizationId: authorizationId, username: username,
      userId: userId, bankId: bankId, target: target, status: 'approved' };
  } finally { lock.releaseLock(); }
}
/** Lịch sử hoàn thành chính thức theo userId/username + bankId: Attempts đã
 *  nộp hoặc dòng Results_SUM (kể cả dòng cũ thiếu Attempts). */
function completedOfficialAttempts_(actor, bankId, attempts){
  var mine = function(username, userId){
    return (actor.userId && userId && String(userId) === String(actor.userId)) ||
      (actor.username && username &&
       String(username).toLowerCase() === String(actor.username).toLowerCase());
  };
  var done = (attempts || []).filter(function(a){
    return a.bankId === bankId && a.status === 'submitted' && mine(a.username, a.userId);
  }).map(function(a){ return { attemptId: a.attemptId, kind: a.kind || 'original' }; });
  try {
    var sum = ensureResultsSUM_();
    if(sum.getLastRow() > 1){
      var rows = sum.getRange(2, 1, sum.getLastRow() - 1, 15).getValues();
      rows.forEach(function(row){
        var meta = {};
        try { meta = JSON.parse(String(row[14] || '{}')) || {}; } catch(e){}
        if(String(meta.bankId || '') !== bankId) return;
        if(!mine(row[4], meta.userId)) return;
        if(done.some(function(d){ return d.attemptId === String(row[0] || ''); })) return;
        done.push({ attemptId: String(row[0] || ''), kind: meta.kind || 'original' });
      });
    }
  } catch(e){ /* Attempts vẫn là căn cứ chính; lỗi đọc SUM không mở lượt hai */ }
  return done;
}
function readAttempts_(sh){
  if(sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, ATTEMPT_HEADERS_.length).getValues()
    .map(function(row, i){ return { rowIndex: i + 2, attemptId: String(row[0] || ''),
      username: String(row[1] || ''), userId: String(row[2] || ''), bankId: String(row[3] || ''),
      target: String(row[4] || ''), snapshotJson: String(row[6] || ''),
      startedAt: String(row[7] || ''), expiresAt: String(row[8] || ''),
      status: String(row[9] || ''), fingerprint: String(row[11] || ''),
      kind: String(row[12] || ''), authorizationId: String(row[13] || '') }; });
}
function attemptResponse_(bank, attempt, snapshot){
  return { ok:true, bankId: bank.bankId, title: bank.title,
    durationSec: Number(bank.durationSec || DEFAULT_DURATION_SEC),
    total: snapshot.length, target: attempt.target, attemptId: attempt.attemptId,
    startedAt: attempt.startedAt, expiresAt: attempt.expiresAt,
    revealAnswers: Boolean(bank.revealAnswers), kind: attempt.kind || 'original',
    authorizationId: attempt.authorizationId || '',
    questions: publicQuestions_(snapshot) };
}
/** Mở/tiếp tục lượt làm bài: máy chủ đóng băng bộ đề, giữ đáp án. */
function startAttempt_(body){
  body = body || {};
  var actor = requireAuth_(body.token);
  var attemptId = requireAttemptId_(body.attemptId);
  var bankId = safeText_(body.bankId || body.bank || body.examCode, 200);
  if(!bankId) throw new Error('missing_bank');
  var bank = (getBanks_().banks || []).filter(function(b){ return b.bankId === bankId; })[0];
  if(!bank) throw new Error('bank_not_found');
  if(bank.status === 'upcoming') throw new Error('bank_not_started');
  if(bank.status !== 'open') throw new Error('bank_ended');
  var target = safeText_(body.target || (body.extra && body.extra.target), 50).toUpperCase();
  if(!target && (bank.targets || []).length === 1) target = String(bank.targets[0].key || '').toUpperCase();
  checkEligibility_(actor, bank, target);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ensureAttempts_();
    var attempts = readAttempts_(sh);
    var byId = attempts.filter(function(a){ return a.attemptId === attemptId; })[0];
    if(byId){
      if(byId.username.toLowerCase() !== String(actor.username || '').toLowerCase() ||
         byId.bankId !== bankId || byId.target !== target) throw new Error('attempt_id_conflict');
      if(byId.status === 'submitted') throw new Error('attempt_already_submitted');
      if(byId.expiresAt && new Date(byId.expiresAt).getTime() < Date.now()) throw new Error('attempt_expired');
      return attemptResponse_(bank, byId, JSON.parse(byId.snapshotJson));
    }
    var inProgress = attempts.filter(function(a){
      return a.username.toLowerCase() === String(actor.username || '').toLowerCase() &&
        a.bankId === bankId && a.target === target && a.status === 'in_progress' &&
        !(a.expiresAt && new Date(a.expiresAt).getTime() < Date.now());
    })[0];
    if(inProgress) return attemptResponse_(bank, inProgress, JSON.parse(inProgress.snapshotJson));
    // Một lượt chính thức: đã hoàn thành thì không tự mở lượt hai bằng
    // attemptId mới; chỉ lượt kiểm tra lại có phép quản lý chưa dùng mới mở,
    // kết quả gốc giữ nguyên không ghi đè.
    var completed = completedOfficialAttempts_(actor, bankId, attempts);
    var authorization = null;
    if(isLeftForce_(actor)) throw new Error('learner_left_force');
    if(completed.length){
      var retakeSheet = ensureRetakeAuthorizations_();
      authorization = readRetakeAuthorizations_(retakeSheet).filter(function(a){
        return a.bankId === bankId && a.status === 'approved' &&
          (!a.target || !target || a.target === target) &&
          ((actor.userId && a.userId === String(actor.userId)) ||
           (actor.username && a.username.toLowerCase() === String(actor.username).toLowerCase()));
      })[0] || null;
      if(!authorization) throw new Error('official_attempt_already_completed');
      authorization._sheet = retakeSheet;
    }
    var snapshot = buildAttemptSnapshot_(bank, target, attemptId, body.expectedQuestionCount);
    var startedAt = nowISO_();
    var expiresAt = new Date(Date.now() + (Number(bank.durationSec || DEFAULT_DURATION_SEC) + 120) * 1000).toISOString();
    var kind = authorization ? 'retake' : 'original';
    sh.appendRow([attemptId, actor.username, actor.userId, bankId, target,
      snapshot.map(function(q){ return q.id; }).join(','),
      JSON.stringify(snapshot), startedAt, expiresAt, 'in_progress', '', '',
      kind, authorization ? authorization.authorizationId : '']);
    if(authorization){
      authorization._sheet.getRange(authorization.rowIndex, 6, 1, 1).setValues([['used']]);
      authorization._sheet.getRange(authorization.rowIndex, 10, 1, 2)
        .setValues([[attemptId, nowISO_()]]);
    }
    return attemptResponse_(bank,
      { attemptId: attemptId, target: target, startedAt: startedAt, expiresAt: expiresAt,
        kind: kind, authorizationId: authorization ? authorization.authorizationId : '' }, snapshot);
  } finally { lock.releaseLock(); }
}

/* ========== HELPERS: dựng lại text cho DET nếu client chưa gửi ========== */
function buildAnswerTexts_(bankId, answers){
  if(!answers || !answers.length) return [];
  let bankMeta; try{ bankMeta = getBanks_().banks.find(b=>b.bankId===bankId); }catch(e){}
  let qArr = [];
  if(bankMeta){
    try{ qArr = loadQuestionsFromFolder_(bankMeta.folderId); }catch(e){}
  }
  const byId = new Map(qArr.map(q=>[Number(q.id), q]));
  return answers.map((a,i)=>{
    const no = (a.no!=null)? Number(a.no) : (i+1);
    let qtext = a.qtext, chosenText = a.chosenText, correctText = a.correctText;
    if(!qtext || !chosenText || !correctText){
      const q = byId.get(Number(a.qid));
      if(q){
        qtext = qtext || q.text || '';
        if(typeof a.chosen === 'number'){
          chosenText = chosenText || String(a.opts?.[a.chosen] ?? q.opts[a.chosen] ?? '');
        }
        if(typeof a.correctIndex === 'number'){
          correctText = correctText || String(a.opts?.[a.correctIndex] ?? q.opts[a.correctIndex] ?? '');
        }
      }
    }
    return {
      ...a,
      no,
      qtext: String(qtext||''),
      chosenText: String(chosenText||''),
      correctText: String(correctText||''),
      ok: (a.ok === true || a.chosen === a.correctIndex)
    };
  });
}

/* =================== RESULTS – Việt hoá tiêu đề =================== */
function ensureResultsSUM_(){
  var headers = [
    'Mã lần làm','Thời gian','Kỳ kiểm tra',
    'Họ và Tên','Tài khoản','Đơn vị',
    'Đúng','Sai','Bỏ qua','Tổng','Điểm',
    'Thời gian (giây)','Thiết bị','Trình duyệt','Siêu dữ liệu'
  ];
  var sh = migrateSheetHeaders_(ensureSheet_(CFG.SHEET_SUM, headers), headers);
  assertResultHeaders_(sh, headers);
  return sh;
}
function assertResultHeaders_(sh, headers){
  if(sh.getLastRow() === 0) return;
  var width = Math.max(sh.getLastColumn(), 1);
  var cur = sh.getRange(1,1,1,width).getValues()[0].map(function(v){ return String(v||'').trim(); });
  if(!cur.filter(Boolean).length) return;
  for(var i = 0; i < headers.length; i++){
    if(headerKey_(cur[i]) !== headerKey_(headers[i])) throw new Error('result_sheet_header_mismatch:' + sh.getName() + ':col' + (i + 1) + ':expected=' + headers[i] + ':actual=' + (cur[i] || ''));
  }
}
function ensureResultsDET_(){
  var headers = [
    'Mã lần làm','Thời gian','Kỳ kiểm tra',
    'Họ và Tên','Tài khoản','Đơn vị',
    'STT','Câu hỏi','Trả lời','Đáp án đúng','Kết quả'
  ];
  var sh = migrateSheetHeaders_(ensureSheet_(CFG.SHEET_DET, headers), headers);
  assertResultHeaders_(sh, headers);
  return sh;
}
// Tạo (nếu chưa có) sheet Units với tiêu đề Đơn vị | Quân số
function ensureUnits_(){
  return ensureSheet_(CFG.SHEET_UNITS, ['Đơn vị','Quân số']);
}

/**
 * Hàm admin – chạy 1 lần để khởi tạo sheet Units.
 * Sau khi chạy xong, anh vào Sheets sửa lại quân số thật.
 */
function admin_createUnits(){
  var sh = ensureUnits_();

  // Nếu chưa có dữ liệu thì điền mẫu 3 phòng
  if (sh.getLastRow() < 2){
    sh.getRange(2,1,3,2).setValues([
      ['Phòng Chính trị',          0],
      ['Phòng Hậu cần - Kỹ thuật', 0],
      ['Phòng Tham mưu',           0]
    ]);
  }
}

/* =================== RESULTS (ghi + tô màu) =================== */
function submitResult_(b){
  if(!b || !b.bankId) throw new Error('missing_bankId');
  if(typeof b.total==='undefined') throw new Error('missing_total');

  const attemptId = b.attemptId ? String(b.attemptId)
                    : (b.userId ? `${b.userId}_${uuidShort_()}` : `A_${uuidShort_()}`);
  const ts = nowISO_();

  const bankId   = String(b.bankId);
  const correct  = Number(b.correct||0);
  const wrong    = Number(b.wrong||0);
  const skip     = Number(b.skip||0);
  const total    = Number(b.total||0);
  const score10  = calcScore10_(correct, total);
  const spentSec = Number(b.spentSec||0);
  const ua       = safeText_(b.userAgent, 300);
  const device   = safeText_(b.device, 50);
  const answers  = Array.isArray(b.answers) ? b.answers : [];
  const meta     = b.extra || {};

  // Tên kỳ thi
  let bankTitle=''; try{
    const banks=getBanks_().banks||[]; const m=banks.find(x=>x.bankId===bankId); if(m) bankTitle=m.title||'';
  }catch(e){}

  // Tra thông tin người dùng (nếu payload thiếu)
  let username = safeText_(b.username, 200);
  let userName = safeText_(b.userName, 200);
  let userUnit = safeText_(b.userUnit, 200);
  if(!username || !userName || !userUnit){
    const idOrUser = b.userId || b.username || '';
    const fromAuth = lookupUser_(idOrUser);
    username = username || fromAuth.username || '';
    userName = userName || fromAuth.userName || '';
    userUnit = userUnit || fromAuth.userUnit || '';
  }

  // SUM
  const sum = ensureResultsSUM_();
  sum.appendRow([
    attemptId, ts, bankTitle,
    userName, username, userUnit,
    correct, wrong, skip, total, score10,
    spentSec, device, ua, safeText_(JSON.stringify(meta), 5000)
  ]);

  // DET
  const det = ensureResultsDET_();
  if(answers.length){
    const startRow = det.getLastRow() + 1;
    const rows = answers.map((a,i)=>{
      const isFirst = i===0;
      const okLabel = (a.ok === true) ? 'ĐÚNG' : 'SAI';
      return [
        isFirst?attemptId:'',  // Mã lần làm
        isFirst?ts:'',         // Thời gian
        isFirst?bankTitle:'',  // Kỳ kiểm tra
        isFirst?userName:'',   // Họ & Tên
        isFirst?username:'',   // Tài khoản
        isFirst?userUnit:'',   // Đơn vị
        Number(a.no ?? (i+1)),             // STT
        safeText_(a.qtext, 2000),          // Câu hỏi
        safeText_(a.chosenText, 1000),     // Trả lời
        safeText_(a.correctText, 1000),    // Đáp án đúng
        okLabel                             // Kết quả
      ];
    });
    det.getRange(startRow, 1, rows.length, rows[0].length).setValues(rows);

    // Tô màu toàn dòng: đúng xanh, sai đỏ
    const ROWS=answers.length, COLS=11;
    const bg = Array.from({length:ROWS}, (_,i)=> Array(COLS).fill(answers[i].ok===true ? '#E6F4EA' : '#FDECEC'));
    const fc = Array.from({length:ROWS}, (_,i)=> Array(COLS).fill(answers[i].ok===true ? '#0F5132' : '#7F1D1D'));
    det.getRange(startRow, 1, ROWS, COLS).setBackgrounds(bg).setFontColors(fc);

    // Cột "Kết quả" đậm
    const bgk = Array.from({length:ROWS}, (_,i)=> [answers[i].ok===true ? '#198754' : '#DC2626']);
    const fck = Array.from({length:ROWS}, ()=> ['#FFFFFF']);
    det.getRange(startRow, 11, ROWS, 1).setBackgrounds(bgk).setFontColors(fck).setFontWeight('bold');
  }

  return { ok:true, attemptId, ts, pct: total ? Math.round(correct/total*100) : 0, score10: score10, correct: correct, wrong: wrong, skip: skip, total: total };
}

function admin_recalcOldScores(){
  const sh = ensureResultsSUM_();
  const vals = sh.getDataRange().getValues();
  if (vals.length < 2) {
    return { ok:true, updated:0, message:'no_data' };
  }

  const head = vals[0].map(h => String(h || '').trim());
  const idx = function() {
    const names = Array.prototype.slice.call(arguments);
    for (var i = 0; i < names.length; i++) {
      var j = head.indexOf(names[i]);
      if (j >= 0) return j;
    }
    return -1;
  };

  const iCorrect = idx('Đúng', 'Correct', 'Right');
  const iTotal   = idx('Tổng', 'Total', 'Questions', 'total');
  let   iScore   = idx('Điểm', 'Tỷ lệ %', 'scorePercent', 'Pct', 'percent', 'Score', 'Score10');

  if (iCorrect < 0 || iTotal < 0 || iScore < 0) {
    throw new Error('Không tìm thấy đủ cột Đúng / Tổng / Điểm trong Results_SUM');
  }

  let updated = 0;
  for (let r = 1; r < vals.length; r++) {
    const row = vals[r];
    const correct = Number(row[iCorrect] || 0);
    const total   = Number(row[iTotal]   || 0);
    if (total <= 0) continue;

    const score10 = calcScore10_(correct, total);
    row[iScore] = score10;
    updated++;
  }

  sh.getRange(2, 1, vals.length - 1, vals[0].length).setValues(vals.slice(1));
  sh.getRange(1, iScore + 1).setValue('Điểm');
  sh.getRange(2, iScore + 1, vals.length - 1, 1).setNumberFormat('0.0');

  return { ok:true, updated: updated, totalRows: vals.length - 1 };
}

/* ========== RESULTS: tra cứu (điểm TB 3 lần đầu) ========== */
/* ========== RESULTS: tra cứu (điểm TB 3 lần đầu) ========== */
function results_(p){
  p = p || {};
  // Chỉ kết quả của chính người đang đăng nhập: danh tính từ token phiên,
  // không tra theo họ tên/đơn vị client gửi (định danh yếu, lộ người khác).
  var actor = requireAuth_(p.token);
  var bankParam = p.bank ? String(p.bank).trim() : '';
  var bankFilterTitle = '';
  if (bankParam) {
    try {
      var banks = getBanks_().banks || [];
      var hit = banks.find(function(b){
        return String(b.bankId) === bankParam || String(b.title) === bankParam;
      });
      bankFilterTitle = hit ? String(hit.title || '').trim() : bankParam;
    } catch(e){ bankFilterTitle = bankParam; }
  }
  var sh = ensureResultsSUM_();
  var vals = sh.getDataRange().getValues();
  if (vals.length < 2) return { ok:true, bank: bankFilterTitle, itemsUser: [], items: [] };
  var head = vals[0].map(function(h){ return String(h || '').trim(); });
  var idx = function() {
    var names = Array.prototype.slice.call(arguments);
    for (var i = 0; i < names.length; i++) {
      var j = head.indexOf(names[i]);
      if (j >= 0) return j;
    }
    return -1;
  };
  var iBankTitle = idx('Kỳ kiểm tra', 'bankTitle', 'Bank', 'Exam', 'Kỳ thi');
  var iUserName  = idx('Họ và Tên', 'Họ tên', 'User', 'userName', 'Full name');
  var iUsername  = idx('Tài khoản', 'username', 'Username');
  var iUserUnit  = idx('Đơn vị', 'Unit', 'Phòng/Ban', 'userUnit');
  var iTotal     = idx('Tổng', 'Total', 'Questions', 'total');
  var iCorrect   = idx('Đúng', 'Correct', 'Right');
  var iTs        = idx('Thời gian', 'Timestamp', 'createdAt', 'ts');
  var attempts = [];
  for (var r = 1; r < vals.length; r++) {
    var row = vals[r];
    var title = iBankTitle >= 0 ? String(row[iBankTitle] || '').trim() : '';
    var rowMeta = {};
    try { rowMeta = JSON.parse(String(row[14] || '{}')) || {}; } catch(e){}
    if (bankParam && rowMeta.bankId) { if (String(rowMeta.bankId) !== bankParam && title !== bankFilterTitle) continue; }
    else if (bankFilterTitle && title !== bankFilterTitle) continue;
    var rowUsername = iUsername >= 0 ? String(row[iUsername] || '').trim() : '';
    var rowName = iUserName >= 0 ? String(row[iUserName] || '').trim() : '';
    var rowUnit = iUserUnit >= 0 ? String(row[iUserUnit] || '').trim() : '';
    // Dòng mới khớp tài khoản máy chủ ghi; dòng cũ thiếu tài khoản chỉ khớp
    // khi họ tên + đơn vị trùng khớp tuyệt đối với chính tài khoản đăng nhập.
    var mine = (actor.username && rowUsername && rowUsername.toLowerCase() === actor.username.toLowerCase()) ||
      (!rowUsername && normText_(rowName) === normText_(actor.userName) &&
       normText_(normalizeUnitName_(rowUnit)) === normText_(normalizeUnitName_(actor.userUnit)));
    if (!mine) continue;
    var total = iTotal >= 0 ? Number(row[iTotal] || 0) : 0;
    if (!(total > 0)) continue;
    var correct = iCorrect >= 0 ? Number(row[iCorrect] || 0) : 0;
    attempts.push({
      attemptId: String(row[0] || ''),
      bankId: String(rowMeta.bankId || ''),
      userId: String(rowMeta.userId || actor.userId || ''),
      username: rowUsername || actor.username,
      kind: String(rowMeta.kind || 'original'),
      authorizationId: String(rowMeta.authorizationId || ''),
      baselineAttemptId: String(rowMeta.baselineAttemptId || ''),
      score: Number(row[10] || 0), score10: Number(row[10] || 0),
      wrong: Number(row[7] || 0), skip: Number(row[8] || 0),
      pct: Math.round(100 * correct / total),
      ts: iTs >= 0 ? String(row[iTs] || '') : '',
      submittedAt: iTs >= 0 ? String(row[iTs] || '') : '',
      bankTitle: title, title: title, correct: correct, total: total
    });
  }
  attempts.sort(function(a,b){ return a.ts.localeCompare(b.ts); });
  var usedArr = attempts.slice(0, Math.min(3, attempts.length));
  var percentAvg = usedArr.length
    ? Math.round(usedArr.reduce(function(sum,a){ return sum + a.pct; }, 0) / usedArr.length) : 0;
  var items = attempts.length ? [{
    userId: actor.userId, username: actor.username,
    userName: actor.userName, fullName: actor.userName,
    userUnit: actor.userUnit, unit: actor.userUnit,
    bankTitle: bankFilterTitle, title: bankFilterTitle,
    percentAvg: percentAvg, pct: percentAvg, score10: percentAvg / 10,
    attemptsUsed: usedArr.length, attemptsTotal: attempts.length,
    ts: attempts[attempts.length - 1].ts
  }] : [];
  return { ok:true, bank: bankFilterTitle, itemsUser: items, items: items, attempts: attempts };
}

/* =================== ROUTERS =================== */
function doGet(e){
  const act = ((e && e.parameter && e.parameter.action) || '').toLowerCase();
  try{
    if (act === 'listbanks' || act==='banks'){
      var payload = getBanks_();
      payload.banks = (payload.banks || []).map(function(b){
        var copy = Object.assign({}, b); delete copy.folderId; copy.folderId = ''; return copy;
      });
      return ok_(payload);
    }
    if (act === 'questions')  return err_('start_attempt_required');
    if (act === 'leaderboard')return ok_(leaderboard_(e.parameter));
    // 'results' chỉ qua POST body để token phiên không nằm trên URL.
    if (act === 'ping' || act === 'health') return ok_(wp06Ping_());
    // 'scan' (admin_scanBanks) chỉ chạy trong editor, không route qua HTTP.
    return err_('unknown_action');
  }catch(err){ return err_(err); }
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
  const source=openExamSpreadsheet_();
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
    return {ok:true,environment:'test',service:'kiem_tra',build:WP06_VERIFY_BUILD_,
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
  try{
    var body = {};
    var rawBody = (e && e.postData && e.postData.contents) || '';
    if (rawBody && rawBody.trim().charAt(0) === '{') {
      body = JSON.parse(rawBody);
    } else {
      var p = (e && e.parameter) || {};
      Object.keys(p).forEach(function(k){
        if (k === 'answers' || k === 'extra') {
          try { body[k] = JSON.parse(p[k] || 'null'); } catch(err){ body[k] = null; }
        } else { body[k] = p[k]; }
      });
    }
    if (!body.action && e && e.parameter && e.parameter.action) body.action = e.parameter.action;
    if (['ping','health'].indexOf(String(body.action || '').toLowerCase()) >= 0) return ok_(wp06Ping_());
    if (String(body.action || '').toLowerCase() === 'startattempt') return ok_(startAttempt_(body));
    if (String(body.action || '').toLowerCase() === 'grantretake') return ok_(grantRetake_(body));
    if (String(body.action || '').toLowerCase() === 'submit') return ok_(submitOfficialExam_(body));
    if (String(body.action || '').toLowerCase() === 'results') return ok_(results_(body));
    if (String(body.action || '').toLowerCase() === 'adminresults') return ok_(adminResults_(body));
    if (String(body.action || '').toLowerCase() === 'wp06.verify.realbackuprestore') return ok_(wp06RealBackup_(body));
    return err_('unknown_action');
  }catch(err){ return err_(err); }
}

/** Alias giữ lại tên cũ, nếu lỡ gọi results_query_ thì vẫn dùng logic mới */
function results_query_(p){
  return results_(p || {});
}

/**
 * Lấy bảng xếp hạng: cá nhân / tập thể
 * p.scope = 'user' | 'unit'
 */
function leaderboard_(p){
  p = p || {};

  // 1) Nhánh meta=exams: trả danh sách các kỳ thi
  if (String(p.meta || '').toLowerCase() === 'exams') {
    const sh   = ensureResultsSUM_();
    const vals = sh.getDataRange().getValues();
    if (vals.length < 2) return { ok: true, exams: [] };

    const head = vals[0].map(h => String(h || '').trim());
    const idx  = function() {
      const names = Array.prototype.slice.call(arguments);
      for (var i = 0; i < names.length; i++) {
        var j = head.indexOf(names[i]);
        if (j >= 0) return j;
      }
      return -1;
    };

    const iTitle = idx('Kỳ kiểm tra', 'bankTitle', 'Bank', 'Exam', 'Kỳ thi');

    const map = new Map();
    for (var r = 1; r < vals.length; r++) {
      var row   = vals[r];
      var title = iTitle >= 0 ? String(row[iTitle] || '').trim() : '';
      if (!title) continue;
      {
        var metaRow = {};
        try { metaRow = JSON.parse(String(row[14] || '{}')) || {}; } catch(e){}
        var examKey = metaRow.bankId ? String(metaRow.bankId) : title;
        if (!map.has(examKey)) map.set(examKey, { id: examKey, title: title });
      }
    }
    return { ok: true, exams: Array.from(map.values()) };
  }

  // 2) Nhánh chính: bảng xếp hạng
  var bank   = p.bank ? String(p.bank) : '';
  var scope  = (p.scope || 'user').toLowerCase() === 'unit' ? 'unit' : 'user';
  var defaultLimit = (scope === 'user') ? 10 : 3;
  var limit  = Math.min(500, Math.max(1, Number(p.limit || defaultLimit)));
  var bestOf = (p.bestOf || 'best').toLowerCase() === 'latest' ? 'latest' : 'best';

  var sh   = ensureResultsSUM_();
  var vals = sh.getDataRange().getValues();
  if (vals.length < 2) return { ok: true, scope: scope, bank: bank, items: [] };

  var head = vals[0].map(function(h){ return String(h || '').trim(); });
  var idx  = function() {
    var names = Array.prototype.slice.call(arguments);
    for (var i = 0; i < names.length; i++) {
      var j = head.indexOf(names[i]);
      if (j >= 0) return j;
    }
    return -1;
  };

  var iBankTitle = idx('Kỳ kiểm tra', 'bankTitle', 'Bank', 'Exam', 'Kỳ thi');
  var iPct       = idx('Tỷ lệ %', 'Tỉ lệ %', 'scorePercent', 'Pct', 'percent');
  var iTotal     = idx('Tổng', 'Total', 'Questions', 'total');
  var iCorrect   = idx('Đúng', 'Correct', 'Right');
  var iSpent     = idx('Thời gian (giây)', 'timeSec', 'Duration', 'spentSec');
  var iUserName  = idx('Họ và Tên', 'Họ tên', 'User', 'userName', 'Full name');
  var iUserUnit  = idx('Đơn vị', 'Unit', 'Phòng/Ban', 'userUnit');
  var iTs        = idx('Thời gian', 'Timestamp', 'createdAt', 'ts');

  var rows = [];
  for (var r = 1; r < vals.length; r++) {
    var row   = vals[r];
    var total = iTotal >= 0 ? Number(row[iTotal] || 0) : 0;
    if (total <= 0) continue;

    var title = iBankTitle >= 0 ? String(row[iBankTitle] || '').trim() : '';
    var lbMeta = {};
    try { lbMeta = JSON.parse(String(row[14] || '{}')) || {}; } catch(e){}
    if (bank && lbMeta.bankId) { if (String(lbMeta.bankId) !== bank && title !== bank) continue; }
    else if (bank && title !== bank) continue;

    var correct = iCorrect >= 0 ? Number(row[iCorrect] || 0) : 0;

    var pct;
    if (total > 0 && iCorrect >= 0) {
      pct = Math.round(100 * correct / total);
    } else if (iPct >= 0) {
      pct = Number(row[iPct] || 0);
    } else {
      pct = 0;
    }

    rows.push({
      ts:        iTs       >= 0 ? String(row[iTs]       || '') : '',
      bankTitle: title,
      userName:  iUserName >= 0 ? String(row[iUserName] || '') : '',
      username:  String(row[4] || ''),
      userUnit:  iUserUnit >= 0 ? String(row[iUserUnit] || '') : '',
      pct:       pct,
      spentSec:  iSpent    >= 0 ? Number(row[iSpent]    || 0)   : 0
    });
  }

  if (!rows.length) return { ok: true, scope: scope, bank: bank, items: [] };

  var keyOf = function(r){ return r.username ? 'u:' + r.username.toLowerCase() : r.userName + '|' + r.userUnit; };
  var bestPerUser = new Map();

  rows.forEach(function(r){
    var k    = keyOf(r);
    var prev = bestPerUser.get(k);
    if (!prev) {
      bestPerUser.set(k, Object.assign({}, r, { attempts: 1 }));
    } else {
      prev.attempts++;
      if (bestOf === 'latest') {
        if (r.ts > prev.ts) bestPerUser.set(k, Object.assign({}, r, { attempts: prev.attempts }));
      } else {
        if (r.pct > prev.pct ||
            (r.pct === prev.pct && (r.spentSec < prev.spentSec ||
            (r.spentSec === prev.spentSec && r.ts < prev.ts)))) {
          bestPerUser.set(k, Object.assign({}, r, { attempts: prev.attempts }));
        }
      }
    }
  });

  if (scope === 'user') {
    var itemsUser = Array.from(bestPerUser.values())
      .sort(function(a,b){
        return (b.pct - a.pct) ||
               (a.spentSec - b.spentSec) ||
               a.ts.localeCompare(b.ts) ||
               (a.userName || '').localeCompare(b.userName || '', 'vi');
      })
      .slice(0, limit)
      .map(function(r, i){
        return {
          rank:      i + 1,
          userName:  r.userName,
          userUnit:  r.userUnit,
          pct:       r.pct,
          spentSec:  r.spentSec,
          attempts:  r.attempts,

          fullName:    r.userName,
          unit:        r.userUnit,
          percent:     r.pct,
          durationSec: r.spentSec,
          submittedAt: r.ts
        };
      });

    return { ok: true, scope: 'user', bank: bank, bestOf: bestOf, items: itemsUser };
  }

   // ====== TẬP THỂ (gom theo đơn vị, dùng % TB + tỉ lệ hoàn thành) ======
  var unitSizeMap = loadUnitSizes_();     // ✅ đọc quân số

  var unitMap = new Map();
  bestPerUser.forEach(function(r){
    var normUnit = normalizeUnitName_(r.userUnit || '(Không rõ đơn vị)');
    var cur = unitMap.get(normUnit) || {
      unit: normUnit,
      members: 0,
      sumPct: 0,
      users: [],
      totalAttempts: 0
    };

    cur.members++;                             // số người đã thi
    cur.sumPct += Number(r.pct || 0);
    cur.users.push(r);
    cur.totalAttempts += Number(r.attempts || 1);  // tổng lượt thi

    unitMap.set(normUnit, cur);
  });

  var itemsUnit = Array.from(unitMap.values()).map(function(u){
    u.avgPct = u.members ? Math.round(u.sumPct / u.members) : 0;

    u.users.sort(function(a,b){
      return (b.pct - a.pct) ||
             (a.spentSec - b.spentSec) ||
             a.ts.localeCompare(b.ts);
    });

    var size = unitSizeMap[u.unit] || 0;
    var completionPct = (size > 0)
      ? Math.round(100 * u.members / size)
      : 0;

    return {
      unit:            u.unit,
      avgPct:          u.avgPct,          // % đúng TB
      members:         u.members,         // số người đã thi
      attemptsTotal:   u.totalAttempts,   // tổng lượt thi
      completionPct:   completionPct,     // % hoàn thành
      topUser:         u.users[0] ? u.users[0].userName : '',

      // alias cho giao diện cũ
      percent:         u.avgPct,
      count:           u.members,
      completionRate:  completionPct
    };
  })
  .sort(function(a,b){
    return (b.avgPct - a.avgPct) ||
           (b.members - a.members) ||
           a.unit.localeCompare(b.unit, 'vi');
  })
  .slice(0, limit)
  .map(function(u, i){
    return Object.assign({ rank: i + 1 }, u);
  });

  return { ok: true, scope: 'unit', bank: bank, bestOf: bestOf, items: itemsUnit };
}


/* =================== SUBMIT CHÍNH THỨC (đã gắn đúng Results_SUM/DET) =================== */
function submitOfficialExam_(body) {
  body = body || {};
  var actor;
  try { actor = requireAuth_(body.token); }
  catch(e){ return { ok:false, error:publicError_(e) }; }
  var attemptId;
  try { attemptId = requireAttemptId_(body.attemptId); }
  catch(e){ return { ok:false, error:publicError_(e) }; }
  var bankId = safeText_(body.bankId || body.bank || body.examCode, 200);
  if (!bankId) return { ok:false, error:'bank_not_found' };
  var spentSec = body.spentSec == null ? 0 : intOrNaN_(body.spentSec);
  if (isNaN(spentSec) || spentSec < 0 || spentSec > 86400) {
    return { ok:false, error:'invalid_submit_payload' };
  }
  var banks = (getBanks_().banks || []);
  var bank = null;
  for (var i = 0; i < banks.length; i++) if (banks[i].bankId === bankId) bank = banks[i];
  if (!bank) return { ok:false, error:'bank_not_found' };

  // Đáp án đã chọn: map {qid:[chosen]} hoặc mảng [{qid,chosen}]; trùng qid bị từ chối.
  var chosenByQid = {};
  var duplicateQid = false;
  if (Array.isArray(body.answers)) {
    if (body.answers.length > 1000) return { ok:false, error:'invalid_submit_payload' };
    body.answers.forEach(function(a){
      if (!a || a.qid == null) { duplicateQid = true; return; }
      var k = String(a.qid);
      if (Object.prototype.hasOwnProperty.call(chosenByQid, k)) duplicateQid = true;
      chosenByQid[k] = a.chosen;
    });
  } else if (body.answers && typeof body.answers === 'object') {
    Object.keys(body.answers).forEach(function(qid){
      var v = body.answers[qid];
      if (Array.isArray(v) && v.length > 1) duplicateQid = true;
      chosenByQid[String(qid)] = Array.isArray(v) ? (v.length ? v[0] : -1) : v;
    });
  } else {
    return { ok:false, error:'invalid_submit_payload' };
  }
  if (duplicateQid) return { ok:false, error:'duplicate_question' };
  var fingerprint = answersFingerprint_(chosenByQid);

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var attemptSheet = ensureAttempts_();
    var attempt = readAttempts_(attemptSheet).filter(function(a){ return a.attemptId === attemptId; })[0];
    if (!attempt) return { ok:false, error:'attempt_not_found' };
    if (attempt.username.toLowerCase() !== String(actor.username || '').toLowerCase() ||
        attempt.bankId !== bankId) return { ok:false, error:'attempt_id_conflict' };
    var target = safeText_(body.target || (body.extra && body.extra.target), 50).toUpperCase();
    if (target && target !== attempt.target) return { ok:false, error:'attempt_id_conflict' };
    target = attempt.target;
    try { checkEligibility_(actor, bank, target); }
    catch(e){ return { ok:false, error:publicError_(e) }; }
    var snapshot;
    try { snapshot = JSON.parse(attempt.snapshotJson); }
    catch(e){ return { ok:false, error:'invalid_bank' }; }
    if (!Array.isArray(snapshot) || !snapshot.length) return { ok:false, error:'invalid_bank' };
    if (body.total != null && intOrNaN_(body.total) !== snapshot.length) {
      return { ok:false, error:'invalid_submit_payload' };
    }
    var snapshotIds = {};
    snapshot.forEach(function(q){ snapshotIds[String(q.id)] = q; });
    var answerKeys = Object.keys(chosenByQid);
    for (var k = 0; k < answerKeys.length; k++) {
      if (!snapshotIds[answerKeys[k]]) return { ok:false, error:'question_not_in_attempt' };
      var chosenVal = intOrNaN_(chosenByQid[answerKeys[k]]);
      if (isNaN(chosenVal) || chosenVal < -1 || chosenVal >= snapshotIds[answerKeys[k]].opts.length) {
        return { ok:false, error:'invalid_submit_payload' };
      }
      chosenByQid[answerKeys[k]] = chosenVal;
    }
    fingerprint = answersFingerprint_(chosenByQid);

    // Idempotency: đã ghi kết quả thì cùng tài khoản/bankId/bộ đáp án mới
    // là duplicate; khác đáp án hoặc khác tài khoản là xung đột. Khóa là
    // attemptId + bankId trong siêu dữ liệu, không dùng tên kỳ kiểm tra.
    var sum = ensureResultsSUM_();
    if (sum.getLastRow() > 1) {
      var rows = sum.getRange(2, 1, sum.getLastRow() - 1, 15).getValues();
      for (var r = 0; r < rows.length; r++) {
        if (String(rows[r][0]) !== attemptId) continue;
        var meta = {};
        try { meta = JSON.parse(String(rows[r][14] || '{}')) || {}; } catch(e){}
        var sameUser = actor.username
          ? String(rows[r][4] || '').toLowerCase() === actor.username.toLowerCase()
          : String(rows[r][3] || '') === actor.userName;
        var sameBank = meta.bankId ? String(meta.bankId) === bankId
          : String(rows[r][2] || '') === String(bank.title || '');
        if (!sameUser || !sameBank) return { ok:false, error:'attempt_id_conflict' };
        if (meta.fingerprint && meta.fingerprint !== fingerprint) {
          return { ok:false, error:'attempt_id_conflict' };
        }
        var storedTotal = Number(rows[r][9] || 0);
        var storedCorrect = Number(rows[r][6] || 0);
        return { ok:true, attemptId:attemptId, duplicate:true, ts:String(rows[r][1] || ''),
          pct: storedTotal ? Math.round(storedCorrect / storedTotal * 100) : 0,
          score10:Number(rows[r][10] || 0), correct:storedCorrect,
          wrong:Number(rows[r][7] || 0), skip:Number(rows[r][8] || 0), total:storedTotal };
      }
    }
    if (attempt.status === 'submitted') return { ok:false, error:'attempt_id_conflict' };
    if (bank.status !== 'open') return { ok:false, error:'bank_ended', status:bank.status };
    if (attempt.expiresAt && new Date(attempt.expiresAt).getTime() < Date.now()) {
      return { ok:false, error:'attempt_expired' };
    }
    var correct = 0, wrong = 0, skip = 0;
    var detail = snapshot.map(function(q, idx){
      var chosen = Object.prototype.hasOwnProperty.call(chosenByQid, String(q.id))
        ? chosenByQid[String(q.id)] : -1;
      var ok = chosen >= 0 && chosen === q.correct;
      if (chosen < 0) skip++; else if (ok) correct++; else wrong++;
      return {
        no: idx + 1, qid: q.id, qtext: q.text, opts: q.opts,
        chosen: chosen, chosenText: chosen >= 0 ? String(q.opts[chosen] || '') : '',
        correctIndex: q.correct, correctText: String(q.opts[q.correct] || ''),
        ok: ok, topic: q.topic || ''
      };
    });
    var saved = submitResult_({
      attemptId: attemptId, bankId: bankId,
      userId: actor.userId, username: actor.username,
      userName: actor.userName, userUnit: actor.userUnit,
      correct: correct, wrong: wrong, skip: skip, total: snapshot.length,
      spentSec: spentSec, device: body.device, userAgent: body.userAgent,
      answers: detail,
      extra: { bankId: bankId, title: bank.title, target: target, fingerprint: fingerprint,
        userId: actor.userId, kind: attempt.kind || 'original',
        authorizationId: attempt.authorizationId || '',
        baselineAttemptId: (function(){
          if(!attempt.authorizationId) return '';
          var auth = readRetakeAuthorizations_(ensureRetakeAuthorizations_())
            .filter(function(a){ return a.authorizationId === attempt.authorizationId; })[0];
          return auth ? auth.baselineAttemptId : '';
        })() }
    });
    attemptSheet.getRange(attempt.rowIndex, 10, 1, 3)
      .setValues([['submitted', nowISO_(), fingerprint]]);
    saved.idempotent = true;
    // Chỉ công bố đáp án đúng khi chính sách kỳ cho phép xem lại.
    if (bank.revealAnswers) {
      saved.review = detail.map(function(d){
        return { qid: d.qid, chosen: d.chosen, correctIndex: d.correctIndex, ok: d.ok };
      });
    }
    return saved;
  } finally {
    lock.releaseLock();
  }
}
