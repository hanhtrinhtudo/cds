/* ========= PTKV3 APPS SCRIPT - VAN HANH THAT =========
 * Ban hoan chinh san sang dan vao du an Apps Script hien co.
 * Giu tuong thich auth/audit/persistence/analytics; bo sung quan ly dan quan
 * Ban CHQS xa Yen The, 12 thon/ban, 6 nhom luc luong, tao tai khoan hang loat.
 * Vai tro chuan admin/political_officer/instructor/leader/member;
 * 'chi-huy' cu trong sheet doc la political_officer (xem normalizeRole_).
 * Khong co tai khoan quan tri mac dinh, khong co mat khau ghi san.
 * Truoc khi dan: sao luu bang du lieu va phien ban Apps Script hien tai.
 */

/* ========= PTKV3 AUTH, AUDIT & PERSISTENCE API (Apps Script) =========
 * BẢN HỢP NHẤT: Auth hiện có + Persistence Foundation 7.1A
 * - Giữ nguyên login/register/me/admin/audit hiện có
 * - Bổ sung persistence.health, progress.*, quizAttempt.*, review.*, bookmark.*
 * - Không trả Spreadsheet ID qua public API
 * - Dùng Spreadsheet ID trong ScriptProperties nội bộ
 */

/* WP-06 live-evidence build marker (TEST only; no secret). Ping/health of
 * all three TEST backends report this exact build/version string. */
const WP06_VERIFY_BUILD_ = 'WP06-live-evidence-v2';
const WP06_VERIFY_ACTIONS_ = ['wp06.verify.seedPagination', 'wp06.verify.backupRestoreRollback', 'wp06.verify.realBackupRestore'];

const CONFIG = {
  SPREADSHEET_NAME: 'PTKV3_AUTH_PHASE01_TEST_20261224',
  SHEET_USERS: 'Người dùng',
  SHEET_SESSIONS: 'Phiên đăng nhập',
  SHEET_AUDIT: 'Nhật ký hành vi',
  TOKEN_TTL_HOURS: 24
};

const PERSISTENCE_SHEETS_ = {
  progress: 'learning_progress',
  quizAttempts: 'quiz_attempts',
  reviews: 'review_history',
  bookmarks: 'bookmarks'
};

const PERSISTENCE_HEADERS_ = {
  learning_progress: ['ProgressID','UserID','TopicID','Status','ProgressPercent','NeedReview','StartedAt','CompletedAt','LastAccessedAt','UpdatedAt','Version'],
  quiz_attempts: ['AttemptID','UserID','QuizType','TopicID','StartedAt','SubmittedAt','Score','Correct','Wrong','Skip','Total','AnswersJSON','Status','Device','CreatedAt','GradedByBackend','AssessmentType','Classification','AssignmentID','SessionID'],
  assessment_questions: ['QuestionID','TopicID','Type','QuestionText','OptionsJSON','CorrectAnswersJSON','Explanation','Difficulty','Reference','TagsJSON','Status','CreatedBy','UpdatedAt','LessonID','LessonTitle','TopicTitle','Source','VersionLabel','AssessmentTypesJSON','HistoryJSON'],
  assessment_exams: ['ExamID','Title','Description','TopicIDsJSON','DurationMinutes','QuestionCount','AssessmentType','LifecycleStatus','ApprovedBy','ApprovedAt','PublishedAt','CreatedBy','CreatedAt','UpdatedAt','AllowReview','StartDate','EndDate','AssignmentScope','AssignedUserIdsJSON','AssignedVillageIdsJSON','AssignedMilitiaCategoriesJSON','OperationID','OperationActorID','OperationAction','OperationFingerprint'],
  assessment_attempts: ['AttemptID','ExamID','UserID','AssessmentType','Status','StartedAt','SubmittedAt','Score','Correct','Wrong','Skip','Total','Classification','AnswersJSON','GradedByBackend','QuestionIDsJSON','SnapshotJSON','ResultID','RemediationAssignmentID','BaselineAttemptID','UpdatedAt'],
  assessment_results: ['ResultID','AttemptID','ExamID','UserID','AssessmentType','Score','Correct','Wrong','Skip','Total','Classification','AnswersJSON','SubmittedAt','GradedByBackend','QuestionIDsJSON','SnapshotJSON','RemediationAssignmentID','BaselineAttemptID'],
  review_history: ['ReviewID','AttemptID','UserID','SourceType','Title','SubmittedAt','Score','Total','Correct','Wrong','Skip','AnswersJSON','CreatedAt','UpdatedAt','TopicID','LessonVersion'],
  bookmarks: ['BookmarkID','UserID','ResourceType','ResourceID','Active','CreatedAt','UpdatedAt']
};

const PROGRESS_STATUSES_ = ['NOT_STARTED','IN_PROGRESS','COMPLETED','NEED_REVIEW'];
const QUIZ_TYPES_ = ['practice','learningQuiz','remediation'];
const REVIEW_SOURCE_TYPES_ = ['practice','learningQuiz','mock','official'];
const BOOKMARK_RESOURCE_TYPES_ = ['learning_topic'];
const PERSISTENCE_API_VERSION_ = 1;
const PERSISTENCE_SCHEMA_VERSION_ = 1;
const PERSISTENCE_BUILD_ = '7.1A-merged-auth-rc1';
const PERSISTENCE_ACTIONS_ = [
  'persistence.health',
  'progress.get',
  'progress.upsert',
  'quizAttempt.save',
  'quizAttempt.listMine',
  'review.save',
  'review.listMine',
  'bookmark.list',
  'bookmark.toggle',
  'persistence.adminLearningData'
];
const PERSISTENCE_MIGRATION_ = {
  localRecoverySupported: true,
  requiresUserConfirmationForLegacyImport: true,
  migrationKeyPrefix: 'ptkv_persistence_migration_'
};

/* ---------- Utils ---------- */
const nowISO = () => new Date().toISOString();
function nowIso_(){ return nowISO(); }

function sha256Hex(text) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8);
  return raw.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

function randomHex(n){
  // Token phiên/muối phải dùng nguồn ngẫu nhiên an toàn, không dùng hàm ngẫu nhiên yếu.
  n = n || 32;
  let s = '';
  while (s.length < n) s += Utilities.getUuid().replace(/-/g,'');
  return s.slice(0, n);
}

function j(obj){
  return ContentService.createTextOutput(JSON.stringify(obj || {})).setMimeType(ContentService.MimeType.JSON);
}

function publicError_(code){
  return j({ ok: false, error: String(code || 'ERROR') });
}

/* ---------- Persist Spreadsheet ID ---------- */
const SP = PropertiesService.getScriptProperties();

let cachedSpreadsheet_ = null;
function getOrCreateSpreadsheet_(){
  if (cachedSpreadsheet_) return cachedSpreadsheet_;
  const savedId = SP.getProperty('SS_ID');
  if (savedId) {
    try { cachedSpreadsheet_ = SpreadsheetApp.openById(savedId); return cachedSpreadsheet_; } catch (e) { /* recreated below */ }
  }

  const it = DriveApp.getFilesByName(CONFIG.SPREADSHEET_NAME);
  if (it.hasNext()) {
    const ss = SpreadsheetApp.open(it.next());
    SP.setProperty('SS_ID', ss.getId());
    cachedSpreadsheet_ = ss;
    return ss;
  }

  const ss = SpreadsheetApp.create(CONFIG.SPREADSHEET_NAME);
  ss.rename(CONFIG.SPREADSHEET_NAME);
  SP.setProperty('SS_ID', ss.getId());
  return ss;
}

function ensureSheetHeader_(sh, headers){
  const lastRow = sh.getLastRow();
  if (lastRow === 0) {
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    return true;
  }
  const cur = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  let diff = cur.length !== headers.length;
  if (!diff) {
    for (let i = 0; i < headers.length; i++) {
      if (String(cur[i]) !== String(headers[i])) { diff = true; break; }
    }
  }
  if (diff) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
    return true;
  }
  return false;
}

var ENSURE_TABLES_LEGACY_CACHE_ = null;
function ensureTablesLegacy_(){
  if (ENSURE_TABLES_LEGACY_CACHE_) return ENSURE_TABLES_LEGACY_CACHE_;
  const ss = getOrCreateSpreadsheet_();
  let created = false;

  let users = ss.getSheetByName(CONFIG.SHEET_USERS);
  if (!users) { users = ss.insertSheet(CONFIG.SHEET_USERS); created = true; }
  created = ensureSheetHeader_(users, ['ID','Họ và tên','Tài khoản','Đơn vị','Vai trò','Trạng thái','Mật khẩu (băm)','Muối','Ngày tạo','Cập nhật']) || created;

  let sessions = ss.getSheetByName(CONFIG.SHEET_SESSIONS);
  if (!sessions) { sessions = ss.insertSheet(CONFIG.SHEET_SESSIONS); created = true; }
  created = ensureSheetHeader_(sessions, ['Token','UserID','Hết hạn','IP','UA','Tạo lúc']) || created;

  let audit = ss.getSheetByName(CONFIG.SHEET_AUDIT);
  if (!audit) { audit = ss.insertSheet(CONFIG.SHEET_AUDIT); created = true; }
  created = ensureSheetHeader_(audit, ['Thời điểm','UserID','Tài khoản','Sự kiện','Chi tiết JSON','IP','UA']) || created;

  ENSURE_TABLES_LEGACY_CACHE_ = {
    ss,
    createdOrFixed: created,
    counts: {
      users: Math.max(users.getLastRow() - 1, 0),
      sessions: Math.max(sessions.getLastRow() - 1, 0),
      audit: Math.max(audit.getLastRow() - 1, 0)
    }
  };
  return ENSURE_TABLES_LEGACY_CACHE_;
}

function getSheetLegacy_(name){
  return ensureTablesLegacy_().ss.getSheetByName(name);
}

/* ---------- DAO ---------- */
function findUserByUsernameLegacy_(username){
  const sh = getSheetLegacy_(CONFIG.SHEET_USERS);
  const rng = sh.getDataRange().getValues();
  if (rng.length < 2) return null;
  const h = rng[0];
  const ix = {
    id: h.indexOf('ID'),
    name: h.indexOf('Họ và tên'),
    user: h.indexOf('Tài khoản'),
    unit: h.indexOf('Đơn vị'),
    role: h.indexOf('Vai trò'),
    status: h.indexOf('Trạng thái'),
    hash: h.indexOf('Mật khẩu (băm)'),
    salt: h.indexOf('Muối'),
    created: h.indexOf('Ngày tạo'),
    updated: h.indexOf('Cập nhật')
  };
  const key = (username || '').toString().trim().toLowerCase();
  for (let i = 1; i < rng.length; i++) {
    const r = rng[i];
    if ((r[ix.user] || '').toString().trim().toLowerCase() === key) {
      return {
        rowIndex: i + 1,
        data: {
          id: r[ix.id],
          name: r[ix.name],
          username: r[ix.user],
          unit: r[ix.unit],
          role: r[ix.role],
          status: r[ix.status],
          hash: r[ix.hash],
          salt: r[ix.salt],
          created: r[ix.created],
          updated: r[ix.updated]
        }
      };
    }
  }
  return null;
}

function insertUserLegacy_({name, username, unit, password}){
  if (!name || !username || !unit || !password) throw new Error('Thiếu trường bắt buộc');
  if (findUserByUsernameLegacy_(username)) throw new Error('Tài khoản đã tồn tại');

  const sh = getSheetLegacy_(CONFIG.SHEET_USERS);
  const id = 'U_' + randomHex(12);
  const salt = randomHex(16);
  const hash = sha256Hex(password + ':' + salt);
  const t = nowISO();
  sh.appendRow([id, name, username, unit, 'user', 'active', hash, salt, t, t]);
  return { id, name, username, unit, role: 'user', status: 'active', created: t };
}

function verifyPassword(user, pw){
  return sha256Hex(pw + ':' + user.salt) === user.hash;
}

function updateUserRowLegacy_(rowIndex, obj){
  const sh = getSheetLegacy_(CONFIG.SHEET_USERS);
  const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const map = k => h.indexOf(k) + 1;
  const t = nowISO();
  if (obj.name) sh.getRange(rowIndex, map('Họ và tên')).setValue(obj.name);
  if (obj.unit) sh.getRange(rowIndex, map('Đơn vị')).setValue(obj.unit);
  if (obj.role) sh.getRange(rowIndex, map('Vai trò')).setValue(obj.role);
  if (obj.status) sh.getRange(rowIndex, map('Trạng thái')).setValue(obj.status);
  sh.getRange(rowIndex, map('Cập nhật')).setValue(t);
}

/* ---------- Sessions ---------- */
function createSession(userId, ip, ua){
  const token = 'T_' + randomHex(48);
  const expire = new Date(Date.now() + CONFIG.TOKEN_TTL_HOURS * 3600 * 1000).toISOString();
  const sh = getSheetLegacy_(CONFIG.SHEET_SESSIONS);
  sh.appendRow([token, userId, expire, ip || '', ua || '', nowISO()]);
  return { token, expire };
}

function getUserByIdLegacy_(userId){
  const sh = getSheetLegacy_(CONFIG.SHEET_USERS);
  const rng = sh.getDataRange().getValues();
  if (rng.length < 2) return null;
  const h = rng[0];
  const ix = {
    id: h.indexOf('ID'),
    name: h.indexOf('Họ và tên'),
    user: h.indexOf('Tài khoản'),
    unit: h.indexOf('Đơn vị'),
    role: h.indexOf('Vai trò'),
    status: h.indexOf('Trạng thái'),
    hash: h.indexOf('Mật khẩu (băm)'),
    salt: h.indexOf('Muối'),
    created: h.indexOf('Ngày tạo'),
    updated: h.indexOf('Cập nhật')
  };
  for (let i = 1; i < rng.length; i++) {
    const r = rng[i];
    if (String(r[ix.id]) === String(userId)) {
      return {
        id: r[ix.id],
        name: r[ix.name],
        username: r[ix.user],
        unit: r[ix.unit],
        role: r[ix.role],
        status: r[ix.status],
        hash: r[ix.hash],
        salt: r[ix.salt],
        created: r[ix.created],
        updated: r[ix.updated]
      };
    }
  }
  return null;
}

function getUserByTokenLegacy_(token){
  if (!token) return null;
  const sh = getSheetLegacy_(CONFIG.SHEET_SESSIONS);
  const rng = sh.getDataRange().getValues();
  if (rng.length < 2) return null;
  const h = rng[0];
  const ix = { tok: h.indexOf('Token'), uid: h.indexOf('UserID'), exp: h.indexOf('Hết hạn') };
  const now = Date.now();
  for (let i = 1; i < rng.length; i++) {
    const r = rng[i];
    if (String(r[ix.tok]) === String(token)) {
      if (new Date(r[ix.exp]).getTime() < now) return null;
      return getUserByIdLegacy_(r[ix.uid]);
    }
  }
  return null;
}

/* ---------- Audit ---------- */
function auditLog({user, event, detail, ip, ua, timestamp}){
  const sh = getSheetLegacy_(CONFIG.SHEET_AUDIT);
  sh.appendRow([timestamp || nowISO(), user?.id || '', user?.username || '', event || '', JSON.stringify(detail || {}), ip || '', ua || '']);
}


function auditLessonCompleted_(actor, topicId, timestamp, assignmentIds, scope){
  const entityId=String(topicId||'');
  if(!actor||!actor.id||!entityId)return false;
  const sh=getSheetLegacy_(CONFIG.SHEET_AUDIT);
  const rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,Math.max(sh.getLastColumn(),5)).getValues():[];
  const exists=rows.some(function(row){
    if(String(row[1]||'')!==String(actor.id)||String(row[3]||'')!=='lesson_completed')return false;
    try{const detail=JSON.parse(String(row[4]||'{}'));return String(detail.entityId||detail.topicId||'')===entityId;}catch(e){return false;}
  });
  if(exists)return false;
  const villageId=String((scope&&scope.villageId)||actor.villageId||'');
  const militiaCategory=String((scope&&scope.militiaCategory)||actor.militiaCategory||'');
  const unit=String((scope&&scope.unit)||actor.organizationName||actor.unit||'');
  auditLog({user:actor,event:'lesson_completed',timestamp:timestamp,detail:{
    id:entityId,entityType:'topic',entityId:entityId,topicId:entityId,
    assignmentId:(assignmentIds&&assignmentIds[0])||'',assignmentIds:assignmentIds||[],
    actorId:String(actor.id),actorName:String(actor.fullName||actor.name||actor.username||''),
    subjectId:String(actor.id),subjectName:String(actor.fullName||actor.name||actor.username||''),
    timestamp:timestamp,villageId:villageId,militiaCategory:militiaCategory,unit:unit,
    scopeLabel:[villageId,militiaCategory].filter(Boolean).join(' · ')||unit
  }});
  return true;
}

/* ---------- Body parser ---------- */
function parseBody_(e){
  let body = {};
  if (e && e.postData && typeof e.postData.contents === 'string') {
    const raw = e.postData.contents;
    try {
      body = JSON.parse(raw);
    } catch (_) {
      try {
        body = Object.fromEntries(raw.split('&').map(s => {
          const i = s.indexOf('=');
          if (i < 0) return [decodeURIComponent(s), ''];
          return [decodeURIComponent(s.slice(0, i)), decodeURIComponent(s.slice(i + 1))];
        }));
      } catch (__) {
        body = {};
      }
    }
  }
  return body || {};
}

/* ---------- Persistence helpers ---------- */
function safeJsonStringify_(value){
  try {
    const text = JSON.stringify(value == null ? null : value);
    if (text.length > 200000) throw new Error('PAYLOAD_TOO_LARGE');
    return text;
  } catch (error) {
    throw new Error('INVALID_JSON_DATA');
  }
}

function parseJsonPayload_(event){
  const params = event && event.parameter ? event.parameter : {};
  const body = parseBody_(event);
  let payload = Object.assign({}, params, body);
  if (payload && payload.payload && typeof payload.payload === 'object') {
    payload = Object.assign({}, payload, payload.payload);
    delete payload.payload;
  }
  return payload;
}

function ensureHeaders_(sheet, requiredHeaders){
  if (!requiredHeaders || !requiredHeaders.length) throw new Error('INVALID_SHEET_SCHEMA');
  const lastColumn = Math.max(sheet.getLastColumn(), 1);
  const current = sheet.getLastRow() > 0 ? sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0] : [];
  const normalized = {};
  current.forEach(function(header, index){
    const key = String(header || '').trim().toLowerCase();
    if (key) normalized[key] = index + 1;
  });

  requiredHeaders.forEach(function(header){
    const column = normalized[String(header).toLowerCase()];
    if (column && current[column - 1] !== header) {
      sheet.getRange(1, column).setValue(header);
      current[column - 1] = header;
    }
  });

  const missing = requiredHeaders.filter(function(header){
    return !normalized[String(header).toLowerCase()];
  });

  if (!current.some(Boolean)) {
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
  } else if (missing.length) {
    sheet.getRange(1, sheet.getLastColumn() + 1, 1, missing.length).setValues([missing]);
  }
  sheet.setFrozenRows(1);
}

function getOrCreateSheet_(name){
  const ss = getOrCreateSpreadsheet_();
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);

  const headers =
    PERSISTENCE_HEADERS_[name] ||
    (typeof ANALYTICS_SHEET_ !== 'undefined' && name === ANALYTICS_SHEET_ ? ANALYTICS_HEADERS_ : null);

  if (headers) ensureHeaders_(sheet, headers);
  return sheet;
}

function makeRowMap_(sheet){
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 1 || lastColumn < 1) return { headers: [], headerIndex: {}, rows: [] };

  const values = sheet.getRange(1, 1, lastRow, lastColumn).getValues();
  const headers = values[0].map(function(value){ return String(value || '').trim(); });
  const headerIndex = {};
  headers.forEach(function(header, index){ headerIndex[header.toLowerCase()] = index; });

  const rows = values.slice(1).map(function(row, index){
    const object = { _rowNumber: index + 2 };
    headers.forEach(function(header, column){ if (header) object[header] = row[column]; });
    return object;
  }).filter(function(row){
    return headers.some(function(header){ return header && row[header] !== ''; });
  });

  return { headers, headerIndex, rows };
}

function findRowByKey_(rowMap, keyObject){
  return rowMap.rows.find(function(row){
    return Object.keys(keyObject).every(function(key){
      return String(row[key] == null ? '' : row[key]) === String(keyObject[key] == null ? '' : keyObject[key]);
    });
  }) || null;
}

function persistenceToken_(event, payload){
  return String(
    (payload && (payload.token || payload.sessionToken || payload.session)) ||
    (event && event.parameter && (event.parameter.token || event.parameter.sessionToken)) ||
    ''
  ).trim();
}

function requireAuthUser_(event, payload){
  const token = persistenceToken_(event, payload);
  if (!token) throw new Error('AUTH_REQUIRED');

  const user = getUserByToken(token);
  if (!user || !user.id) throw new Error('INVALID_SESSION');
  if (user.status !== 'active') throw new Error('ACCOUNT_NOT_ACTIVE');
  if (user.mustChangePassword) throw new Error('MUST_CHANGE_PASSWORD');

  return {
    id: String(user.id),
    username: String(user.username || ''),
    name: String(user.fullName || user.name || ''),
    fullName: String(user.fullName || user.name || ''),
    unit: String(user.unit || ''),
    role: String(user.role || ''),
    status: String(user.status || '')
  };
}

function persistenceInstall_(){
  Object.keys(PERSISTENCE_HEADERS_).forEach(function(name){ getOrCreateSheet_(name); });
}

function persistenceSheetsReady_(){
  try {
    persistenceInstall_();
    return Object.keys(PERSISTENCE_HEADERS_).every(function(name){ return !!getOrCreateSpreadsheet_().getSheetByName(name); });
  } catch (error) {
    return false;
  }
}

function persistenceId_(prefix){ return prefix + '_' + Utilities.getUuid(); }

function validateEnum_(value, allowed, field){
  const text = String(value || '');
  if (allowed.indexOf(text) < 0) throw new Error('INVALID_' + field.toUpperCase());
  return text;
}

function validateNumber_(value, field, min, max){
  const number = Number(value);
  if (!isFinite(number) || number < min || (max != null && number > max)) {
    throw new Error('INVALID_' + field.toUpperCase());
  }
  return number;
}

function requireText_(value, field, maxLength){
  const text = String(value == null ? '' : value).trim();
  if (!text || text.length > (maxLength || 500)) throw new Error('INVALID_' + field.toUpperCase());
  return text;
}

function toBoolean_(value){
  return value === true || String(value).toLowerCase() === 'true' || String(value) === '1';
}

function writeObjectRow_(sheet, rowNumber, object){
  const rowMap = makeRowMap_(sheet);
  const values = rowMap.headers.map(function(header){
    return Object.prototype.hasOwnProperty.call(object, header) ? object[header] : '';
  });
  if (rowNumber) sheet.getRange(rowNumber, 1, 1, values.length).setValues([values]);
  else sheet.appendRow(values);
}

function updateObjectRow_(sheet, rowNumber, existing, changes){
  const merged = Object.assign({}, existing, changes);
  delete merged._rowNumber;
  writeObjectRow_(sheet, rowNumber, merged);
}

function publicRow_(row){
  const result = {};
  Object.keys(row || {}).forEach(function(key){ if (key !== '_rowNumber') result[key] = row[key]; });
  return result;
}

function limit_(payload){
  const value = Number(payload.limit || 50);
  return Math.max(1, Math.min(isFinite(value) ? Math.floor(value) : 50, 200));
}

function progressGet_(user, payload){
  const rows = makeRowMap_(getOrCreateSheet_(PERSISTENCE_SHEETS_.progress)).rows
    .filter(function(row){ return String(row.UserID) === user.id && (!payload.topicId || String(row.TopicID) === String(payload.topicId)); })
    .sort(function(a, b){ return String(b.UpdatedAt).localeCompare(String(a.UpdatedAt)); })
    .slice(0, limit_(payload))
    .map(publicRow_);
  return { ok: true, items: rows };
}

function progressUpsert_(user, payload){
  const topicId = requireText_(payload.topicId || payload.TopicID, 'topicId', 300);
  const status = validateEnum_(payload.status || payload.Status, PROGRESS_STATUSES_, 'status');
  const percent = validateNumber_(payload.progressPercent == null ? payload.ProgressPercent : payload.progressPercent, 'progressPercent', 0, 100);

  if (status === 'COMPLETED' && typeof assignmentCompletionEvidence_ === 'function') {
    const evidence = assignmentCompletionEvidence_(user.id, topicId, null);
    if (!evidence.complete) throw new Error('COMPLETION_EVIDENCE_MISSING: Chưa đủ minh chứng hoàn thành trên máy chủ.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getOrCreateSheet_(PERSISTENCE_SHEETS_.progress);
    const map = makeRowMap_(sheet);
    const existing = findRowByKey_(map, { UserID: user.id, TopicID: topicId });
    const t = nowISO();

    if (existing) {
      const wasCompleted = String(existing.Status) === 'COMPLETED';
      const explicitRegression = toBoolean_(payload.allowCompletionRegression) && ['admin','political_officer'].indexOf(user.role)>=0;
      const finalStatus = wasCompleted && status !== 'COMPLETED' && !explicitRegression ? 'COMPLETED' : status;
      const finalPercent = finalStatus === 'COMPLETED' && !explicitRegression ? Math.max(100, Number(existing.ProgressPercent || 0)) : percent;
      const changes = {
        Status: finalStatus,
        ProgressPercent: finalPercent,
        NeedReview: toBoolean_(payload.needReview),
        CompletedAt: finalStatus === 'COMPLETED' ? (existing.CompletedAt || t) : '',
        LastAccessedAt: t,
        UpdatedAt: t,
        Version: Number(existing.Version || 0) + 1
      };
      updateObjectRow_(sheet, existing._rowNumber, existing, changes);
      if (!wasCompleted && finalStatus === 'COMPLETED') auditLessonCompleted_(user, topicId, changes.CompletedAt || t, [], null);
      return { ok: true, created: false, item: publicRow_(Object.assign({}, existing, changes)) };
    }

    const item = {
      ProgressID: persistenceId_('progress'),
      UserID: user.id,
      TopicID: topicId,
      Status: status,
      ProgressPercent: status === 'COMPLETED' ? 100 : percent,
      NeedReview: toBoolean_(payload.needReview),
      StartedAt: payload.startedAt || t,
      CompletedAt: status === 'COMPLETED' ? t : '',
      LastAccessedAt: t,
      UpdatedAt: t,
      Version: 1
    };
    writeObjectRow_(sheet, null, item);
    if (status === 'COMPLETED') auditLessonCompleted_(user, topicId, item.CompletedAt || t, [], null);
    return { ok: true, created: true, item };
  } finally {
    lock.releaseLock();
  }
}

/* ===== Phase02/03 QA (Phase 02/03 QA, phase0203-static): learning assignments + knowledge assessment ===== */
function gradeAssessment_(questions,answers){let correct=0;questions.forEach(function(q){const a=Array.isArray(answers&&answers[q.id])?answers[q.id]:[];if(a.length===q.correctAnswers.length&&a.every(function(v){return q.correctAnswers.indexOf(v)>=0;}))correct++;});const total=questions.length,score=total?Math.round(correct/total*100)/10:0;return{correct:correct,wrong:total-correct,total:total,score:score,classification:score>=8?'Giỏi':score>=6.6?'Khá':score>=5?'Đạt':'Không đạt'};}

function materialQuestionsFromCatalog_(topicId){
  var fileId=String(topicId||'').replace(/^cds_material_/,'');
  var url='';
  try{url=String(SP.getProperty('MATERIAL_QUIZ_API_URL')||'').trim();}catch(e){}
  if(!url) url='https://script.google.com/macros/s/AKfycbwNiwcXOabEJQpfQ9XrTnfL5rolPg-Mq1wk-Gh4cUvEcVkAg25Be99YVyYfavsQgPz2/exec';
  if(!url||!fileId||fileId===topicId)throw new Error('MATERIAL_QUESTION_UNVERIFIED: Chưa cấu hình nguồn câu hỏi tài liệu phía máy chủ.');
  var response;
  try{response=UrlFetchApp.fetch(url,{method:'post',contentType:'text/plain;charset=utf-8',muteHttpExceptions:true,
    payload:JSON.stringify({action:'quiz.getByFile',payload:{fileId:fileId,limit:50}})});}catch(e){
    throw new Error('MATERIAL_QUESTION_UNVERIFIED: Không tải được câu hỏi tài liệu từ nguồn máy chủ.');}
  var data;try{data=JSON.parse(response.getContentText()||'{}');}catch(e){data={};}
  var rows=(data&&data.data&&data.data.items)||(data&&data.items)||[];
  if(!Array.isArray(rows)||!rows.length)throw new Error('MATERIAL_QUESTION_UNVERIFIED: Nguồn máy chủ không có câu hỏi cho tài liệu này.');
  return rows.map(function(row,index){
    var rawOptions=Array.isArray(row.options)?row.options.map(function(v){return String(v||'').trim();}):
      row.options&&typeof row.options==='object'?['A','B','C','D'].map(function(k){return String(row.options[k]||'').trim();}):
      ['A','B','C','D'].map(function(k){return String(row[k]||row[k.toLowerCase()]||'').trim();});
    var answer=row.answer!=null?row.answer:(row.correct!=null?row.correct:row.dapAn);
    var correctIndex=-1;
    if(/^[A-D]$/i.test(String(answer||'').trim()))correctIndex=String(answer).trim().toUpperCase().charCodeAt(0)-65;
    else{
      var numeric=Number(answer);
      if(isFinite(numeric)&&rawOptions[numeric])correctIndex=numeric;
      else if(isFinite(numeric)&&rawOptions[numeric-1])correctIndex=numeric-1;
      else correctIndex=rawOptions.indexOf(String(answer||'').trim());
    }
    var options=rawOptions.filter(function(v){return !!v;});
    if(correctIndex>=0&&rawOptions[correctIndex])correctIndex=options.indexOf(rawOptions[correctIndex]);
    var rawId=String(row.id||row.qid||row.no||(fileId+'_quiz_'+(index+1)));
    return{id:rawId,topicId:topicId,questionText:String(row.q||row.question||row.text||row['cau-hoi']||''),
      options:options,correctAnswers:correctIndex>=0?[correctIndex]:[],explanation:String(row.explanation||row.giaiThich||''),
      source:String(row.topic||row.chuDe||''),versionLabel:'Hiện hành',bankStatus:'published',assessmentTypes:['review']};
  }).filter(function(q){return q.questionText&&q.options.length>=2&&q.correctAnswers.length===1;});
}

function quizAttemptSave_(user, payload){
  const attemptId=requireText_(payload.attemptId||payload.AttemptID,'attemptId',300);
  const quizType=validateEnum_(payload.quizType||payload.QuizType,QUIZ_TYPES_,'quizType');
  const topicId=String(payload.topicId||'');
  if(payload.assignmentId&&typeof assignmentParticipants_==='function'){
    const assignment=assignmentParticipants_().filter(function(x){return x.id===String(payload.assignmentId);})[0];
    if(!assignment||assignment.assignedToUserId!==user.id||assignment.topicId!==topicId)throw new Error('ASSIGNMENT_OUT_OF_SCOPE');
  }if(payload.sessionId){const sess=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===String(payload.sessionId);})[0];if(!sess||sess.status!=='published'||sess.topicId!==topicId||!sessionScope_(sess,user))throw new Error('SESSION_EVIDENCE_OUT_OF_SCOPE');}
  // Grade exactly the practiced set, not the whole topic bank (5/10 stays 5.0).
  const bank=assessmentQuestions_(topicId?[topicId]:null).filter(function(q){return q.bankStatus==='published'&&(!q.assessmentTypes||!q.assessmentTypes.length||q.assessmentTypes.indexOf('review')>=0);}),byId={};bank.forEach(function(q){byId[q.id]=q;});
  const answers=payload.answers||{},ids=Array.isArray(payload.questionIds)&&payload.questionIds.length?payload.questionIds.map(String):Object.keys(answers);
  if(!ids.length)throw new Error('NO_QUESTIONS: Lượt luyện tập không có câu hỏi backend để chấm.');
  // Material self-check questions live in the learning-material backend, not
  // assessment_questions. Previously every such attempt was rejected
  // QUESTION_NOT_FOUND while its review pack persisted (profile 6/10, lesson
  // "chưa làm"). Grade the exact served set from its validated snapshot and
  // persist topicId/score as the server record; completion still also needs
  // the approved reflection, so this alone never completes a lesson.
  if(ids.some(function(id){return !byId[id];})){
    if(topicId.indexOf('cds_material_')!==0)throw new Error('QUESTION_NOT_FOUND: Câu hỏi không thuộc ngân hàng backend; không chấm điểm suy diễn.');
    materialQuestionsFromCatalog_(topicId).forEach(function(q){
      byId[q.id]=q;
      byId[topicId+':'+q.id]=Object.assign({},q,{id:topicId+':'+q.id});
    });
    if(ids.some(function(id){return !byId[id];}))throw new Error('QUESTION_NOT_FOUND: Câu hỏi không thuộc bộ câu tự kiểm tra đã phục vụ.');
  }
  if(ids.some(function(id){const v=answers[id];return v!==undefined&&(!Array.isArray(v)||v.some(function(x){return !Number.isInteger(x)||x<0||x>=byId[id].options.length;}));}))throw new Error('INVALID_ANSWER');
  const questions=ids.map(function(id){return byId[id];});
  const graded=gradeAssessment_(questions,answers);graded.skip=ids.filter(function(id){return !Array.isArray(answers[id])||!answers[id].length;}).length;graded.wrong=graded.total-graded.correct-graded.skip;
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try{const sheet=getOrCreateSheet_(PERSISTENCE_SHEETS_.quizAttempts);const existing=findRowByKey_(makeRowMap_(sheet),{AttemptID:attemptId});
    if(existing){
      if(String(existing.UserID)!==user.id)throw new Error('ATTEMPT_ID_CONFLICT');
      const normAnswers=function(v){return JSON.stringify(Object.keys(v||{}).sort().map(function(id){return[id,(v[id]||[]).slice().sort(function(a,b){return a-b;})];}));};
      let recorded={};try{recorded=JSON.parse(existing.AnswersJSON||'{}');}catch(e){}
      if(String(existing.TopicID||'')!==topicId||String(existing.QuizType||'')!==quizType||
         String(existing.AssignmentID||'')!==String(payload.assignmentId||payload.sessionId||'')||
         normAnswers(recorded)!==normAnswers(payload.answers||{}))
        throw new Error('ATTEMPT_PAYLOAD_CONFLICT: Cùng mã lượt làm nhưng nội dung khác; kết quả gốc được giữ nguyên.');
      return{ok:true,created:false,item:publicRow_(existing),idempotent:true};
    }
    const t=nowISO();const item={AttemptID:attemptId,UserID:user.id,QuizType:quizType,TopicID:topicId,StartedAt:payload.startedAt||t,SubmittedAt:t,Score:graded.score,Correct:graded.correct,Wrong:graded.wrong,Skip:graded.skip||0,Total:graded.total,AnswersJSON:safeJsonStringify_(payload.answers||{}),Status:'submitted',Device:String(payload.device||'').slice(0,200),CreatedAt:t,GradedByBackend:true,AssessmentType:'review',Classification:graded.classification,AssignmentID:String(payload.assignmentId||payload.sessionId||''),SessionID:String(payload.sessionId||'')};
    writeObjectRow_(sheet,null,item);generateSpacedReviews_(user,attemptId,questions,payload.answers||{});return{ok:true,created:true,item:item};
  }finally{lock.releaseLock();}
}
/* ===== WP-03 QB-01..04 / EXAM-01..04 (mirror of src/utils/questionBank.ts) =====
 * Question bank validation + lifecycle + pagination; exam snapshot frozen
 * at start, backend grading from the snapshot only, idempotent submit.
 * The same block lives in the TEST Apps Script and the Production source;
 * on Deploy Preview the exam/mock sources are pinned to TEST, never to the
 * Production exam deployments. */
function assessmentSheet_(name){var ss=getOrCreateSpreadsheet_();var sh=ss.getSheetByName(name)||ss.insertSheet(name);ensureHeaders_(sh,PERSISTENCE_HEADERS_[name]);return sh;}
function qbText_(v){return String(v==null?'':v).trim();}
function qbList_(v){return Array.isArray(v)?v.map(function(x){return qbText_(x);}).filter(Boolean):[];}
function qbParse_(v,fallback){try{var out=JSON.parse(v||'');return out==null?fallback:out;}catch(e){return fallback;}}
function qbBankStatus_(v){var raw=qbText_(v).toLowerCase();if(raw===''||raw==='active')return 'published';return ['draft','approved','published','retired'].indexOf(raw)>=0?raw:'draft';}
// Loc 'Da duyet': approved la giai doan trung gian (duyet xong thuong cong bo ngay,
// dong legacy dang dung doc la published) nen phai gom approved+published; cac
// trang thai khac loc dung tung trang thai. Vong doi duyet khong doi.
function qbMatchesBankStatusFilter_(status,filter){var wanted=qbText_(filter).toLowerCase();if(!wanted)return true;var current=qbBankStatus_(status);if(wanted==='approved')return current==='approved'||current==='published';return current===qbBankStatus_(wanted);}
function qbQuestionIssues_(q,complete){
  q=q||{};var issues=[];var options=Array.isArray(q.options)?q.options.map(qbText_):[];
  var correct=Array.isArray(q.correctAnswers)?q.correctAnswers:[];
  if(!qbText_(q.topicId))issues.push('TOPIC_REQUIRED');
  if(!qbText_(q.questionText))issues.push('QUESTION_TEXT_REQUIRED');
  if(['single','multiple','true_false','scenario'].indexOf(qbText_(q.type||'single'))<0)issues.push('QUESTION_TYPE_INVALID');
  if(options.length<2||options.some(function(o){return !o;}))issues.push('OPTIONS_INVALID');
  var seen={};options.forEach(function(o){seen[o.toLowerCase()]=1;});
  if(Object.keys(seen).length!==options.length)issues.push('OPTIONS_DUPLICATED');
  if(!correct.length||correct.some(function(v){return !Number.isInteger(v)||v<0||v>=options.length;}))issues.push('CORRECT_ANSWERS_INVALID');
  var seenC={};correct.forEach(function(v){seenC[v]=1;});
  if(Object.keys(seenC).length!==correct.length)issues.push('CORRECT_ANSWERS_DUPLICATED');
  var type=qbText_(q.type||'single');
  if((type==='single'||type==='true_false')&&correct.length>1)issues.push('SINGLE_ANSWER_REQUIRED');
  if(type==='true_false'&&options.length!==2)issues.push('TRUE_FALSE_OPTIONS_INVALID');
  if(q.difficulty!==undefined&&qbText_(q.difficulty)&&['Dễ','Trung bình','Khó'].indexOf(qbText_(q.difficulty))<0)issues.push('DIFFICULTY_INVALID');
  var types=qbList_(q.assessmentTypes);
  if(types.some(function(t){return ['review','mock','official'].indexOf(t)<0;}))issues.push('ASSESSMENT_TYPES_INVALID');
  if(!qbText_(q.explanation))issues.push('EXPLANATION_REQUIRED');
  if(complete){
    if(!qbText_(q.lessonId)&&!qbText_(q.lessonTitle))issues.push('LESSON_REQUIRED');
    if(!qbText_(q.source)&&!qbText_(q.reference))issues.push('SOURCE_REQUIRED');
    if(!qbText_(q.versionLabel))issues.push('VERSION_REQUIRED');
    if(!types.length)issues.push('ASSESSMENT_TYPES_REQUIRED');
  }
  return issues;
}
function qbNormalizeQuestion_(q){
  q=q||{};
  return{id:qbText_(q.id),topicId:qbText_(q.topicId),type:qbText_(q.type||'single'),
    questionText:qbText_(q.questionText),
    options:Array.isArray(q.options)?q.options.map(qbText_):[],
    correctAnswers:Array.isArray(q.correctAnswers)?q.correctAnswers.map(Number).filter(function(v,i,a){return a.indexOf(v)===i;}).sort(function(a,b){return a-b;}):[],
    explanation:qbText_(q.explanation),difficulty:qbText_(q.difficulty)||'Trung bình',
    reference:qbText_(q.reference)||qbText_(q.source),source:qbText_(q.source)||qbText_(q.reference),
    tags:qbList_(q.tags),lessonId:qbText_(q.lessonId),lessonTitle:qbText_(q.lessonTitle),
    topicTitle:qbText_(q.topicTitle),versionLabel:qbText_(q.versionLabel),
    assessmentTypes:qbList_(q.assessmentTypes),bankStatus:qbBankStatus_(q.bankStatus!=null?q.bankStatus:q.status)};
}
function qbQuestionView_(r){
  return{id:String(r.QuestionID),topicId:String(r.TopicID||''),type:r.Type||'single',questionText:r.QuestionText||'',
    options:qbParse_(r.OptionsJSON,[]),correctAnswers:qbParse_(r.CorrectAnswersJSON,[]),
    explanation:r.Explanation||'',difficulty:r.Difficulty||'Trung bình',reference:r.Reference||'',
    source:r.Source||r.Reference||'',tags:qbParse_(r.TagsJSON,[]),lessonId:r.LessonID||'',lessonTitle:r.LessonTitle||'',
    topicTitle:r.TopicTitle||'',versionLabel:r.VersionLabel||'',assessmentTypes:qbParse_(r.AssessmentTypesJSON,[]),
    bankStatus:qbBankStatus_(r.Status),status:qbBankStatus_(r.Status),createdBy:r.CreatedBy||'',updatedAt:r.UpdatedAt||'',
    history:qbParse_(r.HistoryJSON,[])};
}
function qbQuestionRows_(){return makeRowMap_(assessmentSheet_('assessment_questions')).rows;}
function assessmentQuestions_(topicIds){
  return qbQuestionRows_().filter(function(r){return r.Status!=='archived'&&(!topicIds||topicIds.indexOf(String(r.TopicID))>=0);}).map(qbQuestionView_);
}
function qbPaginate_(items,page,pageSize){
  var total=items.length;var size=Math.min(100,Math.max(1,Math.floor(Number(pageSize))||50));
  var totalPages=Math.max(1,Math.ceil(total/size));
  var current=Math.min(totalPages,Math.max(1,Math.floor(Number(page))||1));
  return{items:items.slice((current-1)*size,current*size),total:total,
    pagination:{page:current,pageSize:size,total:total,totalPages:totalPages}};
}
var QB_TRANSITIONS_={draft:['approved'],approved:['draft','published'],published:['retired'],retired:[]};
function qbTransitionError_(from,to,question){
  var current=qbBankStatus_(from);var next=qbText_(to).toLowerCase();
  if(['draft','approved','published','retired'].indexOf(next)<0)return 'QUESTION_STATUS_INVALID';
  if(next===current)return null;
  if(QB_TRANSITIONS_[current].indexOf(next)<0)return 'QUESTION_TRANSITION_INVALID';
  if((next==='approved'||next==='published')&&question){
    var issues=qbQuestionIssues_(question,true);
    if(issues.length)return 'QUESTION_INCOMPLETE:'+issues.join(',');
  }
  return null;
}
function qbIsManager_(actor){return ['admin','political_officer','instructor'].indexOf(actor.role)>=0;}
function actionAssessmentQuestionsList_(body){
  var actor=requireActor_(body.token);var manager=qbIsManager_(actor);
  var rows=qbQuestionRows_().map(qbQuestionView_).filter(function(q){
    if(body.topicId&&q.topicId!==String(body.topicId))return false;
    if(!qbMatchesBankStatusFilter_(q.bankStatus,body.bankStatus))return false;
    if(body.assessmentType&&q.assessmentTypes.length&&q.assessmentTypes.indexOf(String(body.assessmentType))<0)return false;
    if(body.type&&q.type!==String(body.type))return false;
    if(body.search){var needle=String(body.search).toLowerCase();var hay=[q.questionText,q.topicTitle,q.lessonTitle,q.source,q.reference].concat(q.tags||[]).join(' ').toLowerCase();if(hay.indexOf(needle)<0)return false;}
    // Learners only ever see published review questions, without answers.
    if(!manager&&(q.bankStatus!=='published'||(q.assessmentTypes.length&&q.assessmentTypes.indexOf('review')<0)))return false;
    return true;
  }).sort(function(a,b){return String(a.id).localeCompare(String(b.id));});
  var page=qbPaginate_(rows,body.page,body.pageSize);
  var items=manager?page.items:page.items.map(function(q){var copy=Object.assign({},q);delete copy.correctAnswers;delete copy.explanation;delete copy.history;return copy;});
  return j({ok:true,items:items,total:page.total,pagination:page.pagination});
}
function qbWriteQuestion_(sh,rowNumber,q,actor,history){
  var item={QuestionID:q.id,TopicID:q.topicId,Type:q.type,QuestionText:q.questionText,
    OptionsJSON:JSON.stringify(q.options),CorrectAnswersJSON:JSON.stringify(q.correctAnswers),
    Explanation:q.explanation,Difficulty:q.difficulty,Reference:q.reference,TagsJSON:JSON.stringify(q.tags),
    Status:q.bankStatus,CreatedBy:q.createdBy||actor.id,UpdatedAt:nowISO(),LessonID:q.lessonId,
    LessonTitle:q.lessonTitle,TopicTitle:q.topicTitle,Source:q.source,VersionLabel:q.versionLabel,
    AssessmentTypesJSON:JSON.stringify(q.assessmentTypes),HistoryJSON:JSON.stringify(history||[])};
  writeObjectRow_(sh,rowNumber,item);return item;
}
function actionAssessmentQuestionUpsert_Inner_(body){
  var actor=requireAdminActor_(body.token,true);var input=body.question||body;
  var sh=assessmentSheet_('assessment_questions');
  var id=qbText_(input.id)||('q_'+Utilities.getUuid().replace(/-/g,'').slice(0,16));
  var old=findRowByKey_(makeRowMap_(sh),{QuestionID:id});
  var q=qbNormalizeQuestion_(Object.assign({},old?qbQuestionView_(old):{},input,{id:id}));
  var issues=qbQuestionIssues_(q,false);
  if(issues.length)throw new Error('QUESTION_INVALID:'+issues.join(','));
  var history=old?qbParse_(old.HistoryJSON,[]):[];
  if(old){
    var current=qbBankStatus_(old.Status);
    // Content edits only while drafting; a status change goes through the
    // transition action so approval/publication can never be smuggled in.
    if(current!=='draft')throw new Error('QUESTION_LOCKED: Câu hỏi đã duyệt/công bố không sửa tại chỗ; hãy ngừng sử dụng rồi soạn bản mới.');
    q.bankStatus='draft';q.createdBy=old.CreatedBy||actor.id;
    history.push({action:'updated',at:nowISO(),by:actor.id});
  }else{
    q.bankStatus='draft';q.createdBy=actor.id;
    history.push({action:'created',at:nowISO(),by:actor.id,status:'draft'});
  }
  qbWriteQuestion_(sh,old?old._rowNumber:null,q,actor,history);
  return j({ok:true,item:Object.assign({},q,{history:history})});
}
function actionAssessmentQuestionTransition_Inner_(body){
  var actor=requireActor_(body.token);
  if(['admin','political_officer'].indexOf(actor.role)<0)throw new Error('FORBIDDEN: Chỉ quản trị viên/chính trị viên duyệt, công bố hoặc ngừng sử dụng câu hỏi.');
  var sh=assessmentSheet_('assessment_questions');
  var old=findRowByKey_(makeRowMap_(sh),{QuestionID:qbText_(body.id||body.questionId)});
  if(!old)throw new Error('QUESTION_NOT_FOUND');
  var q=qbQuestionView_(old);var next=qbText_(body.status||body.bankStatus||body.to).toLowerCase();
  if(next===q.bankStatus)return j({ok:true,item:q,idempotent:true});
  var error=qbTransitionError_(q.bankStatus,next,q);
  if(error)throw new Error(error);
  if((next==='approved'||next==='published')&&actor.role!=='admin'&&String(old.CreatedBy||'')===actor.id)
    throw new Error('FORBIDDEN: Người soạn không tự phê duyệt/công bố câu hỏi của mình.');
  if(next==='draft'&&!qbText_(body.reviewNote))throw new Error('REVIEW_NOTE_REQUIRED: Trả lại bản nháp phải ghi nhận xét.');
  var history=qbParse_(old.HistoryJSON,[]);
  history.push({action:next,at:nowISO(),by:actor.id,from:q.bankStatus,reviewNote:qbText_(body.reviewNote)||undefined});
  q.bankStatus=next;q.createdBy=old.CreatedBy||'';
  qbWriteQuestion_(sh,old._rowNumber,q,actor,history);
  return j({ok:true,item:Object.assign({},q,{status:next,history:history})});
}
function assessmentExamRows_(){return makeRowMap_(assessmentSheet_('assessment_exams')).rows;}
function qbTimeMs_(v){var t=v instanceof Date?v.getTime():Date.parse(String(v||''));
  return isFinite(t)&&t>0&&new Date(t).getUTCFullYear()<=2100?t:NaN;}
function qbDateISO_(v){var t=qbTimeMs_(v);return isFinite(t)?new Date(t).toISOString():'';}
function qbConfiguredQuestionCount_(r){var n=Number(r&&r.QuestionCount);
  return Number.isInteger(n)&&n>=1&&n<=500?n:null;}
function qbWindowLabel_(v){var t=qbTimeMs_(v);
  return isFinite(t)?Utilities.formatDate(new Date(t),'Asia/Ho_Chi_Minh','HH:mm dd/MM/yyyy'):'Không giới hạn';}
function assessmentExamView_(r,eligibleQuestionCount){
  var configured=qbConfiguredQuestionCount_(r);
  return{id:String(r.ExamID),title:r.Title||'',description:r.Description||'',
    topicIds:qbParse_(r.TopicIDsJSON,[]),durationMinutes:Number(r.DurationMinutes)||0,
    questionCount:Number(r.QuestionCount)||0,configuredQuestionCount:configured,
    eligibleQuestionCount:eligibleQuestionCount===undefined?undefined:eligibleQuestionCount,
    questionCountValid:configured!==null&&(eligibleQuestionCount===undefined||eligibleQuestionCount>=configured),
    assessmentType:r.AssessmentType==='mock'?'mock':'official',
    lifecycleStatus:r.LifecycleStatus||'draft',status:(function(){if(r.LifecycleStatus!=='published')return'inactive';var n=Date.now(),a=qbTimeMs_(r.StartDate),b=qbTimeMs_(r.EndDate);return(isFinite(b)&&b<n)?'expired':(isFinite(a)&&a>n)?'inactive':'active';})(),
    approvedBy:r.ApprovedBy||'',approvedAt:r.ApprovedAt||'',publishedAt:r.PublishedAt||'',
    createdBy:r.CreatedBy||'',allowReview:String(r.AllowReview).toLowerCase()!=='false',
    startDate:qbDateISO_(r.StartDate),endDate:qbDateISO_(r.EndDate),assignmentScope:r.AssignmentScope||'',
    assignedUserIds:qbParse_(r.AssignedUserIdsJSON,[]),assignedVillageIds:qbParse_(r.AssignedVillageIdsJSON,[]),
    assignedMilitiaCategories:qbParse_(r.AssignedMilitiaCategoriesJSON,[]),passingScore:5};
}
function qbExamAudience_(exam,actor){
  var users=qbParse_(exam.AssignedUserIdsJSON,[]),villages=qbParse_(exam.AssignedVillageIdsJSON,[]),
      categories=qbParse_(exam.AssignedMilitiaCategoriesJSON,[]);
  if(users.length&&users.map(String).indexOf(String(actor.id))<0)return false;
  if(villages.length&&villages.map(String).indexOf(String(actor.villageId||''))<0)return false;
  if(categories.length&&categories.map(String).indexOf(String(actor.militiaCategory||''))<0)return false;
  return true;
}
function qbEligibleQuestions_(exam,pool){
  var type=exam.AssessmentType==='mock'?'mock':'official';
  var topics=qbParse_(exam.TopicIDsJSON,[]).map(String);var seen={};
  return (pool||assessmentQuestions_(topics)).filter(function(q){
    if(topics.indexOf(String(q.topicId))<0)return false;
    if(seen[q.id])return false;
    if(q.bankStatus!=='published')return false;
    if(q.assessmentTypes.length&&q.assessmentTypes.indexOf(type)<0)return false;
    if(qbQuestionIssues_(q,false).some(function(i){return i!=='EXPLANATION_REQUIRED';}))return false;
    seen[q.id]=1;return true;
  }).sort(function(a,b){return String(a.id).localeCompare(String(b.id));});
}
/* FIX-01: exam-create idempotency. The operation is scoped to
 * actor + action; only the SHA-256 fingerprint of the canonical payload
 * is stored (mirror of src/utils/examCreateOperation.ts). The caller
 * actionAssessmentExamUpsert_ holds the script lock, so the
 * check-then-write below is atomic against concurrent retries. */
function qbExamCreateFingerprint_(body,id,duration,count,start,end){
  function iso(v){var t=Date.parse(qbText_(v));return isFinite(t)?new Date(t).toISOString():'';}
  return sha256Hex(JSON.stringify({action:'assessment_exam_upsert',id:qbText_(id),
    title:qbText_(body.title),description:qbText_(body.description),
    topicIds:(body.topicIds||[]).map(function(x){return qbText_(x);}).filter(Boolean),
    durationMinutes:duration,questionCount:count,
    assessmentType:body.assessmentType==='mock'?'mock':'official',
    allowReview:body.allowReview===false?false:true,
    startDate:iso(start),endDate:iso(end),assignmentScope:qbText_(body.assignmentScope),
    assignedUserIds:qbList_(body.assignedUserIds),assignedVillageIds:qbList_(body.assignedVillageIds),
    assignedMilitiaCategories:qbList_(body.assignedMilitiaCategories)}));
}
function actionAssessmentExamUpsert_Inner_(body){
  var actor=requireAdminActor_(body.token,true);
  if(!qbText_(body.title)||!Array.isArray(body.topicIds)||!body.topicIds.length)
    throw new Error('EXAM_INVALID: Đề cần tên và chuyên đề.');
  var duration=Math.floor(Number(body.durationMinutes)||0),count=Math.floor(Number(body.questionCount)||0);
  if(duration<1||duration>600)throw new Error('EXAM_INVALID: Thời lượng phải từ 1 đến 600 phút.');
  if(count<1||count>500)throw new Error('EXAM_INVALID: Số câu phải từ 1 đến 500.');
  var start=qbText_(body.startDate),end=qbText_(body.endDate);
  if((start&&!isFinite(qbTimeMs_(start)))||(end&&!isFinite(qbTimeMs_(end)))||(start&&end&&qbTimeMs_(end)<=qbTimeMs_(start)))
    throw new Error('EXAM_INVALID: Thời gian mở/đóng kỳ kiểm tra không hợp lệ.');
  var operationId=qbText_(body.operationId||body.idempotencyKey);
  if(operationId.length>128)throw new Error('EXAM_INVALID: Mã thao tác không hợp lệ.');
  var sh=assessmentSheet_('assessment_exams');
  var rows=makeRowMap_(sh).rows;
  var fingerprint=operationId?qbExamCreateFingerprint_(body,body.id,duration,count,start,end):'';
  if(operationId){
    var prior=rows.filter(function(r){return String(r.OperationID||'')===operationId
      &&String(r.OperationActorID||'')===actor.id
      &&String(r.OperationAction||'assessment_exam_upsert')==='assessment_exam_upsert';})[0];
    if(prior){
      if(String(prior.OperationFingerprint||'')!==fingerprint)
        throw new Error('OPERATION_CONFLICT: Mã thao tác đã dùng cho nội dung khác; hãy tải lại trước khi tạo lại.');
      return j({ok:true,item:assessmentExamView_(prior),idempotent:true,operationId:operationId});
    }
  }
  var id=qbText_(body.id)||('exam_'+Utilities.getUuid().replace(/-/g,'').slice(0,16));
  var old=findRowByKey_({rows:rows},{ExamID:id});
  if(old&&operationId&&qbText_(old.OperationID)&&qbText_(old.OperationID)!==operationId)
    throw new Error('OPERATION_CONFLICT: Kỳ kiểm tra đã được tạo bởi một thao tác khác; hãy tải lại trước khi tạo lại.');
  if(old&&old.LifecycleStatus!=='draft')
    throw new Error('EXAM_LOCKED: Kỳ đã phê duyệt/công bố không sửa tại chỗ.');
  var item={ExamID:id,Title:qbText_(body.title),Description:qbText_(body.description),
    TopicIDsJSON:JSON.stringify(body.topicIds.map(String)),DurationMinutes:duration,QuestionCount:count,
    AssessmentType:body.assessmentType==='mock'?'mock':'official',
    LifecycleStatus:old?old.LifecycleStatus:'draft',ApprovedBy:old?old.ApprovedBy||'':'',
    ApprovedAt:old?old.ApprovedAt||'':'',PublishedAt:old?old.PublishedAt||'':'',
    CreatedBy:old?old.CreatedBy||actor.id:actor.id,CreatedAt:old?old.CreatedAt||nowISO():nowISO(),
    UpdatedAt:nowISO(),AllowReview:body.allowReview===false?false:true,
    StartDate:start,EndDate:end,AssignmentScope:qbText_(body.assignmentScope),
    AssignedUserIdsJSON:JSON.stringify(qbList_(body.assignedUserIds)),
    AssignedVillageIdsJSON:JSON.stringify(qbList_(body.assignedVillageIds)),
    AssignedMilitiaCategoriesJSON:JSON.stringify(qbList_(body.assignedMilitiaCategories)),
    OperationID:old?qbText_(old.OperationID)||operationId:operationId,
    OperationActorID:old?qbText_(old.OperationActorID)||(operationId?actor.id:''):(operationId?actor.id:''),
    OperationAction:old?qbText_(old.OperationAction)||(operationId?'assessment_exam_upsert':''):(operationId?'assessment_exam_upsert':''),
    OperationFingerprint:old?qbText_(old.OperationFingerprint)||fingerprint:fingerprint};
  writeObjectRow_(sh,old?old._rowNumber:null,item);
  return j({ok:true,item:assessmentExamView_(item),operationId:operationId||undefined});
}
function actionAssessmentExamTransition_Inner_(body,next){
  var actor=requireActor_(body.token);
  if(['admin','political_officer'].indexOf(actor.role)<0)throw new Error('FORBIDDEN: Không đủ quyền phê duyệt/công bố.');
  var sh=assessmentSheet_('assessment_exams');
  var r=assessmentExamRows_().filter(function(x){return String(x.ExamID)===qbText_(body.id);})[0];
  if(!r)throw new Error('EXAM_NOT_FOUND');
  if(next==='approved'&&['approved','published'].indexOf(r.LifecycleStatus)>=0)return j({ok:true,item:assessmentExamView_(r),idempotent:true});
  if(next==='published'&&r.LifecycleStatus==='published')return j({ok:true,item:assessmentExamView_(r),idempotent:true});
  if(next==='archived'&&r.LifecycleStatus==='archived')return j({ok:true,item:assessmentExamView_(r),idempotent:true});
  if(next==='approved'&&r.LifecycleStatus!=='draft')throw new Error('EXAM_TRANSITION_INVALID: Chỉ phê duyệt đề soạn thảo.');
  if(next==='published'&&r.LifecycleStatus!=='approved')throw new Error('EXAM_TRANSITION_INVALID: Đề phải được phê duyệt trước.');
  if(next==='archived'&&['approved','published'].indexOf(r.LifecycleStatus)<0)throw new Error('EXAM_TRANSITION_INVALID: Chỉ lưu trữ kỳ đã duyệt/công bố.');
  if(next==='approved'||next==='published'){
    var configured=qbConfiguredQuestionCount_(r);
    var eligible=qbEligibleQuestions_(r);
    if(configured===null||eligible.length<configured)
      throw new Error('QUESTION_BANK_NOT_CONFIGURED: Số câu cấu hình không hợp lệ hoặc ngân hàng câu hỏi đã công bố chưa đủ '+(configured===null?r.QuestionCount:configured)+' câu cho kỳ này (hiện '+eligible.length+').');
  }
  var changes={LifecycleStatus:next,UpdatedAt:nowISO()};
  if(next==='approved'){changes.ApprovedBy=actor.id;changes.ApprovedAt=nowISO();}
  if(next==='published')changes.PublishedAt=nowISO();
  updateObjectRow_(sh,r._rowNumber,r,changes);
  return j({ok:true,item:assessmentExamView_(Object.assign({},r,changes))});
}
function actionAssessmentExams_(body){
  var actor=requireActor_(body.token);var manager=qbIsManager_(actor);
  var pool=assessmentQuestions_(null);
  var items=assessmentExamRows_().filter(function(r){
    if(body.assessmentType&&(r.AssessmentType||'official')!==String(body.assessmentType))return false;
    return manager||(r.LifecycleStatus==='published'&&qbExamAudience_(r,actor));
  }).map(function(r){return assessmentExamView_(r,qbEligibleQuestions_(r,pool).length);});
  if(body.page||body.pageSize){var page=qbPaginate_(items,body.page,body.pageSize);
    return j({ok:true,items:page.items,total:page.total,pagination:page.pagination});}
  return j({ok:true,items:items,total:items.length});
}
function qbAttemptRows_(){return makeRowMap_(assessmentSheet_('assessment_attempts')).rows;}
function qbAttemptView_(r){
  return{id:String(r.AttemptID),examId:String(r.ExamID),userId:String(r.UserID),
    assessmentType:r.AssessmentType||'official',status:r.Status||'in_progress',
    startedAt:r.StartedAt||'',submittedAt:r.SubmittedAt||'',score:Number(r.Score||0),
    correctCount:Number(r.Correct||0),wrongCount:Number(r.Wrong||0),skipCount:Number(r.Skip||0),
    totalQuestions:Number(r.Total||0),classification:r.Classification||'',
    passed:Number(r.Score||0)>=5,gradedByBackend:String(r.GradedByBackend).toLowerCase()==='true',
    questionIds:qbParse_(r.QuestionIDsJSON,[]),answers:qbParse_(r.AnswersJSON,{}),
    remediationAssignmentId:r.RemediationAssignmentID||'',baselineAttemptId:r.BaselineAttemptID||'',
    resultId:r.ResultID||''};
}
function qbSnapshot_(questions){return questions.map(function(q){return qbNormalizeQuestion_(q);});}
function qbRedactSnapshot_(snapshot){
  return snapshot.map(function(q){var copy=Object.assign({},q);copy.correctAnswers=[];copy.explanation='';return copy;});
}
function qbResultRows_(){return makeRowMap_(assessmentSheet_('assessment_results')).rows;}
function qbFindResult_(attemptId){
  if(!attemptId)return null;
  return qbResultRows_().filter(function(r){
    return String(r.AttemptID||'')===String(attemptId)||String(r.ResultID||'')===String(attemptId);
  })[0]||null;
}
function qbStartAttempt_(actor,exam,body){
  body=body||{};
  if(exam.LifecycleStatus!=='published')throw new Error('EXAM_NOT_PUBLISHED: Đề chưa được công bố.');
  if(!qbIsManager_(actor)&&!qbExamAudience_(exam,actor))throw new Error('FORBIDDEN: Kỳ kiểm tra không thuộc diện đối tượng của đồng chí.');
  var now=Date.now();
  if(exam.StartDate&&qbTimeMs_(exam.StartDate)>now)throw new Error('EXAM_NOT_OPEN: Kỳ thi chưa đến thời gian bắt đầu.');
  if(exam.EndDate&&qbTimeMs_(exam.EndDate)<now)throw new Error('EXAM_CLOSED: Kỳ thi đã kết thúc thời gian làm bài.');
  var type=exam.AssessmentType==='mock'?'mock':'official';
  var remediationId=qbText_(body.remediationAssignmentId);
  var attempts=qbAttemptRows_().filter(function(r){
    return String(r.ExamID)===String(exam.ExamID)&&String(r.UserID)===actor.id&&(r.AssessmentType||'official')===type;
  });
  var durationSec=(Number(exam.DurationMinutes)||30)*60;
  var inProgress=attempts.filter(function(r){
    return r.Status==='in_progress'&&(remediationId?String(r.RemediationAssignmentID||'')===remediationId:!r.RemediationAssignmentID);
  })[0];
  if(inProgress){
    if(now-Date.parse(inProgress.StartedAt)>durationSec*1000+120000){
      updateObjectRow_(assessmentSheet_('assessment_attempts'),inProgress._rowNumber,inProgress,{Status:'expired',UpdatedAt:nowISO()});
    }else{
      return{row:inProgress,snapshot:qbParse_(inProgress.SnapshotJSON,[]),resumed:true};
    }
  }
  if(type==='official'&&!remediationId&&attempts.some(function(r){return r.Status==='expired'&&!r.RemediationAssignmentID;}))
    throw new Error('EXAM_TIME_EXPIRED: Lượt kiểm tra chính thức đã hết giờ; không tự mở lượt mới.');
  if(type==='official'&&!remediationId&&attempts.some(function(r){
    return (['submitted','graded','reviewed'].indexOf(r.Status)>=0||(!r.Status&&String(r.GradedByBackend).toLowerCase()!=='false'))&&!r.RemediationAssignmentID;
  }))throw new Error('ALREADY_SUBMITTED: Đồng chí đã hoàn thành bài kiểm tra chính thức này.');
  if(remediationId&&attempts.some(function(r){
    return String(r.RemediationAssignmentID||'')===remediationId&&(['submitted','graded','reviewed'].indexOf(r.Status)>=0||(!r.Status&&String(r.GradedByBackend).toLowerCase()!=='false'));
  }))throw new Error('ALREADY_SUBMITTED: Nhiệm vụ khắc phục này đã được dùng cho một lượt kiểm tra lại.');
  var baseline='';
  if(remediationId){
    if(typeof assignmentParticipants_!=='function')throw new Error('REMEDIATION_NOT_COMPLETED');
    var assignment=assignmentParticipants_().filter(function(x){return x.id===remediationId;})[0];
    if(!assignment||assignment.assignedToUserId!==actor.id||String(assignment.remediation).toLowerCase()!=='true'||
       assignment.participantStatus!=='completed'||qbParse_(exam.TopicIDsJSON,[]).indexOf(assignment.topicId)<0)
      throw new Error('REMEDIATION_NOT_COMPLETED: Nhiệm vụ ôn tập chưa hoàn thành hoặc không khớp đề đánh giá lại.');
    baseline=assignment.sourceAttemptId||'';
  }
  var configured=qbConfiguredQuestionCount_(exam);
  var eligible=qbEligibleQuestions_(exam);
  if(configured===null||eligible.length<configured)
    throw new Error('QUESTION_BANK_NOT_CONFIGURED: Số câu cấu hình không hợp lệ hoặc ngân hàng câu hỏi đã công bố chưa đủ cho đề đã công bố.');
  if(body.expectedQuestionCount!==undefined&&body.expectedQuestionCount!==null&&
     Number(body.expectedQuestionCount)!==configured)
    throw new Error('QUESTION_BANK_NOT_CONFIGURED: Số câu của kỳ đã thay đổi; tải lại danh sách trước khi bắt đầu.');
  var snapshot=qbSnapshot_(eligible.slice(0,configured));
  var attemptId=qbText_(body.attemptId||body.idempotencyKey||body.operationId)||
    ('ea_'+Utilities.getUuid().replace(/-/g,'').slice(0,20));
  var clash=qbAttemptRows_().filter(function(r){return String(r.AttemptID)===attemptId;})[0];
  if(clash){
    if(String(clash.UserID)!==actor.id||String(clash.ExamID)!==String(exam.ExamID))
      throw new Error('ATTEMPT_ID_CONFLICT');
    return{row:clash,snapshot:qbParse_(clash.SnapshotJSON,[]),resumed:true};
  }
  var row={AttemptID:attemptId,ExamID:String(exam.ExamID),UserID:actor.id,AssessmentType:type,
    Status:'in_progress',StartedAt:nowISO(),SubmittedAt:'',Score:0,Correct:0,Wrong:0,Skip:0,
    Total:snapshot.length,Classification:'',AnswersJSON:'{}',GradedByBackend:false,
    QuestionIDsJSON:JSON.stringify(snapshot.map(function(q){return q.id;})),
    SnapshotJSON:JSON.stringify(snapshot),ResultID:'',
    RemediationAssignmentID:remediationId,BaselineAttemptID:baseline,UpdatedAt:nowISO()};
  writeObjectRow_(assessmentSheet_('assessment_attempts'),null,row);
  return{row:row,snapshot:snapshot,resumed:false};
}
function actionAssessmentExamStart_(body){
  var actor=requireActor_(body.token);
  var exam=assessmentExamRows_().filter(function(r){return String(r.ExamID)===qbText_(body.examId||body.id);})[0];
  if(!exam)throw new Error('EXAM_NOT_FOUND');
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    var started=qbStartAttempt_(actor,exam,body);
    return j({ok:true,attempt:qbAttemptView_(started.row),exam:assessmentExamView_(exam),
      questions:qbRedactSnapshot_(started.snapshot),resumed:started.resumed});
  }finally{lock.releaseLock();}
}
function actionAssessmentExamDetail_(body){
  var actor=requireActor_(body.token);
  var exam=assessmentExamRows_().filter(function(r){return String(r.ExamID)===qbText_(body.id||body.examId);})[0];
  if(!exam)throw new Error('EXAM_NOT_FOUND');
  var manager=qbIsManager_(actor);
  if(!manager&&(exam.LifecycleStatus!=='published'||!qbExamAudience_(exam,actor)))
    throw new Error('FORBIDDEN: Kỳ kiểm tra chưa công bố hoặc không thuộc diện đối tượng của đồng chí.');
  // After start, the learner always gets the frozen snapshot of their
  // in-progress attempt, never a re-drawn set from a changed bank.
  var attempt=qbAttemptRows_().filter(function(r){
    return String(r.ExamID)===String(exam.ExamID)&&String(r.UserID)===actor.id&&r.Status==='in_progress';
  })[0];
  var configured=qbConfiguredQuestionCount_(exam);
  var eligible=attempt?[]:qbEligibleQuestions_(exam);
  if(!attempt&&(configured===null||eligible.length<configured))
    throw new Error('QUESTION_BANK_NOT_CONFIGURED: Số câu cấu hình không hợp lệ hoặc ngân hàng câu hỏi đã công bố chưa đủ cho đề đã công bố.');
  var questions=attempt?qbRedactSnapshot_(qbParse_(attempt.SnapshotJSON,[]))
    :qbRedactSnapshot_(qbSnapshot_(eligible.slice(0,configured)));
  return j({ok:true,item:Object.assign({},assessmentExamView_(exam),{questions:questions,
    attemptId:attempt?String(attempt.AttemptID):undefined})});
}
function actionAssessmentExamSaveDraft_(body){
  var actor=requireActor_(body.token);
  var lock=LockService.getScriptLock();lock.waitLock(20000);
  try{
    var row=qbAttemptRows_().filter(function(r){return String(r.AttemptID)===qbText_(body.attemptId||body.id);})[0];
    if(!row||String(row.UserID)!==actor.id)throw new Error('ATTEMPT_NOT_FOUND');
    if(row.Status!=='in_progress')throw new Error('ALREADY_SUBMITTED: Bài thi đã nộp hoặc đã hết giờ, không thể sửa đổi.');
    var exam=assessmentExamRows_().filter(function(r){return String(r.ExamID)===String(row.ExamID);})[0];
    var durationSec=(Number(exam&&exam.DurationMinutes)||30)*60;
    if(Date.now()-Date.parse(row.StartedAt)>durationSec*1000+120000){
      updateObjectRow_(assessmentSheet_('assessment_attempts'),row._rowNumber,row,{Status:'expired',UpdatedAt:nowISO()});
      throw new Error('EXAM_TIME_EXPIRED: Đã hết thời gian làm bài.');
    }
    if(body.draftSavedAt&&row.UpdatedAt&&Date.parse(body.draftSavedAt)<Date.parse(row.UpdatedAt)&&
       JSON.stringify(body.answers||{})!==String(row.AnswersJSON||'{}'))
      throw new Error('DRAFT_VERSION_CONFLICT: Bản nháp trên máy chủ mới hơn.');
    var snapshot=qbParse_(row.SnapshotJSON,[]);
    if(!qbValidAnswers_(body.answers||{},snapshot))throw new Error('INVALID_ANSWERS');
    var changes={AnswersJSON:JSON.stringify(body.answers||{}),UpdatedAt:nowISO()};
    updateObjectRow_(assessmentSheet_('assessment_attempts'),row._rowNumber,row,changes);
    return j({ok:true,attempt:qbAttemptView_(Object.assign({},row,changes))});
  }finally{lock.releaseLock();}
}
function qbValidAnswers_(answers,snapshot){
  if(!answers||typeof answers!=='object'||Array.isArray(answers))return false;
  var byId={};snapshot.forEach(function(q){byId[q.id]=q;});
  return Object.keys(answers).every(function(id){
    var q=byId[id];var value=answers[id];
    if(!q||!Array.isArray(value))return false;
    var seen={};value.forEach(function(v){seen[v]=1;});
    return Object.keys(seen).length===value.length&&value.every(function(v){
      return Number.isInteger(v)&&v>=0&&v<q.options.length;});
  });
}
function qbGradeSnapshot_(snapshot,answers){
  var correct=0,skip=0;
  snapshot.forEach(function(q){
    var selected=Array.isArray(answers&&answers[q.id])?answers[q.id]:[];
    if(!selected.length)skip++;
    if(selected.length===q.correctAnswers.length&&q.correctAnswers.every(function(v){return selected.indexOf(v)>=0;}))correct++;
  });
  var total=snapshot.length;var score=total?Math.round(correct/total*100)/10:0;
  return{correct:correct,wrong:total-correct-skip,skip:skip,total:total,score:score,
    pct:total?Math.round(correct/total*100):0,
    classification:score>=8?'Giỏi':score>=6.6?'Khá':score>=5?'Đạt':'Không đạt',passed:score>=5};
}
function qbAnswersFromBody_(body){
  if(body.answers&&typeof body.answers==='object'&&!Array.isArray(body.answers))return body.answers;
  var out={};
  if(Array.isArray(body.answers))body.answers.forEach(function(row){
    if(row&&row.qid!=null)out[String(row.qid)]=Number(row.chosen)>=0?[Number(row.chosen)]:[];
  });
  if(Array.isArray(body.details))body.details.forEach(function(row,index){
    // Legacy mock details carry letters; without question ids they cannot
    // be graded against a snapshot, so they are ignored here and the
    // caller must send the answers map (examService does).
    void row;void index;
  });
  return out;
}
function qbSubmitCore_(actor,exam,body){
  var answers=qbAnswersFromBody_(body);
  var attemptId=qbText_(body.attemptId||body.idempotencyKey||body.operationId);
  var existingResult=qbFindResult_(attemptId);
  if(existingResult){
    if(String(existingResult.UserID)!==actor.id)throw new Error('ATTEMPT_ID_CONFLICT');
    var recorded=qbParse_(existingResult.AnswersJSON,{});
    var norm=function(value){return JSON.stringify(Object.keys(value||{}).sort().map(function(id){
      return[id,(value[id]||[]).slice().sort(function(a,b){return a-b;})];}));};
    if(norm(recorded)!==norm(answers))throw new Error('ALREADY_SUBMITTED: Bài đã nộp với đáp án khác; kết quả gốc được giữ nguyên.');
    return{result:existingResult,attempt:null,idempotent:true,
      graded:{correct:Number(existingResult.Correct||0),wrong:Number(existingResult.Wrong||0),
        skip:Number(existingResult.Skip||0),total:Number(existingResult.Total||0),
        score:Number(existingResult.Score||0),pct:Number(existingResult.Total)?Math.round(Number(existingResult.Correct)/Number(existingResult.Total)*100):0,
        classification:existingResult.Classification||'',passed:Number(existingResult.Score||0)>=5}};
  }
  if(typeof registerAssertPeriodOpen_==='function'&&String(exam.AssessmentType||'').trim().toLowerCase()==='official')
    registerAssertPeriodOpen_(qualityRows_(false),canonicalUnitName_(actor.unit),nowISO().slice(0,7));
  var started=qbStartAttempt_(actor,exam,body);
  var row=started.row;var snapshot=started.snapshot;
  if(row.Status==='expired')throw new Error('EXAM_TIME_EXPIRED: Đã hết thời gian làm bài.');
  if(['submitted','graded','reviewed'].indexOf(row.Status)>=0){
    var prior=qbFindResult_(row.ResultID||row.AttemptID);
    if(prior)return qbSubmitCore_(actor,exam,Object.assign({},body,{attemptId:String(row.AttemptID)}));
    throw new Error('ALREADY_SUBMITTED');
  }
  if(!qbValidAnswers_(answers,snapshot))throw new Error('INVALID_ANSWERS');
  var durationSec=(Number(exam.DurationMinutes)||30)*60;
  if(Date.now()-Date.parse(row.StartedAt)>durationSec*1000+120000){
    updateObjectRow_(assessmentSheet_('assessment_attempts'),row._rowNumber,row,{Status:'expired',UpdatedAt:nowISO()});
    throw new Error('EXAM_TIME_EXPIRED: Đã hết thời gian làm bài; bài nộp muộn không được ghi nhận kết quả.');
  }
  // Backend grading only: client-sent correct/score/pct are never read.
  var graded=qbGradeSnapshot_(snapshot,answers);
  var resultId='result_'+String(row.AttemptID).replace(/[^A-Za-z0-9_-]/g,'').slice(0,80);
  var result={ResultID:resultId,AttemptID:String(row.AttemptID),ExamID:String(exam.ExamID),UserID:actor.id,
    AssessmentType:exam.AssessmentType==='mock'?'mock':'official',Score:graded.score,
    Correct:graded.correct,Wrong:graded.wrong,Skip:graded.skip,Total:graded.total,
    Classification:graded.classification,AnswersJSON:JSON.stringify(answers),SubmittedAt:nowISO(),
    GradedByBackend:true,QuestionIDsJSON:JSON.stringify(snapshot.map(function(q){return q.id;})),
    SnapshotJSON:JSON.stringify(snapshot),
    RemediationAssignmentID:String(row.RemediationAssignmentID||''),
    BaselineAttemptID:String(row.BaselineAttemptID||'')};
  writeObjectRow_(assessmentSheet_('assessment_results'),null,result);
  var changes={Status:'graded',SubmittedAt:result.SubmittedAt,Score:graded.score,
    Correct:graded.correct,Wrong:graded.wrong,Skip:graded.skip,Total:graded.total,
    Classification:graded.classification,AnswersJSON:JSON.stringify(answers),
    GradedByBackend:true,ResultID:resultId,UpdatedAt:nowISO()};
  var attemptRow=qbAttemptRows_().filter(function(r){return String(r.AttemptID)===String(row.AttemptID);})[0]||row;
  updateObjectRow_(assessmentSheet_('assessment_attempts'),attemptRow._rowNumber,attemptRow,changes);
  if(typeof generateSpacedReviews_==='function'&&String(exam.AllowReview).toLowerCase()!=='false'){
    try{generateSpacedReviews_(actor,resultId,snapshot,answers);}catch(e){/* result already recorded */}
  }
  return{result:result,attempt:Object.assign({},attemptRow,changes),graded:graded,idempotent:false};
}
function qbSubmitResponse_(outcome){
  var r=outcome.result;var g=outcome.graded;
  return{ok:true,idempotent:outcome.idempotent===true,attemptId:String(r.AttemptID||r.ResultID),
    resultId:String(r.ResultID),examId:String(r.ExamID),assessmentType:r.AssessmentType||'official',
    score:g.score,pct:g.pct,correct:g.correct,wrong:g.wrong,skip:g.skip,total:g.total,
    classification:g.classification,passed:g.passed,gradedByBackend:true,
    ts:r.SubmittedAt||nowISO(),submittedAt:r.SubmittedAt||nowISO(),
    attempt:outcome.attempt?qbAttemptView_(outcome.attempt):{
      id:String(r.AttemptID||r.ResultID),examId:String(r.ExamID),userId:String(r.UserID),
      assessmentType:r.AssessmentType||'official',status:'graded',submittedAt:r.SubmittedAt||'',
      score:g.score,correctCount:g.correct,wrongCount:g.wrong,skipCount:g.skip,
      totalQuestions:g.total,classification:g.classification,passed:g.passed,
      gradedByBackend:true,questionIds:qbParse_(r.QuestionIDsJSON,[]),answers:qbParse_(r.AnswersJSON,{})},
    item:r};
}
function actionAssessmentSubmit_(body){
  var actor=requireActor_(body.token);
  var exam=assessmentExamRows_().filter(function(r){
    return String(r.ExamID)===qbText_(body.examId||body.bankId||body.bank||body.examCode);
  })[0];
  if(!exam){
    // Idempotent retry after the exam was archived still returns the record.
    var prior=qbFindResult_(qbText_(body.attemptId||body.idempotencyKey||body.operationId));
    if(prior&&String(prior.UserID)===actor.id){
      var g={correct:Number(prior.Correct||0),wrong:Number(prior.Wrong||0),skip:Number(prior.Skip||0),
        total:Number(prior.Total||0),score:Number(prior.Score||0),
        pct:Number(prior.Total)?Math.round(Number(prior.Correct)/Number(prior.Total)*100):0,
        classification:prior.Classification||'',passed:Number(prior.Score||0)>=5};
      return j(qbSubmitResponse_({result:prior,attempt:null,graded:g,idempotent:true}));
    }
    throw new Error('EXAM_NOT_FOUND');
  }
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{return j(qbSubmitResponse_(qbSubmitCore_(actor,exam,body)));}
  finally{lock.releaseLock();}
}
function actionAssessmentResults_(body){
  var actor=requireActor_(body.token);var manager=qbIsManager_(actor);
  var type=body.assessmentType?String(body.assessmentType):'';
  // Phạm vi quản lý: admin toàn phạm vi; quản lý khác chỉ người học cùng
  // đơn vị hoặc thuộc phạm vi dân quân được cấp. Lịch sử người đã ra khỏi
  // lực lượng giữ nguyên (không lọc theo forceStatus), chỉ ghi chú trạng
  // thái + retakeEligible để điều kiện thi lại kiểm tra riêng.
  var usersById={};listAllUsers_().forEach(function(u){usersById[u.id]=u;});
  var inScope=function(r){
    if(String(r.UserID)===actor.id)return true;
    if(!manager)return false;
    if(actor.role==='admin')return true;
    var learner=usersById[String(r.UserID)];
    if(!learner)return false;
    if(canManageMilitiaForce_(actor)&&isMilitiaUser_(learner))return true;
    return !!actor.unit&&canonicalUnitName_(learner.organizationName||learner.unit)===canonicalUnitName_(actor.unit);
  };
  var seenAttempt={};
  var items=qbResultRows_().filter(function(r){
    var key=String(r.AttemptID||r.ResultID||'');
    if(key&&seenAttempt[key])return false;
    var keep=(!type||(r.AssessmentType||'official')===type)&&
      (!body.examId||String(r.ExamID)===String(body.examId))&&inScope(r);
    if(keep&&key)seenAttempt[key]=true;
    return keep;
  }).map(function(r){
    var copy=publicRow_(r);delete copy.SnapshotJSON;
    copy.id=String(r.AttemptID||r.ResultID);copy.examId=String(r.ExamID);copy.userId=String(r.UserID);
    copy.assessmentType=r.AssessmentType||'official';copy.status='graded';
    copy.score=Number(r.Score||0);copy.correctCount=Number(r.Correct||0);
    copy.wrongCount=Number(r.Wrong||0);copy.skipCount=Number(r.Skip||0);
    copy.totalQuestions=Number(r.Total||0);copy.classification=r.Classification||'';
    copy.passed=copy.score>=5;copy.gradedByBackend=true;copy.submittedAt=r.SubmittedAt||'';
    copy.questionIds=qbParse_(r.QuestionIDsJSON,[]);copy.answers=qbParse_(r.AnswersJSON,{});
    copy.remediationAssignmentId=r.RemediationAssignmentID||'';
    copy.baselineAttemptId=r.BaselineAttemptID||'';
    var learner=usersById[String(r.UserID)]||{};
    copy.username=learner.username||'';copy.userName=learner.fullName||'';
    copy.unit=learner.organizationName||learner.unit||'';
    copy.forceStatus=learner.forceStatus||'';
    copy.retakeEligible=learner.forceStatus!=='left_force';
    copy.kind=r.BaselineAttemptID?'retake':'original';
    return copy;
  }).sort(function(a,b){return String(b.submittedAt).localeCompare(String(a.submittedAt));});
  var scores=items.map(function(r){return r.score;});
  var page=qbPaginate_(items,body.page,body.pageSize);
  return j({ok:true,items:page.items,total:page.total,pagination:page.pagination,
    summary:{count:items.length,latest:items[0]||null,
      averageScore:scores.length?Math.round(scores.reduce(function(a,b){return a+b;},0)/scores.length*10)/10:null}});
}
function assessmentAnalysis_(r){
  var exam=assessmentExamRows_().filter(function(x){return String(x.ExamID)===String(r.ExamID);})[0];
  var snapshot=qbParse_(r.SnapshotJSON,[]);
  if(!snapshot.length){
    var ids=qbParse_(r.QuestionIDsJSON,[]);
    var all=assessmentQuestions_(exam?qbParse_(exam.TopicIDsJSON,[]):null);
    snapshot=ids.length?ids.map(function(id){return all.filter(function(q){return q.id===id;})[0];}).filter(Boolean)
      :all.slice(0,Number(exam&&exam.QuestionCount||all.length));
  }
  var answers=qbParse_(r.AnswersJSON,{});
  var detail=snapshot.map(function(q){
    var sel=answers[q.id]||[];
    var ok=sel.length===q.correctAnswers.length&&q.correctAnswers.every(function(v){return sel.indexOf(v)>=0;});
    return{questionId:q.id,topicId:q.topicId,questionText:q.questionText,options:q.options,
      selectedAnswers:sel,correctAnswers:q.correctAnswers,explanation:q.explanation,isCorrect:ok};
  });
  var weak={};
  detail.forEach(function(d){weak[d.topicId]=weak[d.topicId]||{topicId:d.topicId,total:0,wrong:0,correct:0};
    weak[d.topicId].total++;if(d.isCorrect)weak[d.topicId].correct++;else weak[d.topicId].wrong++;});
  var weakTopics=Object.keys(weak).map(function(k){return weak[k];}).filter(function(x){return x.wrong>0;});
  return{exam:exam,wrongAnswers:detail.filter(function(d){return !d.isCorrect;}),weakTopics:weakTopics,
    recommendations:weakTopics.map(function(x){return{topicId:x.topicId,materialTopicId:x.topicId,
      questionIds:detail.filter(function(d){return d.topicId===x.topicId&&!d.isCorrect;}).map(function(d){return d.questionId;}),
      reason:'Cần củng cố '+x.wrong+'/'+x.total+' câu chưa đúng.'};})};
}
function assessmentResult_(id){return qbFindResult_(id);}
function actionAssessmentReview_(body){
  var actor=requireActor_(body.token);
  var r=assessmentResult_(body.id||body.attemptId);
  if(!r)throw new Error('RESULT_NOT_FOUND: Không tìm thấy kết quả.');
  var manager=['admin','political_officer'].indexOf(actor.role)>=0;
  if(String(r.UserID)!==actor.id&&!manager)throw new Error('FORBIDDEN: Ngoài phạm vi truy cập.');
  var a=assessmentAnalysis_(r);
  if(String(r.UserID)===actor.id&&a.exam&&String(a.exam.AllowReview).toLowerCase()==='false')
    throw new Error('FORBIDDEN: Chưa được phép xem đáp án.');
  return j({ok:true,attempt:{id:String(r.AttemptID||r.ResultID),examId:String(r.ExamID),
    score:Number(r.Score||0),classification:r.Classification||'',assessmentType:r.AssessmentType||'official'},
    wrongAnswers:a.wrongAnswers,weakTopics:a.weakTopics,recommendations:a.recommendations});
}
/* Legacy exam-bank protocol served from the assessment bank. On Deploy
 * Preview exam/mock are pinned to the TEST Apps Script, so these actions
 * answer from TEST data with the caller's session; correct answers are
 * never sent to the learner and submit grades the frozen snapshot. */
function qbLegacyBanks_(body,mode){
  var actor=requireActor_(body.token);
  var type=mode==='mock'?'mock':'official';
  var pool=assessmentQuestions_(null);
  var banks=assessmentExamRows_().filter(function(r){
    return(r.AssessmentType||'official')===type&&r.LifecycleStatus==='published'&&
      (qbIsManager_(actor)||qbExamAudience_(r,actor));
  }).map(function(r){
    var view=assessmentExamView_(r,qbEligibleQuestions_(r,pool).length);
    var nowMs=Date.now(),startMs=qbTimeMs_(view.startDate),endMs=qbTimeMs_(view.endDate);
    var bankStatus=(isFinite(endMs)&&endMs<nowMs)?'closed':(isFinite(startMs)&&startMs>nowMs)?'upcoming':'open';
    return{bankId:view.id,title:view.title,folderId:'',mode:type==='mock'?'mock':'exam',
      status:bankStatus,statusLabel:bankStatus==='open'?'ĐANG MỞ':bankStatus==='upcoming'?'SẮP MỞ':'ĐÃ ĐÓNG',startAt:view.startDate,endAt:view.endDate,
      startAtLocal:qbWindowLabel_(view.startDate),endAtLocal:qbWindowLabel_(view.endDate),
      durationSec:view.durationMinutes*60,totalOverride:view.configuredQuestionCount,
      configuredQuestionCount:view.configuredQuestionCount,
      questionCount:view.questionCountValid?view.configuredQuestionCount:null,
      actualQuestionCount:view.questionCountValid?view.configuredQuestionCount:null,
      eligibleQuestionCount:view.eligibleQuestionCount,
      questionCountValid:view.questionCountValid,
      targets:[],apiSource:type,allowReview:view.allowReview};
  });
  return j({ok:true,banks:banks});
}
function qbLegacyQuestions_(body,mode){
  var actor=requireActor_(body.token);
  var exam=assessmentExamRows_().filter(function(r){
    return String(r.ExamID)===qbText_(body.bank||body.bankId||body.examId);
  })[0];
  if(!exam)throw new Error('bank_not_found');
  if((exam.AssessmentType||'official')!==(mode==='mock'?'mock':'official'))throw new Error('bank_not_found');
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    var started=qbStartAttempt_(actor,exam,body);
    return j({ok:true,bankId:String(exam.ExamID),title:exam.Title||'',
      durationSec:(Number(exam.DurationMinutes)||30)*60,total:started.snapshot.length,
      attemptId:String(started.row.AttemptID),startedAt:started.row.StartedAt,
      questions:started.snapshot.map(function(q){
        return{id:q.id,text:q.questionText,opts:q.options,correct:-1,topic:q.topicTitle||q.topicId,
          topicId:q.topicId,lessonId:q.lessonId,lessonTitle:q.lessonTitle,source:q.source,
          versionLabel:q.versionLabel,questionType:q.type,explanation:''};
      })});
  }finally{lock.releaseLock();}
}
function qbLegacySubmit_(body,mode){
  var actor=requireActor_(body.token);
  var exam=assessmentExamRows_().filter(function(r){
    return String(r.ExamID)===qbText_(body.bankId||body.bank||body.examCode||body.examId);
  })[0];
  if(!exam)throw new Error('bank_not_found');
  if((exam.AssessmentType||'official')!==(mode==='mock'?'mock':'official'))throw new Error('bank_not_found');
  var lock=LockService.getScriptLock();lock.waitLock(30000);
  try{return j(qbSubmitResponse_(qbSubmitCore_(actor,exam,body)));}
  finally{lock.releaseLock();}
}
function qbLegacyResults_(body,mode){
  var actor=requireActor_(body.token);
  var type=mode==='mock'?'mock':'official';
  var items=qbResultRows_().filter(function(r){
    return(r.AssessmentType||'official')===type&&String(r.UserID)===actor.id&&
      (!body.bank||String(r.ExamID)===String(body.bank));
  }).map(function(r){
    return{attemptId:String(r.AttemptID||r.ResultID),bankId:String(r.ExamID),examId:String(r.ExamID),
      score:Number(r.Score||0),correct:Number(r.Correct||0),wrong:Number(r.Wrong||0),
      skip:Number(r.Skip||0),total:Number(r.Total||0),classification:r.Classification||'',
      submittedAt:r.SubmittedAt||'',apiSource:type};
  });
  return j({ok:true,items:items,rows:items,apiSource:type});
}
function qbLegacyLeaderboard_(body,mode){
  var actor=requireActor_(body.token);void actor;
  var type=mode==='mock'?'mock':'official';
  var limit=Math.min(100,Math.max(1,Number(body.limit)||10));
  var best={};
  qbResultRows_().filter(function(r){
    return(r.AssessmentType||'official')===type&&(!body.bank||String(r.ExamID)===String(body.bank));
  }).forEach(function(r){
    var key=String(r.UserID);
    if(!best[key]||Number(r.Score)>Number(best[key].Score))best[key]=r;
  });
  var users={};
  if(typeof listAllUsers_==='function')listAllUsers_().forEach(function(u){users[u.id]=u;});
  var items=Object.keys(best).map(function(key){
    var r=best[key];var user=users[key]||{};
    return{userId:key,name:user.fullName||user.name||key,unit:user.unit||'',
      score:Number(r.Score||0),correct:Number(r.Correct||0),total:Number(r.Total||0),
      submittedAt:r.SubmittedAt||'',apiSource:type};
  }).sort(function(a,b){return b.score-a.score;}).slice(0,limit);
  return j({ok:true,scope:body.scope||'user',bank:body.bank||'',items:items,apiSource:type});
}
function actionAssessmentQuestionUpsert_(body){var lock=LockService.getScriptLock();lock.waitLock(45000);try{return actionAssessmentQuestionUpsert_Inner_(body);}finally{lock.releaseLock();}}
function actionAssessmentQuestionTransition_(body){var lock=LockService.getScriptLock();lock.waitLock(45000);try{return actionAssessmentQuestionTransition_Inner_(body);}finally{lock.releaseLock();}}
function actionAssessmentExamUpsert_(body){var lock=LockService.getScriptLock();lock.waitLock(45000);try{return actionAssessmentExamUpsert_Inner_(body);}finally{lock.releaseLock();}}
function actionAssessmentExamTransition_(body,next){var lock=LockService.getScriptLock();lock.waitLock(45000);try{return actionAssessmentExamTransition_Inner_(body,next);}finally{lock.releaseLock();}}
/* ===== WP-03 QB/EXAM END ===== */



function actionAssessmentCheckAnswer_(body){
  const actor=requireActor_(body.token);
  const q=assessmentQuestions_().filter(function(x){return x.id===String(body.questionId||'');})[0];
  if(!q||q.bankStatus!=='published')throw new Error('QUESTION_NOT_FOUND');
  const types=q.assessmentTypes||[];
  if(types.length&&types.indexOf('review')<0)throw new Error('QUESTION_NOT_FOR_REVIEW');
  const selected=Array.isArray(body.selectedAnswers)?body.selectedAnswers:[];
  if(selected.some(function(v){return !Number.isInteger(v)||v<0||v>=(q.options||[]).length;}))throw new Error('INVALID_ANSWER');
  const correct=selected.length===q.correctAnswers.length&&q.correctAnswers.every(function(v){return selected.indexOf(v)>=0;});
  return j({ok:true,correct:correct,correctAnswers:q.correctAnswers,explanation:q.explanation||'',
    reference:q.reference||q.source||'',source:q.source||q.reference||'',versionLabel:q.versionLabel||'',
    topicId:q.topicId||'',lessonTitle:q.lessonTitle||''});
}

/* AI verified-context fast path (minimal-v3): Apps Script cold start +
 * ensureTables_/ensureHeaders_ (kể cả setFrozenRows) + quét toàn bộ
 * assessment_attempts/assessment_exams (gồm SnapshotJSON/AnswersJSON)
 * từng làm ai_verified_context timeout lặp lại dù minimal đã deploy.
 * Đường này chỉ mở spreadsheet một lần, tìm phiên/user/attempt/exam bằng
 * TextFinder theo cột khóa (fallback quét đúng một cột khóa), đọc vài
 * cột cần thiết và không tạo sheet/ghi header trên critical path. */
function aiVerifiedHeaderMap_(sheet){
  const headers=sheet.getRange(1,1,1,Math.max(sheet.getLastColumn(),1)).getValues()[0]
    .map(function(h){return String(h||'').trim();});
  const map={};headers.forEach(function(h,i){if(h)map[h]=i;});
  return{headers:headers,map:map};
}
function aiVerifiedFindRowIndexes_(sheet,headerMap,header,value,all){
  const col=headerMap.map[header];
  if(col==null||sheet.getLastRow()<2)return[];
  const wanted=String(value==null?'':value);
  try{
    const finder=sheet.getRange(2,col+1,sheet.getLastRow()-1,1)
      .createTextFinder(wanted).matchEntireCell(true);
    const found=all?finder.findAll():[finder.findNext()].filter(Boolean);
    const seen={},rows=[];
    found.forEach(function(range){const row=range.getRow();if(!seen[row]){seen[row]=1;rows.push(row);}});
    return rows;
  }catch(e){
    const values=sheet.getRange(2,col+1,sheet.getLastRow()-1,1).getValues();
    const rows=[];
    for(let i=0;i<values.length;i++){
      if(String(values[i][0]==null?'':values[i][0])===wanted){rows.push(i+2);if(!all)break;}
    }
    return rows;
  }
}
function aiVerifiedRowObject_(sheet,headerMap,rowIndex,headers){
  const cols=headers.map(function(h){return headerMap.map[h];}).filter(function(c){return c!=null;});
  if(!cols.length)return{};
  const first=Math.min.apply(null,cols),last=Math.max.apply(null,cols);
  const values=sheet.getRange(rowIndex,first+1,1,last-first+1).getValues()[0];
  const out={};
  headers.forEach(function(h){const col=headerMap.map[h];out[h]=col==null?'':values[col-first];});
  return out;
}
function aiVerifiedActor_(ss,token){
  const sessions=ss.getSheetByName(CONFIG.SHEET_SESSIONS);
  const users=ss.getSheetByName(CONFIG.SHEET_USERS);
  if(!token||!sessions||!users)throw new Error('Phiên đăng nhập đã hết hạn hoặc không hợp lệ.');
  const sessionMap=aiVerifiedHeaderMap_(sessions);
  const sessionRow=aiVerifiedFindRowIndexes_(sessions,sessionMap,'Token',token,false)[0];
  if(!sessionRow)throw new Error('Phiên đăng nhập đã hết hạn hoặc không hợp lệ.');
  const session=aiVerifiedRowObject_(sessions,sessionMap,sessionRow,['UserID','Hết hạn']);
  const expires=session['Hết hạn'] instanceof Date?session['Hết hạn'].getTime():Date.parse(String(session['Hết hạn']||''));
  if(!isFinite(expires)||expires<Date.now())throw new Error('Phiên đăng nhập đã hết hạn hoặc không hợp lệ.');
  const userMap=aiVerifiedHeaderMap_(users);
  const userRow=aiVerifiedFindRowIndexes_(users,userMap,'ID',session.UserID,false)[0];
  if(!userRow)throw new Error('Phiên đăng nhập đã hết hạn hoặc không hợp lệ.');
  const user=aiVerifiedRowObject_(users,userMap,userRow,
    ['ID','Tài khoản','Đơn vị','Vai trò','Trạng thái','villageId','militiaCategory','mustChangePassword']);
  const actor={id:String(user.ID||''),username:String(user['Tài khoản']||'').trim().toLowerCase(),
    unit:String(user['Đơn vị']||''),organizationName:String(user['Đơn vị']||''),
    role:typeof normalizeRole_==='function'?normalizeRole_(user['Vai trò']):String(user['Vai trò']||''),
    status:typeof normalizeAccountStatus_==='function'?normalizeAccountStatus_(user['Trạng thái']):String(user['Trạng thái']||''),
    villageId:String(user.villageId||''),militiaCategory:String(user.militiaCategory||''),
    mustChangePassword:typeof truthy_==='function'?truthy_(user.mustChangePassword):user.mustChangePassword===true,sessionExpiresAt:expires};
  if(actor.status!=='active')throw new Error('Tài khoản chưa được phê duyệt hoặc đang bị khóa.');
  if(actor.mustChangePassword)throw new Error('Cần đổi mật khẩu lần đầu trước khi sử dụng chức năng nghiệp vụ.');
  return actor;
}
function aiVerifiedActiveOfficialExam_(ss,actorId){
  const attemptsSheet=ss.getSheetByName('assessment_attempts');
  if(!attemptsSheet)return false;
  const attemptMap=aiVerifiedHeaderMap_(attemptsSheet);
  const attempts=aiVerifiedFindRowIndexes_(attemptsSheet,attemptMap,'UserID',actorId,true)
    .map(function(row){return aiVerifiedRowObject_(attemptsSheet,attemptMap,row,
      ['ExamID','UserID','AssessmentType','Status','StartedAt']);})
    .filter(function(r){return String(r.UserID)===String(actorId)&&r.Status==='in_progress'&&(r.AssessmentType||'official')==='official';});
  if(!attempts.length)return{active:false,ttlSeconds:15};
  const examsSheet=ss.getSheetByName('assessment_exams');
  const durationByExamId={};
  if(examsSheet){
    const examMap=aiVerifiedHeaderMap_(examsSheet);
    const durationCol=examMap.map.DurationMinutes;
    attempts.forEach(function(r){
      const examId=String(r.ExamID||'');
      if(!examId||durationByExamId[examId]!=null)return;
      const examRow=aiVerifiedFindRowIndexes_(examsSheet,examMap,'ExamID',examId,false)[0];
      durationByExamId[examId]=examRow&&durationCol!=null
        ?Number(examsSheet.getRange(examRow,durationCol+1).getValue())||30:30;
    });
  }
  let activeUntil=0;
  attempts.forEach(function(r){
    const durationSec=(Number(durationByExamId[String(r.ExamID||'')])||30)*60;
    const started=r.StartedAt instanceof Date?r.StartedAt.getTime():Date.parse(String(r.StartedAt||''));
    if(isFinite(started))activeUntil=Math.max(activeUntil,started+durationSec*1000+120000);
  });
  const active=activeUntil>Date.now();
  return{active:active,ttlSeconds:active?Math.max(1,Math.min(60,Math.ceil((activeUntil-Date.now())/1000))):15};
}

/* minimal-v3: cache bền qua các instance Netlify/Apps Script lạnh.
 * Actor đã xác thực từ sheet được CacheService giữ tối đa 5 phút (không
 * vượt hạn phiên); trạng thái kỳ kiểm tra giữ 15 giây khi chưa thi và tối
 * đa 60 giây khi đang thi. Hết TTL luôn đọc lại sheet, không cache lỗi. */
function aiSha256Hex_(value){
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(value||''),Utilities.Charset.UTF_8)
    .map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');
}
function aiVerifiedCacheGet_(key){
  try{const raw=CacheService.getScriptCache().get(key);return raw?JSON.parse(raw):null;}catch(e){return null;}
}
function aiVerifiedCachePut_(key,value,ttlSeconds){
  try{CacheService.getScriptCache().put(key,JSON.stringify(value),Math.max(1,Math.min(21600,ttlSeconds)));}catch(e){}
}
function aiVerifiedActorCacheKey_(token){return 'ai_actor_'+aiSha256Hex_(token).slice(0,48);}
function aiVerifiedExamCacheKey_(actorId){return 'ai_exam_'+aiSha256Hex_(actorId).slice(0,48);}
function aiVerifiedCachedActor_(token){
  if(!token)return null;
  const cached=aiVerifiedCacheGet_(aiVerifiedActorCacheKey_(token));
  if(!cached||!cached.id||Number(cached.sessionExpiresAt||0)<=Date.now()+5000)return null;
  if(cached.status!=='active'||cached.mustChangePassword)return null;
  return cached;
}
function aiVerifiedStoreActor_(token,actor){
  const ttl=Math.min(300,Math.floor((Number(actor.sessionExpiresAt||0)-Date.now())/1000));
  if(ttl>5)aiVerifiedCachePut_(aiVerifiedActorCacheKey_(token),actor,ttl);
}
function aiDocumentIndexCacheKey_(fileId,title){
  return 'ai_doc_'+aiSha256Hex_(String(fileId||'')+'\0'+foldText_(title||'')).slice(0,48);
}
function aiDocumentIndexCacheGet_(fileId,title){
  const key=aiDocumentIndexCacheKey_(fileId,title);
  const meta=aiVerifiedCacheGet_(key+'_meta');
  // Cache cũ chưa có metadata Kho tri thức: coi như miss để đọc lại sheet
  // (nguồn bền) rồi ghi cache mới, không trả metadata rỗng như đã đủ.
  if(!meta||meta.metadataVersion!==1||!meta.chunks||Number(meta.updatedAt||0)<Date.now()-7*86400000)return null;
  let text='';
  for(let i=0;i<meta.chunks;i++){
    const chunk=aiVerifiedCacheGet_(key+'_'+i);
    if(!chunk||typeof chunk.text!=='string')return null;
    text+=chunk.text;
  }
  if(text.length!==Number(meta.length)||aiSha256Hex_(text)!==meta.sha256)return null;
  const metadata=aiDocumentIndexMetadata_(meta.metadata||{source:meta.source,versionLabel:meta.versionLabel},text);
  return Object.assign({fileId:fileId,title:meta.title||title,text:text,updatedAt:meta.updatedAt,cached:true,
    knowledgeUnit:metadata.unit,knowledgeAudience:metadata.audience,aiChunkCount:metadata.chunkCount},metadata);
}

function aiDocumentIndexCachePut_(entry){
  const key=aiDocumentIndexCacheKey_(entry.fileId,entry.title);
  const text=String(entry.text||'');const chunks=[];
  for(let i=0;i<text.length;i+=12000)chunks.push(text.slice(i,i+12000));
  chunks.forEach(function(chunk,i){aiVerifiedCachePut_(key+'_'+i,{text:chunk},21600);});
  aiVerifiedCachePut_(key+'_meta',{title:entry.title,source:entry.source,versionLabel:entry.versionLabel,
    metadataVersion:1,metadata:aiDocumentIndexMetadata_(entry,text),
    chunks:chunks.length,length:text.length,sha256:aiSha256Hex_(text),updatedAt:entry.updatedAt||Date.now()},21600);
}

function aiDocumentIndexSheetExisting_(ss){return ss.getSheetByName('AI_LESSON_TEXT_INDEX');}

/* Kho tri thức: AI_LESSON_TEXT_INDEX append-only. 8 cột đầu giữ nguyên vị
 * trí/ngữ nghĩa cũ (cột status cũ vẫn 'status|extractorVersion' cho reader
 * cũ); 12 cột metadata nối tiếp chỉ được append khi header hiện tại là
 * exact prefix của schema mới. Header lạ/dài hơn schema thì fail-closed:
 * không ghi đè, không xóa dữ liệu cũ, TTL 7 ngày giữ nguyên. */
var AI_DOCUMENT_INDEX_HEADERS_=['fileId','sha256','recordId','title','fileExt','status','text','updatedAt',
  'sourceKind','status','checksum','extractorVersion','fileExt','chunkCount','unit','audience',
  'effectiveFrom','effectiveTo','versionLabel','source'];
function aiDocumentIndexText_(value,max){return String(value==null?'':value).trim().slice(0,max||200);}
function aiDocumentIndexDateText_(value){
  if(value instanceof Date&&isFinite(value.getTime()))return value.toISOString().slice(0,10);
  return aiDocumentIndexText_(value,32);
}
function aiDocumentIndexChunkCount_(value,text){
  var n=Math.floor(Number(value));
  if(isFinite(n)&&n>0)return Math.min(n,100000);
  var len=String(text||'').length;
  return len?Math.max(1,Math.ceil(len/12000)):0;
}
function aiDocumentIndexMetadata_(input,text){
  input=input||{};
  var kind=String(input.sourceKind||'');
  return{
    sourceKind:kind==='lesson'?'lesson':(kind==='legacy'?'legacy':''),
    status:aiDocumentIndexText_(input.status||'indexed',64)||'indexed',
    checksum:aiDocumentIndexText_(input.checksum||input.sha256,128),
    extractorVersion:aiDocumentIndexText_(input.extractorVersion,64),
    fileExt:aiDocumentIndexText_(input.fileExt,16).toLowerCase().replace(/^\./,''),
    chunkCount:aiDocumentIndexChunkCount_(input.chunkCount!=null?input.chunkCount:input.aiChunkCount,text),
    unit:aiDocumentIndexText_(input.unit||input.knowledgeUnit,200),
    audience:aiDocumentIndexText_(input.audience||input.knowledgeAudience,200),
    effectiveFrom:aiDocumentIndexDateText_(input.effectiveFrom),
    effectiveTo:aiDocumentIndexDateText_(input.effectiveTo),
    versionLabel:aiDocumentIndexText_(input.versionLabel||'Hiện hành',100)||'Hiện hành',
    source:aiDocumentIndexText_(input.source||'Tài liệu học tập',200)||'Tài liệu học tập'
  };
}
function aiDocumentIndexHeaderLength_(sheet){
  if(!sheet||sheet.getLastRow()<1)return 0;
  var width=Math.max(sheet.getLastColumn(),1);
  var header=sheet.getRange(1,1,1,width).getValues()[0]
    .map(function(x){return String(x==null?'':x).trim();});
  while(header.length&&header[header.length-1]==='')header.pop();
  if(!header.length){
    if(sheet.getLastRow()>1)
      throw new Error('AI_DOCUMENT_INDEX_SCHEMA_MISMATCH: Thiếu header chỉ mục tài liệu; đã chặn để không phá dữ liệu cũ.');
    return 0;
  }
  if(header.length>AI_DOCUMENT_INDEX_HEADERS_.length)
    throw new Error('AI_DOCUMENT_INDEX_SCHEMA_MISMATCH: Header chỉ mục tài liệu dài hơn schema append-only; đã chặn ghi.');
  for(var i=0;i<header.length;i++)
    if(header[i]!==AI_DOCUMENT_INDEX_HEADERS_[i])
      throw new Error('AI_DOCUMENT_INDEX_SCHEMA_MISMATCH: Header chỉ mục tài liệu không khớp exact-prefix schema append-only; đã chặn ghi.');
  return header.length;
}
function aiDocumentIndexEnsureSheet_(ss){
  var sheet=aiDocumentIndexSheetExisting_(ss);
  if(!sheet)sheet=ss.insertSheet('AI_LESSON_TEXT_INDEX');
  var current=aiDocumentIndexHeaderLength_(sheet);
  if(current<AI_DOCUMENT_INDEX_HEADERS_.length){
    if(sheet.getMaxColumns&&sheet.getMaxColumns()<AI_DOCUMENT_INDEX_HEADERS_.length)
      sheet.insertColumnsAfter(sheet.getMaxColumns(),AI_DOCUMENT_INDEX_HEADERS_.length-sheet.getMaxColumns());
    sheet.getRange(1,current+1,1,AI_DOCUMENT_INDEX_HEADERS_.length-current)
      .setValues([AI_DOCUMENT_INDEX_HEADERS_.slice(current)]);
    if(sheet.setFrozenRows)sheet.setFrozenRows(1);
  }
  return sheet;
}
function aiDocumentIndexEntryFromRow_(row,fileId,title){
  row=row||[];
  var text=String(row[6]||'');
  var metaParts=String(row[5]||'').split('|');
  var updatedAt=row[7] instanceof Date?row[7].getTime():Date.parse(String(row[7]||''));
  var metadata=aiDocumentIndexMetadata_({
    sourceKind:row[8],status:row[9]||metaParts[0]||'indexed',
    checksum:row[10]||row[1],extractorVersion:row[11]||metaParts[1]||'',
    fileExt:row[12]||row[4],chunkCount:row[13],unit:row[14],audience:row[15],
    effectiveFrom:row[16],effectiveTo:row[17],versionLabel:row[18],source:row[19]},text);
  return Object.assign({fileId:fileId||String(row[0]||''),recordId:String(row[2]||''),
    title:String(row[3]||title||''),text:text,updatedAt:updatedAt,
    knowledgeUnit:metadata.unit,knowledgeAudience:metadata.audience,
    aiChunkCount:metadata.chunkCount},metadata);
}
function aiDocumentIndexRowValues_(entry){
  var m=aiDocumentIndexMetadata_(entry,entry.text);
  return [entry.fileId,m.checksum,String(entry.recordId||''),entry.title,m.fileExt,
    m.status+'|'+m.extractorVersion,String(entry.text||''),
    new Date(entry.updatedAt||Date.now()).toISOString(),
    m.sourceKind,m.status,m.checksum,m.extractorVersion,m.fileExt,m.chunkCount,
    m.unit,m.audience,m.effectiveFrom,m.effectiveTo,m.versionLabel,m.source];
}
function aiDocumentIndexFindRow_(sheet,fileId){
  if(!sheet||sheet.getLastRow()<2)return 0;
  try{
    const found=sheet.getRange(2,1,sheet.getLastRow()-1,1)
      .createTextFinder(String(fileId)).matchEntireCell(true).findNext();
    return found?found.getRow():0;
  }catch(e){
    const values=sheet.getRange(2,1,sheet.getLastRow()-1,1).getValues();
    for(let i=0;i<values.length;i++)if(String(values[i][0])===String(fileId))return i+2;
    return 0;
  }
}
function aiCatalogVerifiedRow_(catalogUrl,fileId,title){
  const configured=String(SP.getProperty('AI_CATALOG_URL')||'').trim();
  const previewCatalog='https://script.google.com/macros/s/AKfycbwNiwcXOabEJQpfQ9XrTnfL5rolPg-Mq1wk-Gh4cUvEcVkAg25Be99YVyYfavsQgPz2/exec';
  const url=String(catalogUrl||'').trim();
  if(!url||(url!==configured&&url!==previewCatalog))throw new Error('AI_DOCUMENT_INDEX_CATALOG_NOT_ALLOWED');
  const sep=url.indexOf('?')>=0?'&':'?';
  const target=url+sep+'action=tailieu.danh-sach&payload='+encodeURIComponent(JSON.stringify({'tu-khoa':title||''}));
  const response=UrlFetchApp.fetch(target,{muteHttpExceptions:true});
  let data=null;try{data=JSON.parse(response.getContentText()||'{}');}catch(e){}
  const payload=data&&data.data?data.data:data;
  const rows=payload&&Array.isArray(payload.items)?payload.items:Array.isArray(payload)?payload:[];
  const row=rows.filter(function(x){
    return String(x.fileId||x.fileID||x.id||x.ID||'')===String(fileId)
      &&foldText_(x['tieu-de']||x.title||x.name||'')===foldText_(title||'');
  })[0];
  if(!row)throw new Error('AI_DOCUMENT_INDEX_CATALOG_MISMATCH');
  return row;
}
function actionAiDocumentIndexGet_(body){
  const startedAt=Date.now();
  let actor=aiVerifiedCachedActor_(body.token);
  const fileId=String(body.fileId||'').trim(),title=String(body.title||'').trim();
  if(!fileId||!title)throw new Error('Thiếu tài liệu cần đọc.');
  if(actor){
    const cached=aiDocumentIndexCacheGet_(fileId,title);
    if(cached)return j({ok:true,indexed:true,content:cached,timingsMs:{total:Date.now()-startedAt},cacheHit:true});
  }
  const ss=getOrCreateSpreadsheet_();
  if(!actor){actor=aiVerifiedActor_(ss,body.token);aiVerifiedStoreActor_(body.token,actor);}
  const sheet=aiDocumentIndexSheetExisting_(ss);
  if(sheet)aiDocumentIndexHeaderLength_(sheet);
  const rowIndex=aiDocumentIndexFindRow_(sheet,fileId);
  if(!rowIndex)return j({ok:true,indexed:false,timingsMs:{total:Date.now()-startedAt}});
  const width=Math.min(Math.max(sheet.getLastColumn(),8),AI_DOCUMENT_INDEX_HEADERS_.length);
  const row=sheet.getRange(rowIndex,1,1,width).getValues()[0];
  const entry=aiDocumentIndexEntryFromRow_(row,fileId,title);
  if(foldText_(row[3]||'')!==foldText_(title)||entry.text.trim().length<80
    ||!isFinite(entry.updatedAt)||entry.updatedAt<Date.now()-7*86400000)
    return j({ok:true,indexed:false,timingsMs:{total:Date.now()-startedAt}});
  aiDocumentIndexCachePut_(entry);
  return j({ok:true,indexed:true,content:entry,timingsMs:{total:Date.now()-startedAt},cacheHit:false});
}

function actionAiDocumentIndexPut_(body){
  const startedAt=Date.now();
  const fileId=String(body.fileId||'').trim(),title=String(body.title||'').trim();
  const text=String(body.text||'').slice(0,45000);
  if(!fileId||!title||text.trim().length<80)throw new Error('Nội dung index tài liệu không hợp lệ.');
  let actor=aiVerifiedCachedActor_(body.token);
  const ss=getOrCreateSpreadsheet_();
  if(!actor){actor=aiVerifiedActor_(ss,body.token);aiVerifiedStoreActor_(body.token,actor);}
  // Backend tự xác minh exact fileId: legacy theo catalog cho phép; bài
  // giảng theo file riêng tư thuộc đơn vị/người tải. Client không ghi text giả.
  if(['admin','leader','political_officer','instructor'].indexOf(actor.role)<0)
    throw new Error('DOCUMENT_LIBRARY_FORBIDDEN: Chỉ giáo viên/cán bộ quản lý mới lập chỉ mục tài liệu.');
  const sourceKind=['lesson','library'].indexOf(String(body.sourceKind||'legacy'))>=0?String(body.sourceKind):'legacy';
  let verifiedTitle=title,verifiedSource=String(body.source||'Tài liệu học tập'),
    verifiedVersion=String(body.versionLabel||'Hiện hành'),verifiedUnit='',verifiedFileExt='',
    verifiedAudience='',verifiedEffectiveFrom='',verifiedEffectiveTo='';
  if(sourceKind!=='legacy'){
    const file=DriveApp.getFileById(fileId);const folder=lessonFileFolder_();const meta=lessonFileAssertStored_(file,folder);
    if(actor.role!=='admin'&&canonicalUnitName_(actor.unit)!==canonicalUnitName_(meta.unit||'')&&String(meta.uploadedBy||'')!==actor.id)
      throw new Error('DOCUMENT_LIBRARY_FORBIDDEN: Tài liệu ngoài phạm vi đơn vị.');
    verifiedTitle=title||file.getName();
    verifiedUnit=String(meta.unit||'');verifiedFileExt=String(meta.fileExt||'');
    // Metadata Kho tri thức từ bài giảng đã lưu (nếu khớp file hiện hành)
    // chỉ bổ sung mặc định; xác minh file/đơn vị ở trên vẫn là cổng chính.
    if(String(body.recordId||'').trim()){
      try{
        const record=qualityRows_().filter(function(r){
          return r.id===String(body.recordId).trim()&&r.type===sourceKind
            &&String((r.payload||{}).fileId||'')===fileId;})[0];
        if(record){
          const p=record.payload||{};
          verifiedUnit=verifiedUnit||String(record.unit||'');
          verifiedAudience=String(p.knowledgeAudience||p.scope||p.audience||'');
          verifiedEffectiveFrom=String(p.effectiveFrom||'');
          verifiedEffectiveTo=String(p.effectiveTo||'');
          if(!body.source&&p.source)verifiedSource=String(p.source);
          if(!body.versionLabel&&p.versionLabel)verifiedVersion=String(p.versionLabel);
        }
      }catch(e){/* metadata bổ sung không chặn index đã xác minh file */}
    }
  }else{
    const catalogRow=aiCatalogVerifiedRow_(body.catalogUrl,fileId,title);
    verifiedTitle=String(catalogRow['tieu-de']||catalogRow.title||title);
    verifiedSource=String(catalogRow.source||catalogRow.nguon||catalogRow['chu-de']||verifiedSource);
    verifiedVersion=String(catalogRow.versionLabel||catalogRow.version||verifiedVersion);
    verifiedUnit=String(catalogRow.unit||catalogRow['don-vi']||'');
    verifiedAudience=String(catalogRow.audience||catalogRow['doi-tuong']||'');
    verifiedEffectiveFrom=String(catalogRow.effectiveFrom||catalogRow.validFrom||catalogRow['hieu-luc-tu']||'');
    verifiedEffectiveTo=String(catalogRow.effectiveTo||catalogRow.validTo||catalogRow['hieu-luc-den']||'');
    verifiedFileExt=String(catalogRow.fileExt||'');
  }
  const entry=Object.assign({fileId:fileId,recordId:String(body.recordId||''),
    title:verifiedTitle,text:text,updatedAt:Date.now()},
    aiDocumentIndexMetadata_({sourceKind:sourceKind,status:body.status,
      checksum:String(body.checksum||aiSha256Hex_(text)),
      extractorVersion:body.extractorVersion,
      fileExt:verifiedFileExt||body.fileExt||'pdf',
      chunkCount:body.chunkCount!=null?body.chunkCount:body.aiChunkCount,
      unit:verifiedUnit||body.unit||body.knowledgeUnit,
      audience:body.audience||body.knowledgeAudience||verifiedAudience,
      effectiveFrom:body.effectiveFrom||verifiedEffectiveFrom,
      effectiveTo:body.effectiveTo||verifiedEffectiveTo,
      versionLabel:verifiedVersion,source:verifiedSource},text));
  entry.knowledgeUnit=entry.unit;entry.knowledgeAudience=entry.audience;
  entry.aiChunkCount=entry.chunkCount;
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try{
    const sheet=aiDocumentIndexEnsureSheet_(ss);
    const values=aiDocumentIndexRowValues_(entry);
    const rowIndex=aiDocumentIndexFindRow_(sheet,fileId);
    if(rowIndex)sheet.getRange(rowIndex,1,1,values.length).setValues([values]);
    else sheet.appendRow(values);
  }finally{lock.releaseLock();}
  aiDocumentIndexCachePut_(entry);
  return j({ok:true,indexed:true,chunkCount:entry.chunkCount,
    metadata:aiDocumentIndexMetadata_(entry,text),
    timingsMs:{total:Date.now()-startedAt}});
}


function actionAiVerifiedContext_(body){
  const verifiedStartedAt=Date.now();
  const ctx0=body.context||{};
  const minimal=ctx0.minimal===true&&!ctx0.questionText&&!(Array.isArray(ctx0.wrongAnswers)&&ctx0.wrongAnswers.length);
  let actor=aiVerifiedCachedActor_(body.token);
  const actorCacheHit=Boolean(actor);
  let ss=null;
  if(!actor){
    ss=getOrCreateSpreadsheet_();
    actor=aiVerifiedActor_(ss,body.token);
    aiVerifiedStoreActor_(body.token,actor);
  }
  const actorMs=Date.now()-verifiedStartedAt;
  let examState=minimal?aiVerifiedCacheGet_(aiVerifiedExamCacheKey_(actor.id)):null;
  const examCacheHit=Boolean(examState&&typeof examState.active==='boolean');
  if(!examCacheHit){
    if(!ss)ss=getOrCreateSpreadsheet_();
    examState=aiVerifiedActiveOfficialExam_(ss,actor.id);
    if(minimal)aiVerifiedCachePut_(aiVerifiedExamCacheKey_(actor.id),examState,examState.ttlSeconds||15);
  }
  const activeOfficialExam=examState.active===true;
  const examMs=Date.now()-verifiedStartedAt-actorMs;
  // Câu chung/tài liệu không kèm câu sai chỉ cần xác thực phiên + kỳ kiểm
  // tra. Không đọc review pack/ngân hàng câu hỏi/attempt snapshot.
  if(minimal)return j({ok:true,activeOfficialExam:activeOfficialExam,wrongAnswers:[],correctAnswer:'',explanation:'',minimal:true,
    actorId:actor.id,actorRole:actor.role,actorUnit:actor.unit,verifiedContextVersion:'minimal-v3',timingsMs:{actor:actorMs,exam:examMs,total:Date.now()-verifiedStartedAt,actorCacheHit:actorCacheHit,examCacheHit:examCacheHit}});
  if(!ss)ss=getOrCreateSpreadsheet_();
  const reviewSheet=getOrCreateSheet_(PERSISTENCE_SHEETS_.reviews);
  const ownWrong=[];
  makeRowMap_(reviewSheet).rows.filter(function(r){return String(r.UserID)===actor.id;}).forEach(function(r){
    let answers=[];try{answers=JSON.parse(r.AnswersJSON||'[]');}catch(e){}
    (Array.isArray(answers)?answers:[]).filter(function(a){return a&&a.ok===false;}).forEach(function(a){
      ownWrong.push({questionText:String(a.qtext||a.questionText||''),chosenText:String(a.chosenText||''),
        correctText:String(a.correctText||''),explanation:String(a.explain||a.explanation||''),
        topicTitle:String(a.topic||a.topicTitle||'')});
    });
  });
  const norm=function(v){return String(v||'').trim().toLowerCase();};
  // Review packs are client-written (counts verified, per-answer text not):
  // never trust their correctText/explanation. Re-derive both from the
  // question bank; a wrong answer with no bank match loses its claimed
  // correct answer instead of being presented as recorded fact.
  const bankByText={};
  if(typeof assessmentQuestions_==='function'){
    assessmentQuestions_(null).forEach(function(q){bankByText[norm(q.questionText)]=q;});
  }
  ownWrong.forEach(function(w){
    const q=bankByText[norm(w.questionText)];
    const correct=q&&(q.correctAnswers||[]).map(function(i){return (q.options||[])[i];}).filter(Boolean);
    if(q&&correct&&correct.length){w.correctText=correct.join('; ');w.explanation=String(q.explanation||'');}
    else{w.correctText='';w.explanation='';}
  });
  const ctx=body.context||{};
  const wrongAnswers=(Array.isArray(ctx.wrongAnswers)?ctx.wrongAnswers:[]).slice(0,10).map(function(w){
    const match=ownWrong.filter(function(o){return norm(o.questionText)===norm(w.questionText);})[0];
    return match?match:{questionText:String(w.questionText||''),chosenText:String(w.chosenText||''),correctText:'',explanation:'',topicTitle:String(w.topicTitle||'')};
  });
  const questionMatch=ctx.questionText?ownWrong.filter(function(o){return norm(o.questionText)===norm(ctx.questionText);})[0]:null;
  return j({ok:true,activeOfficialExam:activeOfficialExam,wrongAnswers:wrongAnswers,
    correctAnswer:questionMatch?questionMatch.correctText:'',explanation:questionMatch?questionMatch.explanation:'',
    actorId:actor.id,actorRole:actor.role,actorUnit:actor.unit,verifiedContextVersion:'minimal-v3',timingsMs:{actor:actorMs,exam:examMs,total:Date.now()-verifiedStartedAt,actorCacheHit:actorCacheHit,examCacheHit:examCacheHit}});
}

function externalOfficialResult_(body){
  var attemptId=String(body.attemptId||'').trim();if(!attemptId)return null;
  var url='';try{url=String(SP.getProperty('KIEM_TRA_API_URL')||'').trim();}catch(e){}
  if(!url)url='https://script.google.com/macros/s/AKfycbw71CoTwRDRH19Rw8JEqj6sDMP_w9tlzLiLR6UrpVT_EE_ntZq5HZpAz0WFDLEyVRn7/exec';
  var response;try{response=UrlFetchApp.fetch(url,{method:'post',contentType:'text/plain;charset=utf-8',muteHttpExceptions:true,
    payload:JSON.stringify({action:'adminResults',token:body.token,attemptId:attemptId})});}catch(e){
    throw new Error('REMEDIATION_SOURCE_UNVERIFIED: Chưa xác minh được kết quả chính thức từ backend Kiểm tra.');}
  var data;try{data=JSON.parse(response.getContentText()||'{}');}catch(e){data={};}
  if(!data||data.ok!==true)throw new Error('REMEDIATION_SOURCE_UNVERIFIED: Chưa xác minh được kết quả chính thức từ backend Kiểm tra.');
  var rows=data.attempts||data.items||data.results||[];
  var row=(Array.isArray(rows)?rows:[]).filter(function(x){return String(x.attemptId||x.id||'')===attemptId;})[0];
  if(!row)return null;
  return{ResultID:attemptId,AttemptID:attemptId,UserID:String(row.userId||''),Username:String(row.username||''),
    ExamID:String(row.bankId||row.examId||''),AssessmentType:String(row.assessmentType||'official'),
    Score:Number(row.score10!=null?row.score10:row.score),Classification:String(row.classification||''),
    SubmittedAt:String(row.submittedAt||row.ts||''),BaselineAttemptID:String(row.baselineAttemptId||''),
    externalOfficial:true};
}
function actionRemedialAssign_(body,ip,ua){const actor=requireMilitiaScope_(body.token);const r=assessmentResult_(body.attemptId)||externalOfficialResult_(body);if(!r)throw new Error('Không tìm thấy kết quả.');const target=listAllUsers_().filter(function(u){return u.id===String(r.UserID)||(r.Username&&String(u.username||'').toLowerCase()===String(r.Username).toLowerCase());})[0];if(!target||!isMilitiaUser_(target))throw new Error('Ngoài phạm vi quản lý.');if(String(r.AssessmentType||'official')!=='official'||Number(r.Score)>=5)throw new Error('REMEDIATION_SOURCE_INVALID: Chỉ giao khắc phục từ kết quả kiểm tra chính thức chưa đạt.');const a=r.externalOfficial?{weakTopics:[],recommendations:[]}:assessmentAnalysis_(r);const topicId=String(body.topicId||(a.weakTopics[0]&&a.weakTopics[0].topicId)||'');
if(r.externalOfficial){const topicKnown=!!topicId&&(qualityRows_(false).some(function(x){return x.type==='lesson'&&x.payload&&(String(x.payload.topicId||'')===topicId||String(x.id)===topicId);})||assessmentQuestions_([topicId]).length>0);if(!topicKnown)throw new Error('Chuyên đề ôn tập liên kết không tồn tại.');}
else if(!a.weakTopics.some(function(x){return x.topicId===topicId;}))throw new Error('Chuyên đề không cần củng cố từ kết quả này.');const existing=assignmentParticipants_().filter(function(x){return x.assignedToUserId===target.id&&x.topicId===topicId&&x.sourceAttemptId===String(r.ResultID);})[0];if(existing)return j({ok:true,assignment:assignmentView_(existing),deduplicated:true,recommendations:a.recommendations});const now=nowISO(),id='AP_'+Utilities.getUuid().replace(/-/g,'').slice(0,16);const sh=assignmentParticipantSheet_(),hm=headerMap_(sh),row=new Array(sh.getLastColumn()).fill('');const vals={id:id,assignmentId:id,targetType:'topic',topicId:topicId,assignedToUserId:target.id,learnerName:target.fullName||'',assignedVillageId:target.villageId||'',assignedMilitiaCategory:target.militiaCategory||'',assignmentScope:'users',assignedBy:actor.id,required:true,deadline:String(body.deadline||''),participantStatus:'not_started',progressPercent:0,history:JSON.stringify([{action:'remedial_assigned',at:now,by:actor.id,sourceAttemptId:String(r.ResultID)}]),note:'Ôn tập củng cố sau kiểm tra',createdAt:now,updatedAt:now,version:1,sourceAttemptId:String(r.ResultID),remediation:true};Object.keys(vals).forEach(function(k){if(hm.map[k]!=null)row[hm.map[k]]=vals[k];});sh.appendRow(row);auditLog({user:actor,event:'remedial_assign',detail:{assignmentId:id,sourceAttemptId:String(r.ResultID)},ip:ip,ua:ua});return j({ok:true,assignment:assignmentView_(assignmentParticipants_().filter(function(x){return x.id===id;})[0]),recommendations:a.recommendations});}
function actionRemediationComparison_(body){const actor=requireActor_(body.token);const a=assignmentParticipants_().filter(function(x){return x.id===body.assignmentId;})[0];if(!a||!a.sourceAttemptId)throw new Error('Không tìm thấy nhiệm vụ ôn tập.');const manager=['admin','political_officer'].indexOf(actor.role)>=0;if(a.assignedToUserId!==actor.id&&!manager)throw new Error('Ngoài phạm vi truy cập.');const before=assessmentResult_(a.sourceAttemptId);const after=makeRowMap_(assessmentSheet_('assessment_results')).rows.filter(function(r){return String(r.RemediationAssignmentID)===a.id&&String(r.ResultID)!==String(a.sourceAttemptId)&&String(r.BaselineAttemptID||'')===String(a.sourceAttemptId)&&(['submitted','graded','reviewed'].indexOf(r.Status)>=0||(!r.Status&&String(r.GradedByBackend).toLowerCase()!=='false'))&&(r.AssessmentType||'official')==='official'&&isFinite(Number(r.Score));}).sort(function(x,y){return String(x.SubmittedAt).localeCompare(String(y.SubmittedAt));})[0];const distinct=!!(before&&after&&String(before.ResultID)!==String(after.ResultID));return j({ok:true,assignment:assignmentView_(a),comparison:{before:before?{attemptId:before.ResultID,score:Number(before.Score),classification:before.Classification,submittedAt:before.SubmittedAt}:null,after:after?{attemptId:after.ResultID,score:Number(after.Score),classification:after.Classification,submittedAt:after.SubmittedAt}:null,delta:distinct?Math.round((Number(after.Score)-Number(before.Score))*10)/10:null,historyPreserved:distinct}});}

function quizAttemptListMine_(user, payload){
  const items = makeRowMap_(getOrCreateSheet_(PERSISTENCE_SHEETS_.quizAttempts)).rows
    .filter(function(row){ return String(row.UserID) === user.id; })
    .sort(function(a, b){ return String(b.SubmittedAt).localeCompare(String(a.SubmittedAt)); })
    .slice(0, limit_(payload))
    .map(publicRow_);
  return { ok: true, items };
}

function reviewSave_(user, payload){
  const attemptId = requireText_(payload.attemptId || payload.AttemptID, 'attemptId', 300);
  const sourceType = validateEnum_(payload.sourceType || payload.SourceType, REVIEW_SOURCE_TYPES_, 'sourceType');
  const score = validateNumber_(payload.score, 'score', 0, 10);
  const total = validateNumber_(payload.total, 'total', 0, null);
  const correct = validateNumber_(payload.correct, 'correct', 0, null);
  const wrong = validateNumber_(payload.wrong, 'wrong', 0, null);
  const skip = validateNumber_(payload.skip || 0, 'skip', 0, null);
  if (correct + wrong + skip !== total) throw new Error('INVALID_REVIEW_COUNTS');
  if (!payload.submittedAt) throw new Error('REVIEW_REQUIRES_SUBMISSION');
  // Review pack is evidence only when it matches a backend-graded attempt/result.
  var verified=false;
  if(['practice','learningQuiz'].indexOf(sourceType)>=0){
    var quizSheet=getOrCreateSheet_(PERSISTENCE_SHEETS_.quizAttempts);
    verified=makeRowMap_(quizSheet).rows.some(function(r){
      return String(r.AttemptID)===attemptId&&String(r.UserID)===user.id&&
        Number(r.Score)===score&&Number(r.Total)===total&&Number(r.Correct)===correct&&
        Number(r.Wrong)===wrong&&Number(r.Skip||0)===skip;
    });
  }else if(typeof qbFindResult_==='function'){
    var result=qbFindResult_(attemptId);
    verified=!!result&&String(result.UserID)===user.id&&Number(result.Score)===score&&Number(result.Total)===total;
  }
  if(!verified)throw new Error('REVIEW_ATTEMPT_UNVERIFIED: Bài xem lại chưa khớp lượt làm đã được máy chủ chấm.');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getOrCreateSheet_(PERSISTENCE_SHEETS_.reviews);
    const map = makeRowMap_(sheet);
    const existing = findRowByKey_(map, { UserID: user.id, AttemptID: attemptId });
    const t = nowISO();
    const changes = {
      SourceType: sourceType,
      Title: String(payload.title || '').slice(0, 500),
      SubmittedAt: payload.submittedAt,
      Score: score,
      Total: total,
      Correct: correct,
      Wrong: wrong,
      Skip: skip,
      AnswersJSON: safeJsonStringify_(payload.answers || []),
      TopicID: String(payload.topicId || ''),
      LessonVersion: String(payload.lessonVersion || ''),
      UpdatedAt: t
    };
    if (existing) {
      if(String(existing.SourceType)!==sourceType||Number(existing.Score)!==score||Number(existing.Total)!==total||
         Number(existing.Correct)!==correct||Number(existing.Wrong)!==wrong||Number(existing.Skip||0)!==skip)
        throw new Error('REVIEW_PAYLOAD_CONFLICT: Cùng mã lượt nhưng nội dung xem lại khác; bản gốc được giữ nguyên.');
      return { ok: true, created: false, item: publicRow_(existing), idempotent:true };
    }
    const item = Object.assign({ ReviewID: persistenceId_('review'), AttemptID: attemptId, UserID: user.id, CreatedAt: t }, changes);
    writeObjectRow_(sheet, null, item);
    return { ok: true, created: true, item };
  } finally {
    lock.releaseLock();
  }
}

function reviewListMine_(user, payload){
  const items = makeRowMap_(getOrCreateSheet_(PERSISTENCE_SHEETS_.reviews)).rows
    .filter(function(row){ return String(row.UserID) === user.id && (!payload.sourceType || String(row.SourceType) === String(payload.sourceType)); })
    .sort(function(a, b){ return String(b.SubmittedAt).localeCompare(String(a.SubmittedAt)); })
    .slice(0, limit_(payload))
    .map(function(row){
      const item = publicRow_(row);
      try { item.answers = JSON.parse(String(item.AnswersJSON || '[]')); } catch (error) { item.answers = []; }
      delete item.AnswersJSON;
      return item;
    });
  return { ok: true, items };
}

function bookmarkList_(user, payload){
  const items = makeRowMap_(getOrCreateSheet_(PERSISTENCE_SHEETS_.bookmarks)).rows
    .filter(function(row){ return String(row.UserID) === user.id && toBoolean_(row.Active); })
    .sort(function(a, b){ return String(b.UpdatedAt).localeCompare(String(a.UpdatedAt)); })
    .slice(0, limit_(payload))
    .map(publicRow_);
  return { ok: true, items };
}

function bookmarkToggle_(user, payload){
  const resourceType = validateEnum_(payload.resourceType || payload.ResourceType, BOOKMARK_RESOURCE_TYPES_, 'resourceType');
  const resourceId = requireText_(payload.resourceId || payload.ResourceID, 'resourceId', 300);
  const desired = payload.active == null ? null : toBoolean_(payload.active);

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getOrCreateSheet_(PERSISTENCE_SHEETS_.bookmarks);
    const map = makeRowMap_(sheet);
    const existing = findRowByKey_(map, { UserID: user.id, ResourceType: resourceType, ResourceID: resourceId });
    const t = nowISO();
    if (existing) {
      const active = desired == null ? !toBoolean_(existing.Active) : desired;
      const changes = { Active: active, UpdatedAt: t };
      updateObjectRow_(sheet, existing._rowNumber, existing, changes);
      return { ok: true, created: false, item: publicRow_(Object.assign({}, existing, changes)) };
    }
    const item = {
      BookmarkID: persistenceId_('bookmark'),
      UserID: user.id,
      ResourceType: resourceType,
      ResourceID: resourceId,
      Active: desired == null ? true : desired,
      CreatedAt: t,
      UpdatedAt: t
    };
    writeObjectRow_(sheet, null, item);
    return { ok: true, created: true, item };
  } finally {
    lock.releaseLock();
  }
}

function adminLearningData_(user, payload){
  if(['admin','political_officer','instructor','leader'].indexOf(user.role)<0)throw new Error('FORBIDDEN');
  var users=listAllUsers_().filter(function(u){return canonicalUnitName_(u.organizationName||u.unit)==='Ban CHQS xã Yên Thế'||isMilitiaUser_(u);});
  var ids={};users.forEach(function(u){ids[u.id]=true;});
  var rows=function(sheet){return makeRowMap_(getOrCreateSheet_(sheet)).rows.filter(function(r){return ids[String(r.UserID)];}).map(publicRow_);};
  return{ok:true,progress:rows(PERSISTENCE_SHEETS_.progress),quizAttempts:rows(PERSISTENCE_SHEETS_.quizAttempts),reviews:rows(PERSISTENCE_SHEETS_.reviews)};
}
function handlePersistenceAction_(action, event){
  try {
    const payload = parseJsonPayload_(event);
    if (action === 'persistence.health') {
      const ready = persistenceSheetsReady_();
      return j({
        ok: true,
        environment: 'test',
        service: 'persistence',
        supportsPersistence: true,
        apiVersion: PERSISTENCE_API_VERSION_,
        schemaVersion: PERSISTENCE_SCHEMA_VERSION_,
        build: WP06_VERIFY_BUILD_,
        version: WP06_VERIFY_BUILD_,
        persistenceBuild: PERSISTENCE_BUILD_,
        verifyActions: WP06_VERIFY_ACTIONS_,
        sheetsReady: ready,
        actions: PERSISTENCE_ACTIONS_,
        migration: PERSISTENCE_MIGRATION_,
        time: nowISO()
      });
    }

    const user = requireAuthUser_(event, payload);
    const handlers = {
      'progress.get': progressGet_,
      'progress.upsert': progressUpsert_,
      'quizattempt.save': quizAttemptSave_,
      'quizattempt.listmine': quizAttemptListMine_,
      'review.save': reviewSave_,
      'review.listmine': reviewListMine_,
      'bookmark.list': bookmarkList_,
      'bookmark.toggle': bookmarkToggle_,
      'persistence.adminlearningdata': adminLearningData_
    };
    if (!handlers[action]) throw new Error('UNKNOWN_PERSISTENCE_ACTION');
    return j(handlers[action](user, payload));
  } catch (error) {
    const raw = String(error && error.message || 'PERSISTENCE_ERROR');
    const code = (raw.match(/^([A-Z][A-Z0-9_]{2,})(?::|$)/) || [])[1] || raw;
    const allowed = [
      'AUTH_REQUIRED','INVALID_SESSION','ACCOUNT_NOT_ACTIVE','MUST_CHANGE_PASSWORD','AUTH_ADAPTER_NOT_CONFIGURED','INVALID_REQUEST_JSON','INVALID_JSON_DATA',
      'PAYLOAD_TOO_LARGE','ATTEMPT_ID_CONFLICT','ATTEMPT_PAYLOAD_CONFLICT','COMPLETION_EVIDENCE_MISSING',
      'ASSIGNMENT_OUT_OF_SCOPE','QUESTION_NOT_FOUND','NO_QUESTIONS','INVALID_ATTEMPT_COUNTS','INVALID_REVIEW_COUNTS',
      'REVIEW_REQUIRES_SUBMISSION','UNKNOWN_PERSISTENCE_ACTION'
    ];
    const safe = allowed.indexOf(code) >= 0 || /^INVALID_[A-Z_]+$/.test(code) ? code : 'PERSISTENCE_ERROR';
    return j({ ok: false, error: safe, code: safe });
  }
}

function isPersistenceAction_(action) {
  const a = String(action || '').toLowerCase();

  return (
    a === 'persistence.health' ||
    a === 'progress.get' ||
    a === 'progress.upsert' ||
    a === 'quizattempt.save' ||
    a === 'quizattempt.listmine' ||
    a === 'review.save' ||
    a === 'review.listmine' ||
    a === 'bookmark.list' ||
    a === 'bookmark.toggle' ||
    a === 'persistence.adminlearningdata'
  );
}

function isAnalyticsAction_(action) {
  const a = String(action || '').toLowerCase();

  return (
    a === 'analytics.health' ||
    a === 'analytics.event.log' ||
    a === 'analytics.events.mine' ||
    a === 'analytics.events.adminlist' ||
    a === 'analytics.summary.admin' ||
    a === 'analytics.summary.user' ||
    a === 'analytics.summary.unit' ||
    a === 'analytics.peqi.user' ||
    a === 'analytics.peqi.unit'
  );
}

/* ---------- HTTP ---------- */
function doGetLegacy_(e){
  const st = ensureTablesLegacy_();
  const action = String(e && e.parameter && e.parameter.action || '').toLowerCase();

  if (isAnalyticsAction_(action)) {
    return handleAnalyticsAction_(action, e);
  }

  if (isPersistenceAction_(action)) {
    return handlePersistenceAction_(action, e);
  }

  if (e.parameter && e.parameter.ping === '1') {
    return j(wp06VerifyPing_());
  }

  if (e.parameter && e.parameter.status === '1') {
    return j({ ok: true, app: 'PTKV3_AUTH', counts: st.counts, createdOrFixed: st.createdOrFixed });
  }

  return j(Object.assign(wp06VerifyPing_(), { message: 'PTKV3 AUTH API' }));
}

function doPostLegacy_(e){
  ensureTablesLegacy_();
  try {
    const ip = e && e.parameter ? e.parameter.ip || '' : '';
    const ua = e && e.parameter ? e.parameter.ua || '' : '';
    const body = parseBody_(e);
    const action = String((e && e.parameter && e.parameter.action) || body.action || '').toLowerCase();

    if (isAnalyticsAction_(action)) {
      return handleAnalyticsAction_(action, e);
    }

    if (isPersistenceAction_(action)) {
      return handlePersistenceAction_(action, e);
    }

    if (action === 'register') {
      const { name, username, unit, password } = body;
      const user = insertUserLegacy_({ name, username, unit, password });
      auditLog({ user: { id: user.id, username: user.username }, event: 'register', detail: { unit }, ip, ua });
      return j({ ok: true, user });
    }

    if (action === 'login') {
      const { username, password } = body;
      const found = findUserByUsernameLegacy_(username);
      if (!found) {
        auditLog({ user: { username }, event: 'login_fail', detail: { reason: 'not_found' }, ip, ua });
        return j({ ok: false, error: 'Tài khoản hoặc mật khẩu không đúng.' });
      }
      const u = found.data;
      if (u.status !== 'active') {
        auditLog({ user: u, event: 'login_fail', detail: { reason: 'locked' }, ip, ua });
        return j({ ok: false, error: 'Tài khoản đang bị khóa.' });
      }
      if (!verifyPassword(u, password)) {
        auditLog({ user: u, event: 'login_fail', detail: { reason: 'bad_password' }, ip, ua });
        return j({ ok: false, error: 'Tài khoản hoặc mật khẩu không đúng.' });
      }
      const sess = createSession(u.id, ip, ua);
      auditLog({ user: u, event: 'login_ok', detail: {}, ip, ua });
      return j({
        ok: true,
        token: sess.token,
        expire: sess.expire,
        user: { id: u.id, name: u.name, username: u.username, unit: u.unit, role: u.role, status: u.status }
      });
    }

    if (action === 'me') {
      const token = String((e.parameter && e.parameter.token) || body.token || '').trim();
      const user = getUserByTokenLegacy_(token);
      if (!user) return j({ ok: false, error: 'Phiên hết hạn hoặc không hợp lệ.' });
      return j({ ok: true, user: { id: user.id, name: user.name, username: user.username, unit: user.unit, role: user.role, status: user.status } });
    }

    if (action === 'log') {
      const token = String((e.parameter && e.parameter.token) || body.token || '').trim();
      const user = getUserByTokenLegacy_(token);
      const { event, detail } = body;
      auditLog({ user, event, detail, ip, ua });
      return j({ ok: true });
    }

    if (action === 'admin_set_role' || action === 'admin_set_status') {
      const token = String((e.parameter && e.parameter.token) || body.token || '').trim();
      const admin = getUserByTokenLegacy_(token);
      if (!admin || (['admin','chi-huy','political_officer','leader'].indexOf(String(admin.role || '').toLowerCase()) < 0)) return j({ ok: false, error: 'Không đủ quyền.' });
      const targetUsername = body.username;
      const found = findUserByUsernameLegacy_(targetUsername);
      if (!found) return j({ ok: false, error: 'Không tìm thấy người dùng.' });
      if (action === 'admin_set_role') {
        updateUserRowLegacy_(found.rowIndex, { role: body.role });
        auditLog({ user: admin, event: 'admin_set_role', detail: { username: targetUsername, role: body.role }, ip, ua });
      } else {
        updateUserRowLegacy_(found.rowIndex, { status: body.status });
        auditLog({ user: admin, event: 'admin_set_status', detail: { username: targetUsername, status: body.status }, ip, ua });
      }
      return j({ ok: true });
    }

    if (action === 'admin_list_users') {
      const token = String((e.parameter && e.parameter.token) || body.token || '').trim();
      const admin = getUserByTokenLegacy_(token);
      if (!admin || (['admin','chi-huy','political_officer','leader'].indexOf(String(admin.role || '').toLowerCase()) < 0)) return j({ ok: false, error: 'Không đủ quyền.' });
      const sh = getSheetLegacy_(CONFIG.SHEET_USERS);
      const rng = sh.getDataRange().getValues();
      const h = rng[0];
      const ix = {
        id: h.indexOf('ID'),
        name: h.indexOf('Họ và tên'),
        user: h.indexOf('Tài khoản'),
        unit: h.indexOf('Đơn vị'),
        role: h.indexOf('Vai trò'),
        status: h.indexOf('Trạng thái'),
        created: h.indexOf('Ngày tạo'),
        updated: h.indexOf('Cập nhật')
      };
      const out = [];
      for (let i = 1; i < rng.length; i++) {
        const r = rng[i];
        out.push({ id: r[ix.id], name: r[ix.name], username: r[ix.user], unit: r[ix.unit], role: r[ix.role], status: r[ix.status], created: r[ix.created], updated: r[ix.updated] });
      }
      return j({ ok: true, users: out });
    }

    if (action === 'admin_list_audit') {
      const token = String((e.parameter && e.parameter.token) || body.token || '').trim();
      const admin = getUserByTokenLegacy_(token);
      if (!admin || (['admin','chi-huy','political_officer','leader'].indexOf(String(admin.role || '').toLowerCase()) < 0)) return j({ ok: false, error: 'Không đủ quyền.' });
      const sh = getSheetLegacy_(CONFIG.SHEET_AUDIT);
      const rows = Math.min(sh.getLastRow(), 1000);
      const rng = sh.getRange(1, 1, rows, sh.getLastColumn()).getValues();
      const h = rng[0];
      const ix = { t: h.indexOf('Thời điểm'), uid: h.indexOf('UserID'), acc: h.indexOf('Tài khoản'), ev: h.indexOf('Sự kiện'), det: h.indexOf('Chi tiết JSON'), ip: h.indexOf('IP'), ua: h.indexOf('UA') };
      const out = [];
      for (let i = 1; i < rng.length; i++) {
        const r = rng[i];
        out.push({ time: r[ix.t], userId: r[ix.uid], username: r[ix.acc], event: r[ix.ev], detail: r[ix.det], ip: r[ix.ip], ua: r[ix.ua] });
      }
      return j({ ok: true, events: out });
    }

    return j({ ok: false, error: 'Hành động không được hỗ trợ.' });
  } catch (err) {
    return j({ ok: false, error: String(err && err.message || err) });
  }
}

const ANALYTICS_SHEET_ = "learning_events";
const ANALYTICS_API_VERSION_ = 1;
const ANALYTICS_SCHEMA_VERSION_ = 1;
const ANALYTICS_BUILD_ = "7.3-analytics-rc1";
const ANALYTICS_HEADERS_ = [
  "EventID","UserID","Username","FullName","Unit","Role","EventType","ResourceType","ResourceID","ResourceTitle",
  "Category","Score","ProgressPercent","DurationSeconds","Status","MetadataJSON","CreatedAt","ClientTime","SessionID","Device","AppVersion"
];
const ANALYTICS_ACTIONS_ = [
  "analytics.health","analytics.event.log","analytics.events.mine","analytics.events.adminList",
  "analytics.summary.admin","analytics.summary.user","analytics.summary.unit","analytics.peqi.user","analytics.peqi.unit"
];
const ANALYTICS_EVENT_TYPES_ = [
  "LOGIN","LOGOUT","APP_OPEN","TAB_OPEN","OPEN_TOPIC","OPEN_DOCUMENT","READ_PROGRESS","MARK_COMPLETE",
  "BOOKMARK_ADD","BOOKMARK_REMOVE","QUIZ_START","QUIZ_SUBMIT","REVIEW_OPEN","REVIEW_COMPLETE",
  "NEWS_VIEW","AI_OPEN","AI_PROMPT","AI_RESPONSE","PROFILE_OPEN","RESULTS_OPEN","ADMIN_OPEN","ADMIN_VIEW_USER","ADMIN_VIEW_REPORT"
];

function analyticsNowIso_() { return new Date().toISOString(); }
function analyticsJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function analyticsSafeJson_(value) {
  try { return JSON.stringify(value == null ? {} : value).slice(0, 5000); } catch (err) { return "{}"; }
}
function analyticsPayload_(e) {
  var params = e && e.parameter ? e.parameter : {};
  var raw = e && e.postData && e.postData.contents ? e.postData.contents : "{}";
  var body = {};
  try { body = JSON.parse(raw || "{}"); } catch (err) { body = {}; }
  return Object.assign({}, params, body);
}
function analyticsSheet_() { return getOrCreateSheet_(ANALYTICS_SHEET_); }
var ANALYTICS_DIRECTORY_CACHE_ = null;
function analyticsDirectory_() {
  if (ANALYTICS_DIRECTORY_CACHE_) return ANALYTICS_DIRECTORY_CACHE_;
  var directory = {};
  try { listAllUsers_().forEach(function(u){ directory[String(u.id)]=u; if(u.username) directory[String(u.username)]=u; }); } catch(e) {}
  ANALYTICS_DIRECTORY_CACHE_ = directory;
  return directory;
}
function analyticsRows_() {
  var sheet = analyticsSheet_(), lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var headers = sheet.getRange(1,1,1,lastCol).getValues()[0].map(function(h){return String(h||"").trim();});
  var needed = ["EventID","UserID","Username","FullName","Unit","Role","EventType","ResourceType","ResourceID","ResourceTitle","Category","Score","ProgressPercent","Status","CreatedAt"];
  var idx = {}; needed.forEach(function(h){ idx[h]=headers.indexOf(h); });
  var width = Math.max.apply(null, needed.map(function(h){ return idx[h] + 1; }).concat([1]));
  // Đọc toàn bộ bảng theo lô 1000 dòng: không cắt âm thầm ở 2000 dòng
  // cuối (thống kê kỳ dài phải đầy đủ); phân trang ở tầng API trả về.
  var out = [];
  for (var start = 2; start <= lastRow; start += 1000) {
    var count = Math.min(1000, lastRow - start + 1);
    sheet.getRange(start,1,count,Math.min(lastCol,width)).getValues().forEach(function(row){
      var o={}; needed.forEach(function(h){ o[h]=idx[h]>=0?row[idx[h]]:""; });
      if (o.EventID || o.CreatedAt) out.push(o);
    });
  }
  return out;
}
function analyticsRequireUser_(event, payload) {
  return requireAuthUser_(event, payload);
}
function analyticsIsAdmin_(user) {
  var role = String(user.role || user.Role || "").toLowerCase();
  return ["admin","chi-huy","chỉ huy","political_officer","officer","instructor","leader","commander","lanh_dao"].indexOf(role) >= 0;
}
function analyticsAssertAdmin_(user) {
  if (!analyticsIsAdmin_(user)) throw new Error("FORBIDDEN");
}
function analyticsLimit_(value, fallback, max) {
  var n = Number(value || fallback);
  if (!isFinite(n) || n <= 0) n = fallback;
  return Math.min(n, max);
}
function analyticsEventId_() {
  return "event_" + Utilities.getUuid();
}
function analyticsUserField_(user, names) {
  for (var i = 0; i < names.length; i++) {
    if (user && user[names[i]] != null && String(user[names[i]]).trim()) return String(user[names[i]]).trim();
  }
  return "";
}
function analyticsEventMatchesRange_(row, range) {
  if (!range || range === "all") return true;
  var created = Date.parse(row.CreatedAt || row.createdAt || "");
  if (!created) return false;
  var days = range === "today" ? 1 : range === "30d" ? 30 : 7;
  return created >= Date.now() - days * 24 * 60 * 60 * 1000;
}
function analyticsInPeriod_(row, payload) {
  var from = Date.parse(payload.from || ""), to = Date.parse(payload.to || "");
  if (!isFinite(from) && !isFinite(to)) return analyticsEventMatchesRange_(row, payload.range || "7d");
  var created = Date.parse(row.CreatedAt || row.createdAt || "");
  if (!created) return false;
  return (!isFinite(from) || created >= from) && (!isFinite(to) || created < to);
}
function analyticsSortRows_(rows) {
  return rows.sort(function(a,b){
    var d = Date.parse(b.CreatedAt || "") - Date.parse(a.CreatedAt || "");
    return d || String(b.EventID || "").localeCompare(String(a.EventID || ""));
  });
}
function analyticsFilteredRows_(rows, payload) {
  var unit = String(payload.unit || "").toLowerCase();
  var eventType = String(payload.eventType || "");
  var query = String(payload.query || "").toLowerCase();
  var userId = String(payload.userId || "");
  return analyticsSortRows_(rows
    .filter(function(row) { return analyticsInPeriod_(row, payload); })
    .filter(function(row) { return !unit || String(row.Unit || "").toLowerCase().indexOf(unit) >= 0; })
    .filter(function(row) { return !eventType || String(row.EventType || "") === eventType; })
    .filter(function(row) { return !userId || String(row.UserID || "") === userId; })
    .filter(function(row) {
      if (!query) return true;
      return [row.Username,row.FullName,row.Unit,row.ResourceTitle,row.EventType].join(" ").toLowerCase().indexOf(query) >= 0;
    }));
}
function analyticsPage_(rows, payload, adminMode) {
  // Phân trang cursor ổn định (CreatedAt desc, EventID desc): mỗi trang
  // tối đa 500/200, trả total + hasNext + nextCursor để client lấy đủ
  // kỳ, không cắt âm thầm. Cursor sai định dạng -> lỗi rõ, không trả
  // trang đầu như thể đầy đủ.
  if (payload.all === true || payload.all === 'true') {
    return { items: rows.slice(), total: rows.length, pageSize: rows.length, hasNext: false, nextCursor: null, complete: true };
  }
  var pageSize = analyticsLimit_(payload.pageSize || payload.limit, 100, adminMode ? 500 : 200);
  var start = 0;
  if (payload.cursor) {
    var parts = String(payload.cursor).split("|");
    var cursorTime = Number(parts[0]), cursorId = parts.slice(1).join("|");
    if (!isFinite(cursorTime) || !cursorId) throw new Error("INVALID_CURSOR");
    start = rows.findIndex(function(r){
      var t = Date.parse(r.CreatedAt || "") || 0;
      return t < cursorTime || (t === cursorTime && String(r.EventID || "") < cursorId);
    });
    if (start < 0) start = rows.length;
  }
  var items = rows.slice(start, start + pageSize);
  var hasNext = start + items.length < rows.length;
  var last = items[items.length - 1];
  return { items: items, total: rows.length, pageSize: pageSize, hasNext: hasNext,
    nextCursor: hasNext && last ? String(Date.parse(last.CreatedAt || "") || 0) + "|" + String(last.EventID || "") : null,
    complete: !hasNext };
}
function analyticsFilterRows_(rows, payload, adminMode) {
  var limit = analyticsLimit_(payload.limit, 100, adminMode ? 500 : 200);
  var unit = String(payload.unit || "").toLowerCase();
  var eventType = String(payload.eventType || "");
  var query = String(payload.query || "").toLowerCase();
  var userId = String(payload.userId || "");
  return rows
    .filter(function(row) { return analyticsInPeriod_(row, payload); })
    .filter(function(row) { return !unit || String(row.Unit || "").toLowerCase().indexOf(unit) >= 0; })
    .filter(function(row) { return !eventType || String(row.EventType || "") === eventType; })
    .filter(function(row) { return !userId || String(row.UserID || "") === userId; })
    .filter(function(row) {
      if (!query) return true;
      return [row.Username,row.FullName,row.Unit,row.ResourceTitle,row.EventType].join(" ").toLowerCase().indexOf(query) >= 0;
    })
    .sort(function(a,b) { var d = Date.parse(b.CreatedAt || "") - Date.parse(a.CreatedAt || ""); return d || String(b.EventID || "").localeCompare(String(a.EventID || "")); })
    .slice(0, limit);
}
function analyticsSanitizeMetadata_(eventType, metadata) {
  var meta = metadata && typeof metadata === "object" ? Object.assign({}, metadata) : {};
  if (eventType === "AI_PROMPT" || eventType === "AI_RESPONSE") {
    delete meta.prompt; delete meta.question; delete meta.answer; delete meta.response; delete meta.content;
  }
  return meta;
}
function analyticsHealth_() {
  analyticsSheet_();
  return analyticsJson_({
    ok: true,
    environment: "test",
    service: "analytics",
    supportsAnalytics: true,
    apiVersion: ANALYTICS_API_VERSION_,
    schemaVersion: ANALYTICS_SCHEMA_VERSION_,
    build: WP06_VERIFY_BUILD_,
    version: WP06_VERIFY_BUILD_,
    analyticsBuild: ANALYTICS_BUILD_,
    verifyActions: WP06_VERIFY_ACTIONS_,
    sheetsReady: true,
    actions: ANALYTICS_ACTIONS_,
    eventTypes: ANALYTICS_EVENT_TYPES_,
    time: analyticsNowIso_()
  });
}
function analyticsFindEventRow_(sheet, eventId) {
  if (sheet.getLastRow() < 2) return 0;
  try {
    var found = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
      .createTextFinder(String(eventId)).matchEntireCell(true).findNext();
    return found ? found.getRow() : 0;
  } catch (e) { return 0; }
}
function analyticsEventLog_(user, payload) {
  var eventType = String(payload.eventType || "");
  if (ANALYTICS_EVENT_TYPES_.indexOf(eventType) < 0) throw new Error("INVALID_EVENT_TYPE");
  var eventId = String(payload.eventId || analyticsEventId_());
  var sheet = analyticsSheet_();
  var existingRow = analyticsFindEventRow_(sheet, eventId);
  if (existingRow) return { ok: true, created: false, item: { eventId: eventId } };
  var meta = analyticsSanitizeMetadata_(eventType, payload.metadata);
  var row = {
    EventID: eventId,
    UserID: analyticsUserField_(user, ["id","userId","UserID","ID"]),
    Username: analyticsUserField_(user, ["username","Username","account","email"]),
    FullName: analyticsUserField_(user, ["fullName","name","FullName","Name"]),
    Unit: analyticsUserField_(user, ["unit","unitId","organizationName","Unit","Đơn vị"]),
    Role: analyticsUserField_(user, ["role","Role"]),
    EventType: eventType,
    ResourceType: String(payload.resourceType || ""),
    ResourceID: String(payload.resourceId || ""),
    ResourceTitle: String(payload.resourceTitle || "").slice(0, 300),
    Category: String(payload.category || ""),
    Score: payload.score == null ? "" : Number(payload.score),
    ProgressPercent: payload.progressPercent == null ? "" : Number(payload.progressPercent),
    DurationSeconds: payload.durationSeconds == null ? "" : Number(payload.durationSeconds),
    Status: String(payload.status || ""),
    MetadataJSON: analyticsSafeJson_(meta),
    CreatedAt: analyticsNowIso_(),
    ClientTime: String(payload.clientTime || ""),
    SessionID: String(payload.sessionId || ""),
    Device: String(payload.device || "web"),
    AppVersion: String(payload.appVersion || "ptkv-static")
  };
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    sheet.appendRow(ANALYTICS_HEADERS_.map(function(h) { return row[h] == null ? "" : row[h]; }));
  } finally {
    lock.releaseLock();
  }
  return { ok: true, created: true, item: row };
}
function analyticsEventsMine_(user, payload) {
  var userId = analyticsUserField_(user, ["id","userId","UserID","ID"]);
  var page = analyticsPage_(analyticsFilteredRows_(analyticsRows_(), Object.assign({}, payload, { userId: userId })), payload, false);
  page.items = page.items.map(analyticsPublicEvent_);
  return Object.assign({ ok: true }, page);
}
function analyticsEventsAdminList_(user, payload) {
  analyticsAssertAdmin_(user);
  var page = analyticsPage_(analyticsFilteredRows_(analyticsRows_(), payload), payload, true);
  page.items = page.items.map(analyticsPublicEvent_);
  return Object.assign({ ok: true }, page);
}
function analyticsPublicEvent_(r){var known={};if(!(r.FullName&&r.Unit)){var directory=analyticsDirectory_();known=directory[String(r.UserID||"")]||directory[String(r.Username||"")]||{};}return{eventId:r.EventID,userId:known.id||r.UserID,username:known.username||r.Username,fullName:known.fullName||known.name||r.FullName,unit:known.organizationName||known.unit||r.Unit,role:known.role||r.Role,eventType:r.EventType,resourceType:r.ResourceType,resourceId:r.ResourceID,resourceTitle:r.ResourceTitle,category:r.Category,score:(r.Score===""||!isFinite(Number(r.Score)))?undefined:Number(r.Score),progressPercent:(r.ProgressPercent===""||!isFinite(Number(r.ProgressPercent)))?undefined:Number(r.ProgressPercent),status:r.Status,createdAt:r.CreatedAt};}
function analyticsSummarize_(rows) {
  var users = {};
  var units = {};
  var todayRows = rows.filter(function(r) { return analyticsEventMatchesRange_(r, "today"); });
  var practiceSeen = {};
  var practiceRows = rows.filter(function(r) {
    if (r.EventType !== "QUIZ_SUBMIT" || r.Score === "" || !isFinite(Number(r.Score)) || Number(r.Score) < 0 || Number(r.Score) > 10) return false;
    var k = String(r.EventID || "").indexOf("quiz_") === 0 ? String(r.EventID) : [r.UserID || r.Username || "", r.ResourceID || "", r.Score, String(r.CreatedAt || "").slice(0, 16)].join(":");
    if (practiceSeen[k]) return false; practiceSeen[k] = true; return true;
  });
  rows.forEach(function(r) {
    var uid = String(r.UserID || "");
    if (uid) users[uid] = true;
    var unit = String(r.Unit || "Chưa xác định");
    units[unit] = units[unit] || { unit: unit, usersMap: {}, activeUsersMap: {}, completed: 0, scoreTotal: 0, scoreCount: 0, quizAttempts: 0 };
    if (uid) units[unit].usersMap[uid] = true;
    if (analyticsEventMatchesRange_(r, "7d") && uid) units[unit].activeUsersMap[uid] = true;
    if (r.EventType === "MARK_COMPLETE") units[unit].completed++;
    // unit practice totals filled from practiceRows below
  });
  practiceRows.forEach(function(r) { var unit = String(r.Unit || "Chưa xác định"); units[unit] = units[unit] || { unit: unit, usersMap: {}, activeUsersMap: {}, completed: 0, scoreTotal: 0, scoreCount: 0, quizAttempts: 0 }; units[unit].quizAttempts++; units[unit].scoreTotal += Number(r.Score); units[unit].scoreCount++; });
  var quizRows = practiceRows;
  var averageScore = practiceRows.length ? practiceRows.reduce(function(s,r){return s+Number(r.Score);},0) / practiceRows.length : null;
  return {
    totalUsers: Object.keys(users).length,
    activeToday: Object.keys(todayRows.reduce(function(m,r){ if(r.UserID) m[r.UserID]=true; return m; }, {})).length,
    loggedInToday: Object.keys(todayRows.filter(function(r){return r.EventType === "LOGIN";}).reduce(function(m,r){var k=String(r.UserID||r.Username||"");if(k)m[k]=true;return m;},{})).length,
    loginEventsToday: todayRows.filter(function(r){return r.EventType === "LOGIN";}).length,
    learningToday: todayRows.filter(function(r){return ["OPEN_TOPIC","READ_PROGRESS","MARK_COMPLETE","QUIZ_SUBMIT"].indexOf(r.EventType)>=0;}).length,
    completedTopics: rows.filter(function(r){return r.EventType === "MARK_COMPLETE";}).length,
    quizSubmissions: quizRows.length,
    averageScore: averageScore,
    weakLearners: Object.keys(practiceRows.filter(function(r){return Number(r.Score)<6;}).reduce(function(m,r){if(r.UserID)m[r.UserID]=true;return m;},{})).length,
    units: Object.keys(units).map(function(k) {
      var u = units[k];
      return {
        unit: u.unit,
        users: Object.keys(u.usersMap).length,
        activeUsers: Object.keys(u.activeUsersMap).length,
        completionRate: null,
        averageScore: u.scoreCount ? u.scoreTotal / u.scoreCount : null,
        scoreCount: u.scoreCount
      };
    }),
    recentEvents: rows.slice().sort(function(a,b){return Date.parse(b.CreatedAt||"")-Date.parse(a.CreatedAt||"");}).slice(0,30).map(analyticsPublicEvent_)
  };
}
function analyticsSummaryAdmin_(user, payload) {
  analyticsAssertAdmin_(user);
  return { ok: true, data: analyticsSummarize_(analyticsFilteredRows_(analyticsRows_(), payload)) };
}
function analyticsSummaryUser_(user, payload) {
  analyticsAssertAdmin_(user);
  var rows = analyticsFilteredRows_(analyticsRows_(), { userId: payload.userId, range: payload.range || "30d", from: payload.from, to: payload.to });
  return { ok: true, data: analyticsSummarize_(rows) };
}
function analyticsSummaryUnit_(user, payload) {
  analyticsAssertAdmin_(user);
  var rows = analyticsFilteredRows_(analyticsRows_(), { unit: payload.unit, range: payload.range || "30d", from: payload.from, to: payload.to });
  return { ok: true, data: analyticsSummarize_(rows) };
}
function analyticsPeqiFromRows_(rows) {
  var summary = analyticsSummarize_(rows);
  var completion = Math.min(100, (summary.completedTopics || 0) * 20);
  var score = Math.min(100, (summary.averageScore || 0) * 10);
  var consistency = Math.min(100, (summary.activeToday || 0) * 25);
  var review = Math.min(100, rows.filter(function(r){return r.EventType.indexOf("REVIEW") === 0;}).length * 20);
  var ai = Math.min(100, rows.filter(function(r){return r.EventType.indexOf("AI_") === 0;}).length * 10);
  var recent = rows.length ? 100 : 0;
  var total = Math.round(completion*.30 + score*.25 + consistency*.15 + review*.10 + ai*.10 + recent*.10);
  var flags = [];
  if (!rows.length) flags.push("NOT_LOGGED_IN_RECENTLY");
  if (completion < 40) flags.push("LOW_COMPLETION");
  if (score > 0 && score < 65) flags.push("LOW_SCORE");
  if (review === 0) flags.push("NO_REVIEW_ACTIVITY");
  var level = total >= 90 ? "Xuất sắc" : total >= 80 ? "Tốt" : total >= 65 ? "Đạt" : total >= 50 ? "Cần hỗ trợ" : "Nguy cơ thấp/chưa tham gia";
  return {
    score: total,
    level: level,
    factors: { completionRate: completion, quizExamScore: score, learningConsistency: consistency, reviewRetention: review, aiEngagement: ai, recentActivity: recent },
    riskFlags: flags,
    recommendation: flags.length ? "Cần chỉ huy theo dõi, giao nhiệm vụ học tập và nhắc ôn lại nội dung còn yếu." : "Tiếp tục duy trì nhịp học tập và ôn luyện định kỳ."
  };
}
function analyticsPeqiUser_(user, payload) {
  analyticsAssertAdmin_(user);
  var rows = analyticsFilteredRows_(analyticsRows_(), { userId: payload.userId, range: payload.range || "30d", from: payload.from, to: payload.to });
  return { ok: true, data: analyticsPeqiFromRows_(rows) };
}
function analyticsPeqiUnit_(user, payload) {
  analyticsAssertAdmin_(user);
  var rows = analyticsFilteredRows_(analyticsRows_(), { unit: payload.unit, range: payload.range || "30d", from: payload.from, to: payload.to });
  return { ok: true, data: analyticsPeqiFromRows_(rows) };
}
function handleAnalyticsAction_(action, e) {
  try {
    action = String(action || '').toLowerCase();
    var payload = analyticsPayload_(e);
    if (action === "analytics.health") return analyticsHealth_();
    var user = analyticsRequireUser_(e, payload);
    var handlers = {
      "analytics.event.log": analyticsEventLog_,
      "analytics.events.mine": analyticsEventsMine_,
      "analytics.events.adminlist": analyticsEventsAdminList_,
      "analytics.summary.admin": analyticsSummaryAdmin_,
      "analytics.summary.user": analyticsSummaryUser_,
      "analytics.summary.unit": analyticsSummaryUnit_,
      "analytics.peqi.user": analyticsPeqiUser_,
      "analytics.peqi.unit": analyticsPeqiUnit_
    };
    if (!handlers[action]) throw new Error("UNKNOWN_ANALYTICS_ACTION");
    return analyticsJson_(handlers[action](user, payload));
  } catch (err) {
    return analyticsJson_({ ok: false, error: String(err && err.message || "ANALYTICS_ERROR") });
  }
}

/* ============================================================
 * WP-06 LIVE EVIDENCE (TEST ONLY, fail-closed)
 * - wp06.verify.seedPagination: seed idempotent 650 analytics events
 *   deterministic (REVIEW_COMPLETE, marker WP06_VERIFY_PAGINATION) cho
 *   chinh actor admin, de kiem chung phan trang >500 (admin) va >100
 *   (ca nhan). Khong anh huong practice/official (khong QUIZ_SUBMIT,
 *   khong diem, khong MARK_COMPLETE).
 * - wp06.verify.backupRestoreRollback: dien tap backup/restore/rollback
 *   tren sheet an rieng WP06_VERIFY_BACKUP_<runId> chua ban sao cac dong
 *   marker; mutate/restore/rollback chi tren ban sao WORKING trong sheet
 *   do, khong ghi sheet goc learning_events, khong dung so khoa.
 * Guard chung: confirm marker co dinh + actor role admin (active, da doi
 * mat khau lan dau) + ten spreadsheet chua TEST. Sai bat ky dieu kien nao
 * -> loi WP06_VERIFY_*, khong ghi du lieu. Khong xoa du lieu nghiem thu:
 * chay lai seed chi bo sung dong thieu; chay lai backup cung runId tra
 * evidence cu (existing), khong ghi de.
 * ============================================================ */
const WP06_VERIFY_SEED_CONFIRM_ = 'WP06_VERIFY_PAGINATION';
const WP06_VERIFY_BACKUP_CONFIRM_ = 'WP06_VERIFY_BACKUP_RESTORE_ROLLBACK';
const WP06_VERIFY_SEED_COUNT_ = 650;
const WP06_VERIFY_SEED_PREFIX_ = 'wp06_verify_pagination_';
const WP06_VERIFY_STEP_MS_ = Math.floor(29 * 24 * 60 * 60 * 1000 / (WP06_VERIFY_SEED_COUNT_ - 1));

function wp06VerifyPing_() {
  return { ok: true, environment: 'test', service: 'auth', app: 'PTKV3_AUTH',
    build: WP06_VERIFY_BUILD_, version: WP06_VERIFY_BUILD_,
    actions: WP06_VERIFY_ACTIONS_, verifyActions: WP06_VERIFY_ACTIONS_, time: nowISO() };
}
function wp06VerifySeedId_(index) {
  return WP06_VERIFY_SEED_PREFIX_ + ('0000' + (index + 1)).slice(-4);
}
function wp06VerifyChecksum_(rows) {
  return sha256Hex(JSON.stringify(rows.map(function(row) {
    return row.map(function(v) { return v instanceof Date ? v.toISOString() : String(v == null ? '' : v); });
  })));
}
function wp06VerifyGuard_(body, confirmMarker) {
  body = body || {};
  const confirm = String(body.confirm || body.confirmMarker || '');
  if (confirm !== confirmMarker) {
    throw new Error('WP06_VERIFY_CONFIRM_REQUIRED: Thiếu confirm marker cố định của thao tác kiểm chứng TEST.');
  }
  const actor = requireActor_(body.token);
  if (actor.role !== 'admin') {
    throw new Error('WP06_VERIFY_FORBIDDEN: Chỉ tài khoản admin synthetic/management trên TEST mới chạy kiểm chứng này.');
  }
  if (!/TEST/i.test(CONFIG.SPREADSHEET_NAME)) {
    throw new Error('WP06_VERIFY_TEST_SPREADSHEET_REQUIRED: Cấu hình spreadsheet không phải TEST.');
  }
  const ss = getOrCreateSpreadsheet_();
  const ssName = ss && typeof ss.getName === 'function' ? String(ss.getName() || '') : '';
  if (!/TEST/i.test(ssName)) {
    throw new Error('WP06_VERIFY_TEST_SPREADSHEET_REQUIRED: Spreadsheet đang mở không có TEST trong tên; dừng fail-closed.');
  }
  return { actor: actor, ss: ss, spreadsheetName: ssName };
}
function wp06VerifyAnalyticsTable_(ss) {
  let sheet = ss.getSheetByName(ANALYTICS_SHEET_);
  if (!sheet) sheet = ss.insertSheet(ANALYTICS_SHEET_);
  ensureHeaders_(sheet, ANALYTICS_HEADERS_);
  const width = Math.max(sheet.getLastColumn(), ANALYTICS_HEADERS_.length);
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0]
    .map(function(h) { return String(h || '').trim(); });
  const map = {};
  headers.forEach(function(h, i) { if (h && map[h] == null) map[h] = i; });
  ANALYTICS_HEADERS_.forEach(function(h) {
    if (map[h] == null) throw new Error('WP06_VERIFY_SCHEMA_MISMATCH: learning_events thiếu cột ' + h);
  });
  const lastRow = sheet.getLastRow();
  const values = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, width).getValues() : [];
  return { sheet: sheet, headers: headers, map: map, width: width,
    rows: values.filter(function(r) { return r.some(function(v) { return v !== '' && v != null; }); }) };
}
function wp06VerifyMarkerRows_(table) {
  const iId = table.map.EventID, iTitle = table.map.ResourceTitle;
  return table.rows
    .filter(function(r) {
      return String(r[iId] || '').indexOf(WP06_VERIFY_SEED_PREFIX_) === 0 &&
        String(r[iTitle] || '') === WP06_VERIFY_SEED_CONFIRM_;
    })
    .map(function(r) { return ANALYTICS_HEADERS_.map(function(h) { return r[table.map[h]]; }); })
    .sort(function(a, b) { return String(a[0]).localeCompare(String(b[0])); });
}
function wp06VerifyAudit_(actor, event, detail, ip, ua) {
  try { auditLog({ user: actor, event: event, detail: detail, ip: ip || '', ua: ua || '' }); } catch (e) {}
}

function wp06VerifySeedState_(ss, actor) {
  let sheet = ss.getSheetByName(ANALYTICS_SHEET_);
  if (!sheet) {
    sheet = ss.insertSheet(ANALYTICS_SHEET_);
    ensureHeaders_(sheet, ANALYTICS_HEADERS_);
  }
  let width = Math.max(sheet.getLastColumn(), ANALYTICS_HEADERS_.length);
  let headers = sheet.getRange(1, 1, 1, width).getValues()[0]
    .map(function(h) { return String(h || '').trim(); });
  let map = {};
  headers.forEach(function(h, i) { if (h && map[h] == null) map[h] = i; });
  if (ANALYTICS_HEADERS_.some(function(h) { return map[h] == null; })) {
    ensureHeaders_(sheet, ANALYTICS_HEADERS_);
    width = Math.max(sheet.getLastColumn(), ANALYTICS_HEADERS_.length);
    headers = sheet.getRange(1, 1, 1, width).getValues()[0]
      .map(function(h) { return String(h || '').trim(); });
    map = {};
    headers.forEach(function(h, i) { if (h && map[h] == null) map[h] = i; });
  }
  ANALYTICS_HEADERS_.forEach(function(h) {
    if (map[h] == null) throw new Error('WP06_VERIFY_SCHEMA_MISMATCH: learning_events thiếu cột ' + h);
  });
  const lastRow = sheet.getLastRow();
  const rowCount = Math.max(lastRow - 1, 0);
  // Fast path: validation needs only five columns. Reading all 21 columns
  // (including metadata) on every verifier run made an already-complete
  // idempotent seed scan the whole analytics table and time out at 120s.
  const needed = ['EventID', 'UserID', 'EventType', 'ResourceTitle', 'CreatedAt'];
  const columns = {};
  needed.forEach(function(h) {
    columns[h] = rowCount
      ? sheet.getRange(2, map[h] + 1, rowCount, 1).getValues().map(function(r) { return r[0]; })
      : [];
  });
  const ids = [];
  for (let i = 0; i < WP06_VERIFY_SEED_COUNT_; i++) ids.push(wp06VerifySeedId_(i));
  const wanted = {};
  ids.forEach(function(id) { wanted[id] = true; });
  const existingById = {};
  columns.EventID.forEach(function(rawId, rowIndex) {
    const id = String(rawId || '');
    if (id.indexOf(WP06_VERIFY_SEED_PREFIX_) !== 0) return;
    if (existingById[id]) {
      throw new Error('WP06_VERIFY_SEED_CONFLICT: Mã ' + id + ' bị trùng trong learning_events; không tự xóa/sửa bằng chứng.');
    }
    existingById[id] = {
      UserID: columns.UserID[rowIndex], EventType: columns.EventType[rowIndex],
      ResourceTitle: columns.ResourceTitle[rowIndex], CreatedAt: columns.CreatedAt[rowIndex]
    };
  });
  let anchorMs = null;
  let existing = 0;
  ids.forEach(function(id, index) {
    const row = existingById[id];
    if (!row) return;
    if (String(row.ResourceTitle || '') !== WP06_VERIFY_SEED_CONFIRM_ ||
        String(row.EventType || '') !== 'REVIEW_COMPLETE' ||
        String(row.UserID || '') !== String(actor.id)) {
      throw new Error('WP06_VERIFY_SEED_CONFLICT: Mã ' + id + ' đã tồn tại với nội dung khác; không ghi đè.');
    }
    existing++;
    if (anchorMs == null) {
      const createdMs = row.CreatedAt instanceof Date ? row.CreatedAt.getTime()
        : Date.parse(String(row.CreatedAt || ''));
      if (isFinite(createdMs)) anchorMs = createdMs + index * WP06_VERIFY_STEP_MS_;
    }
  });
  return { sheet: sheet, headers: headers, map: map, width: width, ids: ids,
    existingById: existingById, existing: existing, anchorMs: anchorMs,
    scannedRows: rowCount, scannedColumns: needed.length };
}
function wp06VerifySeedResult_(actor, unit, state, created, fastPath, startedAt) {
  const anchorMs = state.anchorMs == null ? Math.floor(Date.now() / 1000) * 1000 : state.anchorMs;
  const newestMs = anchorMs;
  const oldestMs = anchorMs - (WP06_VERIFY_SEED_COUNT_ - 1) * WP06_VERIFY_STEP_MS_;
  return { ok: true, environment: 'test', service: 'auth',
    build: WP06_VERIFY_BUILD_, version: WP06_VERIFY_BUILD_,
    action: 'wp06.verify.seedPagination', marker: WP06_VERIFY_SEED_CONFIRM_,
    userId: String(actor.id), created: created,
    existing: WP06_VERIFY_SEED_COUNT_ - created, total: WP06_VERIFY_SEED_COUNT_,
    checksum: sha256Hex(state.ids.join('\n')), unit: unit,
    newestAt: new Date(newestMs).toISOString(), oldestAt: new Date(oldestMs).toISOString(),
    within30d: oldestMs >= Date.now() - 30 * 24 * 60 * 60 * 1000,
    fastPath: fastPath === true, scannedRows: state.scannedRows,
    scannedColumns: state.scannedColumns, elapsedMs: Date.now() - startedAt };
}
function actionWp06VerifySeedPagination_(body, ip, ua) {
  const startedAt = Date.now();
  const guard = wp06VerifyGuard_(body, WP06_VERIFY_SEED_CONFIRM_);
  const actor = guard.actor;
  const unit = canonicalUnitName_(actor.organizationName || actor.unit) || 'Ban CHQS xã Yên Thế';
  // Complete seed: read-only fast path, no script lock and no audit append.
  // If a concurrent seed is still appending, this sees <650 and falls
  // through to the locked recheck below.
  let state = wp06VerifySeedState_(guard.ss, actor);
  if (state.existing === WP06_VERIFY_SEED_COUNT_) {
    return j(wp06VerifySeedResult_(actor, unit, state, 0, true, startedAt));
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    state = wp06VerifySeedState_(guard.ss, actor);
    if (state.existing === WP06_VERIFY_SEED_COUNT_) {
      return j(wp06VerifySeedResult_(actor, unit, state, 0, true, startedAt));
    }
    const anchorMs = state.anchorMs == null ? Math.floor(Date.now() / 1000) * 1000 : state.anchorMs;
    state.anchorMs = anchorMs;
    const missing = [];
    state.ids.forEach(function(id, index) {
      if (state.existingById[id]) return;
      const createdAt = new Date(anchorMs - index * WP06_VERIFY_STEP_MS_).toISOString();
      const record = {
        EventID: id, UserID: String(actor.id), Username: String(actor.username || ''),
        FullName: String(actor.fullName || actor.name || ''), Unit: unit,
        Role: String(actor.role || ''), EventType: 'REVIEW_COMPLETE',
        ResourceType: 'wp06_verify',
        ResourceID: WP06_VERIFY_SEED_PREFIX_ + 'resource_' + ('0000' + (index + 1)).slice(-4),
        ResourceTitle: WP06_VERIFY_SEED_CONFIRM_, Category: 'WP06_VERIFY',
        Score: '', ProgressPercent: 100, DurationSeconds: 0, Status: 'completed',
        MetadataJSON: JSON.stringify({ wp06Verify: 'pagination', index: index + 1, synthetic: true }),
        CreatedAt: createdAt, ClientTime: createdAt, SessionID: '',
        Device: 'wp06-verify', AppVersion: WP06_VERIFY_BUILD_
      };
      const row = new Array(state.width).fill('');
      ANALYTICS_HEADERS_.forEach(function(h) { row[state.map[h]] = record[h]; });
      missing.push(row);
    });
    if (missing.length) {
      state.sheet.getRange(state.sheet.getLastRow() + 1, 1, missing.length, state.width)
        .setValues(missing);
      if (typeof SpreadsheetApp.flush === 'function') SpreadsheetApp.flush();
    }
    const result = wp06VerifySeedResult_(actor, unit, state, missing.length, false, startedAt);
    wp06VerifyAudit_(actor, 'wp06_verify_seed_pagination',
      { created: result.created, existing: result.existing, total: result.total, checksum: result.checksum }, ip, ua);
    return j(result);
  } finally { lock.releaseLock(); }
}

function wp06VerifyBackupSheetName_(runId) { return 'WP06_VERIFY_BACKUP_' + runId; }
function wp06VerifyReadBackupSheet_(sheet) {
  const width = 3 + ANALYTICS_HEADERS_.length;
  if (sheet.getLastRow() < 1) return { empty: true, meta: null, backup: [], working: [] };
  const values = sheet.getRange(1, 1, sheet.getLastRow(), width).getValues();
  const header = values[0].map(function(v) { return String(v || '').trim(); });
  const expected = ['wp06Section', 'wp06Key', 'wp06Value'].concat(ANALYTICS_HEADERS_);
  for (let i = 0; i < expected.length; i++) {
    if (header[i] !== expected[i]) {
      throw new Error('WP06_VERIFY_BACKUP_CONFLICT: Sheet backup kiểm chứng có cấu trúc lạ; không ghi đè bằng chứng.');
    }
  }
  let meta = null; const backup = [], working = [];
  values.slice(1).forEach(function(row) {
    const section = String(row[0] || '');
    if (section === 'META') {
      try { meta = JSON.parse(String(row[2] || '')); } catch (e) { meta = null; }
    } else if (section === 'BACKUP') backup.push(row.slice(3));
    else if (section === 'WORKING') working.push(row.slice(3));
  });
  const byId = function(a, b) { return String(a[0]).localeCompare(String(b[0])); };
  backup.sort(byId); working.sort(byId);
  return { empty: false, meta: meta, backup: backup, working: working };
}

function actionWp06VerifyBackupRestoreRollback_(body, ip, ua) {
  const guard = wp06VerifyGuard_(body, WP06_VERIFY_BACKUP_CONFIRM_);
  const actor = guard.actor;
  const runId = String(body.runId || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(runId)) {
    throw new Error('WP06_VERIFY_RUN_ID_INVALID: runId phải 8-64 ký tự chữ/số/_/- và bắt đầu bằng chữ hoặc số.');
  }
  const sheetName = wp06VerifyBackupSheetName_(runId);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    let sheet = guard.ss.getSheetByName(sheetName);
    let resumedEmptySheet = false;
    if (sheet) {
      const prior = wp06VerifyReadBackupSheet_(sheet);
      if (!prior.empty) {
        const meta = prior.meta;
        if (!meta || meta.status !== 'completed' || meta.runId !== runId ||
            prior.backup.length !== meta.rowCount || prior.working.length !== meta.rowCount ||
            wp06VerifyChecksum_(prior.backup) !== meta.checksum ||
            wp06VerifyChecksum_(prior.working) !== meta.checksum) {
          throw new Error('WP06_VERIFY_BACKUP_CONFLICT: runId đã có bằng chứng chưa hoàn tất hoặc checksum lệch; không ghi đè, hãy dùng runId mới.');
        }
        return j(Object.assign({}, meta, { ok: true, existing: true }));
      }
      resumedEmptySheet = true; // sheet rong do lan chay truoc dut giua chung: ghi tiep an toan
    }

    const table = wp06VerifyAnalyticsTable_(guard.ss);
    const markerRows = wp06VerifyMarkerRows_(table);
    const expectedIds = [];
    for (let i = 0; i < WP06_VERIFY_SEED_COUNT_; i++) expectedIds.push(wp06VerifySeedId_(i));
    const markerIds = markerRows.map(function(r) { return String(r[0]); });
    if (markerRows.length !== WP06_VERIFY_SEED_COUNT_ ||
        sha256Hex(markerIds.join('\n')) !== sha256Hex(expectedIds.join('\n'))) {
      throw new Error('WP06_VERIFY_MARKER_ROWS_REQUIRED: Cần đủ 650 dòng marker WP06_VERIFY_PAGINATION (chạy wp06.verify.seedPagination trước); hiện có ' + markerRows.length + '.');
    }
    const sourceChecksumBefore = wp06VerifyChecksum_(markerRows);
    const backupAtMs = Date.now();
    const newestMarkerMs = Math.max.apply(null, markerRows.map(function(r) {
      const v = r[ANALYTICS_HEADERS_.indexOf('CreatedAt')];
      return v instanceof Date ? v.getTime() : Date.parse(String(v || '')) || 0;
    }));

    if (!sheet) sheet = guard.ss.insertSheet(sheetName);
    const width = 3 + ANALYTICS_HEADERS_.length;
    const header = ['wp06Section', 'wp06Key', 'wp06Value'].concat(ANALYTICS_HEADERS_);
    const metaRow = ['META', runId, JSON.stringify({ status: 'in_progress', runId: runId,
      backupCreatedAt: new Date(backupAtMs).toISOString() })].concat(new Array(ANALYTICS_HEADERS_.length).fill(''));
    const backupSection = markerRows.map(function(r) { return ['BACKUP', String(r[0]), ''].concat(r); });
    const workingSection = markerRows.map(function(r) { return ['WORKING', String(r[0]), ''].concat(r); });
    sheet.getRange(1, 1, 2 + backupSection.length + workingSection.length, width)
      .setValues([header, metaRow].concat(backupSection, workingSection));
    if (typeof sheet.hideSheet === 'function') { try { sheet.hideSheet(); } catch (e) {} }
    if (typeof SpreadsheetApp.flush === 'function') SpreadsheetApp.flush();

    const workingStartRow = 3 + backupSection.length;
    const iTitle = 3 + ANALYTICS_HEADERS_.indexOf('ResourceTitle');
    const iStatus = 3 + ANALYTICS_HEADERS_.indexOf('Status');
    const readWorking = function() {
      return wp06VerifyReadBackupSheet_(sheet).working;
    };
    // 1) Mutate ban sao WORKING (khong dung BACKUP, khong dung sheet goc).
    sheet.getRange(workingStartRow, iTitle + 1).setValue(WP06_VERIFY_SEED_CONFIRM_ + '_MUTATED');
    sheet.getRange(workingStartRow, iStatus + 1).setValue('wp06_verify_mutated');
    if (typeof SpreadsheetApp.flush === 'function') SpreadsheetApp.flush();
    const mutatedChecksum = wp06VerifyChecksum_(readWorking());
    if (mutatedChecksum === sourceChecksumBefore) {
      throw new Error('WP06_VERIFY_MUTATE_FAILED: Bản sao chưa thay đổi sau mutate.');
    }
    // 2) Restore WORKING tu section BACKUP doc lai tu sheet.
    const restoreStartMs = Date.now();
    const backupRows = wp06VerifyReadBackupSheet_(sheet).backup;
    sheet.getRange(workingStartRow, 4, backupRows.length, ANALYTICS_HEADERS_.length)
      .setValues(backupRows);
    if (typeof SpreadsheetApp.flush === 'function') SpreadsheetApp.flush();
    const restoredChecksum = wp06VerifyChecksum_(readWorking());
    const restoreMs = Date.now() - restoreStartMs;
    if (restoredChecksum !== sourceChecksumBefore) {
      throw new Error('WP06_VERIFY_RESTORE_CHECKSUM_MISMATCH: Checksum sau restore không khớp backup.');
    }
    // 3) Rollback ban sao ve trang thai truoc mutate (snapshot truoc mutate).
    const rollbackStartMs = Date.now();
    sheet.getRange(workingStartRow, 4, markerRows.length, ANALYTICS_HEADERS_.length)
      .setValues(markerRows);
    if (typeof SpreadsheetApp.flush === 'function') SpreadsheetApp.flush();
    const rolledBackChecksum = wp06VerifyChecksum_(readWorking());
    const rollbackMs = Date.now() - rollbackStartMs;
    if (rolledBackChecksum !== sourceChecksumBefore) {
      throw new Error('WP06_VERIFY_ROLLBACK_CHECKSUM_MISMATCH: Checksum sau rollback không khớp trạng thái trước mutate.');
    }
    // Sheet goc phai nguyen ven sau toan bo dien tap.
    const sourceAfter = wp06VerifyMarkerRows_(wp06VerifyAnalyticsTable_(guard.ss));
    const sourceChecksumAfter = wp06VerifyChecksum_(sourceAfter);
    if (sourceAfter.length !== markerRows.length || sourceChecksumAfter !== sourceChecksumBefore) {
      throw new Error('WP06_VERIFY_SOURCE_CHANGED: Dòng marker ở sheet gốc thay đổi trong lúc diễn tập.');
    }
    const completedAtMs = Date.now();
    const evidence = { ok: true, environment: 'test', service: 'auth',
      build: WP06_VERIFY_BUILD_, version: WP06_VERIFY_BUILD_,
      action: 'wp06.verify.backupRestoreRollback', status: 'completed',
      existing: false, resumedEmptySheet: resumedEmptySheet, runId: runId,
      sheetName: sheetName, hidden: true, sourceSheet: ANALYTICS_SHEET_,
      rowCount: markerRows.length, checksum: sourceChecksumBefore,
      mutatedChecksum: mutatedChecksum, restoredChecksum: restoredChecksum,
      rolledBackChecksum: rolledBackChecksum,
      sourceChecksumBefore: sourceChecksumBefore, sourceChecksumAfter: sourceChecksumAfter,
      sourceUnchanged: true,
      backupCreatedAt: new Date(backupAtMs).toISOString(),
      completedAt: new Date(completedAtMs).toISOString(),
      restoreMs: restoreMs, rollbackMs: rollbackMs,
      rtoMs: restoreMs + rollbackMs,
      rpoMs: Math.max(0, backupAtMs - newestMarkerMs),
      rpoSeconds: Math.round(Math.max(0, backupAtMs - newestMarkerMs) / 1000) };
    sheet.getRange(2, 3).setValue(JSON.stringify(evidence));
    if (typeof SpreadsheetApp.flush === 'function') SpreadsheetApp.flush();
    wp06VerifyAudit_(actor, 'wp06_verify_backup_restore_rollback',
      { runId: runId, rowCount: evidence.rowCount, checksum: evidence.checksum,
        rtoMs: evidence.rtoMs, rpoSeconds: evidence.rpoSeconds }, ip, ua);
    return j(evidence);
  } finally { lock.releaseLock(); }
}


/* WP-06 real TEST backup: copy the whole source spreadsheet in Drive,
 * restore only inside that isolated copy, and return aggregate evidence.
 * The live TEST spreadsheet is never overwritten. */
function wp06RealBackupHash_(text) { return sha256Hex(String(text)); }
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
  const guard=wp06VerifyGuard_(body,'WP06_VERIFY_REAL_BACKUP_RESTORE');
  const runId=String(body.runId||'').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(runId)) throw new Error('WP06_REAL_BACKUP_RUN_ID_INVALID');
  const source=guard.ss;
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
    return {ok:true,environment:'test',service:'auth',build:WP06_VERIFY_BUILD_,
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


/* ============================================================
 * VAN HANH THAT: DON VI CHUAN + DAN QUAN BAN CHQS XA YEN THE
 * ============================================================ */
const ORGANIZATION_ACTIONS_ = [
  'organization_tree','organization_search','organization_resolve',
  'organization_alias_list','organization_alias_add','organization_merge',
  'organization_members','organization_stats','admin_migrate_user_organizations'
];
const ORGANIZATION_SHEETS_ = {
  organizations:'Organizations',
  aliases:'OrganizationAliases',
  userOrganizations:'UserOrganizations'
};
const ORGANIZATION_HEADERS_ = {
  Organizations:['OrganizationID','ParentOrganizationID','Level','Path','Code','CanonicalName','DisplayName','ShortName','OrganizationType','ScopeLevel','Status','SortOrder','CreatedAt','UpdatedAt'],
  OrganizationAliases:['Alias','NormalizedAlias','OrganizationID','Confidence','Status','CreatedAt','UpdatedAt'],
  UserOrganizations:['UserID','OrganizationID','RoleInOrganization','IsPrimary','Status','CreatedAt','UpdatedAt']
};
/* Canonical hierarchy accepted in WP-01: Yên Thế reports directly to Bộ CHQS
 * thành phố Bắc Ninh; the three departments sit under Ban Chỉ huy PTKV3. */
const ORGANIZATION_SEED_ = [
  ['ORG_QK1','',1,'ORG_QK1','QK1','Quân khu 1','Quân khu 1','QK1','MILITARY_REGION','MILITARY_REGION','active',10],
  ['ORG_BCHQS_BN','ORG_QK1',2,'ORG_QK1/ORG_BCHQS_BN','BCHQS_BN','Bộ CHQS thành phố Bắc Ninh','Bộ CHQS thành phố Bắc Ninh','BCHQS Bắc Ninh','PROVINCIAL_COMMAND','PROVINCE','active',20],
  ['ORG_PTKV3','ORG_BCHQS_BN',3,'ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3','PTKV3','Ban Chỉ huy PTKV3','Ban Chỉ huy PTKV3','PTKV3','AREA_COMMAND','AREA','active',30],
  ['ORG_YENTHE','ORG_BCHQS_BN',3,'ORG_QK1/ORG_BCHQS_BN/ORG_YENTHE','YENTHE','Ban CHQS xã Yên Thế','Ban CHQS xã Yên Thế','Yên Thế','COMMUNE_COMMAND','COMMUNE','active',40],
  ['ORG_CHINHTRI','ORG_PTKV3',4,'ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3/ORG_CHINHTRI','CHINHTRI','Phòng Chính trị','Phòng Chính trị','Chính trị','DEPARTMENT','DEPARTMENT','active',50],
  ['ORG_THAMMUU','ORG_PTKV3',4,'ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3/ORG_THAMMUU','THAMMUU','Phòng Tham mưu','Phòng Tham mưu','Tham mưu','DEPARTMENT','DEPARTMENT','active',60],
  ['ORG_HCKT','ORG_PTKV3',4,'ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3/ORG_HCKT','HCKT','Phòng HC-KT','Phòng HC-KT','HC-KT','DEPARTMENT','DEPARTMENT','active',70],
  ['ORG_DQCD','ORG_YENTHE',4,'ORG_QK1/ORG_BCHQS_BN/ORG_YENTHE/ORG_DQCD','DQCD','Dân quân cơ động','Dân quân cơ động','DQCĐ','TEAM','TEAM','active',90],
  ['ORG_DQTV','ORG_YENTHE',4,'ORG_QK1/ORG_BCHQS_BN/ORG_YENTHE/ORG_DQTV','DQTV','Dân quân tự vệ','Dân quân tự vệ','DQTV','TEAM','TEAM','active',100],
  ['ORG_TUDO','ORG_PTKV3',4,'ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3/ORG_TUDO','UNKNOWN','Chưa xác định đơn vị','Chưa xác định đơn vị','Chưa xác định','CUSTOM','SELF','active',999]
];
const ORGANIZATION_ALIAS_SEED_ = [
  ['Phòng HC-KT','ORG_HCKT',1],['Phòng HCKT','ORG_HCKT',1],['HCKT','ORG_HCKT',1],['HC-KT','ORG_HCKT',1],
  ['Phòng Hậu cần - Kỹ thuật','ORG_HCKT',0.98],['Phòng hậu cần kỹ thuật','ORG_HCKT',0.98],
  ['Phòng Hậu cần -KT','ORG_HCKT',0.96],['phòng hậu cần, kỹ thuật','ORG_HCKT',0.96],
  ['Phòng hậu cần','ORG_HCKT',0.9],['Ban HC-KT','ORG_HCKT',0.9],
  ['Phòng Tham mưu','ORG_THAMMUU',1],['phong thammuu','ORG_THAMMUU',1],['thammuu','ORG_THAMMUU',1],
  ['tham mưu','ORG_THAMMUU',1],['Tham mưu','ORG_THAMMUU',1],
  ['Phòng Chính trị','ORG_CHINHTRI',1],['phong chinh tri','ORG_CHINHTRI',1],
  ['Chính trị','ORG_CHINHTRI',0.95],['chính trị','ORG_CHINHTRI',0.95],['CT','ORG_CHINHTRI',0.85],
  ['Bộ CHQS thành phố Bắc Ninh','ORG_BCHQS_BN',1],['Bộ CHQS tỉnh Bắc Ninh','ORG_BCHQS_BN',0.95],
  ['Ban CHQS xã Yên Thế','ORG_YENTHE',1],['Ban CHQS xã','ORG_YENTHE',0.9],
  ['BCHQS xã Yên Thế','ORG_YENTHE',1],['Ban chỉ huy quân sự xã Yên Thế','ORG_YENTHE',1],
  ['Dân quân','ORG_DQTV',0.7],['Dân quân tự vệ','ORG_DQTV',1],['DQTV','ORG_DQTV',1],
  ['Dân quân cơ động','ORG_DQCD',1],['DQCĐ','ORG_DQCD',1],['DQCD','ORG_DQCD',1]
];
function organizationNormalize_(value){
  return foldText_(value)
    .replace(/\bhc kt\b/g,'hckt')
    .replace(/\bhau can ky thuat\b/g,'hckt')
    .replace(/\btham muu\b/g,'thammuu')
    .replace(/\bchinh tri\b/g,'chinhtri')
    .trim();
}
function organizationSheet_(name){
  const ss = ensureTables_().ss;
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  ensureExtraHeaders_(sheet, ORGANIZATION_HEADERS_[name]);
  return sheet;
}
function organizationRows_(name){
  return makeRowMap_(organizationSheet_(name)).rows;
}
function organizationWriteRow_(name, object, rowIndex){
  const sheet = organizationSheet_(name);
  const hm = headerMap_(sheet);
  const width = Math.max(sheet.getLastColumn(), ORGANIZATION_HEADERS_[name].length);
  const row = rowIndex
    ? sheet.getRange(rowIndex,1,1,width).getValues()[0]
    : new Array(width).fill('');
  Object.keys(object).forEach(function(key){
    if (hm.map[key] != null) row[hm.map[key]] = object[key];
  });
  if (rowIndex) sheet.getRange(rowIndex,1,1,width).setValues([row]);
  else sheet.appendRow(row);
  return rowIndex || sheet.getLastRow();
}
function organizationView_(row){
  return {
    organizationId:String(row.OrganizationID || ''),
    parentOrganizationId:String(row.ParentOrganizationID || ''),
    level:Number(row.Level || 0),
    path:String(row.Path || ''),
    code:String(row.Code || ''),
    canonicalName:String(row.CanonicalName || ''),
    displayName:String(row.DisplayName || row.CanonicalName || ''),
    shortName:String(row.ShortName || ''),
    organizationType:String(row.OrganizationType || 'CUSTOM'),
    scopeLevel:String(row.ScopeLevel || 'SELF'),
    status:String(row.Status || 'active').toLowerCase(),
    sortOrder:Number(row.SortOrder || 0),
    createdAt:String(row.CreatedAt || ''),
    updatedAt:String(row.UpdatedAt || '')
  };
}
function organizationAliasView_(row){
  return {
    alias:String(row.Alias || ''),
    normalizedAlias:String(row.NormalizedAlias || organizationNormalize_(row.Alias)),
    organizationId:String(row.OrganizationID || ''),
    confidence:Number(row.Confidence == null || row.Confidence === '' ? 1 : row.Confidence),
    status:String(row.Status || 'active').toLowerCase(),
    createdAt:String(row.CreatedAt || ''),
    updatedAt:String(row.UpdatedAt || '')
  };
}
function organizationEnsureDomain_(){
  Object.keys(ORGANIZATION_HEADERS_).forEach(organizationSheet_);
  const now = nowISO();
  const duplicateAliases = [];
  let orgRows = organizationRows_(ORGANIZATION_SHEETS_.organizations);
  const orgById = {};
  orgRows.forEach(function(row){
    const id = String(row.OrganizationID || '');
    if (id && !orgById[id]) orgById[id] = row;
  });
  ORGANIZATION_SEED_.forEach(function(seed){
    const object = {
      OrganizationID:seed[0],ParentOrganizationID:seed[1],Level:seed[2],Path:seed[3],
      Code:seed[4],CanonicalName:seed[5],DisplayName:seed[6],ShortName:seed[7],
      OrganizationType:seed[8],ScopeLevel:seed[9],Status:seed[10],SortOrder:seed[11]
    };
    const existing = orgById[seed[0]];
    if (!existing) {
      object.CreatedAt = now; object.UpdatedAt = now;
      organizationWriteRow_(ORGANIZATION_SHEETS_.organizations, object);
    } else {
      const changed = Object.keys(object).some(function(key){
        return String(existing[key] == null ? '' : existing[key]) !== String(object[key]);
      });
      if (changed) {
        object.CreatedAt = existing.CreatedAt || now;
        object.UpdatedAt = now;
        organizationWriteRow_(ORGANIZATION_SHEETS_.organizations, object, existing._rowNumber);
      }
    }
  });
  /* Legacy patch seed created a second Yên Thế row; retire only that known
   * duplicate so the tree/report never counts Yên Thế twice. */
  const legacyDuplicate = orgById['ORG_BCHQS_XA'];
  if (legacyDuplicate && String(legacyDuplicate.Status || '').toLowerCase() === 'active') {
    organizationWriteRow_(ORGANIZATION_SHEETS_.organizations,
      {Status:'inactive',UpdatedAt:now}, legacyDuplicate._rowNumber);
  }
  let aliasRows = organizationRows_(ORGANIZATION_SHEETS_.aliases);
  const aliasByNormalized = {};
  aliasRows.forEach(function(row){
    const key = String(row.NormalizedAlias || organizationNormalize_(row.Alias));
    if (key && !aliasByNormalized[key]) aliasByNormalized[key] = row;
  });
  ORGANIZATION_ALIAS_SEED_.forEach(function(seed){
    const normalized = organizationNormalize_(seed[0]);
    const existing = aliasByNormalized[normalized];
    if (!existing) {
      organizationWriteRow_(ORGANIZATION_SHEETS_.aliases, {
        Alias:seed[0],NormalizedAlias:normalized,OrganizationID:seed[1],
        Confidence:seed[2],Status:'active',CreatedAt:now,UpdatedAt:now
      });
    } else if (String(existing.OrganizationID || '') !== seed[1]) {
      duplicateAliases.push(seed[0]);
    } else if (String(existing.Status || 'active').toLowerCase() !== 'active') {
      organizationWriteRow_(ORGANIZATION_SHEETS_.aliases,
        {Status:'active',UpdatedAt:now}, existing._rowNumber);
    }
  });
  orgRows = organizationRows_(ORGANIZATION_SHEETS_.organizations);
  aliasRows = organizationRows_(ORGANIZATION_SHEETS_.aliases);
  const seenOrg = {}, organizations = [];
  orgRows.forEach(function(row){
    const view = organizationView_(row);
    if (!view.organizationId || seenOrg[view.organizationId]) return;
    seenOrg[view.organizationId] = true;
    organizations.push(view);
  });
  organizations.sort(function(a,b){
    return (a.sortOrder - b.sortOrder) || a.canonicalName.localeCompare(b.canonicalName);
  });
  const seenAlias = {}, aliases = [];
  aliasRows.forEach(function(row){
    const view = organizationAliasView_(row);
    if (!view.normalizedAlias || seenAlias[view.normalizedAlias]) return;
    seenAlias[view.normalizedAlias] = true;
    aliases.push(view);
  });
  return {organizations:organizations,aliases:aliases,duplicateAliases:duplicateAliases};
}
function organizationActive_(domain){
  return domain.organizations.filter(function(org){ return org.status === 'active'; });
}
function organizationTree_(domain){
  const nodes = {};
  organizationActive_(domain).forEach(function(org){
    nodes[org.organizationId] = Object.assign({}, org, {children:[]});
  });
  const roots = [];
  Object.keys(nodes).forEach(function(id){
    const node = nodes[id];
    const parent = nodes[node.parentOrganizationId];
    if (parent) parent.children.push(node);
    else roots.push(node);
  });
  const sortNodes = function(list){
    list.sort(function(a,b){ return (a.sortOrder - b.sortOrder) || a.canonicalName.localeCompare(b.canonicalName); });
    list.forEach(function(node){ sortNodes(node.children); });
    return list;
  };
  return sortNodes(roots);
}
function organizationResolve_(domain, input){
  const raw = String(input || '').trim();
  const active = organizationActive_(domain);
  const canonical = canonicalUnitName_(raw);
  let target = canonical
    ? active.filter(function(org){ return org.canonicalName === canonical; })[0]
    : null;
  if (target) return {organizationId:target.organizationId,canonicalName:target.canonicalName,
    displayName:target.displayName,confidence:1,source:'canonical',status:'resolved',originalInput:raw};
  const normalized = organizationNormalize_(raw);
  target = active.filter(function(org){
    return organizationNormalize_(org.organizationId) === normalized ||
      organizationNormalize_(org.code) === normalized ||
      organizationNormalize_(org.canonicalName) === normalized ||
      organizationNormalize_(org.displayName) === normalized ||
      organizationNormalize_(org.shortName) === normalized;
  })[0];
  if (target) return {organizationId:target.organizationId,canonicalName:target.canonicalName,
    displayName:target.displayName,confidence:1,source:'canonical',status:'resolved',originalInput:raw};
  const alias = domain.aliases.filter(function(item){
    return item.status === 'active' && item.normalizedAlias === normalized;
  })[0];
  target = alias && active.filter(function(org){ return org.organizationId === alias.organizationId; })[0];
  if (target) return {organizationId:target.organizationId,canonicalName:target.canonicalName,
    displayName:target.displayName,confidence:alias.confidence,source:'alias',status:'resolved',originalInput:raw};
  const fallback = active.filter(function(org){ return org.organizationId === 'ORG_TUDO'; })[0];
  return {organizationId:'ORG_TUDO',
    canonicalName:fallback ? fallback.canonicalName : 'Chưa xác định đơn vị',
    displayName:fallback ? fallback.displayName : 'Chưa xác định đơn vị',
    confidence:0,source:'fallback',status:'pending',originalInput:raw};
}
function organizationLinkIsPrimary_(row){
  return truthy_(row.IsPrimary) && String(row.Status || 'active').toLowerCase() === 'active';
}
function organizationStats_(domain){
  const usersById = {};
  listAllUsers_().forEach(function(user){ usersById[String(user.id)] = user; });
  const links = organizationRows_(ORGANIZATION_SHEETS_.userOrganizations)
    .filter(organizationLinkIsPrimary_);
  const active = organizationActive_(domain);
  return active.map(function(org){
    const memberIds = {};
    links.forEach(function(link){
      if (String(link.OrganizationID || '') === org.organizationId && usersById[String(link.UserID || '')])
        memberIds[String(link.UserID)] = true;
    });
    const members = Object.keys(memberIds).map(function(id){ return usersById[id]; });
    return {
      organizationId:org.organizationId,
      memberCount:members.length,
      activeCount:members.filter(function(user){ return user.status === 'active'; }).length,
      pendingCount:members.filter(function(user){ return user.status === 'pending'; }).length,
      childCount:active.filter(function(child){ return child.parentOrganizationId === org.organizationId; }).length
    };
  });
}
function organizationDescendantIds_(domain, organizationId, includeDescendants){
  const ids = {};
  ids[organizationId] = true;
  if (!includeDescendants) return ids;
  let changed = true;
  while (changed) {
    changed = false;
    organizationActive_(domain).forEach(function(org){
      if (ids[org.parentOrganizationId] && !ids[org.organizationId]) {
        ids[org.organizationId] = true;
        changed = true;
      }
    });
  }
  return ids;
}
function organizationMigrateUsers_(domain, actor, ip, ua){
  const now = nowISO();
  const users = listAllUsers_();
  let links = organizationRows_(ORGANIZATION_SHEETS_.userOrganizations);
  let createdLinks = 0, updatedLinks = 0, skippedExisting = 0;
  const unresolved = {};
  users.forEach(function(user){
    if (!user.id) { skippedExisting++; return; }
    const resolved = organizationResolve_(domain, user.unit || user.organizationName || '');
    const userLinks = links.filter(function(link){ return String(link.UserID || '') === String(user.id); });
    const activePrimary = userLinks.filter(organizationLinkIsPrimary_);
    if (resolved.status !== 'resolved') {
      unresolved[String(user.unit || '(trống)')] = true;
      activePrimary.forEach(function(link){
        organizationWriteRow_(ORGANIZATION_SHEETS_.userOrganizations,
          {IsPrimary:false,Status:'inactive',UpdatedAt:now}, link._rowNumber);
        updatedLinks++;
      });
      return;
    }
    const desired = userLinks.filter(function(link){
      return String(link.OrganizationID || '') === resolved.organizationId;
    })[0];
    const extras = activePrimary.filter(function(link){
      return String(link.OrganizationID || '') !== resolved.organizationId;
    });
    const desiredIsCurrent = desired && organizationLinkIsPrimary_(desired) &&
      String(desired.RoleInOrganization || '') === String(user.role || 'member');
    if (desiredIsCurrent && !extras.length) {
      skippedExisting++;
      return;
    }
    if (desired) {
      organizationWriteRow_(ORGANIZATION_SHEETS_.userOrganizations, {
        UserID:user.id,OrganizationID:resolved.organizationId,
        RoleInOrganization:user.role || 'member',IsPrimary:true,Status:'active',
        CreatedAt:desired.CreatedAt || now,UpdatedAt:now
      }, desired._rowNumber);
      updatedLinks++;
    } else {
      organizationWriteRow_(ORGANIZATION_SHEETS_.userOrganizations, {
        UserID:user.id,OrganizationID:resolved.organizationId,
        RoleInOrganization:user.role || 'member',IsPrimary:true,Status:'active',
        CreatedAt:now,UpdatedAt:now
      });
      createdLinks++;
    }
    extras.forEach(function(link){
      organizationWriteRow_(ORGANIZATION_SHEETS_.userOrganizations,
        {IsPrimary:false,Status:'inactive',UpdatedAt:now}, link._rowNumber);
      updatedLinks++;
    });
    links = organizationRows_(ORGANIZATION_SHEETS_.userOrganizations);
  });
  const result = {
    ok:true,createdLinks:createdLinks,updatedLinks:updatedLinks,
    skippedExisting:skippedExisting,unresolvedUnits:Object.keys(unresolved),
    duplicateAliases:domain.duplicateAliases,backendPatchRequired:false,
    message:'Đồng bộ tổ chức hoàn tất.'
  };
  auditLog({user:actor,event:'admin_migrate_user_organizations',detail:{
    createdLinks:createdLinks,updatedLinks:updatedLinks,skippedExisting:skippedExisting,
    unresolvedUnits:result.unresolvedUnits,duplicateAliases:result.duplicateAliases
  },ip:ip,ua:ua});
  return result;
}
function actionOrganization_(action, body, ip, ua){
  const actor = requireAdminActor_(body.token, true);
  const writeActions = ['organization_alias_add','organization_merge','admin_migrate_user_organizations'];
  if (writeActions.indexOf(action) >= 0 && actor.role !== 'admin')
    throw new Error('FORBIDDEN: Chỉ admin hệ thống mới thay đổi tổ chức hoặc chạy đồng bộ liên kết.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const domain = organizationEnsureDomain_();
    const active = organizationActive_(domain);
    if (action === 'organization_tree')
      return j({ok:true,tree:organizationTree_(domain),organizations:active});
    if (action === 'organization_search') {
      const query = organizationNormalize_(body.query || body.q || '');
      return j({ok:true,items:active.filter(function(org){
        return !query || organizationNormalize_(
          [org.canonicalName,org.displayName,org.shortName,org.code,org.organizationId].join(' ')
        ).indexOf(query) >= 0;
      })});
    }
    if (action === 'organization_resolve')
      return j({ok:true,result:organizationResolve_(domain, body.input || body.name || '')});
    if (action === 'organization_alias_list')
      return j({ok:true,items:domain.aliases.filter(function(alias){ return alias.status === 'active'; })});
    if (action === 'organization_alias_add') {
      const alias = String(body.alias || '').trim().replace(/\s+/g,' ');
      const organizationId = String(body.organizationId || '').trim();
      if (!alias || alias.length > 120) throw new Error('ORGANIZATION_ALIAS_INVALID: Bí danh đơn vị không hợp lệ.');
      const target = active.filter(function(org){ return org.organizationId === organizationId; })[0];
      if (!target) throw new Error('ORGANIZATION_NOT_FOUND: Không tìm thấy tổ chức đích.');
      const normalized = organizationNormalize_(alias);
      const existing = domain.aliases.filter(function(item){ return item.normalizedAlias === normalized; })[0];
      if (existing && existing.organizationId !== organizationId)
        throw new Error('ORGANIZATION_ALIAS_CONFLICT: Bí danh đã thuộc tổ chức khác.');
      if (existing && existing.status === 'active')
        return j({ok:true,alias:existing,idempotent:true});
      const now = nowISO();
      const row = organizationRows_(ORGANIZATION_SHEETS_.aliases).filter(function(item){
        return String(item.NormalizedAlias || organizationNormalize_(item.Alias)) === normalized;
      })[0];
      organizationWriteRow_(ORGANIZATION_SHEETS_.aliases, {
        Alias:alias,NormalizedAlias:normalized,OrganizationID:organizationId,
        Confidence:1,Status:'active',CreatedAt:row && row.CreatedAt || now,UpdatedAt:now
      }, row && row._rowNumber);
      const saved = {alias:alias,normalizedAlias:normalized,organizationId:organizationId,
        confidence:1,status:'active',createdAt:row && row.CreatedAt || now,updatedAt:now};
      auditLog({user:actor,event:'organization_alias_add',
        detail:{alias:alias,organizationId:organizationId},ip:ip,ua:ua});
      return j({ok:true,alias:saved});
    }
    if (action === 'organization_stats')
      return j({ok:true,items:organizationStats_(domain)});
    if (action === 'organization_members') {
      const organizationId = String(body.organizationId || '').trim();
      const target = active.filter(function(org){ return org.organizationId === organizationId; })[0];
      if (!target) throw new Error('ORGANIZATION_NOT_FOUND: Không tìm thấy tổ chức.');
      if (actor.role !== 'admin' && canonicalUnitName_(actor.unit) !== target.canonicalName)
        throw new Error('FORBIDDEN: Ngoài phạm vi tổ chức được quản lý.');
      const includeDescendants = body.includeDescendants !== false && String(body.includeDescendants) !== 'false';
      const ids = organizationDescendantIds_(domain, organizationId, includeDescendants);
      const memberIds = {};
      organizationRows_(ORGANIZATION_SHEETS_.userOrganizations)
        .filter(organizationLinkIsPrimary_)
        .forEach(function(link){
          if (ids[String(link.OrganizationID || '')]) memberIds[String(link.UserID || '')] = true;
        });
      const mask = !canManageMilitiaForce_(actor);
      const items = listAllUsers_()
        .filter(function(user){ return memberIds[String(user.id)]; })
        .sort(function(a,b){ return String(a.fullName || a.username).localeCompare(String(b.fullName || b.username)); })
        .map(function(user){ return publicUser_(user, mask); });
      return j({ok:true,items:items,total:items.length});
    }
    if (action === 'admin_migrate_user_organizations')
      return j(organizationMigrateUsers_(domain, actor, ip, ua));
    if (action === 'organization_merge')
      throw new Error('ORGANIZATION_MERGE_REQUIRES_APPROVAL: Gộp tổ chức cần quy trình phê duyệt dữ liệu riêng; không thực hiện trực tiếp.');
    throw new Error('Hành động không được hỗ trợ.');
  } finally {
    lock.releaseLock();
  }
}
const MILITIA_BUILD_ = '2026-12-23-phase01-remediation03-v5-role-leader';
const CANONICAL_UNITS_ = ['Phòng Tham mưu','Phòng Chính trị','Phòng HC-KT','Ban CHQS xã Yên Thế'];
const MILITIA_SCOPES_ = ['militia_yen_the','ban_chqs_yen_the'];
const USER_EXTRA_HEADERS_ = ['email','phone','birthYear','villageId','villageName','militiaCategory','forceStatus','position','joinedForceAt','note','mustChangePassword','passwordChangedAt','managementScopes','forceHistory','activationStatus','handoverConfirmedAt','handoverConfirmedBy','activationExpiresAt','activationCodeHash','activationCodeSalt','isPartyMember'];
const VILLAGE_CATALOG_ = [
  {id:'YT01',code:'YT01',name:'Thôn Đề Nắm',aliases:['Đề Nắm','Thôn 01','1'],sortOrder:1},
  {id:'YT02',code:'YT02',name:'Thôn Hoàng Hoa Thám',aliases:['Hoàng Hoa Thám','Thôn 02','2'],sortOrder:2},
  {id:'YT03',code:'YT03',name:'Thôn Phồn Xương',aliases:['Phồn Xương','Thôn 03','3'],sortOrder:3},
  {id:'YT04',code:'YT04',name:'Thôn Tân Hiệp',aliases:['Tân Hiệp','Thôn 04','4'],sortOrder:4},
  {id:'YT05',code:'YT05',name:'Bản Đồng Thép',aliases:['Đồng Thép','Bản 05','5'],sortOrder:5},
  {id:'YT06',code:'YT06',name:'Thôn Tam Hiệp',aliases:['Tam Hiệp','Thôn 06','6'],sortOrder:6},
  {id:'YT07',code:'YT07',name:'Thôn Đồng Nhân',aliases:['Đồng Nhân','Thôn 07','7'],sortOrder:7},
  {id:'YT08',code:'YT08',name:'Thôn Đồng Lạc',aliases:['Đồng Lạc','Thôn 08','8'],sortOrder:8},
  {id:'YT09',code:'YT09',name:'Thôn Dầm Chúc',aliases:['Dầm Chúc','Thôn 09','9'],sortOrder:9},
  {id:'YT10',code:'YT10',name:'Thôn Tân Sỏi',aliases:['Tân Sỏi','Thôn 10','10'],sortOrder:10},
  {id:'YT11',code:'YT11',name:'Thôn Yên Cư',aliases:['Yên Cư','Thôn 11','11'],sortOrder:11},
  {id:'YT12',code:'YT12',name:'Thôn Đồng Tâm',aliases:['Đồng Tâm','Thôn 12','12'],sortOrder:12}
];
const MILITIA_CATEGORIES_ = [
  {code:'first_year',label:'Chiến sĩ dân quân năm thứ nhất',requiresVillage:true},
  {code:'mobile',label:'Dân quân cơ động',requiresVillage:true},
  {code:'on_site',label:'Dân quân tại chỗ',requiresVillage:true},
  {code:'specialist',label:'Dân quân binh chủng',requiresVillage:true},
  {code:'standing_militia',label:'Dân quân thường trực',requiresVillage:false,villageOptional:true},
  {code:'ban_chqs_standing',label:'Lực lượng thường trực Ban CHQS xã Yên Thế',requiresVillage:false}
];
const FORCE_STATUSES_ = [
  {code:'active',label:'Đang phục vụ'},
  {code:'temporarily_absent',label:'Tạm vắng'},
  {code:'left_force',label:'Đã ra khỏi lực lượng'}
];

function foldText_(value){
  return String(value == null ? '' : value).trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d')
    .replace(/[–—_/.,;:()]+/g,' ').replace(/-/g,' ').replace(/\s+/g,' ').trim();
}
function compactText_(value){ return foldText_(value).replace(/\s+/g,''); }
function canonicalUnitName_(value){
  const c = compactText_(value);
  if (['thammuu','phongthammuu','banthammuu'].indexOf(c) >= 0) return 'Phòng Tham mưu';
  if (['chinhtri','phongchinhtri','banchinhtri'].indexOf(c) >= 0) return 'Phòng Chính trị';
  if (['hckt','phonghckt','banhckt','phonghaucan','haucan kythuat'.replace(/\s+/g,''),'phonghaucan kythuat'.replace(/\s+/g,'')].indexOf(c) >= 0) return 'Phòng HC-KT';
  if (['banchqsxayenthe','bchqsxayenthe','banchihuyquansuxayenthe','banchqsxa','bchqsxa'].indexOf(c) >= 0) return 'Ban CHQS xã Yên Thế';
  return '';
}
function requireCanonicalUnit_(value){
  const unit = canonicalUnitName_(value);
  if (!unit) throw new Error('Vui lòng chọn đơn vị trong danh sách chuẩn.');
  return unit;
}
// Vai tro chuan: admin | political_officer | instructor | leader | member.
// Tuong thich nguoc: sheet cu luu chinh tri vien la 'chi-huy' nen gia tri nay
// van doc la political_officer; leader chi tu token tuong minh
// leader/commander/lanh dao/chi huy truong, khong suy tu 'chi-huy'.
function normalizeRole_(value){
  if (Array.isArray(value)) {
    const order = ['guest','member','instructor','political_officer','leader','admin'];
    let best = '';
    value.forEach(function(item){
      const role = normalizeRole_(item);
      if (!best || order.indexOf(role) > order.indexOf(best)) best = role;
    });
    return best || 'member';
  }
  if (value && typeof value === 'object') {
    return normalizeRole_(value.code || value.id || value.key || value.value || value.name || value.label || '');
  }
  const r = foldText_(value).replace(/\s+/g,'_');
  if (['admin','administrator','system_admin','super_admin','quan_tri','quan_tri_vien','quan_tri_he_thong'].indexOf(r) >= 0) return 'admin';
  if (['leader','commander','lanh_dao','chi_huy_truong','pho_chi_huy_truong','chi_huy_don_vi'].indexOf(r) >= 0) return 'leader';
  if (['political_officer','chinh_tri_vien','can_bo_chinh_tri','chi_huy','officer'].indexOf(r) >= 0) return 'political_officer';
  if (['instructor','giang_vien','giao_vien','teacher','lecturer'].indexOf(r) >= 0) return 'instructor';
  if (r === 'guest') return 'guest';
  return 'member';
}
// Gia tri ghi vao cot 'Vai tro': canonical tuong minh, rieng member ghi 'user'
// de khop du lieu cu. Khong ghi 'chi-huy' nua.
function isKnownRoleInput_(value){
  if (Array.isArray(value)) return value.length > 0 && value.every(isKnownRoleInput_);
  if (value && typeof value === 'object') return isKnownRoleInput_(value.code || value.id || value.key || value.value || value.name || value.label || '');
  const r = foldText_(value).replace(/\s+/g,'_');
  return ['admin','administrator','system_admin','super_admin','quan_tri','quan_tri_vien','quan_tri_he_thong',
    'leader','commander','lanh_dao','chi_huy_truong','pho_chi_huy_truong','chi_huy_don_vi',
    'political_officer','chinh_tri_vien','can_bo_chinh_tri','chi_huy','officer',
    'instructor','giang_vien','giao_vien','teacher','lecturer',
    'member','user','learner','student','hoc_vien','dan_quan'].indexOf(r) >= 0;
}
function storedRole_(value){
  const role = normalizeRole_(value);
  return role === 'member' ? 'user' : role;
}
function normalizeAccountStatus_(value){
  const s = foldText_(value);
  if (['active','approved','da duyet','hoat dong','kich hoat'].indexOf(s) >= 0) return 'active';
  if (['suspended','locked','khoa','tam khoa'].indexOf(s) >= 0) return 'suspended';
  if (['rejected','denied','tu choi'].indexOf(s) >= 0) return 'rejected';
  return 'pending';
}
function truthy_(value){ return value === true || value === 1 || ['true','1','yes','co','x'].indexOf(foldText_(value)) >= 0; }
function parseJsonArray_(value){
  if (Array.isArray(value)) return value;
  const text = String(value || '').trim();
  if (!text) return [];
  try { const parsed = JSON.parse(text); if (Array.isArray(parsed)) return parsed; } catch (e) {}
  return text.split(/[,;|]/).map(function(x){ return x.trim(); }).filter(Boolean);
}
function normalizePhone_(value){
  let phone = String(value || '').trim().replace(/[\s.\-()]/g,'');
  if (phone.indexOf('+84') === 0) phone = '0' + phone.slice(3);
  if (phone.indexOf('84') === 0 && phone.length === 11) phone = '0' + phone.slice(2);
  return phone;
}
function generateUsername_(fullName){
  return foldText_(fullName).replace(/[^a-z0-9]+/g,'');
}
function isStrongPassword_(password){
  const p = String(password || '');
  return p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p) && p !== '123456';
}
function hashPassword_(password, salt){
  let value = String(password) + ':' + salt;
  for (let i = 0; i < 1000; i++) value = sha256Hex(value + ':' + salt);
  return 'v2$1000$' + value;
}
function verifyPasswordHash_(password, salt, storedHash){
  const stored = String(storedHash || '');
  if (stored.indexOf('v2$1000$') === 0) return hashPassword_(password, salt) === stored;
  return sha256Hex(String(password) + ':' + salt) === stored; // tuong thich tai khoan cu
}
function newSalt_(){ return Utilities.getUuid().replace(/-/g,''); }
function resolveVillage_(value){
  const raw = String(value || '').trim();
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const folded = foldText_(raw);
  for (let i = 0; i < VILLAGE_CATALOG_.length; i++) {
    const v = VILLAGE_CATALOG_[i];
    if (upper === v.id || upper === v.code || folded === foldText_(v.name)) return v;
    for (let k = 0; k < v.aliases.length; k++) if (folded === foldText_(v.aliases[k])) return v;
  }
  return null;
}
function normalizeMilitiaCategory_(value){
  const raw = String(value || '').trim();
  const f = foldText_(raw);
  if (raw === 'ban_chqs_standing' || (f.indexOf('ban chqs') >= 0 && (f.indexOf('thuong truc') >= 0 || f.indexOf('can bo') >= 0))) return 'ban_chqs_standing';
  if (raw === 'standing_militia' || f.indexOf('dan quan thuong truc') >= 0 || compactText_(raw) === 'dqtt') return 'standing_militia';
  if (f === 'thuong truc') return '';
  if (raw === 'first_year' || f.indexOf('nam thu nhat') >= 0) return 'first_year';
  if (raw === 'mobile' || f.indexOf('co dong') >= 0) return 'mobile';
  if (raw === 'on_site' || f.indexOf('tai cho') >= 0) return 'on_site';
  if (raw === 'specialist' || f.indexOf('binh chung') >= 0) return 'specialist';
  return '';
}
function normalizeForceStatus_(value){
  const raw = String(value || '').trim();
  const f = foldText_(raw);
  if (!raw || raw === 'active' || f === 'dang phuc vu') return 'active';
  if (raw === 'temporarily_absent' || f === 'tam vang') return 'temporarily_absent';
  if (raw === 'left_force' || f.indexOf('ra khoi') >= 0) return 'left_force';
  return '';
}
function categoryLabel_(code){
  const found = MILITIA_CATEGORIES_.filter(function(x){ return x.code === code; })[0];
  return found ? found.label : '';
}

function ensureExtraHeaders_(sheet, headers){
  const lastColumn = Math.max(sheet.getLastColumn(), 1);
  const current = sheet.getLastRow() > 0 ? sheet.getRange(1,1,1,lastColumn).getValues()[0].map(function(x){ return String(x || '').trim(); }) : [];
  const missing = headers.filter(function(h){ return current.indexOf(h) < 0; });
  if (missing.length) { sheet.getRange(1, current.length + 1, 1, missing.length).setValues([missing]); sheet.setFrozenRows(1); }
  return missing;
}
function ensureMilitiaSheets_(ss){
  let villages = ss.getSheetByName('VillageCatalog');
  if (!villages) villages = ss.insertSheet('VillageCatalog');
  ensureExtraHeaders_(villages, ['id','code','name','aliases','sortOrder','isPlaceholderName','updatedAt']);
  const existing = {};
  if (villages.getLastRow() > 1) {
    villages.getRange(2,1,villages.getLastRow()-1,1).getValues().forEach(function(r){ existing[String(r[0])] = true; });
  }
  const rows = VILLAGE_CATALOG_.filter(function(v){ return !existing[v.id]; }).map(function(v){
    return [v.id,v.code,v.name,JSON.stringify(v.aliases),v.sortOrder,false,nowISO()];
  });
  if (rows.length) villages.getRange(villages.getLastRow()+1,1,rows.length,7).setValues(rows);

  let history = ss.getSheetByName('MilitiaForceHistory');
  if (!history) history = ss.insertSheet('MilitiaForceHistory');
  ensureExtraHeaders_(history, ['id','userId','changedBy','fromVillageId','toVillageId','fromCategory','toCategory','fromStatus','toStatus','note','changedAt']);

  let assignments = ss.getSheetByName('MilitiaAssignments');
  if (!assignments) assignments = ss.insertSheet('MilitiaAssignments');
  ensureExtraHeaders_(assignments, ['id','targetType','targetId','scope','villageId','militiaCategory','recipientCount','recipientIds','deadline','required','note','createdBy','createdAt','operationId','planId','planVersion','lessonId','lessonVersion','assignedBy','operationFingerprint']);
  return {villages:villages, history:history, assignments:assignments};
}
var ENSURE_TABLES_CACHE_ = null;
function ensureTables_(){
  if (ENSURE_TABLES_CACHE_) return ENSURE_TABLES_CACHE_;
  const base = ensureTablesLegacy_();
  const users = base.ss.getSheetByName(CONFIG.SHEET_USERS);
  ensureExtraHeaders_(users, USER_EXTRA_HEADERS_);
  ensureMilitiaSheets_(base.ss);
  ensureQualitySheet_(base.ss);
  ENSURE_TABLES_CACHE_ = base;
  return base;
}
function getSheet(name){ return ensureTables_().ss.getSheetByName(name); }
function headerMap_(sheet){
  const headers = sheet.getRange(1,1,1,Math.max(sheet.getLastColumn(),1)).getValues()[0].map(function(x){ return String(x || '').trim(); });
  const map = {};
  headers.forEach(function(h,i){ if (h) map[h] = i; });
  return {headers:headers, map:map};
}
function userFromRow_(row, map, rowIndex){
  const get = function(name){ return map[name] == null ? '' : row[map[name]]; };
  const village = resolveVillage_(get('villageId') || get('villageName'));
  const category = normalizeMilitiaCategory_(get('militiaCategory'));
  const unit = canonicalUnitName_(get('Đơn vị')) || String(get('Đơn vị') || '');
  return {
    rowIndex: rowIndex,
    id: String(get('ID') || ''),
    name: String(get('Họ và tên') || ''),
    fullName: String(get('Họ và tên') || ''),
    username: String(get('Tài khoản') || '').trim().toLowerCase(),
    unit: unit,
    organizationName: unit,
    role: normalizeRole_(get('Vai trò')),
    rawRole: String(get('Vai trò') || ''),
    status: normalizeAccountStatus_(get('Trạng thái')),
    accountStatus: normalizeAccountStatus_(get('Trạng thái')),
    hash: String(get('Mật khẩu (băm)') || ''),
    salt: String(get('Muối') || ''),
    created: get('Ngày tạo'), createdAt: get('Ngày tạo'),
    updated: get('Cập nhật'), updatedAt: get('Cập nhật'),
    email: String(get('email') || '').trim().toLowerCase(),
    phone: normalizePhone_(get('phone')),
    birthYear: Number(get('birthYear') || 0) || '',
    villageId: village ? village.id : String(get('villageId') || ''),
    village: village ? village.name : String(get('villageName') || ''),
    villageName: village ? village.name : String(get('villageName') || ''),
    militiaCategory: category,
    militiaCategoryLabel: categoryLabel_(category),
    forceStatus: category || village ? (normalizeForceStatus_(get('forceStatus')) || 'active') : '',
    position: String(get('position') || ''),
    isPartyMember: (function(v){const t=String(v==null?'':v).trim().toLowerCase();if(['true','1','có','co','đảng viên'].indexOf(t)>=0||v===true)return true;if(['false','0','không','khong','chưa'].indexOf(t)>=0||v===false)return false;return undefined;})(get('isPartyMember')),
    joinedForceAt: String(get('joinedForceAt') || ''),
    note: String(get('note') || ''),
    mustChangePassword: truthy_(get('mustChangePassword')),
    passwordChangedAt: String(get('passwordChangedAt') || ''),
    managementScopes: parseJsonArray_(get('managementScopes')).map(String),
    forceHistory: parseJsonArray_(get('forceHistory')),
    activationStatus: String(get('activationStatus') || ''),
    handoverConfirmedAt: String(get('handoverConfirmedAt') || ''),
    handoverConfirmedBy: String(get('handoverConfirmedBy') || ''),
    activationExpiresAt: String(get('activationExpiresAt') || ''),
    activationCodeHash: String(get('activationCodeHash') || ''), activationCodeSalt: String(get('activationCodeSalt') || '')
  };
}
function listAllUsers_(){
  const sheet = getSheet(CONFIG.SHEET_USERS);
  ensureExtraHeaders_(sheet, USER_EXTRA_HEADERS_);
  if (sheet.getLastRow() < 2) return [];
  const hm = headerMap_(sheet);
  const values = sheet.getRange(2,1,sheet.getLastRow()-1,sheet.getLastColumn()).getValues();
  return values.map(function(row,i){ return userFromRow_(row, hm.map, i+2); }).filter(function(u){ return u.id || u.username; });
}
function findUserRecord_(predicate){
  const users = listAllUsers_();
  for (let i = 0; i < users.length; i++) if (predicate(users[i])) return users[i];
  return null;
}
function findUserByUsername(username){
  const key = String(username || '').trim().toLowerCase();
  const user = findUserRecord_(function(u){ return u.username === key; });
  return user ? {rowIndex:user.rowIndex, data:user} : null;
}
function findUserByLogin_(login){
  const raw = String(login || '').trim();
  const lower = raw.toLowerCase();
  const phone = normalizePhone_(raw);
  return findUserRecord_(function(u){
    return u.username === lower || (u.email && u.email === lower) || (phone && u.phone === phone);
  });
}
function getUserById(userId){
  var sheet = getSheet(CONFIG.SHEET_USERS);
  var hit = findSheetRowByColumnValue_(sheet, 'ID', userId);
  if (hit) {
    var map = {}; hit.headers.forEach(function(h, i){ if (h) map[h] = i; });
    return userFromRow_(hit.row, map, hit.rowIndex);
  }
  return findUserRecord_(function(u){ return String(u.id) === String(userId); });
}
function findUserByIdOrUsername_(value){
  const raw = String(value || '').trim();
  return findUserRecord_(function(u){ return String(u.id) === raw || u.username === raw.toLowerCase(); });
}
function findSheetRowByColumnValue_(sheet, headerName, value) {
  if (!sheet || sheet.getLastRow() < 2) return null;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
    .map(function(h){ return String(h || '').trim(); });
  var col = headers.indexOf(headerName);
  if (col < 0) return null;
  try {
    var found = sheet.getRange(2, col + 1, sheet.getLastRow() - 1, 1)
      .createTextFinder(String(value)).matchEntireCell(true).findNext();
    if (!found) return null;
    var rowIndex = found.getRow();
    return { rowIndex: rowIndex, headers: headers,
      row: sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0] };
  } catch (e) { return null; }
}
function getUserByToken(token){
  if (!token) return null;
  var sheet = getSheetLegacy_(CONFIG.SHEET_SESSIONS);
  var hit = findSheetRowByColumnValue_(sheet, 'Token', token);
  if (hit) {
    var exp = hit.row[hit.headers.indexOf('Hết hạn')];
    if (new Date(exp).getTime() < Date.now()) return null;
    return getUserById(hit.row[hit.headers.indexOf('UserID')]);
  }
  if (sheet.getLastRow() < 2) return null;
  var values = sheet.getDataRange().getValues();
  var h = values[0];
  var ix = {tok:h.indexOf('Token'), uid:h.indexOf('UserID'), exp:h.indexOf('Hết hạn')};
  var now = Date.now();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][ix.tok]) === String(token)) {
      if (new Date(values[i][ix.exp]).getTime() < now) return null;
      return getUserById(values[i][ix.uid]);
    }
  }
  return null;
}
function isMilitiaUser_(user){ if(!user||!(user.villageId||user.militiaCategory))return false; var unit=canonicalUnitName_(user.organizationName||user.unit); return !unit||unit==='Ban CHQS xã Yên Thế'; }
function canManageMilitiaForce_(actor){
  if (!actor || actor.status !== 'active' || actor.mustChangePassword) return false;
  if (['admin','political_officer','leader'].indexOf(actor.role) < 0) return false;
  const scopes = actor.managementScopes || [];
  for (let i = 0; i < MILITIA_SCOPES_.length; i++) if (scopes.indexOf(MILITIA_SCOPES_[i]) >= 0) return true;
  return canonicalUnitName_(actor.unit) === 'Ban CHQS xã Yên Thế';
}
function requireActor_(token, allowMustChangePassword){
  const actor = getUserByToken(token);
  if (!actor) throw new Error('Phiên đăng nhập đã hết hạn hoặc không hợp lệ.');
  if (actor.status !== 'active') throw new Error('Tài khoản chưa được phê duyệt hoặc đang bị khóa.');
  if (actor.mustChangePassword && !allowMustChangePassword) {
    throw new Error('Cần đổi mật khẩu lần đầu trước khi sử dụng chức năng nghiệp vụ.');
  }
  return actor;
}
function requireAdminActor_(token, allowPolitical){
  const actor = requireActor_(token);
  if (actor.mustChangePassword) throw new Error('Cần đổi mật khẩu lần đầu trước khi quản trị.');
  const roles = allowPolitical ? ['admin','political_officer','instructor','leader'] : ['admin'];
  if (roles.indexOf(actor.role) < 0) throw new Error('Không đủ quyền quản trị.');
  return actor;
}
function requireMilitiaScope_(token){
  const actor = requireActor_(token);
  if (!canManageMilitiaForce_(actor)) throw new Error('Chỉ admin/chính trị viên Ban CHQS xã Yên Thế hoặc tài khoản được cấp phạm vi quản lý dân quân mới thực hiện được thao tác này.');
  return actor;
}
function publicUser_(user, maskMilitiaDetail){
  if (!user) return null;
  const out = {
    id:user.id, name:user.name, fullName:user.fullName, username:user.username,
    unit:user.unit, organizationName:user.organizationName, role:user.role,
    status:user.status, accountStatus:user.status,
    email:user.email || '', phone:user.phone || '', birthYear:user.birthYear || '',
    villageId:user.villageId || '', village:user.village || '', villageName:user.villageName || '',
    militiaCategory:user.militiaCategory || '', militiaCategoryLabel:user.militiaCategoryLabel || '',
    forceStatus:user.forceStatus || '', position:user.position || '', isPartyMember:(user.isPartyMember===undefined?null:user.isPartyMember),
    joinedForceAt:user.joinedForceAt || '', note:user.note || '',
    mustChangePassword:Boolean(user.mustChangePassword),
    activationStatus:user.activationStatus || '',handoverConfirmedAt:user.handoverConfirmedAt || '',
    handoverConfirmedBy:user.handoverConfirmedBy || '',activationExpiresAt:user.activationExpiresAt || '',
    passwordChangedAt:user.passwordChangedAt || '',
    managementScopes:user.managementScopes || [], forceHistory:user.forceHistory || [],
    created:user.createdAt, createdAt:user.createdAt, updated:user.updatedAt, updatedAt:user.updatedAt
  };
  if (maskMilitiaDetail && isMilitiaUser_(user)) {
    out.username=''; out.email=''; out.phone=''; out.birthYear='';
    out.villageId=''; out.village=''; out.villageName='';
    out.militiaCategory=''; out.militiaCategoryLabel=''; out.forceStatus='';
    out.position=''; out.joinedForceAt=''; out.note='';
    out.passwordChangedAt=''; out.managementScopes=[]; out.forceHistory=[];
    out.militiaDetailMasked=true;
  }
  return out;
}
function setUserFields_(rowIndex, fields){
  const sheet = getSheet(CONFIG.SHEET_USERS);
  ensureExtraHeaders_(sheet, USER_EXTRA_HEADERS_);
  const hm = headerMap_(sheet);
  Object.keys(fields).forEach(function(name){
    if (hm.map[name] == null) throw new Error('Thiếu cột dữ liệu: ' + name);
    sheet.getRange(rowIndex, hm.map[name] + 1).setValue(fields[name]);
  });
  if (hm.map['Cập nhật'] != null) sheet.getRange(rowIndex, hm.map['Cập nhật'] + 1).setValue(nowISO());
}
function updateUserRow(rowIndex, obj){
  const fields = {};
  if (obj.name != null) fields['Họ và tên'] = obj.name;
  if (obj.unit != null) fields['Đơn vị'] = obj.unit;
  if (obj.role != null) fields['Vai trò'] = obj.role;
  if (obj.status != null) fields['Trạng thái'] = obj.status;
  USER_EXTRA_HEADERS_.forEach(function(h){ if (obj[h] != null) fields[h] = obj[h]; });
  setUserFields_(rowIndex, fields);
}
function appendUserRow_(record){
  const sheet = getSheet(CONFIG.SHEET_USERS);
  ensureExtraHeaders_(sheet, USER_EXTRA_HEADERS_);
  const hm = headerMap_(sheet);
  const row = hm.headers.map(function(h){ return record[h] == null ? '' : record[h]; });
  sheet.appendRow(row);
  return sheet.getLastRow();
}
function revokeSessions_(userId, exceptToken){
  const sheet = getSheetLegacy_(CONFIG.SHEET_SESSIONS);
  if (sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getValues();
  const h = values[0];
  const ix = {tok:h.indexOf('Token'), uid:h.indexOf('UserID')};
  let removed = 0;
  for (let i = values.length - 1; i >= 1; i--) {
    if (String(values[i][ix.uid]) === String(userId) && String(values[i][ix.tok]) !== String(exceptToken || '')) {
      sheet.deleteRow(i + 1); removed++;
    }
  }
  return removed;
}

function insertUser(input){
  const name = String(input.name || input.fullName || '').trim();
  const username = String(input.username || '').trim().toLowerCase();
  const unit = requireCanonicalUnit_(input.unit);
  const password = String(input.password || '');
  if (!name || !username) throw new Error('Thiếu họ tên hoặc tên đăng nhập.');
  if (!/^[a-z0-9][a-z0-9._-]{2,}$/.test(username)) throw new Error('Tên đăng nhập chỉ gồm chữ thường không dấu, số, dấu chấm, gạch dưới hoặc gạch nối.');
  if (!isStrongPassword_(password)) throw new Error('Mật khẩu phải ít nhất 8 ký tự, gồm cả chữ và số.');
  if (findUserByLogin_(username)) throw new Error('Tài khoản đã tồn tại.');
  const id = 'U_' + Utilities.getUuid().replace(/-/g,'').slice(0,16);
  const salt = newSalt_();
  const t = nowISO();
  appendUserRow_({
    'ID':id,'Họ và tên':name,'Tài khoản':username,'Đơn vị':unit,'Vai trò':'user','Trạng thái':'pending',
    'Mật khẩu (băm)':hashPassword_(password,salt),'Muối':salt,'Ngày tạo':t,'Cập nhật':t,
    email:'',phone:'',birthYear:'',villageId:'',villageName:'',militiaCategory:'',forceStatus:'',
    position:'',joinedForceAt:'',note:'',mustChangePassword:false,passwordChangedAt:t,
    managementScopes:'[]',forceHistory:'[]'
  });
  return publicUser_(getUserById(id), false);
}
function actionRegister_(body, ip, ua){
  const user = insertUser(body || {});
  auditLog({user:{id:user.id,username:user.username},event:'register',detail:{unit:user.unit,status:'pending'},ip:ip,ua:ua});
  return j({ok:true,user:user,message:'Đăng ký đã được ghi nhận. Tài khoản chờ quản trị phê duyệt.'});
}
const LOGIN_MAX_FAILURES_ = 5;
const LOGIN_WINDOW_SECONDS_ = 15 * 60;
function loginAttemptKey_(login){ return 'login_fail_' + sha256Hex(String(login || '').trim().toLowerCase()); }
function loginFailures_(login){
  try { return Number(CacheService.getScriptCache().get(loginAttemptKey_(login)) || 0); } catch (e) { return 0; }
}
function recordLoginFailure_(login){
  try {
    const cache = CacheService.getScriptCache();
    cache.put(loginAttemptKey_(login), String(loginFailures_(login) + 1), LOGIN_WINDOW_SECONDS_);
  } catch (e) { /* Cache lỗi không được chặn đăng nhập hợp lệ. */ }
}
function clearLoginFailures_(login){
  try { CacheService.getScriptCache().remove(loginAttemptKey_(login)); } catch (e) {}
}
function actionLogin_(body, ip, ua){
  const login = String(body.username || body.account || body.emailOrPhone || '').trim();
  const password = String(body.password || '');
  if (loginFailures_(login) >= LOGIN_MAX_FAILURES_) {
    auditLog({user:{username:login},event:'login_rate_limited',detail:{},ip:ip,ua:ua});
    return j({ok:false,code:'LOGIN_RATE_LIMITED',error:'Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau 15 phút hoặc liên hệ quản trị viên.'});
  }
  const user = findUserByLogin_(login);
  if (!user || !verifyPasswordHash_(password, user.salt, user.hash)) {
    recordLoginFailure_(login);
    auditLog({user:{username:login},event:'login_fail',detail:{reason:'invalid_credentials'},ip:ip,ua:ua});
    return j({ok:false,error:'Tài khoản hoặc mật khẩu không đúng.'});
  }
  if (user.status === 'pending') return j({ok:false,error:'Tài khoản đang chờ phê duyệt.'});
  if (user.status !== 'active') return j({ok:false,error:'Tài khoản đang bị khóa hoặc đã bị từ chối.'});
  const activationStatus = user.activationStatus || (user.mustChangePassword ? 'pending_handover' : 'activated');
  if (user.mustChangePassword && activationStatus !== 'ready')
    return j({ok:false,code:'HANDOVER_NOT_CONFIRMED',error:'Tài khoản chưa được xác nhận bàn giao trực tiếp.'});
  if (user.mustChangePassword && (!user.activationExpiresAt || new Date(user.activationExpiresAt).getTime() < Date.now())) {
    setUserFields_(user.rowIndex,{activationStatus:'pending_handover',handoverConfirmedAt:'',handoverConfirmedBy:'',activationExpiresAt:'',activationCodeHash:'',activationCodeSalt:''});
    auditLog({user:user,event:'first_login_window_expired',detail:{},ip:ip,ua:ua});
    return j({ok:false,code:'FIRST_LOGIN_WINDOW_EXPIRED',error:'Cửa sổ đăng nhập lần đầu đã hết; liên hệ quản trị viên xác nhận bàn giao lại.'});
  }
  clearLoginFailures_(login);
  const sess = createSession(user.id, ip, ua);
  auditLog({user:user,event:'login_ok',detail:{mustChangePassword:Boolean(user.mustChangePassword)},ip:ip,ua:ua});
  return j({ok:true,token:sess.token,expire:sess.expire,user:publicUser_(user,false)});
}
function actionMe_(body){
  const user = requireActor_(body.token, true);
  return j({ok:true,user:publicUser_(user,false)});
}
function actionChangePassword_(body, ip, ua){
  const user = requireActor_(body.token, true);
  if (user.mustChangePassword && user.activationStatus !== 'ready') throw new Error('HANDOVER_NOT_CONFIRMED: Tài khoản chưa được xác nhận bàn giao trực tiếp.');
  if (user.mustChangePassword && (!user.activationExpiresAt || new Date(user.activationExpiresAt).getTime() < Date.now())) { setUserFields_(user.rowIndex,{activationStatus:'pending_handover',handoverConfirmedAt:'',handoverConfirmedBy:'',activationExpiresAt:'',activationCodeHash:'',activationCodeSalt:''}); throw new Error('FIRST_LOGIN_WINDOW_EXPIRED: Cửa sổ đăng nhập lần đầu đã hết.'); }
  const current = String(body.currentPassword || body.oldPassword || '');
  const next = String(body.newPassword || '');
  if (!verifyPasswordHash_(current, user.salt, user.hash)) throw new Error('Mật khẩu hiện tại không đúng.');
  if (!isStrongPassword_(next)) throw new Error('Mật khẩu mới phải ít nhất 8 ký tự, gồm cả chữ và số, không được là mật khẩu tạm chung.');
  if (next === current) throw new Error('Mật khẩu mới phải khác mật khẩu hiện tại.');
  const salt = newSalt_();
  setUserFields_(user.rowIndex, {
    'Mật khẩu (băm)':hashPassword_(next,salt),'Muối':salt,
    mustChangePassword:false,passwordChangedAt:nowISO(),activationStatus:'activated',activationExpiresAt:'',activationCodeHash:'',activationCodeSalt:''
  });
  revokeSessions_(user.id, body.token);
  const updated = getUserById(user.id);
  auditLog({user:updated,event:'change_password',detail:{},ip:ip,ua:ua});
  return j({ok:true,message:'Đã đổi mật khẩu.',token:body.token,user:publicUser_(updated,false)});
}
function actionAdminListUsers_(body){
  const actor = requireAdminActor_(body.token, true);
  const canMilitia = canManageMilitiaForce_(actor);
  let users = listAllUsers_();
  if (actor.role !== 'admin') {
    users = users.filter(function(u){
      return canonicalUnitName_(u.unit) === canonicalUnitName_(actor.unit) || (canMilitia && isMilitiaUser_(u));
    });
    users = users.filter(function(u){ return u.role !== 'admin' || u.id === actor.id; });
  }
  return j({ok:true,users:users.map(function(u){ return publicUser_(u, !canMilitia); })});
}
function actionAdminSetRole_(body, ip, ua){
  const actor = requireAdminActor_(body.token, false);
  const target = findUserByIdOrUsername_(body.id || body.userId || body.username);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  if (isMilitiaUser_(target) && !canManageMilitiaForce_(actor)) throw new Error('Không có phạm vi quản lý dân quân.');
  if (!isKnownRoleInput_(body.role)) throw new Error('Vai trò không hợp lệ. Chỉ nhận admin, political_officer, instructor, leader hoặc member.');
  const role = normalizeRole_(body.role);
  const storedRole = storedRole_(role);
  setUserFields_(target.rowIndex, {'Vai trò':storedRole});
  auditLog({user:actor,event:'admin_set_role',detail:{username:target.username,role:role},ip:ip,ua:ua});
  return j({ok:true,user:publicUser_(getUserById(target.id), !canManageMilitiaForce_(actor))});
}
function actionAdminSetStatus_(body, ip, ua){
  const actor = requireAdminActor_(body.token, true);
  const target = findUserByIdOrUsername_(body.id || body.userId || body.username);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  const status = normalizeAccountStatus_(body.status);
  if (isMilitiaUser_(target)) {
    if (!canManageMilitiaForce_(actor)) throw new Error('Không có phạm vi quản lý dân quân.');
  } else if (actor.role !== 'admin') {
    if (canonicalUnitName_(target.unit) !== canonicalUnitName_(actor.unit) || target.role !== 'member') {
      throw new Error('Chính trị viên chỉ phê duyệt/tạm khóa người học cùng đơn vị.');
    }
  }
  setUserFields_(target.rowIndex, {'Trạng thái':status});
  if (status !== 'active') revokeSessions_(target.id, '');
  auditLog({user:actor,event:'admin_set_status',detail:{username:target.username,status:status},ip:ip,ua:ua});
  return j({ok:true,user:publicUser_(getUserById(target.id), !canManageMilitiaForce_(actor))});
}
function actionAdminSetUnit_(body, ip, ua){
  const actor = requireAdminActor_(body.token, false);
  const target = findUserByIdOrUsername_(body.id || body.userId || body.username);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  if (isMilitiaUser_(target) && !canManageMilitiaForce_(actor)) throw new Error('Không có phạm vi quản lý dân quân.');
  const unit = requireCanonicalUnit_(body.unit || body.unitId);
  setUserFields_(target.rowIndex, {'Đơn vị':unit});
  auditLog({user:actor,event:'admin_set_unit',detail:{username:target.username,unit:unit},ip:ip,ua:ua});
  return j({ok:true,user:publicUser_(getUserById(target.id), !canManageMilitiaForce_(actor))});
}
function actionAdminListAudit_(body){
  requireAdminActor_(body.token, true);
  const sheet = getSheetLegacy_(CONFIG.SHEET_AUDIT);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return j({ok:true,events:[],total:0,truncated:false});
  const h = sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0];
  const ix = {t:h.indexOf('Thời điểm'),uid:h.indexOf('UserID'),acc:h.indexOf('Tài khoản'),ev:h.indexOf('Sự kiện'),det:h.indexOf('Chi tiết JSON')};
  const limit = Math.min(2000, Math.max(1, Number(body.limit) || 1000));
  const from = body.from ? Date.parse(body.from) : NaN;
  const to = body.to ? Date.parse(body.to) : NaN;
  // Nhật ký append theo thời gian: chỉ đọc tối đa limit dòng cuối (bản cũ
  // đọc 1000 dòng đầu nên kỳ mới nhất biến mất khi sheet lớn), lọc kỳ tại
  // máy chủ và trả mới nhất trước.
  const count = Math.min(lastRow - 1, limit);
  const values = sheet.getRange(lastRow - count + 1, 1, count, sheet.getLastColumn()).getValues();
  const events = values.map(function(r){
    return {time:r[ix.t],userId:r[ix.uid],username:r[ix.acc],event:r[ix.ev],detail:r[ix.det]};
  }).filter(function(e){
    const t = Date.parse(e.time || '');
    return (!isFinite(from) || (isFinite(t) && t >= from)) && (!isFinite(to) || (isFinite(t) && t < to));
  }).reverse();
  return j({ok:true,events:events,total:events.length,truncated:lastRow - 1 > count});
}
function generatedTemporaryPassword_(){
  return 'Yt' + Utilities.getUuid().replace(/-/g,'').slice(0,10) + '7';
}
function actionAdminResetPassword_(body, ip, ua){
  const actor = requireAdminActor_(body.token, true);
  const target = findUserByIdOrUsername_(body.id || body.userId || body.username);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  const militia = isMilitiaUser_(target);
  if (militia && !canManageMilitiaForce_(actor)) throw new Error('Không có phạm vi quản lý dân quân.');
  if (!militia && actor.role !== 'admin') throw new Error('Chỉ admin hệ thống mới đặt lại mật khẩu tài khoản không thuộc dân quân.');
  let temporary = String(body.temporaryPassword || body.password || '');
  let generated = false;
  if (!temporary) { temporary = generatedTemporaryPassword_(); generated = true; }
  if (target.role === 'admin' && temporary === '123456') {
    throw new Error('Tài khoản admin vận hành chính thức không được dùng mật khẩu khởi tạo chung.');
  }
  if (!(militia && temporary === '123456') && !isStrongPassword_(temporary)) {
    throw new Error(militia ? 'Mật khẩu tạm dân quân là 123456 hoặc mật khẩu mạnh ít nhất 8 ký tự gồm chữ và số.' : 'Mật khẩu tạm phải ít nhất 8 ký tự, gồm cả chữ và số.');
  }
  const salt = newSalt_();
  setUserFields_(target.rowIndex, {
    'Mật khẩu (băm)':hashPassword_(temporary,salt),'Muối':salt,
    mustChangePassword:true,passwordChangedAt:nowISO(),activationStatus:'pending_handover',handoverConfirmedAt:'',handoverConfirmedBy:'',activationExpiresAt:'',activationCodeHash:'',activationCodeSalt:''
  });
  revokeSessions_(target.id, '');
  auditLog({user:actor,event:'admin_reset_password',detail:{username:target.username,militia:militia},ip:ip,ua:ua});
  const updated = getUserById(target.id);
  const out = {ok:true,message:'Đã đặt lại mật khẩu tạm. Người dùng phải đổi mật khẩu lần đăng nhập đầu.',user:publicUser_(updated,false)};
  if (generated) out.handover = {id:updated.id,fullName:updated.fullName,username:updated.username,temporaryPassword:temporary};
  return j(out);
}

function villageCatalogPublic_(){
  ensureTables_();
  return VILLAGE_CATALOG_.map(function(v){
    return {id:v.id,code:v.code,name:v.name,aliases:v.aliases,sortOrder:v.sortOrder,isPlaceholderName:false};
  });
}
function actionAdminListVillages_(body){
  requireActor_(body.token);
  return j({ok:true,villages:villageCatalogPublic_()});
}
function actionAdminRenameVillage_(body, ip, ua){
  const actor = requireMilitiaScope_(body.token);
  const village = resolveVillage_(body.id || body.villageId || body.code);
  const name = String(body.name || '').trim();
  if (!village || !name || name.length > 120) throw new Error('Thôn/bản hoặc tên mới không hợp lệ.');
  const sheet = ensureMilitiaSheets_(getOrCreateSpreadsheet_()).villages;
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === village.id) {
      sheet.getRange(i+1,3).setValue(name);
      sheet.getRange(i+1,6).setValue(false);
      sheet.getRange(i+1,7).setValue(nowISO());
      break;
    }
  }
  auditLog({user:actor,event:'admin_rename_village',detail:{code:village.code,oldName:village.name,newName:name},ip:ip,ua:ua});
  return j({ok:true,village:{id:village.id,code:village.code,name:name,aliases:village.aliases,sortOrder:village.sortOrder,isPlaceholderName:false},message:'Đã cập nhật tên thôn/bản trong bảng dữ liệu. Cần đồng bộ danh mục mã nguồn nếu đổi tên chính thức.'});
}
function actionAdminListMilitia_(body){
  requireMilitiaScope_(body.token);
  const users = listAllUsers_().filter(isMilitiaUser_);
  return j({ok:true,users:users.map(function(u){ return publicUser_(u,false); }),total:users.length});
}
function validateBulkRow_(input, existing, seen, commonTemporary, actor){
  const fullName = String(input.fullName || input.name || input['Họ và tên'] || '').trim();
  let username = String(input.username || input['Tên đăng nhập'] || '').trim().toLowerCase();
  if (!username && fullName) username = generateUsername_(fullName);
  const village = resolveVillage_(input.villageId || input.villageCode || input.village || input.villageName || input['Thôn/bản']);
  const category = normalizeMilitiaCategory_(input.militiaCategory || input.category || input['Nhóm lực lượng'] || input['Đối tượng dân quân'] || input['Đối tượng']);
  const roleInput = input.role || input['Vai trò'] || 'member';
  const role = isKnownRoleInput_(roleInput) ? normalizeRole_(roleInput) : '';
  const effectiveVillage = category === 'ban_chqs_standing' ? null : village;
  const forceStatus = normalizeForceStatus_(input.forceStatus || input['Trạng thái lực lượng'] || 'active');
  const phone = normalizePhone_(input.phone || input['Số điện thoại'] || '');
  const email = String(input.email || '').trim().toLowerCase();
  const birthYear = Number(input.birthYear || input['Năm sinh'] || 0) || '';
  const temporary = String(input.temporaryPassword || input.password || commonTemporary || '123456');
  const errors = [];
  const duplicateErrors = [];
  if (!fullName) errors.push('Thiếu họ tên');
  if (!/^[a-z0-9][a-z0-9._-]{2,}$/.test(username)) errors.push('Tên đăng nhập không hợp lệ');
  if (!category) errors.push('Nhóm lực lượng không thuộc 6 nhóm chuẩn hoặc ghi chưa rõ hai nhóm thường trực');
  if (category && ['first_year','mobile','on_site','specialist'].indexOf(category) >= 0 && !village) errors.push('Thôn/bản không thuộc danh mục 12 thôn/bản');
  if (category === 'standing_militia' && (input.villageId || input.villageCode || input.village || input.villageName || input['Thôn/bản']) && !village) errors.push('Thôn/bản cư trú không thuộc danh mục 12 thôn/bản');
  if (!role) errors.push('Vai trò không hợp lệ');
  if (role && role !== 'member' && category !== 'ban_chqs_standing') errors.push('Chỉ lực lượng thường trực Ban CHQS mới được cấp vai trò quản lý');
  if (role && role !== 'member' && (!actor || actor.role !== 'admin')) errors.push('Chỉ admin hệ thống mới tạo tài khoản quản lý hàng loạt');
  if (!forceStatus) errors.push('Trạng thái lực lượng không hợp lệ');
  if (phone && !/^0\d{8,10}$/.test(phone)) errors.push('Số điện thoại không hợp lệ');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Email không hợp lệ');
  if (birthYear && (birthYear < 1900 || birthYear > new Date().getFullYear())) errors.push('Năm sinh không hợp lệ');
  if (temporary !== '123456' && !isStrongPassword_(temporary)) errors.push('Mật khẩu tạm phải là 123456 hoặc mật khẩu mạnh');
  if (role === 'admin' && temporary === '123456') errors.push('Tài khoản admin vận hành chính thức không được dùng mật khẩu khởi tạo chung');
  if (existing.usernames[username]) duplicateErrors.push('Tên đăng nhập đã tồn tại trên hệ thống');
  if (seen.usernames[username]) duplicateErrors.push('Tên đăng nhập trùng trong đợt nhập');
  if (phone && existing.phones[phone]) duplicateErrors.push('Số điện thoại đã tồn tại trên hệ thống');
  if (phone && seen.phones[phone]) duplicateErrors.push('Số điện thoại trùng trong đợt nhập');
  if (email && existing.emails[email]) duplicateErrors.push('Email đã tồn tại trên hệ thống');
  if (email && seen.emails[email]) duplicateErrors.push('Email trùng trong đợt nhập');
  return {
    errors:errors, duplicateErrors:duplicateErrors, fullName:fullName, username:username, village:effectiveVillage, category:category, role:role,
    forceStatus:forceStatus, phone:phone, email:email, birthYear:birthYear, temporary:temporary,
    position:String(input.position || input['Chức vụ'] || '').trim(),
    joinedForceAt:String(input.joinedForceAt || input['Ngày vào lực lượng'] || '').trim(),
    note:String(input.note || input['Ghi chú'] || '').trim()
  };
}
function actionAdminBulkCreateMilitia_(body, ip, ua){
  const actor = requireMilitiaScope_(body.token);
  const inputs = Array.isArray(body.users) ? body.users : [];
  if (!inputs.length) throw new Error('Chưa có dòng dân quân nào để nhập.');
  if (inputs.length > 300) throw new Error('Mỗi lần nhập tối đa 300 dòng. Phần mềm tự chia 560 dòng thành 2 lô.');
  const dryRun = truthy_(body.dryRun || body.previewOnly);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureTables_();
    const all = listAllUsers_();
    const existing = {usernames:{},phones:{},emails:{},usersByUsername:{}};
    all.forEach(function(u){
      if (u.username) { existing.usernames[u.username] = true; existing.usersByUsername[u.username] = u; }
      if (u.phone) existing.phones[u.phone] = true;
      if (u.email) existing.emails[u.email] = true;
    });
    const seen = {usernames:{},phones:{},emails:{}};
    const valid = [], failed = [], skipped = [], updates = [];
    inputs.forEach(function(input, index){
      const row = validateBulkRow_(input || {}, existing, seen, body.temporaryPassword, actor);
      const rowNumber = Number(input && input.rowNumber) || index + 2;
      const existingUser = existing.usersByUsername[row.username];
      const onlyExistingUsername = existingUser && row.duplicateErrors.length === 1 &&
        row.duplicateErrors[0] === 'Tên đăng nhập đã tồn tại trên hệ thống' && !seen.usernames[row.username];
      if (!row.errors.length && onlyExistingUsername) {
        row.existingUser = existingUser;
        row.rowNumber = rowNumber;
        updates.push(row);
        seen.usernames[row.username] = true;
        if (row.phone) seen.phones[row.phone] = true;
        if (row.email) seen.emails[row.email] = true;
      } else if (!row.errors.length && row.duplicateErrors.length) {
        skipped.push({rowNumber:rowNumber,username:row.username,code:'DUPLICATE_ACCOUNT',error:row.duplicateErrors.join('; ')});
      } else if (row.errors.length || row.duplicateErrors.length) {
        failed.push({rowNumber:rowNumber,username:row.username,code:'VALIDATION_ERROR',error:row.errors.concat(row.duplicateErrors).join('; ')});
      } else {
        valid.push(row);
        seen.usernames[row.username] = true;
        if (row.phone) seen.phones[row.phone] = true;
        if (row.email) seen.emails[row.email] = true;
      }
    });
    if (dryRun) {
      return j({ok:true,dryRun:true,build:MILITIA_BUILD_,categories:MILITIA_CATEGORIES_.length,
        validCount:valid.length,updatedCount:updates.length,skippedCount:skipped.length,failedCount:failed.length,skipped:skipped,failed:failed,
        message:'Kiểm tra trước nhập: tạo mới ' + valid.length + ', gắn hồ sơ cho tài khoản có sẵn ' + updates.length + ', bỏ qua ' + skipped.length + ', lỗi ' + failed.length + '. Chưa ghi dữ liệu.'});
    }
    const sheet = getSheet(CONFIG.SHEET_USERS);
    const hm = headerMap_(sheet);
    const t = nowISO();
    const created = [], updated = [], handover = [], historyRows = [];
    updates.forEach(function(row){
      const target = row.existingUser;
      const history = Array.isArray(target.forceHistory) ? target.forceHistory.slice() : [];
      history.push({changedAt:t,changedBy:actor.username,fromVillageId:target.villageId || '',toVillageId:row.village ? row.village.id : '',
        fromCategory:target.militiaCategory || '',toCategory:row.category,fromStatus:target.forceStatus || '',toStatus:row.forceStatus,
        note:'Gắn hồ sơ lực lượng cho tài khoản đã tồn tại khi nhập hàng loạt'});
      const fields = {
        'Đơn vị':'Ban CHQS xã Yên Thế','Cập nhật':t,
        villageId:row.village ? row.village.id : '',villageName:row.village ? row.village.name : '',
        militiaCategory:row.category,forceStatus:row.forceStatus,position:row.position || target.position || '',
        joinedForceAt:row.joinedForceAt || target.joinedForceAt || '',note:row.note || target.note || '',
        forceHistory:JSON.stringify(history)
      };
      if (row.phone) fields.phone = row.phone;
      if (row.email) fields.email = row.email;
      if (row.birthYear) fields.birthYear = row.birthYear;
      if (target.role !== 'admin' && row.role) fields['Vai trò'] = storedRole_(row.role);
      setUserFields_(target.rowIndex, fields);
      updated.push({id:target.id,fullName:target.fullName,username:target.username,unit:'Ban CHQS xã Yên Thế',role:target.role,status:target.status,
        villageId:fields.villageId,village:fields.villageName,militiaCategory:row.category,forceStatus:row.forceStatus,updatedExisting:true});
      historyRows.push(['H_' + Utilities.getUuid().replace(/-/g,'').slice(0,16),target.id,actor.id,target.villageId || '',fields.villageId,
        target.militiaCategory || '',row.category,target.forceStatus || '',row.forceStatus,'Gắn hồ sơ lực lượng cho tài khoản đã tồn tại',t]);
    });
    const records = valid.map(function(row){
      const id = 'U_' + Utilities.getUuid().replace(/-/g,'').slice(0,16);
      const salt = newSalt_();
      const history = [{changedAt:t,changedBy:actor.username,fromVillageId:'',toVillageId:row.village ? row.village.id : '',
        fromCategory:'',toCategory:row.category,fromStatus:'',toStatus:row.forceStatus,note:'Tạo tài khoản dân quân hàng loạt'}];
      const record = {
        'ID':id,'Họ và tên':row.fullName,'Tài khoản':row.username,'Đơn vị':'Ban CHQS xã Yên Thế',
        'Vai trò':storedRole_(row.role),'Trạng thái':'active','Mật khẩu (băm)':hashPassword_(row.temporary,salt),'Muối':salt,
        'Ngày tạo':t,'Cập nhật':t,email:row.email,phone:row.phone,birthYear:row.birthYear,
        villageId:row.village ? row.village.id : '',villageName:row.village ? row.village.name : '',militiaCategory:row.category,
        forceStatus:row.forceStatus,position:row.position,joinedForceAt:row.joinedForceAt,note:row.note,
        mustChangePassword:true,passwordChangedAt:t,managementScopes:'[]',forceHistory:JSON.stringify(history),activationStatus:'pending_handover',handoverConfirmedAt:'',handoverConfirmedBy:'',activationExpiresAt:'',activationCodeHash:'',activationCodeSalt:''
      };
      created.push({id:id,fullName:row.fullName,username:row.username,unit:'Ban CHQS xã Yên Thế',role:row.role,status:'active',
        villageId:row.village ? row.village.id : '',village:row.village ? row.village.name : '',militiaCategory:row.category,forceStatus:row.forceStatus,mustChangePassword:true});
      handover.push({id:id,fullName:row.fullName,username:row.username,phone:row.phone,villageId:row.village ? row.village.id : '',
        village:row.village ? row.village.name : 'Ban CHQS xã Yên Thế',militiaCategory:row.category,role:row.role,temporaryPassword:row.temporary});
      historyRows.push(['H_' + Utilities.getUuid().replace(/-/g,'').slice(0,16),id,actor.id,'',row.village ? row.village.id : '','',row.category,'',row.forceStatus,'Tạo tài khoản lực lượng hàng loạt',t]);
      return hm.headers.map(function(h){ return record[h] == null ? '' : record[h]; });
    });
    if (records.length) sheet.getRange(sheet.getLastRow()+1,1,records.length,hm.headers.length).setValues(records);
    if (historyRows.length) {
      const historySheet = ensureMilitiaSheets_(getOrCreateSpreadsheet_()).history;
      historySheet.getRange(historySheet.getLastRow()+1,1,historyRows.length,11).setValues(historyRows);
    }
    auditLog({user:actor,event:'admin_bulk_create_militia',detail:{
      createdCount:created.length,updatedCount:updated.length,skippedCount:skipped.length,failedCount:failed.length,
      usernames:created.concat(updated).map(function(x){ return x.username; })
    },ip:ip,ua:ua});
    return j({ok:true,build:MILITIA_BUILD_,categories:MILITIA_CATEGORIES_.length,
      message:'Máy chủ xác nhận: tạo ' + created.length + ', gắn hồ sơ tài khoản có sẵn ' + updated.length + ', bỏ qua ' + skipped.length + ', lỗi ' + failed.length + ' trên ' + inputs.length + ' dòng.',
      createdCount:created.length,updatedCount:updated.length,skippedCount:skipped.length,failedCount:failed.length,
      created:created,updated:updated,users:created.concat(updated),handover:handover,skipped:skipped,failed:failed});
  } finally {
    lock.releaseLock();
  }
}
function actionAdminSetMilitiaProfile_(body, ip, ua){
  const actor = requireMilitiaScope_(body.token);
  const input = Object.assign({}, body.profile || {}, body);
  const target = findUserByIdOrUsername_(input.id || input.userId || input.username);
  if (!target) throw new Error('Không tìm thấy tài khoản để gắn hồ sơ lực lượng.');
  const category = input.militiaCategory ? normalizeMilitiaCategory_(input.militiaCategory) : target.militiaCategory;
  const rawVillage = input.villageId !== undefined ? input.villageId : input.village;
  const village = category === 'ban_chqs_standing' ? null
    : (rawVillage !== undefined ? resolveVillage_(rawVillage) : resolveVillage_(target.villageId));
  const forceStatus = input.forceStatus ? normalizeForceStatus_(input.forceStatus) : target.forceStatus;
  if (!category || !forceStatus) throw new Error('Nhóm lực lượng hoặc trạng thái không thuộc danh mục chuẩn.');
  if (['first_year','mobile','on_site','specialist'].indexOf(category) >= 0 && !village) throw new Error('Nhóm lực lượng này bắt buộc ghi thôn/bản thuộc danh mục 12 thôn/bản.');
  if (category === 'standing_militia' && rawVillage && !village) throw new Error('Thôn/bản cư trú không thuộc danh mục 12 thôn/bản.');
  const username = String(input.username || target.username).trim().toLowerCase();
  const phone = input.phone != null ? normalizePhone_(input.phone) : target.phone;
  const email = input.email != null ? String(input.email).trim().toLowerCase() : target.email;
  const duplicate = listAllUsers_().filter(function(u){
    return u.id !== target.id && (u.username === username || (phone && u.phone === phone) || (email && u.email === email));
  })[0];
  if (duplicate) throw new Error('Tên đăng nhập, điện thoại hoặc email đã trùng với tài khoản khác.');
  const history = target.forceHistory || [];
  const changed = (village ? village.id : '') !== target.villageId || category !== target.militiaCategory || forceStatus !== target.forceStatus;
  if (changed) {
    history.push({changedAt:nowISO(),changedBy:actor.username,fromVillageId:target.villageId,toVillageId:village ? village.id : '',
      fromCategory:target.militiaCategory,toCategory:category,fromStatus:target.forceStatus,toStatus:forceStatus,
      note:String(input.historyNote || '')});
    const historySheet = ensureMilitiaSheets_(getOrCreateSpreadsheet_()).history;
    historySheet.appendRow(['H_' + Utilities.getUuid().replace(/-/g,'').slice(0,16),target.id,actor.id,
      target.villageId,village ? village.id : '',target.militiaCategory,category,target.forceStatus,forceStatus,
      String(input.historyNote || ''),nowISO()]);
  }
  setUserFields_(target.rowIndex, {
    'Họ và tên':String(input.fullName || input.name || target.fullName).trim(),
    'Tài khoản':username,'Đơn vị':'Ban CHQS xã Yên Thế',email:email,phone:phone,
    birthYear:input.birthYear != null ? (Number(input.birthYear) || '') : target.birthYear,
    villageId:village ? village.id : '',villageName:village ? village.name : '',militiaCategory:category,forceStatus:forceStatus,
    position:input.position != null ? String(input.position) : target.position,
    joinedForceAt:input.joinedForceAt != null ? String(input.joinedForceAt) : target.joinedForceAt,
    note:input.note != null ? String(input.note) : target.note,
    forceHistory:JSON.stringify(history)
  });
  auditLog({user:actor,event:'admin_set_militia_profile',detail:{username:username,
    fromVillageId:target.villageId,toVillageId:village ? village.id : '',fromCategory:target.militiaCategory,toCategory:category,
    fromStatus:target.forceStatus,toStatus:forceStatus},ip:ip,ua:ua});
  return j({ok:true,user:publicUser_(getUserById(target.id),false)});
}

function militiaReport_(){
  const users = listAllUsers_().filter(isMilitiaUser_);
  const byCategory = {first_year:0,mobile:0,on_site:0,specialist:0,standing_militia:0,ban_chqs_standing:0};
  const byStatus = {active:0,temporarily_absent:0,left_force:0};
  const matrix = VILLAGE_CATALOG_.map(function(v){
    return {villageId:v.id,villageCode:v.code,villageName:v.name,total:0,
      byCategory:{first_year:0,mobile:0,on_site:0,specialist:0,standing_militia:0}};
  });
  const byVillage = {};
  matrix.forEach(function(row){ byVillage[row.villageId] = row; });
  users.forEach(function(u){
    if (byCategory[u.militiaCategory] != null) byCategory[u.militiaCategory]++;
    if (byStatus[u.forceStatus] != null) byStatus[u.forceStatus]++;
    const row = byVillage[u.villageId];
    if (row && row.byCategory[u.militiaCategory] != null) { row.total++; row.byCategory[u.militiaCategory]++; }
  });
  const userMap = {};
  users.forEach(function(u){ userMap[u.id] = u; });
  const learningByVillage = {};
  matrix.forEach(function(row){ learningByVillage[row.villageId] = {completedTopics:0,quizAttempts:0,scoreTotal:0,scoreCount:0}; });
  const ss = getOrCreateSpreadsheet_();
  const progressSheet = ss.getSheetByName(PERSISTENCE_SHEETS_.progress);
  if (progressSheet && progressSheet.getLastRow() > 1) {
    const map = makeRowMap_(progressSheet);
    map.rows.forEach(function(r){
      const u = userMap[String(r.UserID)];
      if (u && String(r.Status) === 'COMPLETED' && learningByVillage[u.villageId]) learningByVillage[u.villageId].completedTopics++;
    });
  }
  const quizSheet = ss.getSheetByName(PERSISTENCE_SHEETS_.quizAttempts);
  if (quizSheet && quizSheet.getLastRow() > 1) {
    const map = makeRowMap_(quizSheet);
    map.rows.forEach(function(r){
      const u = userMap[String(r.UserID)];
      if (u && learningByVillage[u.villageId]) {
        const item = learningByVillage[u.villageId];
        item.quizAttempts++;
        if (isFinite(Number(r.Score))) { item.scoreTotal += Number(r.Score); item.scoreCount++; }
      }
    });
  }
  matrix.forEach(function(row){
    const item = learningByVillage[row.villageId];
    row.learning = {completedTopics:item.completedTopics,quizAttempts:item.quizAttempts,
      averageScore:item.scoreCount ? Math.round(item.scoreTotal / item.scoreCount * 10) / 10 : null};
  });
  return {total:users.length,villageTotal:matrix.reduce(function(sum,row){return sum+row.total;},0),noVillageTotal:users.filter(function(u){return !u.villageId;}).length,byCategory:byCategory,byStatus:byStatus,matrix:matrix,
    categories:MILITIA_CATEGORIES_,villages:villageCatalogPublic_()};
}
function actionAdminMilitiaReport_(body){
  requireMilitiaScope_(body.token);
  return j({ok:true,report:militiaReport_()});
}
/* ===== WP-03 batch2 ASSIGN+SES guards (mirror src/utils/assignSessionGuards.ts) ===== */
function wp03AssignSessionAssert_(kind,input,records,eligibleIds,actor,nowValue,instructorKnown){
  input=input||{};records=records||[];eligibleIds=eligibleIds||[];actor=actor||{};
  var txt=function(v){return String(v==null?'':v).trim();};
  var tm=function(v){var t=Date.parse(txt(v));return isFinite(t)?t:NaN;};
  var fail=function(code,msg){throw new Error(code+': '+msg);};
  var nowMs=tm(nowValue);if(!isFinite(nowMs))nowMs=Date.now();
  var trace=function(){
    var lessonId=txt(input.lessonId),topicId=txt(input.topicId||input.targetId);
    var lessons=records.filter(function(r){return r&&r.type==='lesson';});
    var matches=lessonId?lessons.filter(function(r){return r.id===lessonId;}):lessons.filter(function(r){return r.id===topicId||txt(r.payload&&r.payload.topicId)===topicId;});
    if(!matches.length)fail('LESSON_NOT_FOUND','Không tìm thấy bài giảng cần giao/tổ chức.');
    var published=matches.filter(function(r){return r.status==='published';});
    if(!published.length)fail('LESSON_NOT_PUBLISHED','Chỉ giao/tổ chức bài giảng đã phát hành.');
    if(published.length>1)fail('LESSON_AMBIGUOUS','Có nhiều bài giảng đã phát hành cùng chuyên đề; hãy chọn đúng bài giảng (lessonId).');
    var lesson=published[0];var actorUnit=txt(actor.organizationName||actor.unit);if(actor.role!=='admin'&&actorUnit&&txt(lesson.unit)&&actorUnit!==txt(lesson.unit))fail('LESSON_OUT_OF_SCOPE','Bài giảng không thuộc đơn vị của người giao/tổ chức.');return{planId:'',planVersion:'',planStatus:'',lessonId:lesson.id,lessonVersion:txt((lesson.payload&&lesson.payload.versionLabel)||lesson.version||''),lessonTitle:txt(lesson.payload&&lesson.payload.title),topicId:txt(lesson.payload&&lesson.payload.topicId)||lesson.id,planStartsAt:'',planEndsAt:''};
  };
  var explicit=function(ids){
    if(ids==null)return null;
    if(!Array.isArray(ids))fail('RECIPIENTS_INVALID','Danh sách người nhận không hợp lệ.');
    var wanted=[];ids.forEach(function(id){var v=txt(id);if(v&&wanted.indexOf(v)<0)wanted.push(v);});
    if(!wanted.length)fail('RECIPIENTS_EMPTY','Chưa chọn người nhận trong phạm vi.');
    var outside=wanted.filter(function(id){return eligibleIds.indexOf(id)<0;});
    if(outside.length)fail('RECIPIENT_OUT_OF_SCOPE','Người nhận ngoài phạm vi quản lý: '+outside.join(', '));
    return wanted;
  };
  var deadline=function(tr){
    if(!txt(input.deadline))return '';
    var d=tm(input.deadline);
    if(!isFinite(d))fail('DEADLINE_INVALID','Hạn hoàn thành không hợp lệ.');
    if(d<=nowMs&&!(tr&&tr.planStatus==='legacy'))fail('DEADLINE_PAST','Hạn hoàn thành phải ở thời gian sau hiện tại.');
    return new Date(d).toISOString();
  };
  if(kind==='deadline')return{deadline:deadline(null)};
  if(kind==='assign'){var tr1;try{tr1=trace();}catch(e){if(String(e&&e.message||e).indexOf('LESSON_NOT_FOUND')===0&&!txt(input.lessonId)&&!txt(input.planId)&&txt(input.topicId||input.targetId))tr1={planId:'',planVersion:'',planStatus:'legacy',lessonId:'',lessonVersion:'',lessonTitle:'',topicId:txt(input.topicId||input.targetId),planStartsAt:'',planEndsAt:''};else throw e;}return{trace:tr1,deadline:deadline(tr1),participantUserIds:explicit(input.participantUserIds!=null?input.participantUserIds:(input.recipientUserIds!=null?input.recipientUserIds:null))};}
  if(kind==='sessionCreate'){
    var scope=txt(input.scope||'all');
    if(!txt(input.title)||!txt(input.place)||!txt(input.instructorName))fail('SESSION_INCOMPLETE','Buổi học cần tên, địa điểm và người giảng.');
    if(['all','village','category','village_category','users'].indexOf(scope)<0)fail('SESSION_SCOPE_INVALID','Phạm vi buổi học không hợp lệ.');
    if(['village','village_category'].indexOf(scope)>=0&&!txt(input.villageId))fail('SESSION_SCOPE_INVALID','Thiếu thôn/bản của buổi học.');
    if(['category','village_category'].indexOf(scope)>=0&&!txt(input.militiaCategory))fail('SESSION_SCOPE_INVALID','Thiếu nhóm lực lượng của buổi học.');
    var starts=tm(input.startsAt),ends=tm(input.endsAt);
    if(!isFinite(starts)||!isFinite(ends)||ends<=starts)fail('SESSION_TIME_INVALID','Thời gian buổi học không hợp lệ (kết thúc phải sau bắt đầu).');
    if(txt(input.instructorId)&&instructorKnown===false)fail('INSTRUCTOR_NOT_FOUND','Người giảng không thuộc danh sách tài khoản quản lý.');
    var tr2;try{tr2=trace();}catch(e){if(String(e&&e.message||e).indexOf('LESSON_NOT_FOUND')===0&&!txt(input.lessonId)&&!txt(input.planId)&&txt(input.topicId||input.targetId))tr2={planId:'',planVersion:'',planStatus:'legacy',lessonId:'',lessonVersion:'',lessonTitle:'',topicId:txt(input.topicId||input.targetId),planStartsAt:'',planEndsAt:''};else throw e;}
    return{trace:tr2,scope:scope,participantUserIds:explicit(scope==='users'?(input.participantUserIds||[]):(input.participantUserIds!=null?input.participantUserIds:null))};
  }
  if(kind==='sessionTransition'){
    var s=input.session||{},next=txt(input.next);
    if(!s.id)fail('SESSION_NOT_FOUND','Không tìm thấy buổi học.');
    if(next===s.status)return{idempotent:true};
    var allowed={draft:['approved','cancelled'],approved:['published','cancelled'],published:['completed','cancelled'],completed:[],cancelled:[]};
    if((allowed[s.status]||[]).indexOf(next)<0)fail('SESSION_TRANSITION_INVALID','Không thể chuyển buổi học '+s.status+' → '+next+'.');
    if(next==='cancelled'&&!txt(input.reason))fail('SESSION_CANCEL_REASON_REQUIRED','Hủy buổi học phải ghi lý do; lịch sử buổi học được giữ nguyên.');
    if(next==='completed'&&isFinite(tm(s.startsAt))&&nowMs<tm(s.startsAt))fail('SESSION_NOT_STARTED','Chưa đến thời gian bắt đầu, chưa thể kết thúc buổi học.');
    if(['approved','published'].indexOf(next)>=0){
      if(!txt(s.instructorName)||!txt(s.place)||!(tm(s.endsAt)>tm(s.startsAt)))fail('SESSION_INCOMPLETE','Buổi học thiếu người giảng/địa điểm/thời gian hợp lệ.');
      input={lessonId:s.lessonId,topicId:s.topicId};try{trace();}catch(e){if(!(String(e&&e.message||e).indexOf('LESSON_NOT_FOUND')===0&&!txt(s.lessonId)&&!txt(s.planId)&&txt(s.topicId)))throw e;}
      if(Array.isArray(s.participantUserIds)&&!s.participantUserIds.length)fail('RECIPIENTS_EMPTY','Buổi học chưa có người học thuộc phạm vi.');
    }
    return{idempotent:false};
  }
  fail('GUARD_KIND_INVALID','Loại kiểm tra không hợp lệ.');
}

function setVersionTextCell_(sheet,row,col,value){const range=sheet.getRange(row,col);range.setNumberFormat('@');range.setValue(String(value==null?'':value));}
function actionAdminAssignMilitia_(body, ip, ua){
  const lock=LockService.getScriptLock();lock.waitLock(30000);try{
  const actor = requireMilitiaScope_(body.token);
  const targetType = String(body.targetType || '').trim();
  const targetId = String(body.topicId || body.examId || body.targetId || body.lessonId || '').trim();
  const scope = String(body.scope || body.assignmentScope || 'all').trim();
  const village = body.villageId || body.assignedVillageId ? resolveVillage_(body.villageId || body.assignedVillageId) : null;
  const category = body.militiaCategory || body.assignedMilitiaCategory ? normalizeMilitiaCategory_(body.militiaCategory || body.assignedMilitiaCategory) : '';
  if (['topic','exam'].indexOf(targetType) < 0 || !targetId) throw new Error('Thiếu chuyên đề/kỳ thi cần giao.');
  if (['all','village','category','village_category','users'].indexOf(scope) < 0) throw new Error('Phạm vi giao không hợp lệ.');
  if ((scope === 'village' || scope === 'village_category') && !village) throw new Error('Thiếu thôn/bản được giao.');
  if ((scope === 'category' || scope === 'village_category') && !category) throw new Error('Thiếu nhóm lực lượng được giao.');
  if (scope === 'village_category' && category === 'ban_chqs_standing') throw new Error('Lực lượng thường trực Ban CHQS không giao theo thôn/bản; hãy giao theo nhóm lực lượng.');
  let recipients = listAllUsers_().filter(function(u){
    if (!isMilitiaUser_(u) || u.status !== 'active' || u.forceStatus === 'left_force' || u.role === 'admin') return false;
    if (scope === 'village') return u.villageId === village.id;
    if (scope === 'category') return u.militiaCategory === category;
    if (scope === 'village_category') return u.villageId === village.id && u.militiaCategory === category;
    return true;
  });
  if (!recipients.length) throw new Error('Không có lực lượng phù hợp với phạm vi giao.');
  /* WP03 ASSIGN: published lesson of approved/active plan, deadline, explicit scope. */
  const guardInput=Object.assign({},body,{topicId:targetId,participantUserIds:body.participantUserIds!=null?body.participantUserIds:(scope==='users'?(body.recipientUserIds||[]):body.recipientUserIds)});
  const guard = targetType==='topic'
    ? wp03AssignSessionAssert_('assign',guardInput,qualityRows_(false),recipients.map(function(u){return u.id;}),actor,nowISO())
    : wp03AssignSessionAssert_('deadline',guardInput,[],[],actor,nowISO());
  const trace = guard.trace||null, deadline = guard.deadline||'';
  if (guard.participantUserIds) recipients=recipients.filter(function(u){return guard.participantUserIds.indexOf(u.id)>=0;});
  if (scope==='users'&&!guard.participantUserIds) throw new Error('RECIPIENTS_EMPTY: Chưa chọn người nhận trong phạm vi.');
  const operationId=String(body.operationId||body.idempotencyKey||('assign_'+Utilities.getUuid().replace(/-/g,''))).trim();
  const required=body.required==null?true:truthy_(body.required);
  const fingerprint=JSON.stringify({targetType:targetType,targetId:targetId,lessonId:trace?trace.lessonId:'',scope:scope,villageId:village?village.id:'',category:category,deadline:deadline,required:required,recipientIds:recipients.map(function(u){return u.id;}).sort()});
  const sheet = ensureMilitiaSheets_(getOrCreateSpreadsheet_()).assignments;
  if (sheet.getLastRow()>1){const hm0=headerMap_(sheet);const rows0=sheet.getRange(2,1,sheet.getLastRow()-1,sheet.getLastColumn()).getValues();
    for(let i=0;i<rows0.length;i++){const g0=function(n){return hm0.map[n]==null?'':rows0[i][hm0.map[n]];};
      if(String(g0('operationId'))===operationId){
        if(String(g0('operationFingerprint')||'')&&String(g0('operationFingerprint'))!==fingerprint)throw new Error('OPERATION_CONFLICT: Mã thao tác đã dùng cho nội dung khác; hãy tải lại trước khi giao lại.');
        return j({ok:true,assignmentId:String(g0('id')),recipientCount:Number(g0('recipientCount')||0),assignedCount:Number(g0('recipientCount')||0),idempotent:true,operationId:operationId,planId:String(g0('planId')||''),lessonId:String(g0('lessonId')||''),message:'Yêu cầu giao đã được ghi nhận trước đó; không tạo bản trùng.'});
      }}}
  const id = 'A_' + Utilities.getUuid().replace(/-/g,'').slice(0,16);
  sheet.appendRow([id,targetType,targetId,scope,village ? village.id : '',category,recipients.length,
    JSON.stringify(recipients.map(function(u){ return u.id; })),deadline,
    required,String(body.note || ''),actor.id,nowISO()]);
  const hmA=headerMap_(sheet),lastA=sheet.getLastRow();
  [['operationId',operationId],['planId',trace?trace.planId:''],['planVersion',trace?trace.planVersion:''],['lessonId',trace?trace.lessonId:''],['lessonVersion',trace?trace.lessonVersion:''],['assignedBy',actor.id],['operationFingerprint',fingerprint]].forEach(function(kv){if(hmA.map[kv[0]]==null)return;if(kv[0]==='planVersion'||kv[0]==='lessonVersion')setVersionTextCell_(sheet,lastA,hmA.map[kv[0]]+1,kv[1]);else sheet.getRange(lastA,hmA.map[kv[0]]+1).setValue(kv[1]);});
  const existingParts=assignmentParticipants_();const pSheet=assignmentParticipantSheet_();let createdParts=0;
  recipients.forEach(function(u){if(existingParts.some(function(a){return a.topicId===targetId&&a.assignedToUserId===u.id&&['exempt','completed','equivalent'].indexOf(a.participantStatus)<0;}))return;const now=nowISO();pSheet.appendRow(['AP_'+Utilities.getUuid().replace(/-/g,'').slice(0,16),id,targetType,targetId,u.id,u.fullName||u.name||'',u.villageId||'',u.militiaCategory||'',scope,actor.id,required,deadline,'not_started',0,'','','','','','',JSON.stringify([{action:'assigned',at:now,by:actor.id,assignedBy:actor.id,required:required,deadline:deadline,operationId:operationId,operationFingerprint:fingerprint,planId:trace?trace.planId:'',planVersion:trace?trace.planVersion:'',lessonId:trace?trace.lessonId:'',lessonVersion:trace?trace.lessonVersion:''}]),String(body.note||''),now,now]);const hmP=headerMap_(pSheet),lastP=pSheet.getLastRow();[['version',1],['operationId',operationId],['planId',trace?trace.planId:''],['planVersion',trace?trace.planVersion:''],['lessonId',trace?trace.lessonId:''],['lessonVersion',trace?trace.lessonVersion:'']].forEach(function(kv){if(hmP.map[kv[0]]==null)return;if(kv[0]==='planVersion'||kv[0]==='lessonVersion')setVersionTextCell_(pSheet,lastP,hmP.map[kv[0]]+1,kv[1]);else pSheet.getRange(lastP,hmP.map[kv[0]]+1).setValue(kv[1]);});createdParts++;});
  auditLog({user:actor,event:'admin_assign_militia',detail:{assignmentId:id,targetType:targetType,targetId:targetId,
    scope:scope,scopeLabel:String(village?village.id:'')+' · '+category,villageId:village ? village.id : '',militiaCategory:category,recipientCount:createdParts,subjectIds:recipients.map(function(u){return u.id;}),topicId:targetId,operationId:operationId,planId:trace?trace.planId:'',planVersion:trace?trace.planVersion:'',lessonId:trace?trace.lessonId:'',lessonVersion:trace?trace.lessonVersion:'',assignedBy:actor.id,deadline:deadline},ip:ip,ua:ua});
  return j({ok:true,assignmentId:id,recipientCount:createdParts,assignedCount:createdParts,eligibleCount:recipients.length,operationId:operationId,planId:trace?trace.planId:'',planVersion:trace?trace.planVersion:'',lessonId:trace?trace.lessonId:'',lessonVersion:trace?trace.lessonVersion:'',assignedBy:actor.id,message:'Đã giao cho ' + createdParts + ' đồng chí.'});
  }finally{lock.releaseLock();}
}



/* ===== Phase02/03 QA: assignment participants, participation and completion evidence ===== */
const ASSIGNMENT_PARTICIPANT_HEADERS_=['id','assignmentId','targetType','topicId','assignedToUserId','learnerName','assignedVillageId','assignedMilitiaCategory','assignmentScope','assignedBy','required','deadline','participantStatus','progressPercent','completedAt','completionSource','decisionReason','decisionBy','decisionAt','deferredUntil','history','note','createdAt','updatedAt','version','sourceAttemptId','remediation','makeup','originalSessionId','originalParticipantId','lessonVersion','makeupReason','operationId','planId','planVersion','lessonId'];
function assignmentParticipantSheet_(){const ss=getOrCreateSpreadsheet_();let sh=ss.getSheetByName('LearningAssignmentParticipants');if(!sh)sh=ss.insertSheet('LearningAssignmentParticipants');ensureExtraHeaders_(sh,ASSIGNMENT_PARTICIPANT_HEADERS_);return sh;}
function assignmentParticipants_(){const sh=assignmentParticipantSheet_();if(sh.getLastRow()<2)return[];const hm=headerMap_(sh);return sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues().map(function(row,i){const o={rowIndex:i+2};ASSIGNMENT_PARTICIPANT_HEADERS_.forEach(function(h){o[h]=hm.map[h]==null?'':row[hm.map[h]];});o.required=truthy_(o.required);o.progressPercent=Number(o.progressPercent||0);try{o.history=JSON.parse(o.history||'[]');}catch(e){o.history=[];}const vh=(o.history||[]).filter(function(h){return h&&(h.lessonVersion||h.planVersion);})[0];if(vh&&vh.lessonVersion)o.lessonVersion=String(vh.lessonVersion);if(vh&&vh.planVersion)o.planVersion=String(vh.planVersion);return o;}).filter(function(x){return x.id;});}
function assignmentEffectiveDeadline_(a){const d=a.deadline?new Date(a.deadline):null,f=a.deferredUntil?new Date(a.deferredUntil):null;const dv=d&&isFinite(d.getTime())?d:null,fv=f&&isFinite(f.getTime())?f:null;return fv&&(!dv||fv>dv)?fv:dv;}
function assignmentEffectiveStatus_(a){if(['completed','exempt','equivalent'].indexOf(a.participantStatus)>=0)return a.participantStatus;const dd=assignmentEffectiveDeadline_(a);if(dd&&dd<=new Date())return'overdue';if(a.participantStatus==='deferred')return'deferred';return a.participantStatus||'not_started';}
function assignmentView_(a){const o=Object.assign({},a);delete o.rowIndex;o.businessStatus=a.participantStatus||'not_started';const eff=assignmentEffectiveDeadline_(a);o.effectiveDeadline=eff?eff.toISOString():'';o.participantStatus=assignmentEffectiveStatus_(a);o.topicTitle=a.topicTitle||'';o.learnerName=a.learnerName||'';return o;}
function assignmentReport_(items,page,pageSize,unitByUser){const views=items.map(assignmentView_);let num=0,den=0;const byUnitMap={};items.forEach(function(a){if(!a.required||a.participantStatus==='exempt')return;const dd=assignmentEffectiveDeadline_(a);if(!dd||dd>new Date())return;den++;const done=a.participantStatus==='completed'||a.participantStatus==='equivalent';if(done)num++;const unit=canonicalUnitName_((unitByUser||{})[a.assignedToUserId]);byUnitMap[unit]=byUnitMap[unit]||{unit:unit,completionNumerator:0,completionDenominator:0};byUnitMap[unit].completionDenominator++;if(done)byUnitMap[unit].completionNumerator++;});const byUnit=Object.keys(byUnitMap).map(function(k){const u=byUnitMap[k];u.completionRate=u.completionDenominator?u.completionNumerator/u.completionDenominator*100:null;return u;});const c=function(st){return views.filter(function(a){return a.participantStatus===st;}).length;};const all=pageSize==='all'||pageSize===true;const sz=all?Math.max(1,views.length):Math.min(100,Math.max(1,Number(pageSize)||50)),pages=Math.max(1,Math.ceil(views.length/sz)),pg=all?1:Math.min(pages,Math.max(1,Number(page)||1));return{total:views.length,due:den,completed:c('completed')+c('equivalent'),incomplete:views.filter(function(a){return['not_started','in_progress','overdue'].indexOf(a.participantStatus)>=0;}).length,overdue:c('overdue'),exempt:c('exempt'),deferred:c('deferred'),participation:{numerator:num,denominator:den,rate:den?num/den*100:null},byUnit:byUnit,items:views.slice((pg-1)*sz,pg*sz),pagination:{page:pg,pageSize:sz,total:views.length,totalPages:pages,hasNext:pg<pages,hasPrevious:pg>1}};}
function writeAssignmentParticipant_(a){const sh=assignmentParticipantSheet_();const hm=headerMap_(sh);ASSIGNMENT_PARTICIPANT_HEADERS_.forEach(function(h){if(hm.map[h]==null)return;if(h==='lessonVersion'||h==='planVersion')setVersionTextCell_(sh,a.rowIndex,hm.map[h]+1,a[h]);else sh.getRange(a.rowIndex,hm.map[h]+1).setValue(h==='history'?JSON.stringify(a.history||[]):a[h]);});}
function actionMyAssignments_(body){const actor=requireActor_(body.token);return j({ok:true,items:assignmentParticipants_().filter(function(a){return a.assignedToUserId===actor.id;}).map(assignmentView_)});}
function actionAdminAssignmentReport_(body){const actor=requireActor_(body.token);if(!canManageMilitiaForce_(actor))throw new Error('Chỉ admin/chính trị viên Ban CHQS xã Yên Thế hoặc tài khoản được cấp phạm vi quản lý dân quân mới thực hiện được thao tác này.');const ids={},unitByUser={};listAllUsers_().filter(function(u){return isMilitiaUser_(u)&&u.status==='active'&&u.forceStatus!=='left_force'&&u.role!=='admin';}).forEach(function(u){ids[u.id]=true;unitByUser[u.id]=u.organizationName||u.unit;});const report=assignmentReport_(assignmentParticipants_().filter(function(a){return ids[a.assignedToUserId];}),body.page,(body.all===true||body.all==='true')?'all':body.pageSize,unitByUser);if(body.compact===true||body.compact==='true')report.items=report.items.map(function(a){const out=Object.assign({},a);delete out.history;return out;});return j(Object.assign({ok:true},report));}
function actionAdminAssignmentDecision_(body,ip,ua){const lock=LockService.getScriptLock();lock.waitLock(30000);try{const actor=requireMilitiaScope_(body.token);const a=assignmentParticipants_().filter(function(x){return x.id===body.id;})[0];if(!a)throw new Error('Không tìm thấy nhiệm vụ.');const target=listAllUsers_().filter(function(u){return u.id===a.assignedToUserId;})[0];if(!target||!isMilitiaUser_(target))throw new Error('Ngoài phạm vi quản lý.');const decision=String(body.decision||''),reason=String(body.reason||'').trim();if(['exempt','deferred','equivalent','completed'].indexOf(decision)<0||!reason)throw new Error('Cần quyết định và căn cứ hợp lệ.');const dd=body.deferredUntil?new Date(body.deferredUntil):null;if(decision==='deferred'&&(!dd||!isFinite(dd.getTime())||dd<=new Date()))throw new Error('Thời hạn hoãn không hợp lệ hoặc phải ở tương lai.');if(body.expectedVersion!=null&&Number(body.expectedVersion)!==Number(a.version||1))throw new Error('VERSION_CONFLICT');const now=nowISO();a.participantStatus=decision;a.decisionReason=reason;a.decisionBy=actor.id;a.decisionAt=now;a.deferredUntil=decision==='deferred'?body.deferredUntil:(a.deferredUntil||'');a.completedAt=decision==='completed'||decision==='equivalent'?now:'';a.completionSource=decision==='completed'?'manager_confirm':decision==='equivalent'?'equivalent_confirm':'';a.updatedAt=now;a.version=Number(a.version||1)+1;a.history=(a.history||[]).concat([{action:decision,reason:reason,deferredUntil:a.deferredUntil,at:now,by:actor.id}]);writeAssignmentParticipant_(a);auditLog({user:actor,event:'admin_assignment_decision',detail:{id:a.id,decision:decision,reason:reason},ip:ip,ua:ua});return j({ok:true,item:assignmentView_(a)});}finally{lock.releaseLock();}}
function assignmentCompletionEvidence_(userId,topicId,assignment){const since=assignment&&assignment.createdAt?new Date(assignment.createdAt):null;const inPeriod=function(v){if(!since||!isFinite(since.getTime()))return true;const t=v?new Date(v):null;return !!t&&isFinite(t.getTime())&&t>=since;};const match=function(id,sessionId){const ids=[id,sessionId].filter(Boolean);const targets=assignment?[assignment.sessionId,assignment.id,assignment.assignmentId].filter(Boolean):[];if(assignment&&assignment.requireLinkedEvidence)return targets.some(function(t){return ids.indexOf(t)>=0;});return !ids.length||!targets.length||targets.some(function(t){return ids.indexOf(t)>=0;});};const lesson=qualityRows_(false).filter(function(r){return r.type==='lesson'&&r.payload&&(r.payload.topicId===topicId||r.id===topicId)&&r.status==='published';})[0];const reflRequired=!(assignment&&assignment.reflectionRequired===false)&&!(lesson&&String(lesson.payload.reflectionRequired)==='false');const reviewRequired=reflRequired&&!(assignment&&assignment.reflectionReviewRequired===false)&&!(lesson&&String(lesson.payload.reflectionReviewRequired)==='false');const reflRows=qualityRows_(false).filter(function(r){return r.type==='reflection'&&r.learnerId===userId&&r.payload&&r.payload.topicId===topicId&&String(r.payload.situationResponse||'').trim()&&String(r.payload.commitment||'').trim()&&inPeriod(r.createdAt||r.updatedAt)&&match(r.payload.assignmentId,r.payload.sessionId);});const refl=!reflRequired||reflRows.length>0;const reflTargets=assignment?[assignment.sessionId,assignment.id,assignment.assignmentId].filter(Boolean):[];const exactRefl=reflTargets.length?reflRows.filter(function(r){return reflTargets.indexOf(r.payload.assignmentId)>=0||reflTargets.indexOf(r.payload.sessionId)>=0;}):[];const reflPool=exactRefl.length?exactRefl:reflRows;const reflTime=function(r){let hist=[];try{hist=typeof r.payload.history==='string'?JSON.parse(r.payload.history):(r.payload.history||[]);}catch(e){}const vals=[r.updatedAt,r.payload.reviewedAt,hist.length?hist[hist.length-1].at:'',r.payload.submittedAt,r.createdAt].map(function(v){const t=new Date(v);return isFinite(t.getTime())?t.getTime():0;});return Math.max.apply(null,vals);};const reflRank=function(r){return r.status==='returned'?3:r.status==='submitted'?2:r.status==='reviewed'?1:0;};const currentRefl=reflPool.slice().sort(function(a,b){return reflTime(b)-reflTime(a)||Number(b.version||0)-Number(a.version||0)||reflRank(b)-reflRank(a);})[0];const reflStatus=currentRefl?(currentRefl.status==='reviewed'||currentRefl.status==='returned'?currentRefl.status:'submitted'):'none';const reflApproved=!reviewRequired||reflStatus==='reviewed';let quiz=false;const quizRequired=!(lesson&&String(lesson.payload.selfCheckRequired)==='false')&&assessmentQuestions_([topicId]).some(function(q){return q.bankStatus==='published';});
const sh=getOrCreateSpreadsheet_().getSheetByName(PERSISTENCE_SHEETS_.quizAttempts);if(sh&&sh.getLastRow()>1){quiz=makeRowMap_(sh).rows.some(function(r){const total=Number(r.Total),correct=Number(r.Correct),score=Number(r.Score);const graded=String(r.GradedByBackend).toLowerCase()==='true'&&total>0&&correct>=0&&correct<=total&&Math.abs(score-Math.round(correct/total*100)/10)<=0.05;return r.UserID===userId&&r.TopicID===topicId&&String(r.Status).toLowerCase()==='submitted'&&score>=6&&graded&&inPeriod(r.SubmittedAt||r.CreatedAt)&&match(r.AssignmentID,r.SessionID);});}return{hasReflection:refl,reflectionStatus:reflStatus,reflectionApproved:reflApproved,reflectionRequired:reflRequired,reflectionReviewRequired:reviewRequired,hasPassedReview:quiz,quizRequired:quizRequired,complete:refl&&reflApproved&&(!quizRequired||quiz),passScore:6,linkedEvidenceRequired:!!(assignment&&assignment.requireLinkedEvidence),sessionId:assignment&&assignment.sessionId||null};}
function actionAssignmentProgress_(body){const lock=LockService.getScriptLock();lock.waitLock(30000);try{const actor=requireActor_(body.token);let evidence={hasReflection:false,hasPassedReview:false,complete:false,passScore:6};const pct=Math.max(0,Math.min(100,Number(body.progressPercent==null?100:body.progressPercent)));const now=nowISO();let updated=0;const completedAssignments=[];assignmentParticipants_().filter(function(a){return a.assignedToUserId===actor.id&&a.topicId===body.topicId&&(!body.assignmentId||a.id===String(body.assignmentId)||a.assignmentId===String(body.assignmentId))&&['exempt','equivalent','completed'].indexOf(a.participantStatus)<0&&(a.participantStatus!=='deferred'||(a.deferredUntil&&isFinite(new Date(a.deferredUntil).getTime())&&new Date(a.deferredUntil)<=new Date()));}).forEach(function(a){a.progressPercent=Math.max(Number(a.progressPercent||0),pct);const itemEvidence=assignmentCompletionEvidence_(actor.id,body.topicId,a);if(itemEvidence.complete)evidence=itemEvidence;const done=pct>=100&&itemEvidence.complete;a.participantStatus=done?'completed':'in_progress';a.completedAt=done?now:'';a.completionSource=done?'reflection_and_review_quiz_verified':'';a.updatedAt=now;a.version=Number(a.version||1)+1;a.history=(a.history||[]).concat([{action:done?'completed':'progress',percent:pct,at:now,by:actor.id}]);writeAssignmentParticipant_(a);updated++;if(done){completedAssignments.push(a);syncCentralizedCompletion_(a,itemEvidence);}});if(completedAssignments.length){const first=completedAssignments[0];auditLessonCompleted_(actor,body.topicId,now,completedAssignments.map(function(a){return a.id;}),{villageId:first.assignedVillageId||actor.villageId||'',militiaCategory:first.assignedMilitiaCategory||actor.militiaCategory||'',unit:actor.organizationName||actor.unit||''});}return j({ok:true,updated:updated,progressPercent:pct,completionEvidence:evidence});}finally{lock.releaseLock();}}

function actionAdminConfirmHandover_(body, ip, ua){
  const actor = requireAdminActor_(body.token, true);
  const target = findUserByIdOrUsername_(body.id || body.userId || body.username);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  if (isMilitiaUser_(target) && !canManageMilitiaForce_(actor)) throw new Error('Không có phạm vi xác nhận bàn giao lực lượng này.');
  if (!isMilitiaUser_(target) && actor.role !== 'admin') throw new Error('Chỉ admin hệ thống mới xác nhận bàn giao tài khoản này.');
  if (!target.mustChangePassword) throw new Error('Tài khoản đã kích hoạt/đổi mật khẩu, không cần xác nhận bàn giao.');
  if (body.identityVerified !== true) throw new Error('Cần xác minh đúng người sử dụng khi bàn giao trực tiếp.');
  const now = new Date(), expires = new Date(now.getTime() + 15*60*1000);
  setUserFields_(target.rowIndex,{activationStatus:'ready',handoverConfirmedAt:now.toISOString(),handoverConfirmedBy:actor.id,activationExpiresAt:expires.toISOString(),activationCodeHash:'',activationCodeSalt:''});
  auditLog({user:actor,event:'admin_confirm_handover',detail:{username:target.username,activationExpiresAt:expires.toISOString()},ip:ip,ua:ua});
  return j({ok:true,message:'Đã xác nhận bàn giao. Người dùng đăng nhập bằng tài khoản và mật khẩu khởi tạo, rồi đổi mật khẩu trong 15 phút.',user:publicUser_(getUserById(target.id),false)});
}

/* ===== Education quality records: backend SSOT (Phase 01 R03) ===== */
const QUALITY_SHEET_ = 'education_quality_records';
const QUALITY_HEADERS_ = ['id','record_type','learner_id','unit','village_id','militia_category','created_by','assigned_to','status','payload_json','version','migration_batch_id','imported','created_at','updated_at','deleted_at'];
const QUALITY_TYPES_ = ['reflection','remediation','assessment','effectiveness','recognition','plan','lesson','library','interactive','spaced_review','scenario','register','inspection','resolution_task'];
const QUALITY_FIELDS_ = {
  reflection:['userId','userName','topicId','topicTitle','topicVersion','situationResponse','commitment','createdAt','assignmentId','sessionId','reviewComment','reviewNote','reviewedBy','reviewedAt','history'],
  remediation:['learnerId','learnerName','unitName','topicId','topicTitle','reason','action','dueDate','status','createdBy','createdAt','updatedAt','version','sourceAttemptId','evidenceRefs','evidenceSummary','weakTopics','baselineScore','baselineAttemptId','reviewAssignmentId','retestAttemptId','afterScore','completionEvidence','history'],
  assessment:['learnerId','learnerName','period','mission','evidence','assessorName','createdAt'],
  effectiveness:['cohort','phase','measuredAt','completionRate','knowledgeScore','missionScore','note','createdBy'],
  recognition:['nomineeId','nomineeName','category','evidence','status','proposedBy','createdAt','phase05','achievementType','period','basis','sourceRefs','sourceSummary','evaluatedAt','history','confirmedBy','confirmedAt','publishedAt','revokedBy','revokedAt','decisionReason','uniqueKey'],plan:['title','basis','startsAt','endsAt','audience','program','approver','evidenceRef','planId','history'],lesson:['reviewNote','history','title','planId','topicId','reflectionRequired','reflectionReviewRequired','quizRequired','source','instructor','versionLabel','reviewQuestions','lessonsLearned','contentRef','content','assignmentId','objective','contentMethod','fileId','fileName','fileMime','fileSize','fileExt','fileUploadedAt','fileUploadedBy','fileSha256','previousFiles','aiIndexStatus','aiIndexLabel','aiIndexTextChars','aiIndexReadableRatio','aiIndexChecksum','aiExtractorVersion','aiIndexedAt','aiChunkCount','knowledgeUnit','knowledgeAudience','effectiveFrom','effectiveTo','opening','requirement','outline','methodInstructor','methodLearner','durationTotal','durationClass','durationDiscussion','place','references','conclusion','discussionMethodLeader','discussionMethodLearner','discussionReadTime','discussionSelfTime','discussionTime','discussionPlace','discussionLead','supplementaryActivity','author','audience','unitName'],library:['title','topicId','source','versionLabel','scope','contentRef','content','assignmentId','fileId','fileName','fileMime','fileSize','fileExt','fileUploadedAt','fileUploadedBy','fileSha256','previousFiles','aiIndexStatus','aiIndexLabel','aiIndexTextChars','aiIndexReadableRatio','aiIndexChecksum','aiExtractorVersion','aiIndexedAt','aiChunkCount','knowledgeUnit','knowledgeAudience','effectiveFrom','effectiveTo','unitName','audience'],interactive:['kind','launchId','sessionId','planId','phase','questionId','choice','correct','aggregate','opensAt','closesAt','questionText','optionsJson','gradedByBackend','answeredAt','promptId'],spaced_review:['learnerId','topicId','questionId','stage','dueAt','correct','sourceAttemptId','questionText','optionsJson','gradedByBackend','lastResult','history'],scenario:['title','topic','topicId','context','question','options','guidance','explanation','basis','source','versionLabel'],register:['period','learnerId','result','source','history','sourceRef','sourceRefs','aggregate','computedFrom','adjustmentBasis','adjustmentHistory','manualAdjustment'],inspection:['kind','period','basis','history','dossierRef','learnerId','learnerName','linkedRef','linkedType','linkedPeriod','linkedResult','linkedSource','evidenceRef','outcome','decisionBasis'],resolution_task:['learnerId','title','basis','planId','dueDate','actionPlan','evidence','evidenceRef','reviewNote','reviewedBy','reviewedAt','submittedAt','audienceBasis','history']
};
const QUALITY_STATUSES_ = {reflection:['submitted','reviewed','returned'],remediation:['planned','in_progress','retest','completed'],assessment:['recorded'],effectiveness:['baseline','follow_up'],recognition:['proposed','approved','announced','revoked'],plan:['draft','registered','approved','active','closed'],lesson:['draft','submitted','approved','published','retired'],library:['draft','approved','published','retired'],interactive:['open','pre','teaching','question','post','closed','answered'],spaced_review:['scheduled','due','completed'],scenario:['draft','approved','published','retired'],register:['open','locked'],inspection:['prepared','submitted','closed'],resolution_task:['assigned','in_progress','completed']};
const QUALITY_TRANSITIONS_={reflection:{submitted:['reviewed','returned'],returned:['submitted'],reviewed:[]},remediation:{planned:['in_progress','retest'],in_progress:['retest','completed'],retest:['in_progress','completed'],completed:[]},assessment:{recorded:[]},effectiveness:{baseline:[],follow_up:[]},recognition:{proposed:['approved','revoked'],approved:['announced','revoked'],announced:['revoked'],revoked:[]},plan:{draft:['registered'],registered:['approved'],approved:['active'],active:['closed'],closed:[]},lesson:{draft:['submitted'],submitted:['approved','draft'],approved:['published'],published:['retired'],retired:[]},library:{draft:['approved'],approved:['published'],published:['retired'],retired:[]},interactive:{open:['closed'],pre:['closed'],teaching:['closed'],question:['closed'],post:['closed'],closed:[],answered:[]},spaced_review:{scheduled:['due','completed','scheduled'],due:['completed','scheduled'],completed:['scheduled']},scenario:{draft:['approved'],approved:['published'],published:['retired'],retired:[]},register:{open:['locked'],locked:[]},inspection:{prepared:['submitted'],submitted:['closed'],closed:[]},resolution_task:{assigned:['in_progress'],in_progress:['completed'],completed:[]}};
const QUALITY_CREATION_STATUSES_={reflection:['submitted','reviewed','returned'],remediation:['planned','in_progress'],assessment:['recorded'],effectiveness:['baseline','follow_up'],recognition:['proposed'],plan:['draft','registered','approved','active'],lesson:['draft','submitted','approved'],library:['draft','approved'],interactive:['open','pre','teaching','question','post','answered'],spaced_review:['scheduled','due'],scenario:['draft','approved'],register:['open'],inspection:['prepared'],resolution_task:['assigned']};

/* RES-01..04 mirror of src/utils/resolutionLearning.ts (TEST only). */
function resolutionFold_(v){return String(v==null?'':v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function resolutionAudience_(u){
  if(!u)return{state:'unknown',basis:[]};
  var account=resolutionFold_(u.accountStatus||u.status),force=resolutionFold_(u.forceStatus);
  if(['suspended','rejected','pending','khoa','cho duyet'].indexOf(account)>=0||['left force','da ra khoi luc luong','nghi'].indexOf(force)>=0)return{state:'ineligible',basis:['inactive']};
  var flag=function(v){if(typeof v==='boolean')return v;var t=resolutionFold_(v);if(['true','1','co','dang vien','yes'].indexOf(t)>=0)return true;if(['false','0','khong','chua','no'].indexOf(t)>=0)return false;return undefined;};
  var partyFlag=flag(u.isPartyMember);if(partyFlag===undefined)partyFlag=flag(u.partyMember);
  var position=' '+resolutionFold_(u.position)+' ';
  var partyPosition=['dang vien','bi thu','pho bi thu','chi uy','dang uy','cap uy'].some(function(x){return position.indexOf(' '+x)>=0;});
  var cadrePosition=['chi huy truong','pho chi huy truong','pho chi huy','chinh tri vien','tro ly','can bo','thon doi truong','ban doi truong','trung doi truong','tieu doi truong','dai doi truong','chi huy'].some(function(x){return position.indexOf(x)>=0;});
  var role=resolutionFold_(u.role).replace(/ /g,'_');
  if(partyFlag===false&&partyPosition)return{state:'unknown',basis:['conflicting_party_data']};
  var basis=[];
  if(partyFlag===true)basis.push('party_member');
  if(partyPosition)basis.push('party_position');
  if(['political_officer','leader'].indexOf(role)>=0)basis.push('cadre_role');
  if(cadrePosition)basis.push('cadre_position');
  if(resolutionFold_(u.militiaCategory).replace(/ /g,'_')==='ban_chqs_standing')basis.push('ban_chqs_standing_cadre');
  if(basis.length)return{state:'eligible',basis:basis};
  if(partyFlag===false)return{state:'ineligible',basis:['not_party_member']};
  return{state:'unknown',basis:[]};
}
function resolutionEvidenceSufficient_(payload){var t=function(v){return String(v==null?'':v).trim();};return !!(t(payload&&payload.actionPlan)&&(t(payload&&payload.evidence)||t(payload&&payload.evidenceRef)));}
function resolutionStats_(records){
  var byKey={};
  (records||[]).forEach(function(r){if(!r||r.type!=='resolution_task'||r.deletedAt)return;
    var key=String(r.learnerId||(r.payload&&r.payload.learnerId)||'')+':'+resolutionFold_(r.payload&&r.payload.title)+':'+String((r.payload&&r.payload.planId)||'');
    var rank=function(x){return x.status==='completed'?2:x.status==='in_progress'?1:0;};
    var prev=byKey[key];
    if(!prev||rank(r)>rank(prev)||(rank(r)===rank(prev)&&String(r.updatedAt||'')>String(prev.updatedAt||'')))byKey[key]=r;});
  var rows=Object.keys(byKey).map(function(k){return byKey[k];});
  var completed=rows.filter(function(r){return r.status==='completed'&&resolutionEvidenceSufficient_(r.payload);});
  var uniq=function(list){var seen={};list.forEach(function(r){if(r.learnerId)seen[r.learnerId]=1;});return Object.keys(seen).length;};
  return{total:rows.length,assigned:rows.filter(function(r){return r.status==='assigned';}).length,
    inProgress:rows.filter(function(r){return r.status==='in_progress';}).length,completed:completed.length,
    completedUnverified:rows.filter(function(r){return r.status==='completed'&&!resolutionEvidenceSufficient_(r.payload);}).length,
    overdue:rows.filter(function(r){if(r.status==='completed')return false;var raw=String((r.payload&&r.payload.dueDate)||'');var due=Date.parse(raw);return isFinite(due)&&due+(/^\d{4}-\d{2}-\d{2}$/.test(raw)?864e5:0)<=Date.now();}).length,
    uniqueLearners:uniq(rows),completedLearners:uniq(completed),
    completionRate:rows.length?Math.round(completed.length/rows.length*1000)/10:null};
}
function qualityCounts_(records,centralizedSessions,centralizedParticipants){records=(records||[]).filter(function(r){return ['plan','resolution_task'].indexOf(r.type)<0;});const byType={},byStatus={};records.forEach(function(r){byType[r.type]=(byType[r.type]||0)+1;const k=r.type+':'+r.status;byStatus[k]=(byStatus[k]||0)+1;});const rem=records.filter(function(r){return r.type==='remediation';});const done=rem.filter(function(r){return r.status==='completed';}).length;const seen={},sessions=(centralizedSessions||[]).filter(function(s){if(!s||!s.id||seen[s.id])return false;seen[s.id]=1;return true;});const ids={};sessions.forEach(function(s){ids[s.id]=1;});const sessionByStatus={};sessions.forEach(function(s){const k=String(s.status||'unknown');sessionByStatus[k]=(sessionByStatus[k]||0)+1;});const participants=(centralizedParticipants||[]).filter(function(p){return ids[p.sessionId];});return{total:records.length,byType:byType,byStatus:byStatus,remediation:{total:rem.length,completed:done,completionRate:rem.length?Math.round(done/rem.length*1000)/10:null},centralizedSessions:Object.assign({total:sessions.length,actualSessions:sessions.filter(isActualSession_).length,cancelledSessions:sessions.filter(function(s){return s.status==='cancelled';}).length,byStatus:sessionByStatus},attendanceStats_(participants,sessions),{bySession:sessionStatsBySession_(sessions,participants)})};}
var QUALITY_SHEET_CACHE_=null,QUALITY_ROWS_CACHE_=null;
function ensureQualitySheet_(ss){
  if(QUALITY_SHEET_CACHE_)return QUALITY_SHEET_CACHE_;
  let sheet=ss.getSheetByName(QUALITY_SHEET_); if(!sheet)sheet=ss.insertSheet(QUALITY_SHEET_);
  ensureExtraHeaders_(sheet,QUALITY_HEADERS_); QUALITY_SHEET_CACHE_=sheet; return sheet;
}
function qualityRows_(includeDeleted){
  const cacheKey=includeDeleted?'all':'live';
  if(QUALITY_ROWS_CACHE_&&QUALITY_ROWS_CACHE_.key===cacheKey)return QUALITY_ROWS_CACHE_.rows.slice();
  const sheet=ensureQualitySheet_(ensureTables_().ss); if(sheet.getLastRow()<2){QUALITY_ROWS_CACHE_={key:cacheKey,rows:[]};return[];}
  const hm=headerMap_(sheet), values=sheet.getRange(2,1,sheet.getLastRow()-1,sheet.getLastColumn()).getValues();
  const parsedRows=values.map(function(row,i){const g=function(n){return hm.map[n]==null?'':row[hm.map[n]];};let payload={};
    try{payload=JSON.parse(String(g('payload_json')||'{}'));}catch(e){}
    return{rowIndex:i+2,id:String(g('id')||''),type:String(g('record_type')||''),learnerId:String(g('learner_id')||''),
      unit:String(g('unit')||''),villageId:String(g('village_id')||'')||undefined,militiaCategory:String(g('militia_category')||'')||undefined,
      createdBy:String(g('created_by')||''),assignedTo:String(g('assigned_to')||'')||undefined,status:String(g('status')||''),
      payload:payload,version:Number(g('version')||1),migrationBatchId:String(g('migration_batch_id')||'')||undefined,imported:truthy_(g('imported')),
      createdAt:String(g('created_at')||''),updatedAt:String(g('updated_at')||''),deletedAt:String(g('deleted_at')||'')||undefined};})
    .filter(function(r){return r.id&&(includeDeleted||!r.deletedAt);});
  QUALITY_ROWS_CACHE_={key:cacheKey,rows:parsedRows}; return parsedRows.slice();
}
function qualityIsManager_(actor){return ['admin','political_officer','instructor','leader'].indexOf(actor.role)>=0;}
function qualitySameUnit_(actor,record){return actor.role==='admin'||canonicalUnitName_(actor.unit)===record.unit;}
function qualityCanRead_(actor,r){
  if(r.learnerId===actor.id||r.createdBy===actor.id||r.assignedTo===actor.id)return true;
  if(['lesson','library','scenario'].indexOf(r.type)>=0&&r.status==='published'&&qualitySameUnit_(actor,r))return true;
  if(r.type==='interactive'&&r.payload&&r.payload.kind==='prompt'&&qualitySameUnit_(actor,r))return true;
  if(r.type==='plan'&&['approved','active'].indexOf(r.status)>=0&&qualitySameUnit_(actor,r))return true;
  if(r.type==='recognition')return qualityIsManager_(actor)&&qualitySameUnit_(actor,r);
  return qualityIsManager_(actor)&&qualitySameUnit_(actor,r);
}

/* WP-03 batch 4 REG-01..04 mirror of educationQualityRecords.ts: register is
 * a backend aggregate of graded OFFICIAL attempts only (mock/practice/
 * ungraded/unknown rejected, real 0 valid), dedupe by learner/unit/period
 * with sourceRef aliases, manual adjustment keeps basis+history without
 * overwriting source attempts, and a locked period freezes the whole
 * unit-period for period-bearing writes while staying readable/exportable. */
function registerPeriodOk_(p){return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p||''));}
function registerClassify_(score){return score>=8?'Giỏi':score>=6.6?'Khá':score>=5?'Đạt':'Không đạt';}
function registerScoreOf_(r){if(r.Score===null||r.Score===undefined||String(r.Score).trim()==='')return null;var n=Number(r.Score);return isFinite(n)&&n>=0&&n<=10?n:null;}
function registerAttemptPeriod_(r){var t=String(r.SubmittedAt||'');return /^\d{4}-\d{2}/.test(t)&&isFinite(Date.parse(t))?t.slice(0,7):'';}
function registerIsOfficial_(r){
  if(String(r.AssessmentType||'').trim().toLowerCase()!=='official')return false;
  if(String(r.GradedByBackend).toLowerCase()!=='true')return false;
  if(r.Status&&['submitted','graded','reviewed'].indexOf(String(r.Status))<0)return false;
  if(!registerPeriodOk_(registerAttemptPeriod_(r)))return false;
  return registerScoreOf_(r)!==null;}
function registerAttemptKeys_(r){return [String(r.ResultID||''),String(r.AttemptID||'')].filter(function(k){return !!k;});}
function registerResolveSource_(learnerId,unit,sourceRef,wantedPeriod){
  var ref=String(sourceRef||'').trim();
  var rows=makeRowMap_(assessmentSheet_('assessment_results')).rows;
  var found=rows.filter(function(r){return registerAttemptKeys_(r).indexOf(ref)>=0;})[0];
  if(!found)throw new Error('REGISTER_SOURCE_REQUIRED: Sổ đăng ký phải tổng hợp từ kết quả kiểm tra chính thức đã chấm trên máy chủ; thi thử/ôn tập/hồ sơ nhập tay không vào sổ.');
  if(!registerIsOfficial_(found))throw new Error('REGISTER_SOURCE_NOT_OFFICIAL: Kết quả nguồn không phải lượt kiểm tra chính thức đã chấm (thi thử/ôn tập/chưa chấm/không rõ loại); không tổng hợp vào sổ.');
  if(String(found.UserID)!==learnerId)throw new Error('REGISTER_SOURCE_MISMATCH: Kết quả kiểm tra chính thức không thuộc người học này.');
  var subject=findUserByIdOrUsername_(learnerId);
  if(subject&&unit&&canonicalUnitName_(subject.unit)!==unit)throw new Error('REGISTER_UNIT_MISMATCH: Kết quả kiểm tra chính thức không thuộc đơn vị của người học.');
  var period=registerAttemptPeriod_(found),wanted=String(wantedPeriod||'').trim();
  if(wanted&&!registerPeriodOk_(wanted))throw new Error('REGISTER_PERIOD_INVALID: Kỳ báo cáo phải theo định dạng YYYY-MM.');
  if(wanted&&wanted!==period)throw new Error('REGISTER_PERIOD_MISMATCH: Kỳ báo cáo mâu thuẫn với kỳ của kết quả kiểm tra chính thức.');
  var seen={},periodResults=[];
  rows.forEach(function(r){
    if(String(r.UserID)!==learnerId||registerAttemptPeriod_(r)!==period||!registerIsOfficial_(r))return;
    var keys=registerAttemptKeys_(r);if(keys.some(function(k){return seen[k];}))return;
    keys.forEach(function(k){seen[k]=true;});periodResults.push(r);});
  periodResults.sort(function(a,b){return String(a.SubmittedAt||'').localeCompare(String(b.SubmittedAt||''))||String(a.ResultID).localeCompare(String(b.ResultID));});
  var scores=periodResults.map(registerScoreOf_);
  var rawAverage=scores.length?scores.reduce(function(s,v){return s+v;},0)/scores.length:null;
  return{confirmed:found,period:period,periodResults:periodResults,
    result:rawAverage===null?'':registerClassify_(rawAverage),
    sourceRefs:periodResults.map(function(r){return String(r.ResultID);}),
    aggregate:{count:periodResults.length,scoredCount:scores.length,
      averageScore:rawAverage===null?null:Math.round(rawAverage*10)/10,
      results:periodResults.map(function(r){var o={id:String(r.ResultID),
        aliases:registerAttemptKeys_(r).filter(function(k){return k!==String(r.ResultID);}),
        result:registerClassify_(registerScoreOf_(r)),score:registerScoreOf_(r),source:'backend:official_exam'};
        if(r.BaselineAttemptID)o.baselineAttemptId=String(r.BaselineAttemptID);
        if(r.RemediationAssignmentID)o.remediationAssignmentId=String(r.RemediationAssignmentID);
        return o;})}};}
function registerRefsOf_(r){var refs=[];try{refs=JSON.parse(String((r.payload&&r.payload.sourceRefs)||'[]'));}catch(e){refs=[];}
  var out={},list=[String((r.payload&&r.payload.sourceRef)||'')].concat(Array.isArray(refs)?refs.map(String):[]);
  return list.filter(function(k){if(!k||out[k])return false;out[k]=true;return true;});}
function registerLockedPeriods_(rows,unit){var out={};
  (rows||[]).forEach(function(r){if(r.type==='register'&&r.status==='locked'&&!r.deletedAt&&r.unit===unit&&registerPeriodOk_(r.payload&&r.payload.period))out[String(r.payload.period)]=true;});
  return out;}
function registerAssertPeriodOpen_(rows,unit,period){
  if(period&&registerLockedPeriods_(rows,unit)[period])
    throw new Error('REGISTER_LOCKED: Kỳ báo cáo đã khóa cho toàn đơn vị; không ghi thêm/sửa dữ liệu thuộc kỳ, chỉ đọc và xuất sổ đã khóa.');}
function qualityNormalize_(actor,input,existing,backendOrigin){
  const type=String(input&&input.type||''); if(QUALITY_TYPES_.indexOf(type)<0)throw new Error('Loại hồ sơ không hợp lệ.');
  const raw=input.payload||input,payload={};
  if(input.learnerId&&(raw.learnerId||raw.nomineeId)&&String(input.learnerId)!==String(raw.learnerId||raw.nomineeId))throw new Error('SUBJECT_CONTRADICTION: Đối tượng bản ghi và payload mâu thuẫn nhau.'); if(type==='reflection'){const owner=(existing&&existing.learnerId)||actor.id;const declared=[input.learnerId,raw.userId].filter(Boolean);if(declared.some(function(id){return String(id)!==String(owner);}))throw new Error('FORBIDDEN: Không được ghi bài thu hoạch dưới danh nghĩa người học khác.');}
  QUALITY_FIELDS_[type].forEach(function(f){if(raw[f]!==undefined)payload[f]=typeof raw[f]==='number'?raw[f]:String(raw[f]||'').trim().slice(0,f==='previousFiles'?100000:4000);});
  if(type==='library'){
    // Upload Thư viện một chạm: thông tin mặc định để trống vẫn lưu được;
    // máy chủ tự điền từ tên file/đơn vị, sửa bản cũ thì giữ giá trị cũ.
    var oldLibrary=(existing&&existing.payload)||{};
    var libraryUnit=String(payload.unitName||payload.knowledgeUnit||oldLibrary.unitName||oldLibrary.knowledgeUnit||(existing&&existing.unit)||canonicalUnitName_(actor.organizationName||actor.unit)||actor.organizationName||actor.unit||'').trim();
    if(!String(payload.title||'').trim())payload.title=String(oldLibrary.title||payload.fileName||'').replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').replace(/\s+/g,' ').trim()||'Tài liệu học tập';
    if(!String(payload.source||'').trim())payload.source=String(oldLibrary.source||'').trim()||(libraryUnit?'Tài liệu của '+libraryUnit:'Tài liệu học tập');
    if(!String(payload.scope||'').trim())payload.scope=String(oldLibrary.scope||'').trim()||(libraryUnit?'Người học thuộc '+libraryUnit:'Người học trong đơn vị');
    if(!String(payload.versionLabel||'').trim())payload.versionLabel=String(oldLibrary.versionLabel||'').trim()||'Bản 1';
    if(libraryUnit){if(!String(payload.unitName||'').trim())payload.unitName=libraryUnit;if(!String(payload.knowledgeUnit||'').trim())payload.knowledgeUnit=libraryUnit;}
    if(!String(payload.audience||'').trim())payload.audience=String(oldLibrary.audience||oldLibrary.knowledgeAudience||'').trim()||'Người học trong đơn vị';
    if(!String(payload.knowledgeAudience||'').trim())payload.knowledgeAudience=payload.audience;
  }
  const required={reflection:['topicId','situationResponse','commitment'],remediation:['learnerId','topicId','reason','action','dueDate'],assessment:['learnerId','period','evidence'],effectiveness:['cohort','phase','measuredAt'],recognition:['nomineeId','nomineeName','category','evidence'],plan:['title','basis','approver'],lesson:['title','source'],library:['title','source','scope'],interactive:['sessionId','phase'],spaced_review:['learnerId','topicId','dueAt'],scenario:['title','context','question','guidance','basis','source'],register:['learnerId','sourceRef'],inspection:['kind','period','basis'],resolution_task:['learnerId','title','basis','dueDate']}[type];
  required.forEach(function(f){if(!String(payload[f]||'').trim())throw new Error('Thiếu trường bắt buộc: '+f);});
  if(type==='assessment')['mission'].forEach(function(f){const n=Number(raw[f]);if(!isFinite(n)||n<1||n>5)throw new Error('Điểm '+f+' phải từ 1 đến 5.');payload[f]=n;});
  let learnerId=String(input.learnerId||payload.learnerId||payload.userId||payload.nomineeId||'');
  if(['remediation','assessment','recognition'].indexOf(type)>=0&&!learnerId)throw new Error('MISSING_SUBJECT_ID: Hồ sơ bắt buộc có ID đối tượng hợp lệ.');
  if(type==='reflection'){if(existing&&qualityIsManager_(actor)){learnerId=existing.learnerId;payload.userId=existing.learnerId;payload.userName=(existing.payload&&existing.payload.userName)||payload.userName||existing.learnerId;payload.reviewedBy=actor.id;payload.reviewedAt=nowISO();}else{learnerId=actor.id;payload.userId=actor.id;payload.userName=actor.fullName||payload.userName||actor.id;}}
  if(type==='interactive')learnerId=payload.kind==='answer'?actor.id:'';
  if(type==='spaced_review'&&!qualityIsManager_(actor))learnerId=actor.id; if(['effectiveness','plan','lesson','library','scenario'].indexOf(type)>=0)learnerId='';
  if(type==='inspection'){var alias={phuc_tra:'inspection',phuc_khao:'appeal',kiem_tra_lai:'retest'};payload.kind=alias[String(payload.kind||'')]||String(payload.kind||'');
    // INS-03: phúc tra theo kỳ/đơn vị, không gắn người học (kể cả ID giả).
    if(payload.kind==='inspection'){learnerId='';delete payload.learnerId;delete payload.learnerName;}
    else if(learnerId)payload.learnerId=learnerId;}
  let status=String(input.status||payload.status||'');
  if(type==='reflection'&&['reviewed','returned'].indexOf(status)>=0&&!backendOrigin&&!actor.__internal&&!(existing&&qualityIsManager_(actor)&&existing.learnerId!==actor.id))throw new Error('REFLECTION_SELF_REVIEW_FORBIDDEN: Chỉ cán bộ quản lý trong phạm vi mới duyệt/trả lại bài thu hoạch; người học không tự duyệt bài của mình.');
  if(type==='reflection'){status=(existing&&qualityIsManager_(actor)&&['reviewed','returned'].indexOf(status)>=0)?status:'submitted';let hist=[];try{hist=existing&&existing.payload.history?JSON.parse(existing.payload.history):[];}catch(e){}if(!Array.isArray(hist))hist=[];hist.push({action:status==='reviewed'?'reviewed':status==='returned'?'returned':existing?'resubmitted':'submitted',at:nowISO(),by:actor.id,note:String(payload.reviewComment||payload.reviewNote||'')});payload.history=JSON.stringify(hist);if(payload.reviewComment&&!payload.reviewNote)payload.reviewNote=payload.reviewComment;} if(type==='assessment')status='recorded'; if(type==='effectiveness')status=String(payload.phase||'');
  if(QUALITY_STATUSES_[type].indexOf(status)<0)throw new Error('Trạng thái hồ sơ không hợp lệ.');
  const id=String(input.id||payload.id||'').trim(); if(!id)throw new Error('Thiếu mã bản ghi.');
  let subject=null;
  if(learnerId){subject=findUserByIdOrUsername_(learnerId);if(!subject)throw new Error('SUBJECT_NOT_FOUND: Đối tượng hồ sơ không tồn tại trong dữ liệu backend chính thức.');
    learnerId=subject.id;
    if(type==='remediation'||type==='assessment'){payload.learnerId=subject.id;payload.learnerName=subject.fullName||subject.id;}
    if(type==='recognition'){payload.nomineeId=subject.id;payload.nomineeName=subject.fullName||subject.id;}
    if(['register','resolution_task','spaced_review','inspection'].indexOf(type)>=0){payload.learnerId=subject.id;if(type==='inspection')payload.learnerName=subject.fullName||subject.id;}
  }
  if(type==='recognition')payload.proposedBy=existing?existing.createdBy:actor.id;
  if(type==='remediation'||type==='effectiveness')payload.createdBy=existing?existing.createdBy:actor.id;
  if(type==='assessment')payload.assessorName=actor.fullName||payload.assessorName||actor.id;
  if(type==='remediation'||type==='recognition')payload.status=status;
  return{id:id,type:type,learnerId:learnerId,unit:subject?canonicalUnitName_(subject.unit):canonicalUnitName_(actor.unit),
    villageId:subject?(subject.villageId||undefined):(type==='reflection'?(actor.villageId||undefined):undefined),
    militiaCategory:subject?(subject.militiaCategory||undefined):(type==='reflection'?(actor.militiaCategory||undefined):undefined),
    createdBy:existing?existing.createdBy:actor.id,assignedTo:learnerId||undefined,status:status,payload:payload,
    version:existing?existing.version+1:1,migrationBatchId:existing?existing.migrationBatchId:(backendOrigin&&backendOrigin.migrationBatchId),imported:existing?!!existing.imported:!!(backendOrigin&&backendOrigin.imported),
    createdAt:existing?existing.createdAt:String(payload.createdAt||nowISO()),updatedAt:nowISO()};
}
/* WP-03 batch 1 PLAN01-04/LES01-04 — mirror of educationQualityRecords.ts.
   Source only in this batch: deploy TEST first, Production only on approval. */
function qualityPlanLessonAssert_(actor,next,existing,allRows){
  if(next.type!=='plan'&&next.type!=='lesson')return;
  if(next.imported)return; // confirmed legacy migration preserves history
  var t=function(v){return String(v==null?'':v).trim();};
  var norm=function(v){return t(v).toLocaleLowerCase('vi').replace(/\s+/g,' ');};
  var coreChanged=function(fields){return !!existing&&fields.some(function(f){return t(next.payload[f])!==t(existing.payload[f]);});};
  var authority=['admin','leader','political_officer'].indexOf(actor.role)>=0;
  var planId=t(next.payload.planId);
  if(next.type==='plan'){
    var starts=Date.parse(t(next.payload.startsAt)),ends=Date.parse(t(next.payload.endsAt));
    if((next.payload.startsAt||next.payload.endsAt)&&(!isFinite(starts)||!isFinite(ends)||ends<starts))
      throw new Error('PLAN_PERIOD_INVALID: Thời gian kế hoạch không hợp lệ: kết thúc phải sau hoặc bằng bắt đầu.');
    if(['approved','active'].indexOf(next.status)>=0&&(!t(next.payload.audience)||!t(next.payload.program)||!t(next.payload.startsAt)||!t(next.payload.endsAt)||!t(next.payload.evidenceRef)))
      throw new Error('PLAN_INCOMPLETE: Kế hoạch phê duyệt/thực hiện phải có đối tượng, nội dung/chương trình, thời gian và minh chứng phê duyệt.');
    if(next.status!=='closed'&&allRows.some(function(x){return x.type==='plan'&&x.unit===next.unit&&x.status!=='closed'&&norm(x.payload.title)===norm(next.payload.title)&&norm(x.payload.basis)===norm(next.payload.basis)&&(!isFinite(starts)||!isFinite(Date.parse(t(x.payload.startsAt)))||(starts<=Date.parse(t(x.payload.endsAt))&&Date.parse(t(x.payload.startsAt))<=ends));}))
      throw new Error('PLAN_DUPLICATE: Đã có kế hoạch đang hiệu lực cùng tên, căn cứ và thời gian; hãy cập nhật nhiệm vụ hiện hữu.');
    if((!existing&&['approved','active'].indexOf(next.status)>=0)||(existing&&existing.status!==next.status&&['approved','active','closed'].indexOf(next.status)>=0)){
      if(!authority)throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới ghi nhận phê duyệt, đưa vào thực hiện hoặc đóng kế hoạch.');}
    if(existing&&existing.status==='closed'&&JSON.stringify(next.payload)!==JSON.stringify(existing.payload))
      throw new Error('PLAN_CLOSED: Kế hoạch đã đóng không sửa tại chỗ; lập kế hoạch mới nếu có căn cứ mới.');
    if(existing&&['approved','active'].indexOf(existing.status)>=0&&coreChanged(['title','basis','approver','audience','program','startsAt','endsAt','evidenceRef']))
      throw new Error('PLAN_APPROVED_IMMUTABLE: Kế hoạch đã phê duyệt không sửa nội dung cốt lõi tại chỗ.');
    if(existing&&next.status==='closed'&&existing.status!=='closed'&&allRows.some(function(x){return x.type==='lesson'&&t(x.payload.planId)===next.id&&['draft','submitted','approved'].indexOf(x.status)>=0;}))
      throw new Error('PLAN_HAS_UNFINISHED_LESSONS: Chưa đóng kế hoạch khi còn bài giảng đang soạn/trình duyệt/chưa phát hành thuộc kế hoạch.');
    if(next.status==='active'&&isFinite(ends)&&ends<Date.now())
      throw new Error('PLAN_PERIOD_ENDED: Kế hoạch đã hết thời gian thực hiện, không đưa vào thực hiện.');
  }else{
    if(['submitted','approved','published'].indexOf(next.status)>=0){
      var method=t(next.payload.contentMethod);
      var hasContent=method==='upload'?!!(t(next.payload.fileId)&&t(next.payload.fileName))
        :method==='direct'?!!(t(next.payload.content)||t(next.payload.contentRef))
        :!!(t(next.payload.fileId)||t(next.payload.content)||t(next.payload.contentRef));
      var uploadWithFile=method==='upload'&&hasContent;
      if(!t(next.payload.instructor)||!t(next.payload.versionLabel)||!hasContent||(!uploadWithFile&&!t(next.payload.objective))||(!uploadWithFile&&next.status==='published'&&!t(next.payload.reviewQuestions)))
        throw new Error('LESSON_INCOMPLETE: Bài giảng trình duyệt/phát hành phải có cán bộ giảng dạy, phiên bản, nội dung/file đúng phương thức đã chọn; soạn trực tiếp thêm mục tiêu, phát hành thêm câu hỏi củng cố (tải file có sẵn không bắt nhập lại).');
    }
    if(existing&&existing.status!==next.status&&[['submitted','approved'],['submitted','draft'],['approved','published'],['published','retired']].some(function(pair){return pair[0]===existing.status&&pair[1]===next.status;})){
      if(!authority)throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới phê duyệt, trả lại, phát hành hoặc lưu trữ bài giảng.');
      if(next.status==='draft'&&!t(next.payload.reviewNote))throw new Error('REVIEW_NOTE_REQUIRED: Trả lại bài giảng phải ghi nhận xét để bổ sung.');
      if(['approved','published'].indexOf(next.status)>=0&&actor.role!=='admin'&&actor.id===existing.createdBy)
        throw new Error('FORBIDDEN: Người soạn bài giảng không tự phê duyệt/phát hành bài của mình.');
    }
    if(!existing&&next.status==='approved'&&!authority)
      throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới ghi nhận bài giảng đã phê duyệt.');
    if(next.status!=='retired'&&t(next.payload.versionLabel)&&allRows.some(function(x){return x.type==='lesson'&&x.unit===next.unit&&x.status!=='retired'&&norm(x.payload.title)===norm(next.payload.title)&&norm(x.payload.versionLabel)===norm(next.payload.versionLabel);}))
      throw new Error('LESSON_DUPLICATE: Đã có bài giảng cùng tên và phiên bản; hãy cập nhật bản hiện hữu hoặc tạo phiên bản khác.');
    if(next.status==='published'&&allRows.some(function(x){return x.type==='lesson'&&x.status==='published'&&norm(x.payload.title)===norm(next.payload.title);}))
      throw new Error('LESSON_VERSION_PUBLISHED: Đã có phiên bản bài giảng này đang phát hành; lưu trữ bản cũ trước khi phát hành bản mới.');
    if(existing&&['submitted','approved','published','retired'].indexOf(existing.status)>=0
      &&coreChanged(['title','topicId','source','instructor','versionLabel','objective','content','contentRef','contentMethod','fileId','fileName','reviewQuestions','opening','requirement','outline','methodInstructor','methodLearner','durationTotal','durationClass','durationDiscussion','place','references','conclusion','discussionMethodLeader','discussionMethodLearner','discussionReadTime','discussionSelfTime','discussionTime','discussionPlace','discussionLead','supplementaryActivity','author','audience','unitName','effectiveFrom','effectiveTo','knowledgeUnit','knowledgeAudience']))
      throw new Error('LESSON_LOCKED: Bài giảng đã trình duyệt/phát hành không sửa nội dung tại chỗ; trả lại dự thảo hoặc tạo phiên bản mới.');
  }
  if(existing&&existing.status===next.status){next.payload.history=existing.payload.history;}
  else{var hist=[];try{hist=JSON.parse(String(existing&&existing.payload.history||'[]'));}catch(e){hist=[];}
    if(!Array.isArray(hist))hist=[];
    var entry={action:next.status,at:nowISO(),by:actor.id,from:existing?existing.status:null};
    if(t(next.payload.reviewNote))entry.reviewNote=t(next.payload.reviewNote);
    hist.push(entry);next.payload.history=JSON.stringify(hist);}
}
function qualityAssertWrite_(actor,next,existing,migration){
  if(!migration&&['plan','resolution_task'].indexOf(next.type)>=0)throw new Error('FEATURE_REMOVED: Kế hoạch và nhiệm vụ nghị quyết đã gỡ khỏi phần mềm; dữ liệu lịch sử chỉ được giữ để đối chiếu.');
  if(existing&&(next.type!==existing.type||next.learnerId!==existing.learnerId||next.unit!==existing.unit||next.migrationBatchId!==existing.migrationBatchId||!!next.imported!==!!existing.imported||next.createdBy!==existing.createdBy))
    throw new Error('IMMUTABLE_FIELD: Không được thay đổi loại hồ sơ, đối tượng, đơn vị hoặc nguồn gốc bản ghi sau khi tạo.');
  if(existing&&!qualityCanRead_(actor,existing))throw new Error('Không đủ quyền truy cập bản ghi này.');
  if(next.type==='reflection'&&next.learnerId!==actor.id&&!(existing&&qualityIsManager_(actor)&&qualitySameUnit_(actor,next)&&['reviewed','returned'].indexOf(next.status)>=0))throw new Error('Không đủ quyền ghi thảo luận của người khác.');
  if(['remediation','assessment'].indexOf(next.type)>=0&&!(qualityIsManager_(actor)&&qualitySameUnit_(actor,next)))throw new Error('Không đủ quyền ghi hồ sơ trong phạm vi này.');
  if(next.type==='effectiveness'&&!(['admin','political_officer','leader'].indexOf(actor.role)>=0&&qualitySameUnit_(actor,next)))throw new Error('Không đủ quyền ghi mốc hiệu quả.');
  if(['plan','lesson','library','scenario','register','inspection'].indexOf(next.type)>=0&&!(qualityIsManager_(actor)&&qualitySameUnit_(actor,next)))throw new Error('Chỉ cán bộ quản lý trong phạm vi mới ghi hồ sơ này.');
  lessonFileAssertRecord_(actor,next,existing);
  if(existing&&existing.type==='register'&&existing.status==='locked'&&!(next.status==='locked'&&JSON.stringify(next.payload)===JSON.stringify(existing.payload)))throw new Error('REGISTER_LOCKED: Sổ đăng ký đã khóa kỳ.');
  if(!existing&&!actor.__internal&&QUALITY_CREATION_STATUSES_[next.type].indexOf(next.status)<0)throw new Error(next.type==='lesson'&&next.status==='published'?'LESSON_NOT_APPROVED: Bài giảng chỉ phát hành sau khi phê duyệt, không tạo trực tiếp ở trạng thái đã phát hành.':'INVALID_INITIAL_STATUS: Không tạo trực tiếp ở trạng thái '+next.status+'.');
  if(existing&&next.status!==existing.status&&((QUALITY_TRANSITIONS_[next.type]||{})[existing.status]||[]).indexOf(next.status)<0)throw new Error(next.type==='lesson'&&next.status==='published'?'LESSON_NOT_APPROVED: Bài giảng chỉ phát hành sau khi phê duyệt.':next.status==='published'?'NOT_APPROVED: Chỉ phát hành sau khi phê duyệt.':'INVALID_TRANSITION: Chuyển trạng thái '+next.type+' từ '+existing.status+' sang '+next.status+' không hợp lệ.');
  if(existing&&existing.status==='published'&&['lesson','library','scenario'].indexOf(next.type)>=0&&next.status==='published'&&JSON.stringify(Object.assign({},next.payload,{history:existing.payload.history}))!==JSON.stringify(existing.payload))throw new Error('PUBLISHED_IMMUTABLE: Học liệu đã phát hành không sửa nội dung tại chỗ; hãy lưu trữ và tạo phiên bản mới.');

  const allRows=qualityRows_().filter(function(r){return r.id!==next.id;});
  if(next.type==='remediation'&&!next.imported){
    var rt=function(v){return String(v==null?'':v).trim();};
    var rSrc=rt(next.payload.sourceAttemptId),rBase=rt(next.payload.baselineAttemptId);
    if(rSrc&&rBase&&rSrc!==rBase)throw new Error('REMEDIATION_LINK_MISMATCH: Lượt nguồn và lượt gốc phải là cùng một lượt kiểm tra.');
    if(next.payload.baselineScore!==undefined&&next.payload.baselineScore!==''&&!rSrc)throw new Error('REMEDIATION_SOURCE_REQUIRED: Điểm trước bồi dưỡng phải gắn lượt kiểm tra nguồn đã chọn.');
    ['baselineScore','afterScore'].forEach(function(f){if(next.payload[f]!==undefined&&next.payload[f]!==''){var n=Number(next.payload[f]);if(!isFinite(n)||n<0||n>10)throw new Error('INVALID_SCORE: Điểm '+f+' phải từ 0 đến 10.');next.payload[f]=n;}});
    if(rt(next.payload.retestAttemptId)&&rSrc&&rt(next.payload.retestAttemptId)===rSrc)throw new Error('RETEST_SAME_AS_SOURCE: Lượt kiểm tra lại phải là lượt riêng, không trùng lượt nguồn.');
    if(next.payload.afterScore!==undefined&&next.payload.afterScore!==''&&!rt(next.payload.retestAttemptId))throw new Error('RETEST_EVIDENCE_REQUIRED: Điểm kiểm tra lại phải gắn lượt kiểm tra lại đã liên kết.');
    if(!existing&&(rt(next.payload.retestAttemptId)||(next.payload.afterScore!==undefined&&next.payload.afterScore!=='')))throw new Error('RETEST_BEFORE_PLAN: Nhiệm vụ bồi dưỡng mới chưa có lượt kiểm tra lại; không ghi trước điểm sau bồi dưỡng.');
    if(existing)['topicId','sourceAttemptId','baselineAttemptId','baselineScore','reviewAssignmentId','retestAttemptId','afterScore'].forEach(function(f){
      var b=existing.payload[f],a2=next.payload[f];
      if(b!==undefined&&b!==''&&String(a2==null?'':a2)!==String(b))throw new Error('REMEDIATION_LINK_IMMUTABLE: Không ghi đè liên kết bồi dưỡng đã ghi nhận ('+f+').');
    });
    if(!existing){
      var rDup=allRows.filter(function(r){return r.type==='remediation'&&r.learnerId===next.learnerId&&(
        (rSrc&&rt(r.payload.sourceAttemptId)===rSrc&&rt(r.payload.topicId)===rt(next.payload.topicId))||
        (rt(next.payload.reviewAssignmentId)&&rt(r.payload.reviewAssignmentId)===rt(next.payload.reviewAssignmentId))||
        (rt(r.payload.topicId)===rt(next.payload.topicId)&&r.status!=='completed'));})[0];
      if(rDup)throw new Error('REMEDIATION_DUPLICATE: Đã có nhiệm vụ bồi dưỡng cho người học, chuyên đề và lượt nguồn này; không tạo trùng.');
    }
    if(next.status==='completed'){
      if(!rt(next.payload.completionEvidence))throw new Error('COMPLETION_EVIDENCE_REQUIRED: Hoàn thành bồi dưỡng phải ghi minh chứng hoàn thành.');
      if(rSrc&&(!rt(next.payload.retestAttemptId)||next.payload.afterScore===undefined||next.payload.afterScore===''))throw new Error('RETEST_EVIDENCE_REQUIRED: Nhiệm vụ bồi dưỡng đã gắn lượt nguồn chỉ hoàn thành khi có lượt kiểm tra lại riêng đã liên kết và điểm của lượt đó.');
    }
  }
  if(['lesson','interactive','register'].indexOf(next.type)>=0)delete next.payload.planId;
  qualityPlanLessonAssert_(actor,next,existing,allRows);
  if(['library','scenario'].indexOf(next.type)>=0&&next.status==='published'&&(!existing||['approved','published'].indexOf(existing.status)<0))throw new Error('NOT_APPROVED: Học liệu/tình huống chỉ công bố sau khi phê duyệt.');
  // WP-03 LIB01/LIB02: cùng kiểm tra đủ căn cứ khi phát hành như server TS;
  // thiếu phiên bản/phạm vi/nội dung (thư viện) hoặc dưới hai phương án khác
  // nhau (tình huống) thì không phát hành, tránh bản đã phát hành mà vô hình.
  if(next.type==='library'&&next.status==='published'&&(!String(next.payload.versionLabel||'').trim()||!String(next.payload.scope||'').trim()||(!String(next.payload.content||'').trim()&&!String(next.payload.contentRef||'').trim()&&!String(next.payload.fileId||'').trim())))throw new Error('LIBRARY_INCOMPLETE: Học liệu thư viện chỉ phát hành khi có nguồn, phiên bản, phạm vi sử dụng và nội dung/file/đường dẫn được phép.');
  if(next.type==='library'&&next.status==='published'&&String(next.payload.fileId||'').trim()){
    const unchangedPublished=existing&&existing.status==='published'&&String(existing.payload.fileId||'')===String(next.payload.fileId||'');
    const aiOk=['ready','partial'].indexOf(String(next.payload.aiIndexStatus||''))>=0&&String(next.payload.aiIndexChecksum||'')===String(next.payload.fileSha256||'')&&String(next.payload.aiExtractorVersion||'').trim();
    if(!unchangedPublished&&!aiOk)throw new Error('AI_DOCUMENT_NOT_READY: Tài liệu thư viện chưa đạt kiểm tra AI đọc được hoặc đã thay file sau kiểm tra. Hãy kiểm tra/lập chỉ mục lại trước khi phát hành.');
  }
  if(next.type==='scenario'&&next.status==='published'){const opts={};String(next.payload.options||'').split(/\n|;/).forEach(function(x){const v=x.trim();if(v)opts[v]=true;});if((!String(next.payload.topic||'').trim()&&!String(next.payload.topicId||'').trim())||Object.keys(opts).length<2||!String(next.payload.explanation||'').trim()||!String(next.payload.versionLabel||'').trim())throw new Error('SCENARIO_INCOMPLETE: Tình huống chỉ phát hành khi có chủ đề, ít nhất hai phương án xử lý khác nhau, giải thích, căn cứ, nguồn và phiên bản.');}
  // REG-03 whole unit-period lock for period-bearing quality writes.
  (function(){
    var identicalRetry=!!existing&&next.status===existing.status&&JSON.stringify(next.payload)===JSON.stringify(existing.payload);
    var lockTransition=next.type==='register'&&!!existing&&existing.status==='open'&&next.status==='locked';
    if(identicalRetry||lockTransition)return;
    var periods={};
    // INS exception (parity with educationQualityRecords.ts): an appeal/
    // retest/phúc tra dossier may be opened/processed for a locked period;
    // it never rewrites the locked register, and source mismatch must
    // still surface as INSPECTION_SOURCE_MISMATCH, not REGISTER_LOCKED.
    if(['register','assessment','recognition'].indexOf(next.type)>=0&&registerPeriodOk_(next.payload.period))periods[String(next.payload.period)]=true;
    if(existing&&['register','assessment','recognition'].indexOf(existing.type)>=0&&registerPeriodOk_(existing.payload.period))periods[String(existing.payload.period)]=true;
    if(next.type==='effectiveness'&&next.payload.periodStart&&next.payload.periodEnd){
      var ps=Date.parse(next.payload.periodStart),pe=Date.parse(next.payload.periodEnd);
      if(isFinite(ps)&&isFinite(pe))for(var t=new Date(ps);t<=new Date(pe);t=new Date(t.getFullYear(),t.getMonth()+1,1))
        periods[t.getFullYear()+'-'+('0'+(t.getMonth()+1)).slice(-2)]=true;}
    if(next.type==='remediation'&&next.status==='completed'&&String(next.payload.retestAttemptId||'').trim()){
      var retest=makeRowMap_(assessmentSheet_('assessment_results')).rows.filter(function(r){
        return registerAttemptKeys_(r).indexOf(String(next.payload.retestAttemptId))>=0;})[0];
      if(retest&&registerPeriodOk_(registerAttemptPeriod_(retest)))periods[registerAttemptPeriod_(retest)]=true;}
    Object.keys(periods).forEach(function(period){registerAssertPeriodOpen_(allRows,next.unit,period);});
  })();
  if(next.type==='register'){
    if(existing&&existing.status!=='locked'&&next.status==='locked'&&['admin','political_officer','leader'].indexOf(actor.role)<0)
      throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới khóa kỳ sổ đăng ký.');
    if(!existing){
      var ref=String(next.payload.sourceRef||'');
      delete next.payload.result;delete next.payload.source;delete next.payload.sourceRefs;
      delete next.payload.aggregate;delete next.payload.computedFrom;delete next.payload.history;
      delete next.payload.adjustmentBasis;delete next.payload.adjustmentHistory;delete next.payload.manualAdjustment;
      var resolved=registerResolveSource_(next.learnerId,next.unit,ref,next.payload.period);
      registerAssertPeriodOpen_(allRows,next.unit,resolved.period);
      var dupReg=allRows.filter(function(x){return x.type==='register'&&x.learnerId===next.learnerId&&x.unit===next.unit&&
        (String(x.payload.period||'')===resolved.period||registerRefsOf_(x).some(function(k){
          return resolved.sourceRefs.indexOf(k)>=0||registerAttemptKeys_(resolved.confirmed).indexOf(k)>=0;}));})[0];
      if(dupReg&&!next.imported)throw new Error('REGISTER_DUPLICATE: Người học đã có sổ đăng ký cho kỳ này; lượt kiểm tra lại được liên kết vào bản hiện hữu, không tạo bản trùng.');
      next.payload.period=resolved.period;next.payload.result=resolved.result;
      next.payload.source='backend:official_exam';next.payload.computedFrom='backend_confirmed_result';
      next.payload.sourceRef=String(resolved.confirmed.ResultID);
      next.payload.sourceRefs=JSON.stringify(resolved.sourceRefs);
      next.payload.aggregate=JSON.stringify(resolved.aggregate);
      next.payload.history=JSON.stringify([{action:'aggregated',at:nowISO(),by:actor.id,sourceRef:String(resolved.confirmed.ResultID),sourceRefs:resolved.sourceRefs}]);
    }else{
      var resultChanged=String(next.payload.result||'')!==String(existing.payload.result||'');
      var statusChanged=next.status!==existing.status;
      var clientBasis=String(next.payload.adjustmentBasis||'').trim();
      next.payload.learnerId=existing.learnerId;next.payload.period=existing.payload.period;
      next.payload.sourceRef=existing.payload.sourceRef;next.payload.sourceRefs=existing.payload.sourceRefs;
      next.payload.aggregate=existing.payload.aggregate;next.payload.source=existing.payload.source;
      next.payload.computedFrom=existing.payload.computedFrom;next.payload.history=existing.payload.history;
      next.payload.adjustmentHistory=existing.payload.adjustmentHistory;
      next.payload.manualAdjustment=existing.payload.manualAdjustment;
      next.payload.adjustmentBasis=existing.payload.adjustmentBasis;
      if(resultChanged){
        if(existing.status==='locked'||registerLockedPeriods_(allRows,next.unit)[String(existing.payload.period||'')])
          throw new Error('REGISTER_LOCKED: Kỳ báo cáo đã khóa; không điều chỉnh sổ thuộc kỳ.');
        if(['Giỏi','Khá','Đạt','Không đạt'].indexOf(String(next.payload.result))<0)
          throw new Error('INVALID_RESULT: Kết quả điều chỉnh phải thuộc thang Giỏi/Khá/Đạt/Không đạt.');
        if(['admin','political_officer'].indexOf(actor.role)<0)throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới điều chỉnh sổ đăng ký.');
        if(!clientBasis)throw new Error('ADJUSTMENT_BASIS_REQUIRED: Điều chỉnh thủ công phải có căn cứ.');
        var adjHist=[];try{adjHist=JSON.parse(existing.payload.adjustmentHistory||'[]');}catch(e){}
        adjHist.push({at:nowISO(),by:actor.id,basis:clientBasis,from:existing.payload.result,to:next.payload.result,sourceRef:existing.payload.sourceRef||'',sourceRefs:registerRefsOf_(existing)});
        next.payload.adjustmentHistory=JSON.stringify(adjHist);
        next.payload.manualAdjustment='true';next.payload.adjustmentBasis=clientBasis;
      }
      if(statusChanged){
        var hist=[];try{hist=JSON.parse(existing.payload.history||'[]');}catch(e){}
        hist.push({action:next.status,at:nowISO(),by:actor.id,from:existing.status,sourceRef:existing.payload.sourceRef||''});
        next.payload.history=JSON.stringify(hist);
      }
    }
  }
  if(next.type==='inspection'){
    // INS-01..04 mirror of educationQualityRecords.ts: retest/appeal link a
    // real learner to a backend-confirmed original; phúc tra has no learner;
    // the dossier never rewrites the original result or a locked register.
    var it=function(v){return String(v==null?'':v).trim();};
    var kind=it(next.payload.kind);
    if(['retest','appeal','inspection'].indexOf(kind)<0)throw new Error('INVALID_KIND: Loại hồ sơ phải là kiểm tra lại, phúc khảo hoặc phúc tra.');
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(it(next.payload.period)))throw new Error('INSPECTION_PERIOD_INVALID: Kỳ hồ sơ phải theo dạng năm-tháng (ví dụ 2026-12).');
    if(kind==='inspection'&&(next.learnerId||it(next.payload.learnerId)))throw new Error('INSPECTION_LEARNER_NOT_ALLOWED: Hồ sơ phúc tra theo kỳ/đơn vị, không gắn người học.');
    var linkedRef=it(next.payload.linkedRef);
    if(['retest','appeal'].indexOf(kind)>=0&&(!next.learnerId||!linkedRef))
      throw new Error('INSPECTION_LINK_REQUIRED: Kiểm tra lại/phúc khảo phải chọn người học và liên kết kết quả/hồ sơ gốc từ máy chủ; tham chiếu hồ sơ giấy không thay thế liên kết gốc.');
    if(it(next.payload.outcome)&&!it(next.payload.decisionBasis))
      throw new Error('DECISION_BASIS_REQUIRED: Kết luận xử lý phải có căn cứ quyết định; hồ sơ không tự thay đổi kết quả gốc.');
    if(next.status==='closed'&&(!it(next.payload.outcome)||!it(next.payload.decisionBasis)))
      throw new Error('INSPECTION_OUTCOME_REQUIRED: Đóng hồ sơ phải có kết luận xử lý và căn cứ quyết định.');
    if(['submitted','closed'].indexOf(next.status)>=0&&!linkedRef&&!it(next.payload.dossierRef)&&!it(next.payload.evidenceRef))
      throw new Error('INSPECTION_EVIDENCE_REQUIRED: Trình/đóng hồ sơ phải có kết quả gốc đã liên kết hoặc hồ sơ/minh chứng kèm theo.');
    if(linkedRef){
      var attempt=null;
      if(kind!=='inspection'){
        var official=makeRowMap_(assessmentSheet_('assessment_results')).rows.filter(function(r){return (r.AssessmentType||'official')==='official'&&String(r.GradedByBackend).toLowerCase()!=='false'&&isFinite(Number(r.Score))&&['submitted','graded','reviewed'].indexOf(String(r.Status||'graded'))>=0;});
        attempt=official.filter(function(r){return String(r.ResultID)===linkedRef;})[0]||null;
      }
      var allowed=kind==='inspection'?['assessment','recognition','register','plan']:['assessment','recognition','register'];
      var fromRecord=allRows.filter(function(r){return r.id===linkedRef&&allowed.indexOf(r.type)>=0;})[0]||null;
      var legacyUnchanged=!!existing&&it(existing.payload.linkedRef)===linkedRef;
      if(!attempt&&!fromRecord&&!legacyUnchanged)
        throw new Error('INSPECTION_SOURCE_NOT_FOUND: Kết quả/hồ sơ gốc đã liên kết không tồn tại trong dữ liệu backend hoặc không thuộc loại được liên kết.');
      if(attempt||fromRecord){
        var srcLearner=attempt?String(attempt.UserID):fromRecord.learnerId;
        var srcPeriod=attempt?String(attempt.SubmittedAt||attempt.CreatedAt||'').slice(0,7):it(fromRecord.payload.period);
        if(kind!=='inspection'&&srcLearner!==next.learnerId)
          throw new Error('INSPECTION_SOURCE_MISMATCH: Kết quả/hồ sơ gốc không thuộc người học đã chọn.');
        if(fromRecord&&fromRecord.unit!==next.unit)
          throw new Error('INSPECTION_SOURCE_MISMATCH: Kết quả/hồ sơ gốc không thuộc phạm vi đơn vị của hồ sơ.');
        if(srcPeriod&&srcPeriod!==it(next.payload.period))
          throw new Error('INSPECTION_PERIOD_MISMATCH: Kỳ hồ sơ mâu thuẫn với kỳ của kết quả/hồ sơ gốc.');
        next.payload.linkedType=attempt?'official_result':fromRecord.type;
        next.payload.linkedPeriod=srcPeriod||it(next.payload.period);
        next.payload.linkedResult=attempt?String(attempt.Classification||''):it(fromRecord.payload.result||fromRecord.payload.evidence||fromRecord.payload.title||fromRecord.status);
        next.payload.linkedSource=attempt?'backend:official_exam':'backend:'+fromRecord.type;
      }else if(existing){
        ['linkedType','linkedPeriod','linkedResult','linkedSource'].forEach(function(f){next.payload[f]=existing.payload[f];});
      }
    }else['linkedType','linkedPeriod','linkedResult','linkedSource'].forEach(function(f){delete next.payload[f];});
    if(existing){
      if(existing.status==='closed'&&JSON.stringify(next.payload)!==JSON.stringify(existing.payload))
        throw new Error('INSPECTION_CLOSED: Hồ sơ đã đóng không sửa tại chỗ; lập hồ sơ mới nếu có căn cứ mới.');
      if(kind!==it(existing.payload.kind)||linkedRef!==it(existing.payload.linkedRef)||next.learnerId!==existing.learnerId)
        throw new Error('IMMUTABLE_FIELD: Không đổi loại hồ sơ, người học hoặc kết quả gốc đã liên kết sau khi lập hồ sơ.');
      if(existing.status!=='prepared'&&['period','basis'].some(function(f){return it(next.payload[f])!==it(existing.payload[f]);}))
        throw new Error('INSPECTION_CORE_LOCKED: Hồ sơ đã trình không đổi kỳ/căn cứ tại chỗ.');
      var outcomeChanged=it(next.payload.outcome)!==it(existing.payload.outcome);
      if(((next.status==='closed'&&existing.status!=='closed')||outcomeChanged)&&['admin','leader','political_officer'].indexOf(actor.role)<0)
        throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới ghi kết luận xử lý hoặc đóng hồ sơ.');
      if(next.status!==existing.status||outcomeChanged){
        var ihist=[];try{ihist=JSON.parse(existing.payload.history||'[]');}catch(e){}
        ihist.push({action:next.status,at:nowISO(),by:actor.id,from:existing.status,kind:kind,linkedRef:linkedRef||it(existing.payload.dossierRef),outcome:it(next.payload.outcome)||undefined,decisionBasis:it(next.payload.decisionBasis)||undefined});
        next.payload.history=JSON.stringify(ihist);
      }else next.payload.history=existing.payload.history;
    }else{
      if(it(next.payload.outcome)&&['admin','leader','political_officer'].indexOf(actor.role)<0)
        throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới ghi kết luận xử lý.');
      var normI=function(v){return it(v).toLocaleLowerCase('vi').replace(/\s+/g,' ');};
      var dupI=allRows.filter(function(r){return r.type==='inspection'&&r.unit===next.unit&&it(r.payload.kind)===kind&&it(r.payload.period)===it(next.payload.period)
        &&(kind==='inspection'
          ?normI(r.payload.basis)===normI(next.payload.basis)&&it(r.payload.linkedRef)===linkedRef
          :r.learnerId===next.learnerId&&it(r.payload.linkedRef)===linkedRef);})[0];
      if(dupI)throw new Error('INSPECTION_DUPLICATE: Đã có hồ sơ cùng loại, kỳ và căn cứ/kết quả gốc; hãy cập nhật hồ sơ hiện hữu.');
      next.payload.history=JSON.stringify([{action:'prepared',at:nowISO(),by:actor.id,kind:kind,linkedRef:linkedRef||it(next.payload.dossierRef)}]);
    }
  }
  if(next.type==='resolution_task'){
    var rt=function(v){return String(v==null?'':v).trim();};
    var dueRaw=rt(next.payload.dueDate),dueMs=Date.parse(dueRaw);
    if(!isFinite(dueMs))throw new Error('RESOLUTION_DUE_INVALID: Hạn hoàn thành nhiệm vụ nghị quyết không hợp lệ.');
    var manager=qualityIsManager_(actor)&&qualitySameUnit_(actor,next),own=actor.id===next.learnerId;
    var coreFields=['title','basis','planId','dueDate'];
    var coreChanged=!!existing&&coreFields.some(function(f){return rt(next.payload[f])!==rt(existing.payload[f]);});
    var hist=[];try{hist=JSON.parse((existing&&existing.payload.history)||'[]');}catch(e){hist=[];}
    var stamp=function(action,extra){var entry={action:action,at:nowISO(),by:actor.id,from:existing?existing.status:null};Object.keys(extra||{}).forEach(function(k){entry[k]=extra[k];});hist.push(entry);next.payload.history=JSON.stringify(hist);};
    if(!existing){
      if(!manager)throw new Error('FORBIDDEN: Chỉ cán bộ quản lý trong phạm vi mới giao nhiệm vụ nghị quyết.');
      if(dueMs+(/^\d{4}-\d{2}-\d{2}$/.test(dueRaw)?864e5:0)<=Date.now())throw new Error('RESOLUTION_DUE_INVALID: Hạn hoàn thành phải sau thời gian giao nhiệm vụ.');
      var audience=resolutionAudience_(findUserByIdOrUsername_(next.learnerId));
      if(audience.state==='unknown')throw new Error('RESOLUTION_AUDIENCE_UNKNOWN: Chưa xác định được đối tượng áp dụng Quy định 19 từ dữ liệu hiện hữu (đảng viên/cán bộ); bổ sung dữ liệu gốc trước khi giao nhiệm vụ nghị quyết.');
      if(audience.state!=='eligible')throw new Error('RESOLUTION_SCOPE: Nhiệm vụ nghị quyết chỉ giao đúng đối tượng áp dụng Quy định 19 (đảng viên/cán bộ thuộc diện).');
      var dupRes=allRows.filter(function(r){return r.type==='resolution_task'&&r.learnerId===next.learnerId&&resolutionFold_(r.payload.title)===resolutionFold_(next.payload.title)&&rt(r.payload.planId)===rt(next.payload.planId)&&r.status!=='completed';})[0];
      if(dupRes)throw new Error('RESOLUTION_TASK_DUPLICATE: Đã có nhiệm vụ nghị quyết đang mở cùng nội dung cho đối tượng này.');
      next.payload.audienceBasis=JSON.stringify(audience.basis);
      delete next.payload.reviewedBy;delete next.payload.reviewedAt;delete next.payload.reviewNote;
      stamp('assigned',{planId:rt(next.payload.planId),audienceBasis:audience.basis});
    }else if(existing.status==='completed'){
      next.payload.history=existing.payload.history;next.payload.audienceBasis=existing.payload.audienceBasis;
      next.payload.reviewedBy=existing.payload.reviewedBy;next.payload.reviewedAt=existing.payload.reviewedAt;
      if(coreChanged||rt(next.payload.actionPlan)!==rt(existing.payload.actionPlan)||rt(next.payload.evidence)!==rt(existing.payload.evidence)||rt(next.payload.evidenceRef)!==rt(existing.payload.evidenceRef)||rt(next.payload.reviewNote)!==rt(existing.payload.reviewNote))
        throw new Error('RESOLUTION_COMPLETED_IMMUTABLE: Nhiệm vụ nghị quyết đã xác nhận hoàn thành không sửa tại chỗ.');
    }else if(own&&!manager){
      if(next.status!=='in_progress'||coreChanged)throw new Error('FORBIDDEN: Người học chỉ bắt đầu thực hiện và nộp kế hoạch hành động/minh chứng của nhiệm vụ được giao; xác nhận hoàn thành thuộc cấp rà soát.');
      if(!rt(next.payload.actionPlan))throw new Error('RESOLUTION_ACTION_PLAN_REQUIRED: Nộp nhiệm vụ nghị quyết phải có kế hoạch hành động cá nhân.');
      next.payload.audienceBasis=existing.payload.audienceBasis;next.payload.reviewNote=existing.payload.reviewNote;
      delete next.payload.reviewedBy;delete next.payload.reviewedAt;
      var changedOwn=existing.status!==next.status||rt(next.payload.actionPlan)!==rt(existing.payload.actionPlan)||rt(next.payload.evidence)!==rt(existing.payload.evidence)||rt(next.payload.evidenceRef)!==rt(existing.payload.evidenceRef);
      if(changedOwn){next.payload.submittedAt=nowISO();stamp(resolutionEvidenceSufficient_(next.payload)?'evidence_submitted':'in_progress');}
      else{next.payload.history=existing.payload.history;next.payload.submittedAt=existing.payload.submittedAt;}
    }else if(manager){
      next.payload.audienceBasis=existing.payload.audienceBasis;
      if(existing.status!=='assigned'&&coreChanged)throw new Error('RESOLUTION_CORE_LOCKED: Nhiệm vụ đang thực hiện không đổi nội dung/căn cứ/kế hoạch/hạn tại chỗ.');
      if(next.status==='completed'){
        if(own||['admin','leader','political_officer'].indexOf(actor.role)<0)throw new Error('FORBIDDEN: Chỉ cấp rà soát trong phạm vi, không phải người học, mới xác nhận hoàn thành nhiệm vụ nghị quyết.');
        if(!resolutionEvidenceSufficient_(next.payload))throw new Error('RESOLUTION_EVIDENCE_INSUFFICIENT: Chưa đủ minh chứng để xác nhận hoàn thành: phải có kế hoạch hành động cá nhân và minh chứng thực hiện.');
        if(!rt(next.payload.reviewNote))throw new Error('RESOLUTION_REVIEW_REQUIRED: Xác nhận hoàn thành phải ghi kết luận rà soát minh chứng.');
        next.payload.reviewedBy=actor.id;next.payload.reviewedAt=nowISO();next.payload.submittedAt=existing.payload.submittedAt;
        stamp('completed',{reviewNote:rt(next.payload.reviewNote)});
      }else{
        delete next.payload.reviewedBy;delete next.payload.reviewedAt;next.payload.submittedAt=existing.payload.submittedAt;
        var changedMgr=existing.status!==next.status||coreChanged||rt(next.payload.actionPlan)!==rt(existing.payload.actionPlan)||rt(next.payload.evidence)!==rt(existing.payload.evidence)||rt(next.payload.evidenceRef)!==rt(existing.payload.evidenceRef)||rt(next.payload.reviewNote)!==rt(existing.payload.reviewNote);
        if(changedMgr)stamp(rt(next.payload.reviewNote)&&rt(next.payload.reviewNote)!==rt(existing.payload.reviewNote)?'review_returned':next.status,rt(next.payload.reviewNote)?{reviewNote:rt(next.payload.reviewNote)}:{});
        else next.payload.history=existing.payload.history;
      }
    }else throw new Error('FORBIDDEN: Không có quyền trên nhiệm vụ nghị quyết này.');
  }
  if(next.type==='interactive'){
    if(next.payload.kind==='prompt'){
      if(!(qualityIsManager_(actor)&&qualitySameUnit_(actor,next)))throw new Error('Chỉ cán bộ quản lý mới phát câu hỏi tương tác.');
      if(['pre','mid','post'].indexOf(String(next.payload.phase))<0)throw new Error('INVALID_PHASE: pre/mid/post.');
      const opens=Date.parse(next.payload.opensAt),closes=Date.parse(next.payload.closesAt);
      if(!isFinite(opens)||!isFinite(closes)||closes<=opens)throw new Error('INVALID_WINDOW: Thời gian nhận trả lời không hợp lệ.');
      if(!existing&&next.status!=='question')throw new Error('INVALID_STATUS: Câu hỏi tương tác chỉ phát ở trạng thái đang nhận trả lời.');
      if(existing&&(existing.status==='closed'||['question','closed'].indexOf(next.status)<0))throw new Error('PROMPT_CLOSED: Câu hỏi đã đóng không mở lại; hãy phát lượt mới.');
      // Closing an existing launch stays possible after the session has
      // completed/been cancelled; otherwise it is stuck effectively open.
      // Close-only keeps launch fields immutable and skips publish-time
      // session/question-bank revalidation (mirror of the TS guard).
      const closingOnly=!!existing&&next.status==='closed';
      const sess=closingOnly?null:centralizedRows_('CentralizedSessions').filter(function(x){return x.id===String(next.payload.sessionId);})[0];
      if(!closingOnly&&!sess)throw new Error('SESSION_NOT_FOUND: sessionId phải là buổi học tập trung thực tế.');
      if(!closingOnly&&sess.status!=='published')throw new Error('SESSION_NOT_PUBLISHED: Chỉ phát câu hỏi trong buổi đã công bố.');
      const ss=sess?Date.parse(sess.startsAt):NaN,se=sess?Date.parse(sess.endsAt):NaN;
      if(!closingOnly&&(!isFinite(ss)||!isFinite(se)||se<=ss))throw new Error('SESSION_INVALID: Buổi học chưa có thời gian hợp lệ trên máy chủ.');
      if(!closingOnly&&(opens<ss-900000||closes>se+900000))throw new Error('OUTSIDE_SESSION: Thời gian câu hỏi ngoài buổi học.');
      if(!existing&&closes<=Date.now())throw new Error('INVALID_WINDOW: Hạn nhận trả lời phải sau thời gian máy chủ khi phát câu hỏi.');
      const q=closingOnly?null:assessmentQuestions_().filter(function(x){return x.id===String(next.payload.questionId);})[0];
      if(!closingOnly&&!q)throw new Error('QUESTION_NOT_FOUND: Câu hỏi không thuộc ngân hàng backend.');
      const opts=q?(q.options||[]).map(function(x){return String(x||'').trim();}):[];
      if(!closingOnly&&(!String(q.questionText||q.text||'').trim()||opts.length<2||opts.some(function(x){return !x;})||new Set(opts).size!==opts.length||!Array.isArray(q.correctAnswers)||q.correctAnswers.length!==1||!Number.isInteger(q.correctAnswers[0])||q.correctAnswers[0]<0||q.correctAnswers[0]>=opts.length))
        throw new Error('QUESTION_INVALID: Câu hỏi ngân hàng chưa đủ nội dung, phương án phân biệt và một đáp án đúng hợp lệ.');
      if(existing){['sessionId','planId','phase','questionId','opensAt','closesAt'].forEach(function(f){if(String(existing.payload[f]||'')!==String(next.payload[f]||''))throw new Error('LAUNCH_IMMUTABLE: Không đổi buổi, giai đoạn, câu hỏi hoặc hạn trả lời của lượt đã phát; hãy đóng và phát lượt mới.');});}
      // Duplicate guard: only a still-live launch blocks a twin. A launch
      // whose closesAt has passed is effectively closed even if its stored
      // status still says 'question', so it must not block a relaunch.
      if(!existing){const dup=qualityRows_().filter(function(r){return r.type==='interactive'&&r.payload.kind==='prompt'&&r.status!=='closed'&&Date.parse(r.payload.closesAt)>Date.now()&&String(r.payload.sessionId)===String(next.payload.sessionId)&&String(r.payload.phase)===String(next.payload.phase)&&String(r.payload.questionId)===String(next.payload.questionId);})[0];
        if(dup)throw new Error('INTERACTIVE_DUPLICATE: Câu hỏi này đã được phát trong cùng buổi và cùng thời điểm; không phát trùng.');}
      next.payload.launchId=next.id;
      if(closingOnly){next.payload.questionText=String(existing.payload.questionText||'');next.payload.optionsJson=String(existing.payload.optionsJson||'[]');}
      else{next.payload.questionText=q.questionText||q.text||'';next.payload.optionsJson=JSON.stringify(opts);}
      delete next.payload.correct;delete next.payload.aggregate;
    }else if(next.payload.kind==='answer'){
      if(!actor.__internal)throw new Error('USE_INTERACTIVE_ANSWER: Trả lời qua endpoint backend chấm điểm.');
    }else throw new Error('INVALID_KIND: prompt hoặc answer.');
  }
  if(next.type==='spaced_review'&&!actor.__internal)throw new Error('USE_SPACED_REVIEW: Lịch ôn do backend quản lý.');
  if(next.type==='recognition'){
    if(!qualitySameUnit_(actor,next)&&next.learnerId!==actor.id)throw new Error('Không đủ quyền đề xuất thi đua ngoài phạm vi đơn vị.');
    if(!existing&&next.status!=='proposed')throw new Error('Không đủ quyền phê duyệt đề xuất mới.');
    if(existing&&next.status!==existing.status){
      if(next.learnerId===actor.id||!(['admin','political_officer','leader'].indexOf(actor.role)>=0&&qualitySameUnit_(actor,next)))throw new Error('Không đủ quyền phê duyệt/công bố thi đua.');
    }
    if(existing&&next.status===existing.status&&existing.createdBy!==actor.id&&!(qualityIsManager_(actor)&&qualitySameUnit_(actor,existing)))throw new Error('Không đủ quyền sửa đề xuất này.');
    if(existing&&existing.status!=='proposed'&&next.status===existing.status&&!(['admin','political_officer','leader'].indexOf(actor.role)>=0&&qualitySameUnit_(actor,next)))throw new Error('Không đủ quyền sửa hồ sơ đã phê duyệt.');
  }
}
function qualityWriteRow_(record,rowIndex){
  QUALITY_ROWS_CACHE_=null;
  const sheet=ensureQualitySheet_(ensureTables_().ss),hm=headerMap_(sheet);
  const values={id:record.id,record_type:record.type,learner_id:record.learnerId,unit:record.unit,village_id:record.villageId||'',
    militia_category:record.militiaCategory||'',created_by:record.createdBy,assigned_to:record.assignedTo||'',status:record.status,
    payload_json:JSON.stringify(record.payload),version:record.version,migration_batch_id:record.migrationBatchId||'',imported:!!record.imported,
    created_at:record.createdAt,updated_at:record.updatedAt,deleted_at:record.deletedAt||''};
  const row=hm.headers.map(function(h){return values[h]==null?'':values[h];});
  if(rowIndex)sheet.getRange(rowIndex,1,1,row.length).setValues([row]);else sheet.appendRow(row);
}

/* WP-01 BUG-06: Sheets reads can lag a just-flushed append in another
   execution, so a different-ID retry of the same reflection could pass the
   sheet duplicate check even though both executions held the script lock.
   Keep a short-lived deterministic claim (learner+topic) in the shared script
   cache, checked and written only while holding that lock. The sheet remains
   the SSOT: after the 6h claim expires, the sheet check below still applies. */
function reflectionClaimHash_(parts){
  const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,parts.join('\u0000'),Utilities.Charset.UTF_8);
  return bytes.map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');
}
function reflectionClaimReserve_(next,existing){
  if(next.type!=='reflection')return;
  const assignmentId=String(next.payload.assignmentId||''),sessionId=String(next.payload.sessionId||'');
  const contentHash=reflectionClaimHash_([String(next.payload.situationResponse||''),String(next.payload.commitment||'')]);
  if(!existing){
    const dup=qualityRows_(false).filter(function(r){
      if(r.type!=='reflection'||r.learnerId!==next.learnerId||String(r.payload.topicId||'')!==String(next.payload.topicId||''))return false;
      const sameScope=String(r.payload.assignmentId||'')===assignmentId&&String(r.payload.sessionId||'')===sessionId;
      const unscoped=!String(r.payload.assignmentId||'')&&!String(r.payload.sessionId||'');
      const exact=String(r.payload.situationResponse||'')===String(next.payload.situationResponse||'')&&String(r.payload.commitment||'')===String(next.payload.commitment||'');
      return (sameScope&&(r.status==='reviewed'||exact))||((unscoped||(!assignmentId&&!sessionId))&&exact);
    })[0];
    if(dup)throw new Error('REFLECTION_DUPLICATE: Bài thu hoạch đã được ghi nhận; không tạo bản trùng.');
  }
  const cache=CacheService.getScriptCache();
  const key='refl_claim_'+reflectionClaimHash_([String(next.learnerId||''),String(next.payload.topicId||'')]);
  let claims=[];
  try{const raw=cache.get(key);const parsed=raw?JSON.parse(raw):[];if(Array.isArray(parsed))claims=parsed;}catch(e){claims=[];}
  if(!existing){
    const blocked=claims.some(function(c){
      if(!c||c.i===next.id)return false;
      const sameScope=String(c.a||'')===assignmentId&&String(c.s||'')===sessionId;
      const exact=c.h===contentHash;
      return (sameScope&&(c.t==='reviewed'||exact))||((!c.a&&!c.s||(!assignmentId&&!sessionId))&&exact);
    });
    if(blocked)throw new Error('REFLECTION_DUPLICATE: Bài thu hoạch đã được ghi nhận; không tạo bản trùng.');
  }
  claims=claims.filter(function(c){return c&&c.i!==next.id;});
  claims.push({i:next.id,a:assignmentId,s:sessionId,t:next.status,h:contentHash});
  cache.put(key,JSON.stringify(claims),21600);
}
function qualityUpsert_(actor,input,expectedVersion){
  const lock=actor.__internal?null:LockService.getScriptLock();if(lock)lock.waitLock(30000);
  try{
    const existing=qualityRows_(true).filter(function(r){return r.id===String(input&&input.id||'');})[0];
    if(existing&&existing.deletedAt)throw new Error('RECORD_DELETED: Bản ghi đã rollback/xóa mềm; không được tạo lại hoặc cập nhật cùng ID.');
    const next=qualityNormalize_(actor,input,existing);
    if(next.type==='reflection'&&!existing){const sameScope=function(r){return String(r.payload.assignmentId||'')===String(next.payload.assignmentId||'')&&String(r.payload.sessionId||'')===String(next.payload.sessionId||'');};const unscoped=function(r){return !String(r.payload.assignmentId||'')&&!String(r.payload.sessionId||'');};const exact=function(r){return String(r.payload.situationResponse||'')===String(next.payload.situationResponse||'')&&String(r.payload.commitment||'')===String(next.payload.commitment||'');};const dup=qualityRows_(false).filter(function(r){return r.type==='reflection'&&r.learnerId===next.learnerId&&String(r.payload.topicId||'')===String(next.payload.topicId||'')&&((sameScope(r)&&(r.status==='reviewed'||exact(r)))||((unscoped(r)||unscoped(next))&&exact(r)));})[0];if(dup)throw new Error('REFLECTION_DUPLICATE: Bài thu hoạch đã được ghi nhận; không tạo bản trùng.');}
    if(!existing&&next.type==='resolution_task'){var normRes=function(v){return String(v==null?'':v).trim().toLocaleLowerCase('vi').replace(/\s+/g,' ');};
      var dupSame=qualityRows_(false).filter(function(r){return r.type==='resolution_task'&&r.status!=='completed'&&r.learnerId===next.learnerId&&normRes(r.payload.title)===normRes(next.payload.title)&&normRes(r.payload.basis)===normRes(next.payload.basis)&&String(r.payload.planId||'')===String(next.payload.planId||'')&&String(r.payload.dueDate||'')===String(next.payload.dueDate||'');})[0];
      if(dupSame)return{record:dupSame,created:false,idempotent:true};}
    if(!existing&&next.type==='inspection'){var normIns=function(v){return String(v==null?'':v).trim().toLocaleLowerCase('vi').replace(/\s+/g,' ');};
      var dupIns=qualityRows_(false).filter(function(r){return r.type==='inspection'&&r.unit===next.unit&&r.learnerId===next.learnerId
        &&String(r.payload.kind||'')===String(next.payload.kind||'')&&String(r.payload.period||'')===String(next.payload.period||'')
        &&normIns(r.payload.basis)===normIns(next.payload.basis)&&String(r.payload.linkedRef||'')===String(next.payload.linkedRef||'')
        &&String(r.payload.dossierRef||'')===String(next.payload.dossierRef||'');})[0];
      if(dupIns)return{record:dupIns,created:false,idempotent:true};}
    if(!existing&&next.type==='register'&&next.status==='open'&&!next.imported){
      var resolvedReg=registerResolveSource_(next.learnerId,next.unit,next.payload.sourceRef,next.payload.period);
      var dupRegRow=qualityRows_(false).filter(function(x){return x.type==='register'&&x.learnerId===next.learnerId&&x.unit===next.unit&&
        (String(x.payload.period||'')===resolvedReg.period||registerRefsOf_(x).some(function(k){
          return resolvedReg.sourceRefs.indexOf(k)>=0||registerAttemptKeys_(resolvedReg.confirmed).indexOf(k)>=0;}));})[0];
      if(dupRegRow){
        registerAssertPeriodOpen_(qualityRows_(false).filter(function(x){return x.id!==dupRegRow.id;}),next.unit,resolvedReg.period);
        if(dupRegRow.status==='locked')throw new Error('REGISTER_LOCKED: Kỳ báo cáo đã khóa; không ghi thêm/sửa dữ liệu thuộc kỳ.');
        if(resolvedReg.sourceRefs.every(function(id){return registerRefsOf_(dupRegRow).indexOf(id)>=0;}))
          return{record:dupRegRow,created:false,idempotent:true};
        var regHist=[];try{regHist=JSON.parse(dupRegRow.payload.history||'[]');}catch(e){}
        regHist.push({action:'aggregated',at:nowISO(),by:actor.id,sourceRef:String(resolvedReg.confirmed.ResultID),sourceRefs:resolvedReg.sourceRefs});
        dupRegRow.payload.period=resolvedReg.period;
        dupRegRow.payload.sourceRefs=JSON.stringify(resolvedReg.sourceRefs);
        dupRegRow.payload.aggregate=JSON.stringify(resolvedReg.aggregate);
        dupRegRow.payload.source='backend:official_exam';dupRegRow.payload.computedFrom='backend_confirmed_result';
        if(dupRegRow.payload.manualAdjustment!=='true')dupRegRow.payload.result=resolvedReg.result;
        dupRegRow.payload.history=JSON.stringify(regHist);
        dupRegRow.version++;dupRegRow.updatedAt=nowISO();
        qualityWriteRow_(dupRegRow,dupRegRow.rowIndex);SpreadsheetApp.flush();
        return{record:dupRegRow,created:false,idempotent:false};
      }
    }
    qualityAssertWrite_(actor,next,existing);
    if(existing&&existing.status===next.status&&(JSON.stringify(existing.payload)===JSON.stringify(next.payload)||
      (next.type==='reflection'&&String(existing.payload.topicId||'')===String(next.payload.topicId||'')&&
       String(existing.payload.situationResponse||'')===String(next.payload.situationResponse||'')&&
       String(existing.payload.commitment||'')===String(next.payload.commitment||''))))
      return{record:existing,created:false,idempotent:true};
    if(existing&&Number(expectedVersion)!==existing.version)throw new Error('VERSION_CONFLICT: Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.');
    if(lock)reflectionClaimReserve_(next,existing);
    qualityWriteRow_(next,existing&&existing.rowIndex);SpreadsheetApp.flush();
    return{record:next,created:!existing,idempotent:false};
  }finally{if(lock)lock.releaseLock();}
}

function achievementSummary_(user){const assignments=assignmentParticipants_().filter(function(a){return a.assignedToUserId===user.id;});const attempts=makeRowMap_(assessmentSheet_('assessment_results')).rows.filter(function(r){return String(r.UserID)===user.id&&(r.AssessmentType||'official')==='official'&&String(r.GradedByBackend).toLowerCase()!=='false';}).sort(function(a,b){return String(a.SubmittedAt).localeCompare(String(b.SubmittedAt));});const done=function(a){return ['completed','equivalent'].indexOf(a.participantStatus)>=0;};const completed=assignments.filter(function(a){return String(a.required).toLowerCase()!=='false'&&done(a);});const remedial=assignments.filter(function(a){return String(a.remediation).toLowerCase()==='true'&&done(a);});const best=attempts.reduce(function(m,r){return Math.max(m,Number(r.Score||0));},0);const delta=attempts.length>1?Math.round((Number(attempts[attempts.length-1].Score)-Number(attempts[0].Score))*10)/10:0;const evidence={learning_task:completed.map(function(a){return a.id;}),knowledge:attempts.filter(function(r){return Number(r.Score)>=8;}).map(function(r){return String(r.ResultID);}),progress:delta>=1?[String(attempts[0].ResultID),String(attempts[attempts.length-1].ResultID)]:remedial.map(function(a){return a.id;}),exemplary:[]};const cats=[evidence.learning_task.length>0,evidence.knowledge.length>0,evidence.progress.length>0].filter(Boolean).length;if(cats>=2)evidence.exemplary=Array.from(new Set([].concat(evidence.learning_task,evidence.knowledge,evidence.progress)));const labels={learning_task:'Hoàn thành tốt nhiệm vụ học tập',knowledge:'Kết quả kiểm tra nhận thức tốt',progress:'Có tiến bộ trong học tập',exemplary:'Thành tích tiêu biểu được xác nhận'};const now=nowISO();const types=Object.keys(evidence).filter(function(t){return evidence[t].length;});return{learnerId:user.id,learnerName:user.fullName,unit:canonicalUnitName_(user.unit),villageId:user.villageId,militiaCategory:user.militiaCategory,evaluatedAt:now,metrics:{requiredCompleted:completed.length,requiredTotal:assignments.filter(function(a){return String(a.required).toLowerCase()!=='false';}).length,officialAttempts:attempts.length,bestOfficialScore:attempts.length?best:null,latestOfficialScore:attempts.length?Number(attempts[attempts.length-1].Score):null,progressDelta:delta,remedialCompleted:remedial.length},eligibleTypes:types,evidence:evidence,basis:types.map(function(t){return{type:t,label:labels[t],sourceRefs:evidence[t],source:'backend_assignments_official_assessments_remediation',evaluatedAt:now};})}; }
function achievementRecords_(){return qualityRows_().filter(function(r){return r.type==='recognition'&&r.payload&&r.payload.phase05;});}
function achievementView_(r){let refs=[],history=[];try{refs=JSON.parse(r.payload.sourceRefs||'[]');history=JSON.parse(r.payload.history||'[]');}catch(e){}return{id:r.id,learnerId:r.learnerId,learnerName:r.payload.nomineeName,unit:r.unit,villageId:r.villageId,militiaCategory:r.militiaCategory,status:r.status,achievementType:r.payload.achievementType,category:r.payload.category,period:r.payload.period,basis:r.payload.basis,sourceRefs:refs,sourceSummary:r.payload.sourceSummary,evaluatedAt:r.payload.evaluatedAt,history:history,proposedBy:r.payload.proposedBy,confirmedBy:r.payload.confirmedBy,confirmedAt:r.payload.confirmedAt,publishedAt:r.payload.publishedAt,version:r.version,createdAt:r.createdAt,updatedAt:r.updatedAt};}
function achievementPage_(items,body){const sz=Math.min(200,Math.max(1,Number(body.pageSize)||50)),pages=Math.max(1,Math.ceil(items.length/sz)),pg=Math.min(pages,Math.max(1,Number(body.page)||1));return{items:items.slice((pg-1)*sz,pg*sz),total:items.length,pagination:{page:pg,pageSize:sz,total:items.length,totalPages:pages}};}
function actionAchievementCandidates_(body){requireMilitiaScope_(body.token);const all=listAllUsers_().filter(function(u){return isMilitiaUser_(u)&&u.status==='active'&&u.role!=='admin';}).map(achievementSummary_).filter(function(x){return x.eligibleTypes.length;});return j(Object.assign({ok:true,note:'Căn cứ hỗ trợ đề xuất; không phải tiêu chuẩn khen thưởng tự động.'},achievementPage_(all,body)));}
function actionAchievementPropose_(body,ip,ua){const actor=requireMilitiaScope_(body.token);const target=listAllUsers_().filter(function(u){return u.id===String(body.learnerId||'');})[0];if(!target||!isMilitiaUser_(target))throw new Error('Ngoài phạm vi quản lý.');if(target.id===actor.id)throw new Error('Không tự đề xuất/xác nhận thành tích của bản thân.');const summary=achievementSummary_(target),type=String(body.achievementType||''),refs=summary.evidence[type]||[];if(!refs.length)throw new Error('INSUFFICIENT_EVIDENCE: Chưa đủ căn cứ backend.');if(Array.isArray(body.sourceRefs)&&body.sourceRefs.some(function(x){return refs.indexOf(String(x))<0;}))throw new Error('INVALID_EVIDENCE_REF');const period=String(body.period||nowISO().slice(0,7)),uniqueKey=target.id+':'+type+':'+period+':'+refs.slice().sort().join(',');const existing=achievementRecords_().filter(function(r){return r.payload.uniqueKey===uniqueKey&&r.status!=='revoked';})[0];if(existing)return j({ok:true,item:achievementView_(existing),deduplicated:true});const basis=summary.basis.filter(function(b){return b.type===type;})[0],now=nowISO();const record={id:'achievement_'+Utilities.getUuid().replace(/-/g,'').slice(0,16),type:'recognition',learnerId:target.id,status:'proposed',payload:{nomineeId:target.id,nomineeName:target.fullName,category:basis.label,evidence:String(body.note||basis.label),phase05:'true',achievementType:type,period:period,basis:JSON.stringify(basis),sourceRefs:JSON.stringify(refs),sourceSummary:JSON.stringify(summary.metrics),evaluatedAt:summary.evaluatedAt,history:JSON.stringify([{action:'proposed',at:now,by:actor.id,basis:basis}]),uniqueKey:uniqueKey,createdAt:now}};const saved=qualityUpsert_(actor,record);auditLog({user:actor,event:'achievement_propose',detail:{id:saved.record.id,learnerId:target.id,type:type},ip:ip,ua:ua});return j({ok:true,item:achievementView_(saved.record),summary:summary});}
function actionAchievementDecision_(body,ip,ua){const actor=requireMilitiaScope_(body.token);const existing=achievementRecords_().filter(function(r){return r.id===String(body.id||'');})[0];if(!existing)throw new Error('Không tìm thấy ghi nhận.');const target=listAllUsers_().filter(function(u){return u.id===existing.learnerId;})[0];if(!target||!isMilitiaUser_(target))throw new Error('Ngoài phạm vi quản lý.');if(existing.learnerId===actor.id)throw new Error('Không tự xác nhận thành tích của bản thân.');const map={confirm:'approved',publish:'announced',revoke:'revoked',adjust:existing.status},decision=String(body.decision||'');if(!map[decision])throw new Error('Quyết định không hợp lệ.');if(decision==='publish'&&existing.status!=='approved')throw new Error('Chỉ công bố thành tích đã xác nhận.');let history=[];try{history=JSON.parse(existing.payload.history||'[]');}catch(e){}const now=nowISO();history.push({action:decision,at:now,by:actor.id,reason:String(body.reason||'')});const payload=Object.assign({},existing.payload,{history:JSON.stringify(history),decisionReason:String(body.reason||existing.payload.decisionReason||'')});if(decision==='confirm'){payload.confirmedBy=actor.id;payload.confirmedAt=now;}if(decision==='publish')payload.publishedAt=now;if(decision==='revoke'){payload.revokedBy=actor.id;payload.revokedAt=now;}if(decision==='adjust'&&body.note)payload.evidence=String(body.note);const saved=qualityUpsert_(actor,{id:existing.id,type:'recognition',learnerId:existing.learnerId,status:map[decision],payload:payload},Number(body.expectedVersion));auditLog({user:actor,event:'achievement_decision',detail:{id:existing.id,decision:decision},ip:ip,ua:ua});return j({ok:true,item:achievementView_(saved.record)});}
function actionAchievementMine_(body){const actor=requireActor_(body.token);return j({ok:true,items:achievementRecords_().filter(function(r){return r.learnerId===actor.id;}).map(achievementView_)});}
function actionAchievementPublished_(body){requireActor_(body.token);return j(Object.assign({ok:true},achievementPage_(achievementRecords_().filter(function(r){return r.status==='announced';}).map(achievementView_),body)));}
function actionAchievementStats_(body){requireMilitiaScope_(body.token);let rows=achievementRecords_().filter(function(r){return (!body.from||r.createdAt>=body.from)&&(!body.to||r.createdAt<=body.to)&&(!body.unit||r.unit===body.unit)&&(!body.militiaCategory||r.militiaCategory===body.militiaCategory)&&(!body.villageId||r.villageId===body.villageId);});const seen={},unique=[];rows.forEach(function(r){if(!seen[r.id]){seen[r.id]=1;unique.push(r);}});const by=function(fn){const o={};unique.forEach(function(r){const k=fn(r);o[k]=(o[k]||0)+1;});return o;};return j(Object.assign({ok:true,total:unique.length,byStatus:by(function(r){return r.status;}),byType:by(function(r){return r.payload.achievementType||'unknown';}),byUnit:by(function(r){return r.unit||'unknown';}),byCategory:by(function(r){return r.militiaCategory||'unknown';})},achievementPage_(unique.map(achievementView_),body)));}

function centralizedSheet_(name){const ss=getOrCreateSpreadsheet_();let sh=ss.getSheetByName(name);if(!sh){sh=ss.insertSheet(name);sh.appendRow(['id','status','payload','version','createdAt','updatedAt']);}return sh;}
function centralizedRows_(name){const sh=centralizedSheet_(name);if(sh.getLastRow()<2)return[];return sh.getRange(2,1,sh.getLastRow()-1,6).getValues().map(function(r,i){let payload={};try{payload=JSON.parse(r[2]||'{}');}catch(e){}return Object.assign({},payload,{id:String(r[0]),status:String(r[1]),version:Number(r[3]||1),createdAt:r[4],updatedAt:r[5],rowIndex:i+2});}).filter(function(x){return x.id;});}
function centralizedWrite_(name,item,expectedVersion){const sh=centralizedSheet_(name);const rows=centralizedRows_(name);const ex=rows.filter(function(x){return x.id===item.id;})[0];if(ex&&expectedVersion!=null&&Number(expectedVersion)!==ex.version)throw new Error('VERSION_CONFLICT');const now=nowISO();const version=ex?ex.version+1:1;const payload=Object.assign({},item,{version:version});delete payload.rowIndex;const row=[item.id,item.status,JSON.stringify(payload),version,ex?ex.createdAt:now,now];if(ex)sh.getRange(ex.rowIndex,1,1,6).setValues([row]);else sh.appendRow(row);return Object.assign({},payload,{createdAt:row[4],updatedAt:now});}
function sessionScope_(s,u){return s.scope==='all'||(s.scope==='village'&&s.villageId===u.villageId)||(s.scope==='category'&&s.militiaCategory===u.militiaCategory)||(s.scope==='village_category'&&s.villageId===u.villageId&&s.militiaCategory===u.militiaCategory)||(s.scope==='users'&&(s.participantUserIds||[]).indexOf(u.id)>=0);}
function sessionView_(s,ps,uid){const roster=uniqueParticipants_(ps.filter(function(p){return p.sessionId===s.id;}));return Object.assign({},s,{participants:roster,myParticipant:roster.filter(function(p){return p.userId===uid;})[0]||null});}

function uniqueParticipants_(ps){const by={};(ps||[]).forEach(function(p){const k=(p.sessionId||'')+':'+(p.userId||p.id||'');const prev=by[k];const rank=function(x){return[Number(x.version||0),(['present','absent','excused'].indexOf(x.attendanceStatus)>=0?2:0)+(x.completionStatus==='completed'?1:0),Date.parse(x.updatedAt||'')||0,(x.history||[]).length];};if(!prev){by[k]=p;return;}const a=rank(p),b=rank(prev);let gt=false,eq=true;for(let i=0;i<a.length;i++){if(a[i]!==b[i]){gt=a[i]>b[i];eq=false;break;}}if(gt||eq)by[k]=p;});return Object.keys(by).map(function(k){return by[k];});}
// Actual-attendance standard (WP-03 B2, mirror of src/utils/centralizedSessions.ts):
// cancelled/not-yet-held (draft/approved) session personnel excluded from all
// attendance/completion/makeup figures; denominator = unique roster of actual
// sessions minus excused; makeup required=unique absent+excused, completed=
// those completed via linked makeup (original absence preserved, no double count).
function isActualSession_(s){return ['cancelled','draft','approved'].indexOf(String((s&&s.status)||''))<0;}
function makeupStats_(ps){ps=uniqueParticipants_(ps);const req=ps.filter(function(p){return ['absent','excused'].indexOf(p.attendanceStatus)>=0;});const done=req.filter(function(p){return p.completionStatus==='completed'&&(p.completionSource==='makeup_wp01_evidence'||!!p.makeupAssignmentId);}).length;return{makeupRequired:req.length,makeupAssigned:req.filter(function(p){return !!p.makeupAssignmentId;}).length,makeupCompleted:done,makeupPending:req.length-done,makeupRate:req.length?Math.round(done/req.length*1000)/10:null};}
function attendanceStats_(ps,sessions){let rows=ps||[];if(sessions){const actual={};sessions.forEach(function(x){if(isActualSession_(x))actual[String(x.id)]=1;});rows=rows.filter(function(p){return actual[String(p.sessionId||'')];});}else rows=rows.filter(function(p){return ['cancelled','draft','approved'].indexOf(String(p.sessionStatus||''))<0;});ps=uniqueParticipants_(rows);const n=function(st){return ps.filter(function(p){return p.attendanceStatus===st;}).length;};const present=n('present'),absent=n('absent'),excused=n('excused'),completed=ps.filter(function(p){return p.completionStatus==='completed';}).length;const checked=present+absent+excused;const den=ps.length-excused;return Object.assign({participants:ps.length,present:present,absent:absent,excused:excused,pending:ps.length-checked,checked:checked,completed:completed,attendanceNumerator:present,attendanceDenominator:den,attendanceRate:den?Math.round(present/den*1000)/10:null,completionNumerator:completed,completionDenominator:ps.length,completionRate:ps.length?Math.round(completed/ps.length*1000)/10:null},makeupStats_(ps));}
function sessionStatsBySession_(sessions,participants){return (sessions||[]).map(function(s){return Object.assign({sessionId:s.id,status:s.status||'unknown',excludedFromStats:!isActualSession_(s)},attendanceStats_((participants||[]).filter(function(p){return String(p.sessionId||'')===String(s.id);}),[s]));});}
function syncMakeupCompletion_(assignment,evidence){if(!evidence||!evidence.complete||!truthy_(assignment.makeup)||!assignment.originalSessionId)return false;const part=uniqueParticipants_(centralizedRows_('CentralizedParticipants')).filter(function(p){return p.sessionId===assignment.originalSessionId&&p.userId===assignment.assignedToUserId;})[0];if(!part||(part.completionStatus==='completed'&&part.makeupAssignmentId===assignment.id))return false;const now=nowISO();centralizedWrite_('CentralizedParticipants',Object.assign({},part,{status:'completed',completionStatus:'completed',completionEvidence:evidence,completionSource:'makeup_wp01_evidence',makeupAssignmentId:assignment.id,completedAt:part.completedAt||now,history:(part.history||[]).concat([{action:'makeup_completed',assignmentId:assignment.id,originalSessionId:assignment.originalSessionId,lessonVersion:assignment.lessonVersion,at:now}])}),part.version);return true;}
function syncCentralizedCompletion_(assignment,evidence){if(!evidence||!evidence.complete)return false;let synced=false;const sessions={};centralizedRows_('CentralizedSessions').forEach(function(x){sessions[x.id]=x;});uniqueParticipants_(centralizedRows_('CentralizedParticipants')).filter(function(p){return p.userId===assignment.assignedToUserId;}).forEach(function(part){const isMakeup=truthy_(assignment.makeup)&&assignment.originalSessionId===part.sessionId;const sess=sessions[part.sessionId];if(!isMakeup&&(!sess||sess.topicId!==assignment.topicId||part.attendanceStatus!=='present'))return;if(part.completionStatus==='completed')return;const now=nowISO();centralizedWrite_('CentralizedParticipants',Object.assign({},part,{status:'completed',completionStatus:'completed',completionEvidence:evidence,completionSource:isMakeup?'makeup_wp01_evidence':'wp01_evidence',makeupAssignmentId:isMakeup?assignment.id:(part.makeupAssignmentId||''),completedAt:part.completedAt||now,history:(part.history||[]).concat([{action:isMakeup?'makeup_completed':'session_completed',assignmentId:assignment.id,originalSessionId:isMakeup?assignment.originalSessionId:part.sessionId,lessonVersion:assignment.lessonVersion||'',at:now}])}),part.version);synced=true;});return synced;}
function actionCentralizedCreate_(body){const actor=requireMilitiaScope_(body.token);const scope=String(body.scope||'all');const eligible=listAllUsers_().filter(function(u){return isMilitiaUser_(u)&&u.status==='active'&&u.forceStatus!=='left_force'&&u.role!=='admin';});const instructor=body.instructorId?listAllUsers_().filter(function(u){return u.id===String(body.instructorId)&&u.status==='active';})[0]:actor;const guard=wp03AssignSessionAssert_('sessionCreate',body,qualityRows_(false),eligible.map(function(u){return u.id;}),actor,nowISO(),!!instructor);const trace=guard.trace;let targets=eligible.filter(function(u){return sessionScope_({scope:scope,villageId:body.villageId,militiaCategory:body.militiaCategory,participantUserIds:body.participantUserIds||[]},u);});if(guard.participantUserIds)targets=targets.filter(function(u){return guard.participantUserIds.indexOf(u.id)>=0;});if(!targets.length)throw new Error('RECIPIENTS_EMPTY: Không có người học thuộc phạm vi.');const operationId=String(body.operationId||body.idempotencyKey||('session_'+Utilities.getUuid().replace(/-/g,''))).trim();const fingerprint=JSON.stringify({title:body.title,lessonId:trace.lessonId,planId:trace.planId,startsAt:body.startsAt,endsAt:body.endsAt,place:body.place,instructorId:instructor?instructor.id:actor.id,scope:scope,villageId:body.villageId||'',militiaCategory:body.militiaCategory||'',recipientIds:targets.map(function(u){return u.id;}).sort()});const lock=LockService.getScriptLock();lock.waitLock(30000);try{const existing=centralizedRows_('CentralizedSessions').filter(function(x){return x.operationId===operationId;})[0];if(existing){if(existing.operationFingerprint&&existing.operationFingerprint!==fingerprint)throw new Error('OPERATION_CONFLICT: Mã thao tác đã dùng cho nội dung khác; hãy tải lại trước khi tạo lại.');return j({ok:true,item:sessionView_(existing,centralizedRows_('CentralizedParticipants'),actor.id),idempotent:true,operationId:operationId});}const now=nowISO(),id='session_'+Utilities.getUuid().replace(/-/g,'').slice(0,16);const session=centralizedWrite_('CentralizedSessions',{id:id,title:body.title,topicId:trace.topicId,topicTitle:body.topicTitle||trace.lessonTitle||trace.topicId,lessonId:trace.lessonId,lessonVersion:trace.lessonVersion,planId:trace.planId,planVersion:trace.planVersion,materialIds:body.materialIds||(trace.lessonId?[trace.lessonId]:[trace.topicId]),startsAt:body.startsAt,endsAt:body.endsAt,place:body.place,instructorName:body.instructorName,instructorId:instructor?instructor.id:actor.id,scope:scope,villageId:body.villageId||null,militiaCategory:body.militiaCategory||null,participantUserIds:targets.map(function(u){return u.id;}),status:'draft',operationId:operationId,operationFingerprint:fingerprint,history:[{action:'created',at:now,by:actor.id,operationId:operationId,planId:trace.planId,planVersion:trace.planVersion,lessonId:trace.lessonId,lessonVersion:trace.lessonVersion,instructorId:instructor?instructor.id:actor.id}],createdBy:actor.id,createdAt:now});const ps=targets.map(function(u){return centralizedWrite_('CentralizedParticipants',{id:'sp_'+id+'_'+u.id,sessionId:id,userId:u.id,learnerName:u.fullName,unit:canonicalUnitName_(u.unit),villageId:u.villageId,militiaCategory:u.militiaCategory,status:'assigned',registrationStatus:'assigned',attendanceStatus:'pending',completionStatus:'pending',planId:trace.planId,lessonId:trace.lessonId,history:[{action:'assigned',at:now,by:actor.id,operationId:operationId}],createdAt:now});});return j({ok:true,item:sessionView_(session,ps,actor.id),operationId:operationId});}finally{lock.releaseLock();}}
function actionCentralizedSessions_(body){const actor=requireActor_(body.token);const manager=canManageMilitiaForce_(actor);const ps=centralizedRows_('CentralizedParticipants');const compact=body.compact===true||body.compact==='true';const all=centralizedRows_('CentralizedSessions').filter(function(s){return manager||(['published','completed'].indexOf(s.status)>=0&&sessionScope_(s,actor));}).map(function(s){const view=sessionView_(s,manager?ps:ps.filter(function(p){return p.userId===actor.id;}),actor.id);if(!compact)return view;const out=Object.assign({},view);delete out.history;out.participants=(view.participants||[]).map(function(p){return{id:p.id,sessionId:p.sessionId,userId:p.userId,learnerName:p.learnerName,unit:p.unit,villageId:p.villageId,militiaCategory:p.militiaCategory,status:p.status,registrationStatus:p.registrationStatus,attendanceStatus:p.attendanceStatus,completionStatus:p.completionStatus,makeupAssignmentId:p.makeupAssignmentId,version:p.version,updatedAt:p.updatedAt};});out.myParticipant=out.participants.filter(function(p){return p.userId===actor.id;})[0]||null;return out;});if(body.all===true||body.all==='true')return j({ok:true,items:all,total:all.length,pagination:{page:1,pageSize:all.length,total:all.length,totalPages:1}});return j(Object.assign({ok:true},achievementPage_(all,body)));}
function actionCentralizedTransition_(body){const actor=requireMilitiaScope_(body.token);const lock=LockService.getScriptLock();lock.waitLock(30000);try{const s=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===body.id;})[0];if(!s)throw new Error('SESSION_NOT_FOUND: Không tìm thấy buổi học.');const guard=wp03AssignSessionAssert_('sessionTransition',{session:s,next:body.status,reason:body.reason},qualityRows_(false),[],actor,nowISO());if(guard.idempotent)return j({ok:true,item:s,idempotent:true});if(body.expectedVersion!=null&&Number(body.expectedVersion)!==Number(s.version||1))throw new Error('VERSION_CONFLICT');const now=nowISO();const saved=centralizedWrite_('CentralizedSessions',Object.assign({},s,{status:body.status,cancelReason:body.status==='cancelled'?String(body.reason||'').trim():(s.cancelReason||''),history:(s.history||[]).concat([{action:body.status,at:now,by:actor.id,reason:String(body.reason||'').trim()}])}),body.expectedVersion);return j({ok:true,item:saved});}finally{lock.releaseLock();}}
function actionCentralizedRegister_(body){const actor=requireActor_(body.token);const s=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===body.id;})[0];if(!s||s.status!=='published')throw new Error('Buổi học chưa công bố.');if(!isMilitiaUser_(actor)||actor.status!=='active'||actor.forceStatus==='left_force'||actor.role==='admin'||!sessionScope_(s,actor))throw new Error('RECIPIENT_OUT_OF_SCOPE: Ngoài phạm vi tham dự.');const lock=LockService.getScriptLock();lock.waitLock(30000);try{let mine=centralizedRows_('CentralizedParticipants').filter(function(p){return p.sessionId===s.id&&p.userId===actor.id;})[0];const now=nowISO();if(!mine)throw new Error('NOT_ON_ROSTER: Không thuộc danh sách buổi học.');else if(mine.registrationStatus!=='registered')mine=centralizedWrite_('CentralizedParticipants',Object.assign({},mine,{status:'registered',registrationStatus:'registered',history:(mine.history||[]).concat([{action:'registered',at:now,by:actor.id}])}),mine.version);return j({ok:true,item:mine});}finally{lock.releaseLock();}}
function actionCentralizedAttendance_(body){const actor=requireMilitiaScope_(body.token);const s=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===body.id;})[0];if(!s)throw new Error('Không tìm thấy buổi học.');if(s.status!=='published')throw new Error('SESSION_NOT_OPEN: Chỉ điểm danh buổi đã công bố và chưa kết thúc/hủy.');const part=uniqueParticipants_(centralizedRows_('CentralizedParticipants')).filter(function(p){return p.sessionId===s.id&&(p.id===body.participantId||p.userId===body.userId);})[0];if(!part||(s.participantUserIds&&s.participantUserIds.length&&s.participantUserIds.indexOf(part.userId)<0))throw new Error('NOT_ON_ROSTER: Không thuộc danh sách buổi học.');const target=listAllUsers_().filter(function(u){return u.id===part.userId;})[0];if(!target||!isMilitiaUser_(target))throw new Error('Ngoài phạm vi quản lý.');if(['present','absent','excused'].indexOf(body.attendanceStatus)<0)throw new Error('INVALID_ATTENDANCE: Điểm danh không hợp lệ.');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const fresh=uniqueParticipants_(centralizedRows_('CentralizedParticipants')).filter(function(p){return p.id===part.id;})[0]||part;const opId=String(body.operationId||body.idempotencyKey||'');if(opId&&(fresh.history||[]).some(function(h){return h.operationId===opId;}))return j({ok:true,item:fresh,idempotent:true});const evidence=body.attendanceStatus==='present'?assignmentCompletionEvidence_(fresh.userId,s.topicId,{id:s.id,sessionId:s.id,requireLinkedEvidence:true,createdAt:s.createdAt||s.startsAt}):{complete:false};const completion=body.attendanceStatus==='present'&&evidence.complete?'completed':'pending';if(fresh.completionStatus==='completed'&&body.attendanceStatus!==fresh.attendanceStatus)throw new Error('ALREADY_COMPLETED: Đã hoàn thành bằng minh chứng; không đổi điểm danh.');if(fresh.attendanceStatus===body.attendanceStatus&&fresh.completionStatus===completion&&JSON.stringify(fresh.completionEvidence||{complete:false})===JSON.stringify(evidence||{complete:false})){if(body.expectedVersion!=null){if(Number(body.expectedVersion)!==Number(fresh.version))throw new Error('VERSION_CONFLICT: Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.');return j({ok:true,item:centralizedWrite_('CentralizedParticipants',fresh,body.expectedVersion),idempotent:true});}return j({ok:true,item:fresh,idempotent:true});}const now=nowISO();const saved=centralizedWrite_('CentralizedParticipants',Object.assign({},fresh,{status:completion==='completed'?'completed':body.attendanceStatus,attendanceStatus:body.attendanceStatus,completionStatus:completion,completionEvidence:evidence,completionSource:completion==='completed'?'wp01_evidence':(fresh.completionSource||''),completedAt:completion==='completed'?(fresh.completedAt||now):null,checkedInAt:body.attendanceStatus==='present'?(fresh.checkedInAt||now):(fresh.checkedInAt||null),checkedInBy:actor.id,history:(fresh.history||[]).concat([{action:'attendance',attendanceStatus:body.attendanceStatus,completionStatus:completion,at:now,by:actor.id,note:body.note||'',operationId:opId||undefined}])}),body.expectedVersion==null?fresh.version:body.expectedVersion);return j({ok:true,item:saved});}finally{lock.releaseLock();}}
function actionCentralizedMakeup_(body){const actor=requireMilitiaScope_(body.token);const s=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===body.id;})[0];if(!s)throw new Error('Không tìm thấy buổi học.');if(['published','completed'].indexOf(s.status)<0)throw new Error('SESSION_NOT_MAKEUPABLE: Chỉ giao học bù cho buổi đã công bố hoặc đã kết thúc.');const part=uniqueParticipants_(centralizedRows_('CentralizedParticipants')).filter(function(p){return p.sessionId===s.id&&(p.id===body.participantId||p.userId===body.userId);})[0];if(!part)throw new Error('NOT_ON_ROSTER: Không thuộc danh sách buổi học.');const target=listAllUsers_().filter(function(u){return u.id===part.userId;})[0];if(!target||!isMilitiaUser_(target))throw new Error('Ngoài phạm vi quản lý.');if(['absent','excused'].indexOf(part.attendanceStatus)<0)throw new Error('MAKEUP_NOT_NEEDED: Chỉ giao học bù cho người vắng/có phép.');if(part.completionStatus==='completed')throw new Error('ALREADY_COMPLETED: Đã hoàn thành; không giao học bù.');const reason=String(body.reason||'').trim();if(!reason)throw new Error('MAKEUP_REASON_REQUIRED: Cần lý do học bù.');const due=new Date(body.deadline||'');if(!isFinite(due.getTime())||due<=new Date())throw new Error('MAKEUP_DEADLINE_INVALID: Hạn học bù phải ở tương lai.');const lessonVersion=String(body.lessonVersion||s.lessonVersion||s.versionLabel||'').trim();if(!lessonVersion)throw new Error('LESSON_VERSION_REQUIRED: Cần phiên bản bài giảng của buổi gốc.');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const id='makeup_'+s.id+'_'+part.userId;const existing=assignmentParticipants_().filter(function(a){return a.id===id||(truthy_(a.makeup)&&a.originalSessionId===s.id&&a.assignedToUserId===part.userId&&['completed','exempt','equivalent'].indexOf(a.participantStatus)<0);})[0];if(existing)return j({ok:true,item:assignmentView_(existing),participant:part,idempotent:true});const now=nowISO();const a={id:id,assignmentId:id,targetType:'topic',topicId:s.topicId,assignedToUserId:part.userId,learnerName:part.learnerName||target.fullName||'',assignedVillageId:part.villageId||'',assignedMilitiaCategory:part.militiaCategory||'',assignmentScope:'users',assignedBy:actor.id,required:true,deadline:due.toISOString(),participantStatus:'not_started',progressPercent:0,completedAt:'',completionSource:'',decisionReason:'',decisionBy:'',decisionAt:'',deferredUntil:'',history:[{action:'makeup_assigned',at:now,by:actor.id,originalSessionId:s.id,lessonVersion:lessonVersion,reason:reason,deadline:due.toISOString()}],note:'Học bù buổi '+(s.title||s.id)+': '+reason,createdAt:now,updatedAt:now,version:1,sourceAttemptId:'',remediation:false,makeup:true,originalSessionId:s.id,originalParticipantId:part.id,lessonVersion:lessonVersion,makeupReason:reason};const sh=assignmentParticipantSheet_();const hm=headerMap_(sh);const row=[];ASSIGNMENT_PARTICIPANT_HEADERS_.forEach(function(h){if(hm.map[h]!=null)row[hm.map[h]]=h==='history'?JSON.stringify(a.history):(a[h]==null?'':a[h]);});sh.appendRow(row);if(hm.map.lessonVersion!=null)setVersionTextCell_(sh,sh.getLastRow(),hm.map.lessonVersion+1,lessonVersion);const savedPart=centralizedWrite_('CentralizedParticipants',Object.assign({},part,{makeupAssignmentId:id,makeupReason:reason,makeupDeadline:due.toISOString(),lessonVersion:lessonVersion,history:(part.history||[]).concat([{action:'makeup_assigned',assignmentId:id,originalSessionId:s.id,lessonVersion:lessonVersion,reason:reason,deadline:due.toISOString(),at:now,by:actor.id}])}),part.version);return j({ok:true,item:assignmentView_(a),participant:savedPart});}finally{lock.releaseLock();}}
function actionCentralizedReport_(body){requireMilitiaScope_(body.token);const sessions=centralizedRows_('CentralizedSessions').filter(function(s){return(!body.from||s.startsAt>=body.from)&&(!body.to||s.startsAt<=body.to);});const ids={};sessions.forEach(function(s){ids[s.id]=1;});const scoped=centralizedRows_('CentralizedParticipants').filter(function(p){return ids[p.sessionId]&&(!body.unit||p.unit===body.unit)&&(!body.villageId||p.villageId===body.villageId)&&(!body.militiaCategory||p.militiaCategory===body.militiaCategory);});const ps=uniqueParticipants_(scoped.filter(function(p){const sess=sessions.filter(function(x){return x.id===p.sessionId;})[0];return isActualSession_(sess);}));const by=function(k){const o={};ps.forEach(function(p){const v=p[k]||'unknown';o[v]=(o[v]||0)+1;});return o;};return j(Object.assign({ok:true,sessions:sessions.length,actualSessions:sessions.filter(isActualSession_).length,cancelledSessions:sessions.filter(function(s){return s.status==='cancelled';}).length,byUnit:by('unit'),byVillage:by('villageId'),byCategory:by('militiaCategory'),bySession:sessionStatsBySession_(sessions,scoped)},attendanceStats_(ps),achievementPage_(ps,body)));}

function qualityUpsertInternal_(actor,input,expectedVersion){actor.__internal=true;try{return qualityUpsert_(actor,input,expectedVersion);}finally{delete actor.__internal;}}
/* WP-03 B2 interactive mirror of src/utils/educationQualityRecords.ts:
   one canonical launch per duplicate cluster (same session+phase+question,
   overlapping window), effective state from status+window, answers deduped
   per learner (earliest wins), complete aggregate with roster participants/
   unanswered and per-option zeros, correctness and (for learners) the live
   per-option distribution hidden until the launch closes. */
function interactivePromptState_(prompt,nowMs){
  if(!prompt||prompt.deletedAt||prompt.status==='closed')return 'closed';
  const opens=Date.parse(prompt.payload&&prompt.payload.opensAt),closes=Date.parse(prompt.payload&&prompt.payload.closesAt),now=nowMs==null?Date.now():nowMs;
  if(!isFinite(opens)||!isFinite(closes)||closes<=opens||!isFinite(now))return 'closed';
  if(now>=closes)return 'closed';
  if(now<opens)return 'scheduled';
  return 'open';}
function interactiveRevealed_(prompt,nowMs){
  if(!prompt)return false;
  if(prompt.status==='closed')return true;
  const closes=Date.parse(prompt.payload&&prompt.payload.closesAt),now=nowMs==null?Date.now():nowMs;
  return interactivePromptState_(prompt,now)==='closed'&&isFinite(closes)&&now>=closes;}
function interactivePromptClusters_(records){
  const prompts=(records||[]).filter(function(r){return r.type==='interactive'&&r.payload&&r.payload.kind==='prompt'&&!r.deletedAt;});
  const byId={};
  prompts.slice().sort(function(a,b){return (Number(b.version||0)-Number(a.version||0))||String(b.updatedAt||'').localeCompare(String(a.updatedAt||''));})
    .forEach(function(r){if(!byId[r.id])byId[r.id]=r;});
  const groups={};
  Object.keys(byId).forEach(function(id){const r=byId[id];
    const k=(r.payload.sessionId&&r.payload.phase&&r.payload.questionId)?[r.payload.sessionId,r.payload.phase,r.payload.questionId].join('|'):'id:'+r.id;
    (groups[k]=groups[k]||[]).push(r);});
  const clusters=[];
  Object.keys(groups).forEach(function(k){
    const sorted=groups[k].slice().sort(function(a,b){return String(a.createdAt||'').localeCompare(String(b.createdAt||''))||String(a.id).localeCompare(String(b.id));});
    const local=[];
    sorted.forEach(function(r){
      const opens=Date.parse(r.payload.opensAt),closes=Date.parse(r.payload.closesAt);
      let target=null;
      for(let i=0;i<local.length;i++){const c=local[i][0],cOpens=Date.parse(c.payload.opensAt),cCloses=Date.parse(c.payload.closesAt);
        const overlap=!isFinite(opens)||!isFinite(cOpens)||(opens<cCloses&&cOpens<closes);
        if(!overlap)continue;
        // Relaunch created at/after the canonical launch closed is distinct.
        if(c.status==='closed'&&String(r.createdAt||'')>=String(c.updatedAt||''))continue;
        target=local[i];break;}
      if(target)target.push(r);else local.push([r]);});
    local.forEach(function(c){clusters.push(c);});});
  return clusters;}
function interactiveCanonicalPromptId_(records,promptId){
  const clusters=interactivePromptClusters_(records);
  for(let i=0;i<clusters.length;i++)if(clusters[i].some(function(r){return r.id===promptId;}))return clusters[i][0].id;
  return promptId;}
function interactiveClusterPromptIds_(records,promptId){
  const clusters=interactivePromptClusters_(records);
  for(let i=0;i<clusters.length;i++)if(clusters[i].some(function(r){return r.id===promptId;}))return clusters[i].map(function(r){return r.id;});
  return [promptId];}
function interactiveUniqueAnswers_(records,promptId){
  const seen={},out=[];
  (records||[]).filter(function(r){return r.type==='interactive'&&r.payload&&r.payload.kind==='answer'&&!r.deletedAt&&(!promptId||String(r.payload.promptId||'')===promptId);})
    .sort(function(a,b){return String(a.payload.answeredAt||a.createdAt||'').localeCompare(String(b.payload.answeredAt||b.createdAt||''))||String(a.id).localeCompare(String(b.id));})
    .forEach(function(r){const k=String(r.payload.promptId||'')+':'+r.learnerId;if(r.learnerId&&!seen[k]){seen[k]=true;out.push(r);}});
  return out;}
function interactiveDedupeRecords_(records,learnerId,nowMs){
  records=records||[];
  const canonicalOf={};
  interactivePromptClusters_(records).forEach(function(cluster){cluster.forEach(function(r){canonicalOf[r.id]=cluster[0].id;});});
  const remapped={};
  records.filter(function(r){return r.type==='interactive'&&r.payload&&r.payload.kind==='answer';}).forEach(function(r){
    const pid=canonicalOf[String(r.payload.promptId||'')]||String(r.payload.promptId||'');
    remapped[r.id]=pid===String(r.payload.promptId||'')?r:Object.assign({},r,{payload:Object.assign({},r.payload,{promptId:pid,launchId:pid})});});
  const winners=interactiveUniqueAnswers_(Object.keys(remapped).map(function(id){return remapped[id];}));
  const winnerIds={},answeredBy={};
  winners.forEach(function(a){winnerIds[a.id]=true;if(!learnerId||a.learnerId===learnerId)answeredBy[String(a.payload.promptId||'')]=true;});
  const keptById={};
  records.slice().sort(function(a,b){return (Number(b.version||0)-Number(a.version||0))||String(b.updatedAt||'').localeCompare(String(a.updatedAt||''));})
    .forEach(function(r){if(!keptById[r.id])keptById[r.id]=r;});
  const seen={},out=[];
  records.forEach(function(r){
    if(seen[r.id]||keptById[r.id]!==r)return;
    if(r.type==='interactive'&&r.payload&&r.payload.kind==='prompt'){
      if(canonicalOf[r.id]!==r.id)return;
      seen[r.id]=true;
      const state=interactivePromptState_(r,nowMs);
      const payload=Object.assign({},r.payload,{launchId:r.id,state:state,canAnswer:state==='open'&&!answeredBy[r.id]?'true':'false'});
      delete payload.correct;delete payload.aggregate;
      if(learnerId)payload.myAnswered=answeredBy[r.id]?'true':'false';
      out.push(Object.assign({},r,{status:state==='closed'?'closed':'question',payload:payload}));
    }else if(r.type==='interactive'&&r.payload&&r.payload.kind==='answer'){
      if(!winnerIds[r.id])return;
      seen[r.id]=true;out.push(remapped[r.id]||r);
    }else{seen[r.id]=true;out.push(r);}});
  return out;}
function interactiveLearnerState_(records,promptId,learnerId,nowMs){
  const canonicalId=interactiveCanonicalPromptId_(records,promptId);
  const prompt=interactiveDedupeRecords_(records,learnerId,nowMs).filter(function(r){return r.id===canonicalId&&r.payload&&r.payload.kind==='prompt';})[0];
  const state=prompt?interactivePromptState_(prompt,nowMs):'closed';
  const answered=!!prompt&&interactiveUniqueAnswers_(interactiveDedupeRecords_(records,null,nowMs),prompt.id).some(function(a){return a.learnerId===learnerId;});
  return{promptId:prompt?prompt.id:promptId,state:state,answered:answered,canAnswer:state==='open'&&!answered,revealed:state==='closed'};}
function interactiveAnswers_(promptId,records){
  const all=records||qualityRows_();
  const canonicalId=interactiveCanonicalPromptId_(all,promptId);
  return interactiveUniqueAnswers_(interactiveDedupeRecords_(all),canonicalId);}
function interactiveRoster_(prompt,opts){
  opts=opts||{};
  let participants=opts.participants,participantIds=opts.participantIds;
  const sessionId=String(opts.sessionId||(prompt&&prompt.payload&&prompt.payload.sessionId)||'');
  if(participants==null&&participantIds==null){
    try{
      const sess=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===sessionId;})[0];
      participantIds=sess&&sess.participantUserIds;
      participants=centralizedRows_('CentralizedParticipants');
      if(typeof uniqueParticipants_==='function')participants=uniqueParticipants_(participants);
    }catch(e){return null;}}
  if(participants){
    const rows=participants.filter(function(p){return !sessionId||String(p.sessionId||'')===sessionId;});
    if(rows.length){
      const eligible={},registered={};
      rows.forEach(function(p){if(!p.userId)return;registered[p.userId]=true;
        if(['absent','excused'].indexOf(String(p.attendanceStatus||''))<0)eligible[p.userId]=true;});
      return{eligible:eligible,registered:registered};}}
  if(participantIds&&participantIds.length){
    const ids={};participantIds.forEach(function(id){if(id)ids[id]=true;});
    return{eligible:ids,registered:ids};}
  return null;}
function interactiveAggregate_(promptId,opts){
  opts=opts||{};
  const all=opts.records||qualityRows_();
  const canonicalId=interactiveCanonicalPromptId_(all,promptId);
  const deduped=interactiveDedupeRecords_(all);
  const prompt=deduped.filter(function(r){return r.id===canonicalId&&r.payload&&r.payload.kind==='prompt';})[0]
    ||all.filter(function(r){return r.id===promptId&&r.payload&&r.payload.kind==='prompt';})[0];
  const answers=interactiveUniqueAnswers_(deduped,canonicalId);
  let optionCount=0;
  try{const parsed=JSON.parse(String((prompt&&prompt.payload&&prompt.payload.optionsJson)||'[]'));if(Array.isArray(parsed))optionCount=parsed.length;}catch(e){}
  const byChoice={};
  for(let i=0;i<optionCount;i++)byChoice[String(i)]=0;
  let correct=0;
  answers.forEach(function(a){const c=String(a.payload.choice);byChoice[c]=(byChoice[c]||0)+1;
    if(String(a.payload.correct)==='true')correct++;});
  const roster=interactiveRoster_(prompt,opts);
  const answeredIds={};answers.forEach(function(a){answeredIds[a.learnerId]=true;});
  const eligibleIds=roster?Object.keys(roster.eligible):null;
  return{promptId:canonicalId,total:answers.length,answered:answers.length,
    participants:roster?eligibleIds.length:null,
    registeredParticipants:roster?Object.keys(roster.registered).length:null,
    unanswered:roster?eligibleIds.filter(function(id){return !answeredIds[id];}).length:null,
    answeredOutsideRoster:roster?answers.filter(function(a){return !roster.eligible[a.learnerId];}).length:null,
    byChoice:byChoice,
    options:Object.keys(byChoice).sort(function(a,b){return Number(a)-Number(b);}).map(function(k){return{choice:Number(k),count:byChoice[k]};}),
    correct:correct,incorrect:answers.length-correct,
    correctRate:answers.length?correct/answers.length:null};}
function interactivePublicAggregate_(prompt,opts){
  opts=opts||{};
  const all=opts.records||qualityRows_();
  const promptId=typeof prompt==='string'?prompt:(prompt&&prompt.id);
  const canonicalId=interactiveCanonicalPromptId_(all,promptId);
  const canonical=all.filter(function(r){return r.id===canonicalId&&r.type==='interactive'&&r.payload&&r.payload.kind==='prompt';})[0]||prompt;
  const agg=interactiveAggregate_(canonicalId,Object.assign({},opts,{records:all}));
  const revealed=interactiveRevealed_(canonical,opts.nowMs);
  const state=interactivePromptState_(canonical,opts.nowMs);
  if(revealed)return Object.assign({},agg,{state:state,revealed:true});
  // Pre-close correctness never leaks; learners (the safe default) also
  // never see the live per-option distribution. Managers see distribution
  // and roster participation, still without correctness.
  const learner=opts.audience!=='manager';
  const byChoice={},options=agg.options.map(function(o){
    byChoice[String(o.choice)]=learner?null:o.count;
    return{choice:o.choice,count:learner?null:o.count};});
  return Object.assign({},agg,{state:state,revealed:false,correct:null,incorrect:null,correctRate:null,byChoice:byChoice,options:options});}
function interactiveRedact_(records,learnerId,allRecords){
  let all=allRecords||records;
  if(!allRecords){try{all=qualityRows_();}catch(e){}}
  const prompts={};
  interactiveDedupeRecords_(all).forEach(function(r){if(r.type==='interactive'&&r.payload&&r.payload.kind==='prompt')prompts[r.id]=r;});
  return interactiveDedupeRecords_(records,learnerId).map(function(r){
    if(r.type!=='interactive'||!r.payload||r.payload.kind!=='answer'||interactiveRevealed_(prompts[String(r.payload.promptId||'')]))return r;
    const payload=Object.assign({},r.payload);delete payload.correct;payload.revealed='false';
    return Object.assign({},r,{payload:payload});});}
function actionInteractiveAnswer_(body){const actor=requireActor_(body.token);
  const all=qualityRows_();
  const canonicalId=interactiveCanonicalPromptId_(all,String(body.promptId||''));
  const prompt=all.filter(function(r){return r.id===canonicalId&&r.type==='interactive'&&r.payload.kind==='prompt';})[0];
  if(!prompt||!qualityCanRead_(actor,prompt))throw new Error('PROMPT_NOT_FOUND');
  const sess=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===String(prompt.payload.sessionId);})[0];
  if(!sess||sess.status!=='published')throw new Error('SESSION_NOT_PUBLISHED: Buổi học chưa công bố hoặc đã đóng.');
  let rosterRows=centralizedRows_('CentralizedParticipants');
  if(typeof uniqueParticipants_==='function')rosterRows=uniqueParticipants_(rosterRows);
  const part=rosterRows.filter(function(x){return x.sessionId===sess.id&&x.userId===actor.id;})[0];
  if(!part&&!(sess.participantUserIds||[]).includes(actor.id))throw new Error('NOT_PARTICIPANT: Không thuộc đối tượng buổi học.');
  if(part&&['absent','excused'].indexOf(part.attendanceStatus)>=0)throw new Error('NOT_PRESENT: Vắng/có phép không trả lời lớp tương tác.');
  const rosterOpts={participants:rosterRows,participantIds:sess.participantUserIds,sessionId:sess.id,audience:'learner',records:all};
  const clusterIds=interactiveClusterPromptIds_(all,prompt.id);
  const existing=interactiveUniqueAnswers_(all.filter(function(r){return r.type==='interactive'&&r.payload&&r.payload.kind==='answer'&&clusterIds.indexOf(String(r.payload.promptId||''))>=0&&r.learnerId===actor.id;})
    .map(function(r){return Object.assign({},r,{payload:Object.assign({},r.payload,{promptId:prompt.id,launchId:prompt.id})});}),prompt.id)[0];
  if(existing){const revealed=interactiveRevealed_(prompt);
    return j({ok:true,record:interactiveRedact_([existing],actor.id,all)[0],created:false,idempotent:true,
      correct:revealed?String(existing.payload.correct)==='true':null,revealed:revealed,
      state:interactivePromptState_(prompt),aggregate:interactivePublicAggregate_(prompt,rosterOpts)});}
  if(interactivePromptState_(prompt)!=='open')throw new Error('OUTSIDE_WINDOW: Ngoài thời gian nhận trả lời.');
  const q=assessmentQuestions_().filter(function(x){return x.id===String(prompt.payload.questionId);})[0];
  if(!q||!Array.isArray(q.correctAnswers)||q.correctAnswers.length!==1)throw new Error('QUESTION_NOT_FOUND');
  const choice=Number(body.choice);
  if(!Number.isInteger(choice)||choice<0||choice>=(q.options||[]).length)throw new Error('INVALID_CHOICE');
  const correct=q.correctAnswers[0]===choice;
  const id='interactive_answer_'+prompt.id+'_'+actor.id;
  const saved=qualityUpsertInternal_(actor,{id:id,type:'interactive',status:'answered',payload:{kind:'answer',promptId:prompt.id,launchId:prompt.id,sessionId:prompt.payload.sessionId,planId:prompt.payload.planId,phase:prompt.payload.phase,questionId:prompt.payload.questionId,choice:choice,correct:String(correct),gradedByBackend:'true',answeredAt:nowISO()}});
  return j({ok:true,record:interactiveRedact_([saved.record],actor.id,all.concat([saved.record]))[0],created:saved.created,idempotent:!!saved.idempotent,correct:null,revealed:false,
    state:interactivePromptState_(prompt),aggregate:interactivePublicAggregate_(prompt,Object.assign({},rosterOpts,{records:all.concat([saved.record])}))});}
function actionInteractiveAggregate_(body){const actor=requireActor_(body.token);
  const all=qualityRows_();
  const canonicalId=interactiveCanonicalPromptId_(all,String(body.promptId||''));
  const prompt=all.filter(function(r){return r.id===canonicalId&&r.type==='interactive'&&r.payload.kind==='prompt';})[0];
  if(!prompt)throw new Error('PROMPT_NOT_FOUND');
  if(qualityIsManager_(actor))
    return j(Object.assign({ok:true},interactivePublicAggregate_(prompt,{records:all,audience:'manager'})));
  const sess=centralizedRows_('CentralizedSessions').filter(function(x){return x.id===String(prompt.payload.sessionId);})[0];
  let rosterRows=centralizedRows_('CentralizedParticipants');
  if(typeof uniqueParticipants_==='function')rosterRows=uniqueParticipants_(rosterRows);
  const part=rosterRows.filter(function(x){return sess&&x.sessionId===sess.id&&x.userId===actor.id;})[0];
  if(!part&&!(sess&&(sess.participantUserIds||[]).includes(actor.id)))throw new Error('FORBIDDEN: Không thuộc đối tượng buổi học.');
  return j(Object.assign({ok:true},interactivePublicAggregate_(prompt,{records:all,audience:'learner',participants:rosterRows,participantIds:sess?sess.participantUserIds:undefined,sessionId:sess?sess.id:undefined})));}
function generateSpacedReviews_(actor,attemptId,questions,answers){const now=nowISO();const out=[];
  questions.forEach(function(q){if(!Array.isArray(q.correctAnswers)||q.correctAnswers.length!==1)return;const sel=(answers&&answers[q.id])||[];const ok=sel.length===q.correctAnswers.length&&sel.every(function(v){return q.correctAnswers.indexOf(v)>=0;});if(ok)return;
    const id='spaced_'+actor.id+'_'+q.id;const existing=qualityRows_().filter(function(r){return r.id===id;})[0];
    if(existing&&existing.payload.sourceAttemptId===attemptId){out.push(existing);return;}
    const payload={learnerId:actor.id,topicId:q.topicId,questionId:q.id,stage:0,dueAt:new Date(Date.parse(now)+864e5).toISOString(),sourceAttemptId:attemptId,questionText:q.questionText,optionsJson:JSON.stringify(q.options||[]),source:q.source||q.reference||'',versionLabel:q.versionLabel||'',gradedByBackend:'true',lastResult:'wrong',history:JSON.stringify([{at:now,sourceAttemptId:attemptId,result:'wrong'}])};
    out.push(qualityUpsertInternal_(actor,{id:id,type:'spaced_review',learnerId:actor.id,status:'scheduled',payload:payload},existing?existing.version:undefined).record);});
  return out;}
function actionSpacedReviewAnswer_(body){const actor=requireActor_(body.token);const existing=qualityRows_().filter(function(r){return r.id===String(body.id||'');})[0];
  if(!existing||existing.type!=='spaced_review'||existing.learnerId!==actor.id)throw new Error('NOT_FOUND');
  const now=nowISO();if(Date.parse(existing.payload.dueAt)>Date.parse(now))throw new Error('NOT_DUE: Chưa đến hạn ôn tập.');
  const q=assessmentQuestions_().filter(function(x){return x.id===String(existing.payload.questionId);})[0];if(!q)throw new Error('QUESTION_NOT_FOUND');
  const choice=Number(body.choice);const correct=q.correctAnswers.length===1&&q.correctAnswers[0]===choice;
  const stage=Number(existing.payload.stage||0),intervals=[1,3,7,21],completed=correct&&stage>=3;
  const dueAt=new Date(Date.parse(now)+(correct?intervals[Math.min(stage,3)]:1)*864e5).toISOString();
  let history=[];try{history=JSON.parse(existing.payload.history||'[]');}catch(e){}history.push({at:now,result:correct?'correct':'wrong',stage:stage});
  const payload=Object.assign({},existing.payload,{stage:correct?Math.min(stage+1,3):0,dueAt:dueAt,correct:String(correct),lastResult:correct?'correct':'wrong',history:JSON.stringify(history)});
  const saved=qualityUpsertInternal_(actor,{id:existing.id,type:'spaced_review',learnerId:actor.id,status:completed?'completed':'scheduled',payload:payload},existing.version);
  return j(Object.assign({ok:true,correct:correct,explanation:q.explanation||'',dueAt:dueAt,completed:completed},saved));}

/* WP03 FILE01-04 BEGIN: lesson files on Drive, fail-closed per environment.
 * FILE01 folder is selected ONLY by the pinned folder ID in Script
 * Properties, then verified by exact name + environment marker in the
 * folder description. Never search by name: TEST and Production share one
 * Drive account, so a name lookup can land in the other environment's
 * folder. FILE02 upload validates extension, declared MIME, declared and
 * decoded size, and magic bytes. FILE03 download access follows lesson
 * state + unit scope; superseded versions are manager-only. FILE04 a
 * replaced file is never deleted/overwritten and its reference is kept in
 * previousFiles by the server (lessonFileAssertRecord_), not only client. */
const LESSON_FILE_TYPES_={doc:['application/msword'],docx:['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],pdf:['application/pdf'],ppt:['application/vnd.ms-powerpoint'],pptx:['application/vnd.openxmlformats-officedocument.presentationml.presentation']};
const LESSON_FILE_MAX_BYTES_=10*1024*1024;
const LESSON_FILE_ENV_='test';
const LESSON_FILE_FOLDER_NAME_='CDS_BAI_GIANG_TEST';
const LESSON_FILE_FOLDER_PROPERTY_='LESSON_FILE_FOLDER_ID_TEST';
function lessonFileFolderMarker_(){return JSON.stringify({kind:'cds_lesson_folder',environment:LESSON_FILE_ENV_,version:1});}
function lessonFileParseJson_(text){try{const v=JSON.parse(String(text||'{}'));return v&&typeof v==='object'?v:{};}catch(e){return{};}}
function lessonFileVerifyFolder_(folder){
  if(!folder||folder.isTrashed())throw new Error('LESSON_FOLDER_UNAVAILABLE: Thư mục tài liệu bài giảng không còn khả dụng.');
  if(folder.getName()!==LESSON_FILE_FOLDER_NAME_)
    throw new Error('LESSON_FOLDER_MISMATCH: Thư mục đã ghim không phải '+LESSON_FILE_FOLDER_NAME_+' của môi trường '+LESSON_FILE_ENV_+'; đã chặn để không ghi nhầm môi trường.');
  const marker=lessonFileParseJson_(folder.getDescription());
  if(marker.kind!=='cds_lesson_folder'||marker.environment!==LESSON_FILE_ENV_)
    throw new Error('LESSON_FOLDER_UNVERIFIED: Thư mục chưa được xác minh cho môi trường '+LESSON_FILE_ENV_+'; chạy authorizeLessonFileDrive() một lần trong trình chỉnh sửa Apps Script.');
  return folder;
}
function lessonFileFolder_(){
  const id=String(SP.getProperty(LESSON_FILE_FOLDER_PROPERTY_)||'').trim();
  if(!id)throw new Error('LESSON_FOLDER_NOT_PINNED: Chưa ghim thư mục tài liệu cho môi trường '+LESSON_FILE_ENV_+'; chạy authorizeLessonFileDrive() một lần trong trình chỉnh sửa Apps Script. Chưa ghi file nào.');
  let folder;try{folder=DriveApp.getFolderById(id);}catch(e){throw new Error('LESSON_FOLDER_UNAVAILABLE: Không mở được thư mục tài liệu đã ghim.');}
  return lessonFileVerifyFolder_(folder);
}
// Chạy thủ công một lần trong trình chỉnh sửa Apps Script để cấp quyền Drive
// và ghim thư mục. TEST: tạo mới CDS_BAI_GIANG_TEST rồi ghim ID của nó (không
// bao giờ chọn thư mục có sẵn theo tên). Production: không tự tạo thư mục
// trùng tên; đặt Script Property LESSON_FILE_FOLDER_ID_PRODUCTION bằng ID thư
// mục CDS_BAI_GIANG hiện có trước, hàm này chỉ xác minh + ghi dấu môi trường.
function authorizeLessonFileDrive(){
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const pinned=String(SP.getProperty(LESSON_FILE_FOLDER_PROPERTY_)||'').trim();
    let folder,created=false;
    if(pinned){
      try{folder=DriveApp.getFolderById(pinned);}catch(e){throw new Error('LESSON_FOLDER_UNAVAILABLE: Không mở được thư mục đã ghim trong '+LESSON_FILE_FOLDER_PROPERTY_+'.');}
      if(folder.isTrashed()||folder.getName()!==LESSON_FILE_FOLDER_NAME_)
        throw new Error('LESSON_FOLDER_MISMATCH: ID đã ghim không phải thư mục '+LESSON_FILE_FOLDER_NAME_+'; không ghi dấu, không đổi ghim. Kiểm tra lại '+LESSON_FILE_FOLDER_PROPERTY_+'.');
      const marker=lessonFileParseJson_(folder.getDescription());
      if(marker.kind&&marker.kind!=='cds_lesson_folder')throw new Error('LESSON_FOLDER_MISMATCH: Thư mục đã ghim thuộc用途 khác; không ghi dấu.');
      if(marker.environment&&marker.environment!==LESSON_FILE_ENV_)
        throw new Error('LESSON_FOLDER_MISMATCH: Thư mục đã ghim thuộc môi trường '+marker.environment+', không phải '+LESSON_FILE_ENV_+'; đã chặn.');
      if(marker.kind!=='cds_lesson_folder'||marker.environment!==LESSON_FILE_ENV_)folder.setDescription(lessonFileFolderMarker_());
    }else if(LESSON_FILE_ENV_==='test'){
      folder=DriveApp.createFolder(LESSON_FILE_FOLDER_NAME_);created=true;
      folder.setDescription(lessonFileFolderMarker_());
      SP.setProperty(LESSON_FILE_FOLDER_PROPERTY_,folder.getId());
    }else{
      throw new Error('LESSON_FOLDER_NOT_PINNED: Đặt Script Property '+LESSON_FILE_FOLDER_PROPERTY_+' bằng ID thư mục '+LESSON_FILE_FOLDER_NAME_+' hiện có (trong địa chỉ thư mục trên Drive), rồi chạy lại authorizeLessonFileDrive(). Không tự tạo thư mục trùng tên.');
    }
    lessonFileVerifyFolder_(folder);
    const result={ok:true,environment:LESSON_FILE_ENV_,folderId:folder.getId(),folderName:folder.getName(),created:created};
    Logger.log('Đã ghim thư mục bài giảng: '+JSON.stringify(result));return result;
  }finally{lock.releaseLock();}
}
function lessonFileKind_(bytes){
  const b=function(i){return bytes[i]&255;};
  const starts=function(sig){return bytes.length>=sig.length&&sig.every(function(v,i){return b(i)===v;});};
  if(starts([0x25,0x50,0x44,0x46,0x2d]))return'pdf';
  if(starts([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]))return'ole';
  if(starts([0x50,0x4b,0x03,0x04])){
    let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode.apply(null,Array.prototype.slice.call(bytes,i,i+8192).map(function(v){return v&255;}));
    const word=text.indexOf('word/document.xml')>=0,ppt=text.indexOf('ppt/presentation.xml')>=0;
    if(text.indexOf('[Content_Types].xml')<0||word===ppt)return'zip';
    return word?'docx':'pptx';
  }
  return'';
}
function lessonFileAssertContent_(ext,bytes){
  const expected={doc:'ole',ppt:'ole',docx:'docx',pptx:'pptx',pdf:'pdf'}[ext];
  if(!expected||lessonFileKind_(bytes)!==expected)
    throw new Error('LESSON_FILE_CONTENT_MISMATCH: Nội dung file không khớp phần mở rộng .'+ext+'; file có thể đã bị đổi tên hoặc hỏng. Chưa ghi file.');
}
function lessonFileSha256_(bytes){
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes)
    .map(function(v){return('0'+(v&255).toString(16)).slice(-2);}).join('');
}
function actionLessonFileUpload_(body){
  const actor=requireActor_(body.token);
  if(!qualityIsManager_(actor))throw new Error('FORBIDDEN: Chỉ cán bộ quản lý bài giảng được tải file.');
  let fileName=String(body.fileName||'').trim().replace(/[\/\\\u0000-\u001f\u007f]/g,'_');
  const ext=(fileName.split('.').pop()||'').toLowerCase();
  if(!LESSON_FILE_TYPES_[ext]||!fileName.slice(0,-(ext.length+1)).trim())
    throw new Error('Chỉ tải file Word (.doc, .docx), PDF (.pdf) hoặc PowerPoint (.ppt, .pptx).');
  if(fileName.length>240)fileName=fileName.slice(0,240-ext.length-1)+'.'+ext;
  const mime=String(body.fileMime||'').toLowerCase().split(';')[0].trim();
  if(mime&&LESSON_FILE_TYPES_[ext].indexOf(mime)<0&&mime!=='application/octet-stream')
    throw new Error('Định dạng file không khớp phần mở rộng.');
  const size=Number(body.fileSize||0);
  if(!Number.isInteger(size)||size<1||size>LESSON_FILE_MAX_BYTES_)
    throw new Error('File phải có dung lượng từ 1 byte đến 10 MB.');
  const encoded=String(body.dataBase64||'');
  if(!encoded||encoded.length>Math.ceil(LESSON_FILE_MAX_BYTES_/3)*4+4)
    throw new Error('LESSON_FILE_ENCODING: Dữ liệu file không hợp lệ hoặc vượt quá 10 MB.');
  let bytes;try{bytes=Utilities.base64Decode(encoded);}catch(e){throw new Error('LESSON_FILE_ENCODING: Dữ liệu file không giải mã được; hãy thử lại.');}
  if(bytes.length!==size)throw new Error('File tải lên không đầy đủ; hãy thử lại.');
  lessonFileAssertContent_(ext,bytes);
  const folder=lessonFileFolder_();
  const uploadedAt=nowISO(),sha256=lessonFileSha256_(bytes);
  const blob=Utilities.newBlob(bytes,LESSON_FILE_TYPES_[ext][0],fileName);
  const file=folder.createFile(blob);
  // Private by default: never setSharing. Access is mediated by download action.
  file.setDescription(JSON.stringify({kind:'cds_lesson_file',environment:LESSON_FILE_ENV_,folderId:folder.getId(),
    uploadedBy:actor.id,unit:canonicalUnitName_(actor.unit),uploadedAt:uploadedAt,
    fileExt:ext,fileMime:LESSON_FILE_TYPES_[ext][0],fileSize:size,fileSha256:sha256}));
  try{lessonFileAssertStored_(file,folder);}catch(e){file.setTrashed(true);throw e;}
  return j({ok:true,file:{fileId:file.getId(),fileName:fileName,fileMime:LESSON_FILE_TYPES_[ext][0],
    fileSize:size,fileExt:ext,fileSha256:sha256,environment:LESSON_FILE_ENV_,uploadedAt:uploadedAt,uploadedBy:actor.id}});
}
function lessonFileAssertStored_(file,folder){
  if(!file||file.isTrashed())throw new Error('LESSON_FILE_UNAVAILABLE: Tài liệu bài giảng không còn khả dụng.');
  let inFolder=false;const parents=file.getParents();
  while(parents.hasNext()){if(parents.next().getId()===folder.getId()){inFolder=true;break;}}
  const meta=lessonFileParseJson_(file.getDescription());
  if(meta.kind!=='cds_lesson_file'||meta.environment!==LESSON_FILE_ENV_||(!inFolder&&String(meta.folderId||'')!==folder.getId()))
    throw new Error('LESSON_FILE_FOLDER_MISMATCH: Tài liệu không thuộc thư mục '+LESSON_FILE_FOLDER_NAME_+' đã ghim của môi trường '+LESSON_FILE_ENV_+'; đã chặn để không mở nhầm môi trường.');
  return meta;
}
function lessonFilePrevious_(payload){
  let list=[];try{list=JSON.parse(String((payload&&payload.previousFiles)||'[]'));}catch(e){list=[];}
  return (Array.isArray(list)?list:[]).filter(function(v){return v&&String(v.fileId||'').trim();});
}
function lessonFileReferences_(fileId){
  return qualityRows_().filter(function(r){return ['lesson','library'].indexOf(r.type)>=0&&r.payload;}).map(function(r){
    if(String(r.payload.fileId||'')===fileId)return{record:r,current:true};
    if(lessonFilePrevious_(r.payload).some(function(v){return String(v.fileId)===fileId;}))return{record:r,current:false};
    return null;
  }).filter(Boolean);
}
function lessonFileCanDownload_(actor,refs,meta){
  const allowed=refs.some(function(ref){
    const record=ref.record;
    if(qualityIsManager_(actor)&&qualitySameUnit_(actor,record))return true;
    // Learners: current file of a published lesson/library document in their own unit only.
    // Draft/submitted/approved/retired and superseded versions stay closed.
    return ref.current&&record.status==='published'&&qualitySameUnit_(actor,record);
  });
  if(allowed)return true;
  // Not attached to a lesson yet (preview right after upload): uploader only.
  return !refs.length&&qualityIsManager_(actor)&&String(meta.uploadedBy||'')===actor.id&&
    (actor.role==='admin'||canonicalUnitName_(actor.unit)===String(meta.unit||''));
}
function actionLessonFileDownload_(body){
  const actor=requireActor_(body.token);
  const fileId=String(body.fileId||'').trim();
  if(!fileId)throw new Error('Thiếu tài liệu bài giảng.');
  const folder=lessonFileFolder_();
  let file;try{file=DriveApp.getFileById(fileId);}catch(e){throw new Error('LESSON_FILE_NOT_FOUND: Không tìm thấy tài liệu bài giảng.');}
  const meta=lessonFileAssertStored_(file,folder);
  if(!lessonFileCanDownload_(actor,lessonFileReferences_(fileId),meta))
    throw new Error('FORBIDDEN: Đồng chí không có quyền mở tài liệu này.');
  if(file.getSize()>LESSON_FILE_MAX_BYTES_)throw new Error('Tài liệu vượt quá giới hạn mở trực tiếp 10 MB.');
  const bytes=file.getBlob().getBytes();
  if(bytes.length!==file.getSize()||bytes.length>LESSON_FILE_MAX_BYTES_)
    throw new Error('LESSON_FILE_INTEGRITY: Tài liệu tải về không đầy đủ.');
  lessonFileAssertContent_(String(meta.fileExt||''),bytes);
  const sha256=lessonFileSha256_(bytes);
  if(meta.fileSha256&&String(meta.fileSha256)!==sha256)
    throw new Error('LESSON_FILE_INTEGRITY: Tài liệu đã thay đổi so với bản đã tải lên; đã chặn.');
  return j({ok:true,file:{fileId:fileId,fileName:file.getName(),fileMime:LESSON_FILE_TYPES_[meta.fileExt][0],
    fileSize:bytes.length,fileExt:meta.fileExt,fileSha256:sha256,environment:LESSON_FILE_ENV_,
    dataBase64:Utilities.base64Encode(bytes)}});
}

/* AI đọc nội dung thật của file bài giảng đã phát hành. Chỉ current file của
 * lesson published cùng đơn vị (hoặc manager cùng đơn vị); trích xuất xác
 * định docx/pptx/pdf/doc/ppt và cache index theo fileId+sha256. Không dùng
 * metadata thay toàn văn; file scan/không trích được trả status rõ ràng. */
function aiLessonXmlText_(xml){
  return String(xml||'').replace(/<w:tab[^>]*\/>/g,' ')
    .replace(/<\/(w:p|a:p|w:tr)>/g,'\n')
    .replace(/<[^>]+>/g,' ')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')
    .replace(/&apos;/g,"'").replace(/&amp;/g,'&')
    .replace(/[ \t]+/g,' ').replace(/\n\s*\n+/g,'\n').trim();
}
function aiLessonPdfText_(bytes){
  var raw='';for(var i=0;i<bytes.length;i++)raw+=String.fromCharCode(bytes[i]&255);
  var out=[],m,re=/\((?:\\.|[^\\)]){2,}\)\s*(?:Tj|')|\[(?:[^\]]{2,})\]\s*TJ|<([0-9A-Fa-f]{8,})>\s*Tj/g;
  while((m=re.exec(raw))&&out.join(' ').length<60000){
    out.push((m[1]?m[1].replace(/(..)/g,function(_,h){return String.fromCharCode(parseInt(h,16));}):m[0].replace(/\s*(?:Tj|TJ|')$/,'').replace(/^\[|\]$/g,'').replace(/\((?:\\.|[^\\)])*\)/g,function(x){return x.slice(1,-1);}))
      .replace(/\\([nrtbf()\\])/g,function(_,c){return {n:'\n',r:'\n',t:' ',b:' ',f:'\n','(':'(',')':')','\\':'\\'}[c]||c;})
      .replace(/\\[0-7]{1,3}/g,' '));
  }
  return out.join(' ').replace(/\s+/g,' ').trim();
}
function aiLessonOleText_(bytes){
  var out=[],run='';
  for(var i=0;i<bytes.length-1;i+=2){
    var code=(bytes[i]&255)|((bytes[i+1]&255)<<8);
    if(code>=32&&code!==65533)run+=String.fromCharCode(code);
    else{if(run.trim().length>=20)out.push(run.trim());run='';}
    if(out.join(' ').length>60000)break;
  }
  if(run.trim().length>=20)out.push(run.trim());
  return out.join('\n').replace(/[ \t]+/g,' ').trim();
}
function aiLessonExtractText_(file,ext){
  var blob=file.getBlob(),bytes=blob.getBytes();
  if(ext==='docx'||ext==='pptx'){
    var parts=Utilities.unzip(blob),texts=[];
    parts.forEach(function(part){
      var name=part.getName();
      if((ext==='docx'&&/^word\/(document|header\d*|footer\d*)\.xml$/.test(name))||
         (ext==='pptx'&&/^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(name)))
        texts.push(aiLessonXmlText_(part.getDataAsString('UTF-8')));
    });
    return texts.filter(Boolean).join('\n').trim();
  }
  if(ext==='pdf')return aiLessonPdfText_(bytes);
  if(ext==='doc'||ext==='ppt')return aiLessonOleText_(bytes);
  return '';
}
function aiLessonIndexSheet_(){
  return aiDocumentIndexEnsureSheet_(getOrCreateSpreadsheet_());
}

function actionAiLessonContent_(body){
  const actor=requireActor_(body.token);
  const recordId=String(body.recordId||'').trim(),fileId=String(body.fileId||'').trim();
  if(!recordId||!fileId)throw new Error('Thiếu bài giảng/tài liệu cần đọc.');
  const record=qualityRows_().filter(function(r){return r.id===recordId&&['lesson','library'].indexOf(r.type)>=0;})[0];
  if(!record||String((record.payload||{}).fileId||'')!==fileId)
    throw new Error('LESSON_FILE_NOT_CURRENT: File không phải bản hiện hành của bài giảng.');
  const manager=qualityIsManager_(actor)&&qualitySameUnit_(actor,record);
  if(!manager&&!(record.status==='published'&&qualitySameUnit_(actor,record)))
    throw new Error('FORBIDDEN: Đồng chí không có quyền đọc tài liệu này.');
  const folder=lessonFileFolder_();
  let file;try{file=DriveApp.getFileById(fileId);}catch(e){throw new Error('LESSON_FILE_NOT_FOUND: Không tìm thấy tài liệu bài giảng.');}
  const meta=lessonFileAssertStored_(file,folder);
  if(file.getSize()>LESSON_FILE_MAX_BYTES_)throw new Error('Tài liệu vượt quá giới hạn đọc 10 MB.');
  const bytes=file.getBlob().getBytes(),sha256=lessonFileSha256_(bytes);
  lessonFileAssertContent_(String(meta.fileExt||''),bytes);
  if(meta.fileSha256&&String(meta.fileSha256)!==sha256)
    throw new Error('LESSON_FILE_INTEGRITY: Tài liệu đã thay đổi so với bản đã tải lên; đã chặn.');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const sh=aiLessonIndexSheet_(),values=sh.getDataRange().getValues();
    for(var i=1;i<values.length;i++){
      if(String(values[i][0])===fileId&&String(values[i][1])===sha256&&String(values[i][6]||'').trim().length>=30){
        var cachedEntry=aiDocumentIndexEntryFromRow_(values[i],fileId,String((record.payload||{}).title||''));
        cachedEntry.sourceKind=cachedEntry.sourceKind||record.type;
        cachedEntry.unit=cachedEntry.unit||String(record.unit||meta.unit||'');
        cachedEntry.knowledgeUnit=cachedEntry.unit;
        cachedEntry.knowledgeAudience=cachedEntry.audience;
        cachedEntry.aiChunkCount=cachedEntry.chunkCount;
        return j({ok:true,content:Object.assign(cachedEntry,{recordId:recordId,sha256:sha256,
          fileExt:meta.fileExt,cached:true})});
      }
    }
    var text=aiLessonExtractText_(file,String(meta.fileExt||'')).slice(0,45000);
    var status=text.length>=30?'indexed':'extract_empty';
    var lessonPayload=record.payload||{};
    var entry=Object.assign({fileId:fileId,recordId:recordId,
      title:String(lessonPayload.title||''),text:text,updatedAt:Date.now()},
      aiDocumentIndexMetadata_({sourceKind:record.type,status:status,checksum:sha256,
        extractorVersion:'apps-script-lesson-v1',fileExt:meta.fileExt,
        chunkCount:lessonPayload.aiChunkCount,unit:record.unit||meta.unit||lessonPayload.knowledgeUnit,
        audience:lessonPayload.knowledgeAudience||lessonPayload.scope||lessonPayload.audience,effectiveFrom:lessonPayload.effectiveFrom,
        effectiveTo:lessonPayload.effectiveTo,versionLabel:lessonPayload.versionLabel,
        source:lessonPayload.source},text));
    entry.knowledgeUnit=entry.unit;entry.knowledgeAudience=entry.audience;
    entry.aiChunkCount=entry.chunkCount;
    sh.appendRow(aiDocumentIndexRowValues_(entry));
    return j({ok:true,content:Object.assign(entry,{sha256:sha256,cached:false})});
  }finally{lock.releaseLock();}
}

/* FILE03/04 at record write: a lesson may only reference files stored in
 * this environment's pinned folder and unit, metadata is rewritten from the
 * stored file (client cannot spoof it), and replacing/removing the current
 * file always preserves it in previousFiles even if the client drops the
 * history. Called from qualityAssertWrite_ for lesson records. */
function lessonFileAssertRecord_(actor,next,existing){
  if(!next||['lesson','library'].indexOf(next.type)<0)return;
  const payload=next.payload||(next.payload={});
  const direct=next.type==='lesson'&&String(payload.contentMethod||'')==='direct';
  const currentId=direct?'':String(payload.fileId||'').trim();
  const merged=[],seen={};
  const addPrevious=function(entry){
    const id=String(entry&&entry.fileId||'').trim();
    if(!id||id===currentId||seen[id])return;seen[id]=true;
    merged.push({fileId:id,fileName:String(entry.fileName||''),fileSize:String(entry.fileSize||''),
      fileExt:String(entry.fileExt||''),fileMime:String(entry.fileMime||''),fileSha256:String(entry.fileSha256||''),
      replacedAt:String(entry.replacedAt||nowISO()),replacedBy:String(entry.replacedBy||actor.id)});
  };
  if(existing&&existing.payload){
    lessonFilePrevious_(existing.payload).forEach(addPrevious);
    const oldId=String(existing.payload.fileId||'').trim();
    if(oldId&&oldId!==currentId)addPrevious({fileId:oldId,fileName:existing.payload.fileName,
      fileSize:existing.payload.fileSize,fileExt:existing.payload.fileExt,fileMime:existing.payload.fileMime,
      fileSha256:existing.payload.fileSha256,replacedAt:nowISO(),replacedBy:actor.id});
  }
  lessonFilePrevious_(payload).forEach(addPrevious);
  if(direct&&String(payload.fileId||'').trim())
    addPrevious({fileId:payload.fileId,fileName:payload.fileName,fileSize:payload.fileSize,
      fileExt:payload.fileExt,fileMime:payload.fileMime,fileSha256:payload.fileSha256,
      replacedAt:nowISO(),replacedBy:actor.id});
  if(merged.length>100)throw new Error('LESSON_FILE_HISTORY_TOO_LARGE: Lịch sử phiên bản file vượt quá 100 bản; không cắt ngắn lịch sử.');
  const refs=(currentId?[currentId]:[]).concat(merged.map(function(v){return v.fileId;}));
  if(next.type==='lesson'&&next.status==='published'&&String(payload.contentMethod||'')==='upload'&&!currentId)
    throw new Error('LESSON_FILE_REQUIRED: Bài giảng phát hành theo hình thức tải file phải có file đã lưu trên máy chủ.');
  if(refs.length){
    const folder=lessonFileFolder_();
    refs.forEach(function(id){
      let file;try{file=DriveApp.getFileById(id);}catch(e){throw new Error('LESSON_FILE_NOT_FOUND: File bài giảng tham chiếu không tồn tại trong môi trường '+LESSON_FILE_ENV_+'.');}
      const meta=lessonFileAssertStored_(file,folder);
      if(String(meta.unit||'')!==String(next.unit||''))
        throw new Error('LESSON_FILE_SCOPE_MISMATCH: File bài giảng thuộc phạm vi đơn vị khác; không gắn vào bài giảng này.');
      if(id===currentId){
        payload.fileId=id;payload.fileName=file.getName();payload.fileMime=meta.fileMime;
        payload.fileSize=String(meta.fileSize);payload.fileExt=meta.fileExt;
        payload.fileSha256=String(meta.fileSha256||'');payload.fileUploadedBy=String(meta.uploadedBy||'');
        payload.fileUploadedAt=String(meta.uploadedAt||'');
      }else{
        const entry=merged.filter(function(v){return v.fileId===id;})[0];
        entry.fileName=file.getName();entry.fileSize=String(meta.fileSize);entry.fileExt=meta.fileExt;
        entry.fileMime=meta.fileMime;entry.fileSha256=String(meta.fileSha256||'');
      }
    });
  }
  if(direct){payload.fileId='';payload.fileName='';payload.fileMime='';payload.fileSize='';
    payload.fileExt='';payload.fileSha256='';payload.fileUploadedBy='';payload.fileUploadedAt='';}
  if(next.status==='published'&&!direct&&currentId){
    const unchangedPublished=existing&&existing.status==='published'&&String(existing.payload.fileId||'')===currentId;
    const aiOk=['ready','partial'].indexOf(String(payload.aiIndexStatus||''))>=0
      &&String(payload.aiIndexChecksum||'')===String(payload.fileSha256||'')
      &&String(payload.aiExtractorVersion||'').trim();
    if(!unchangedPublished&&!aiOk)
      throw new Error('AI_DOCUMENT_NOT_READY: Tài liệu chưa đạt kiểm tra AI đọc được hoặc đã thay file sau kiểm tra. Hãy kiểm tra/lập chỉ mục lại trước khi phát hành.');
  }
  payload.previousFiles=merged.length?JSON.stringify(merged):'';
  if(payload.previousFiles.length>90000)
    throw new Error('LESSON_FILE_HISTORY_TOO_LARGE: Lịch sử phiên bản file quá dài; không cắt ngắn lịch sử.');
}
/* WP03 FILE01-04 END */
function qualityCompactRecord_(r){const payload=Object.assign({},r.payload||{});['content','lessonContent','body','history','previousFiles','reflection','commitment','situationResponse','reviewQuestions','opening','requirement','outline','methodInstructor','methodLearner','conclusion','discussionMethodLeader','discussionMethodLearner','supplementaryActivity'].forEach(function(k){delete payload[k];});return Object.assign({},r,{payload:payload});}
function actionQualityList_(body){const actor=requireActor_(body.token);const wantedTypes=Array.isArray(body.types)?body.types.map(function(t){return String(t);}):null;const exactId=String(body.recordId||'').trim(),exactFileId=String(body.fileId||'').trim();let pool=qualityRows_();if(exactId||exactFileId)pool=pool.filter(function(r){return (exactId&&String(r.id)===exactId)||(exactFileId&&String((r.payload||{}).fileId||'')===exactFileId);});let records=interactiveRedact_(pool.filter(function(r){return qualityCanRead_(actor,r)&&(!wantedTypes||wantedTypes.indexOf(r.type)>=0);}),actor.id);if(body.compact===true||body.compact==='true')records=records.map(qualityCompactRecord_);if(body.includeCounts===false||body.includeCounts==='false'||exactId||exactFileId)return j({ok:true,records:records});const manager=canManageMilitiaForce_(actor);const centralizedSessions=centralizedRows_('CentralizedSessions').filter(function(s){return manager||(['published','completed'].indexOf(s.status)>=0&&sessionScope_(s,actor));});const visibleIds={};centralizedSessions.forEach(function(s){visibleIds[s.id]=1;});const centralizedParticipants=centralizedRows_('CentralizedParticipants').filter(function(p){return visibleIds[p.sessionId]&&(manager||p.userId===actor.id);});return j({ok:true,records:records,counts:qualityCounts_(records,centralizedSessions,centralizedParticipants)});}
function actionQualityUpsert_(body,ip,ua){const actor=requireActor_(body.token);const result=qualityUpsert_(actor,body.record||body,body.expectedVersion);
  var _hist=[];try{_hist=JSON.parse(result.record.payload.history||'[]');}catch(e){}var _last=_hist[_hist.length-1]||{};auditLog({user:actor,event:result.record.type==='reflection'?'reflection_'+String(_last.action||result.record.status):'quality_record_upsert',detail:{id:result.record.id,type:result.record.type,created:result.created,subjectId:result.record.learnerId||'',topicId:(result.record.payload&&result.record.payload.topicId)||'',status:result.record.status,villageId:result.record.villageId||'',militiaCategory:result.record.militiaCategory||'',unit:result.record.unit||'',scopeLabel:String(result.record.villageId||'')+' · '+String(result.record.militiaCategory||'')},ip:ip,ua:ua});
  return j(Object.assign({ok:true},result));}
function actionQualityMigrate_(body,ip,ua){
  const actor=requireActor_(body.token);if(body.confirmed!==true)throw new Error('Cần xác nhận rõ ràng trước khi chuyển dữ liệu cũ.');
  const batchId=String(body.batchId||'');if(!batchId)throw new Error('Thiếu mã đợt chuyển đổi.');
  let created=0,skipped=0;const errors=[];
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const known={};qualityRows_(true).forEach(function(r){known[r.id]=true;});
    (Array.isArray(body.records)?body.records:[]).forEach(function(input,index){try{
      const id=String(input&&input.id||'');
      if(known[id]){skipped++;return;}
      const next=qualityNormalize_(actor,input,null,{migrationBatchId:batchId,imported:true});
      qualityAssertWrite_(actor,next,null,true);
      if(known[next.id]){skipped++;return;}
      qualityWriteRow_(next,null);known[next.id]=true;created++;
    }catch(e){errors.push({index:index,error:String(e.message||e)});}});
  }finally{lock.releaseLock();}
  auditLog({user:actor,event:'quality_records_migrate',detail:{batchId:batchId,created:created,skipped:skipped,errors:errors.length},ip:ip,ua:ua});
  return j({ok:true,batchId:batchId,created:created,skipped:skipped,errors:errors,total:(body.records||[]).length});
}
function actionQualityRollback_(body,ip,ua){
  const actor=requireActor_(body.token);if(!qualityIsManager_(actor))throw new Error('Không đủ quyền rollback đợt chuyển đổi.');
  const batchId=String(body.batchId||'');let rolledBack=0;
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    var batchRows=qualityRows_().filter(function(r){return r.imported&&r.migrationBatchId===batchId&&r.version===1&&qualitySameUnit_(actor,r);});
    if(batchRows.some(function(r){return r.type==='register'&&(r.status==='locked'||registerLockedPeriods_(qualityRows_(false),r.unit)[String(r.payload.period||'')]);}))
      throw new Error('REGISTER_LOCKED: Đợt chuyển đổi chứa sổ thuộc kỳ đã khóa; không rollback dữ liệu kỳ đã khóa.');
    batchRows.forEach(function(r){
      r.deletedAt=nowISO();r.updatedAt=nowISO();r.version++;qualityWriteRow_(r,r.rowIndex);rolledBack++;});
  }finally{lock.releaseLock();}
  auditLog({user:actor,event:'quality_records_rollback',detail:{batchId:batchId,rolledBack:rolledBack},ip:ip,ua:ua});
  return j({ok:true,batchId:batchId,rolledBack:rolledBack});
}
/* ===== WP-04 DISC-02 NEWS START =====
 * Real TEST news source: approved official RSS feeds fetched server-side
 * by this TEST Apps Script (V6_PRO_SHEET_API_REBUILT_STAGING). No mock
 * rows, no Production news deployment, no fallback to another source:
 * an unknown source or a dead feed is an explicit error, and every row
 * must carry title + approved source + valid date + https link on the
 * source's own host. dangcongsan.* categories are served from Báo Nhân
 * Dân (Cơ quan Trung ương của Đảng) and labelled "nhandan" — never
 * relabelled as dangcongsan.vn. Deploy: paste this whole file into the
 * TEST project only; Production Apps Script is unchanged.
 */
var NEWS_FEEDS_ = {
  chinhphu: {
    source: 'chinhphu',
    hosts: ['baochinhphu.vn', 'chinhphu.vn'],
    urls: ['https://baochinhphu.vn/chinh-tri.rss', 'https://baochinhphu.vn/kinh-te.rss']
  },
  nhandan: {
    source: 'nhandan',
    hosts: ['nhandan.vn'],
    urls: ['https://nhandan.vn/rss/home.rss']
  },
  vnexpress: {
    source: 'vnexpress',
    hosts: ['vnexpress.net'],
    urls: ['https://vnexpress.net/rss/thoi-su.rss']
  }
};
var NEWS_CACHE_TTL_SECONDS_ = 600;

/** Run this once from the TEST Apps Script editor as the project owner.
 * It deliberately calls UrlFetchApp.fetch so Google presents the
 * script.external_request authorization that listNews/searchDocs need.
 * Running an unrelated helper such as randomHex does not prove that
 * this scope was granted. */
function authorizeNewsExternalRequest() {
  var feed = NEWS_FEEDS_.chinhphu;
  var lastStatus = 0;
  for (var i = 0; i < feed.urls.length; i++) {
    var response = UrlFetchApp.fetch(feed.urls[i], newsFetchOptions_(feed.urls[i]));
    lastStatus = response.getResponseCode();
    if (lastStatus === 200) {
      var rows = newsParseRss_(response.getContentText(), feed);
      var result = { ok: rows.length > 0, source: feed.source, status: lastStatus, items: rows.length };
      Logger.log(JSON.stringify(result));
      return result;
    }
  }
  var failed = { ok: false, source: feed.source, status: lastStatus, items: 0 };
  Logger.log(JSON.stringify(failed));
  return failed;
}

function newsError_(code, message) { throw new Error(code + ': ' + message); }

function newsFold_(value) {
  return String(value || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function newsDecodeEntities_(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) { return String.fromCharCode(parseInt(hex, 16)); })
    .replace(/&#(\d+);/g, function (_, dec) { return String.fromCharCode(parseInt(dec, 10)); })
    .replace(/&nbsp;/gi, ' ').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
}

function newsStripHtml_(value) {
  return newsDecodeEntities_(value)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function newsTagRaw_(itemXml, tag) {
  // A self-closing tag (<link href="..."/>) must not be read as an opening
  // tag: the lazy match would swallow every following item up to the next
  // closing tag and the row would be dropped for a bogus link.
  var match = String(itemXml || '').match(
    new RegExp('<' + tag + '(?![^>]*\\/>)(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i'));
  return match ? match[1] : '';
}

function newsTagText_(itemXml, tag) {
  var raw = newsTagRaw_(itemXml, tag);
  return raw ? newsStripHtml_(raw) : '';
}

function newsAttr_(itemXml, tag, attr) {
  var match = String(itemXml || '').match(
    new RegExp('<' + tag + '\\b[^>]*\\b' + attr + '\\s*=\\s*(?:"([^"]+)"|' + "'([^']+)'" + ')', 'i'));
  return match ? newsDecodeEntities_(match[1] || match[2] || '').trim() : '';
}

/** Feed dates: RFC 822 (VnExpress/Nhân Dân), ISO, M/D/YYYY h:mm:ss AM
 * (Báo Chính phủ, Asia/Saigon), dd/MM/yyyy. Returns ISO or ''. */
function newsParseDate_(value) {
  var raw = String(value || '').trim();
  if (!raw) return '';
  var us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])$/);
  if (us) {
    var hour = parseInt(us[4], 10) % 12 + (/pm/i.test(us[7]) ? 12 : 0);
    var iso = us[3] + '-' + ('0' + us[1]).slice(-2) + '-' + ('0' + us[2]).slice(-2) +
      'T' + ('0' + hour).slice(-2) + ':' + us[5] + ':' + (us[6] || '00') + '+07:00';
    var parsedUs = Date.parse(iso);
    return isFinite(parsedUs) ? new Date(parsedUs).toISOString() : '';
  }
  var vi = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (vi) {
    var isoVi = vi[3] + '-' + ('0' + vi[2]).slice(-2) + '-' + ('0' + vi[1]).slice(-2) +
      'T' + ('0' + (vi[4] || '0')).slice(-2) + ':' + (vi[5] || '00') + ':00+07:00';
    var parsedVi = Date.parse(isoVi);
    return isFinite(parsedVi) ? new Date(parsedVi).toISOString() : '';
  }
  var parsed = Date.parse(raw);
  return isFinite(parsed) ? new Date(parsed).toISOString() : '';
}

function newsHostAllowed_(link, hosts) {
  var match = String(link || '').match(/^https:\/\/([^/?#]+)/i);
  if (!match) return false;
  var host = match[1].toLowerCase().replace(/:\d+$/, '');
  return hosts.some(function (allowed) { return host === allowed || host.slice(-(allowed.length + 1)) === '.' + allowed; });
}

/** Resolve a feed link candidate to an https URL on the feed's own host.
 * Real feeds vary: plain <link> text, <link href>, guid permalink, the
 * article anchor inside description CDATA, http:// or root-relative
 * paths. Anything off-host stays rejected. */
function newsResolveLink_(candidates, feed) {
  for (var i = 0; i < candidates.length; i++) {
    var raw = newsDecodeEntities_(candidates[i] || '').trim();
    if (!raw) continue;
    if (/^https:\/\//i.test(raw) && newsHostAllowed_(raw, feed.hosts)) return raw;
    if (/^http:\/\//i.test(raw)) {
      var upgraded = 'https://' + raw.slice(7);
      if (newsHostAllowed_(upgraded, feed.hosts)) return upgraded;
    }
    if (/^\/\//.test(raw) && newsHostAllowed_('https:' + raw, feed.hosts)) return 'https:' + raw;
    if (/^\//.test(raw)) return 'https://' + feed.hosts[0] + raw;
  }
  return '';
}

function newsHash_(value) {
  var hash = 0;
  var text = String(value || '');
  for (var i = 0; i < text.length; i++) hash = ((hash * 31) + text.charCodeAt(i)) >>> 0;
  return String(hash);
}

/** Parse one RSS/Atom document into validated rows for a single feed. */
function newsParseRss_(xml, feed) {
  var text = String(xml || '');
  var blocks = text.match(/<item[\s>][\s\S]*?<\/item>/gi) || text.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  var seenLinks = {}, seenTitles = {}, rows = [];
  blocks.forEach(function (block) {
    var title = newsTagText_(block, 'title');
    var descriptionRaw = newsTagRaw_(block, 'description') || newsTagRaw_(block, 'summary');
    var anchor = String(descriptionRaw).match(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    var link = newsResolveLink_([
      newsTagText_(block, 'link'), newsAttr_(block, 'link', 'href'),
      newsTagText_(block, 'guid'), anchor ? (anchor[1] || anchor[2]) : ''
    ], feed);
    var publishedAt = newsParseDate_(
      newsTagText_(block, 'pubDate') || newsTagText_(block, 'published') ||
      newsTagText_(block, 'updated') || newsTagText_(block, 'dc:date') || newsTagText_(block, 'date'));
    if (!title || !publishedAt || !link) return;
    var linkKey = link.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
    var titleKey = newsFold_(title);
    if (!titleKey || seenLinks[linkKey] || seenTitles[titleKey]) return;
    seenLinks[linkKey] = true; seenTitles[titleKey] = true;
    // Description CDATA carries the article image anchor and, on Nhân Dân,
    // a related-articles link list. Anchor text is not this article's
    // summary: keeping it pollutes the display and lets unrelated
    // related headlines trip the frontend relevance/exclusion filter.
    var summary = newsStripHtml_(String(descriptionRaw)
      .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ' ')
      .replace(/<a\b[^>]*\/>/gi, ' '));
    var imageUrl = newsAttr_(block, 'enclosure', 'url') || newsAttr_(block, 'media:content', 'url') ||
      newsAttr_(block, 'media:thumbnail', 'url') || '';
    if (!/^https:\/\//i.test(imageUrl)) {
      var img = String(block).match(/<img\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
      var imgSrc = img ? newsDecodeEntities_(img[1] || img[2] || '') : '';
      imageUrl = /^https:\/\//i.test(imgSrc) ? imgSrc : '';
    }
    rows.push({
      id: feed.source + '_' + newsHash_(linkKey),
      title: title,
      // No duplicate `content` copy of the summary: it doubled every row,
      // pushed the per-feed cache value past the CacheService 100KB limit
      // (put threw, silently swallowed, so the cache never stored and
      // every Preview request refetched all feeds) and bloated the
      // aggregate response. The frontend falls back to summary.
      summary: summary.slice(0, 400),
      source: feed.source,
      link: link,
      url: link,
      imageUrl: imageUrl,
      publishedAt: publishedAt,
      dateISO: publishedAt,
      status: 'published'
    });
  });
  rows.sort(function (a, b) { return Date.parse(b.publishedAt) - Date.parse(a.publishedAt); });
  return rows.slice(0, 30);
}

function newsCacheGet_(key) {
  try {
    var raw = CacheService.getScriptCache().get(key);
    var rows = raw ? JSON.parse(raw) : null;
    return Array.isArray(rows) && rows.length ? rows : null;
  } catch (err) { return null; }
}

function newsCachePut_(key, rows) {
  try {
    if (!rows || !rows.length) return;
    // CacheService rejects values over 100KB and Vietnamese text is
    // multi-byte: trim oldest rows until the value safely fits instead
    // of letting put() throw and losing the cache entirely.
    var list = rows.slice(0, 30);
    while (list.length) {
      var raw = JSON.stringify(list);
      if (raw.length <= 60000) {
        CacheService.getScriptCache().put(key, raw, NEWS_CACHE_TTL_SECONDS_);
        return;
      }
      list = list.slice(0, Math.floor(list.length / 2));
    }
  } catch (err) { /* cache is an optimisation only */ }
}

function newsFetchOptions_(url) {
  return {
    url: url, method: 'get', muteHttpExceptions: true, followRedirects: true,
    validateHttpsCertificates: true,
    headers: { 'User-Agent': 'CDS-TEST-News/1.0 (+https://cdspct.netlify.app)' }
  };
}

function newsReason_(err) {
  return String(err && err.message || err || 'UNKNOWN').replace(/\s+/g, ' ').slice(0, 120);
}

function newsDedupeRows_(rows) {
  var seenLinks = {}, seenTitles = {}, out = [];
  rows.forEach(function (row) {
    var linkKey = String(row.link || '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
    var titleKey = newsFold_(row.title);
    if (!titleKey || (linkKey && seenLinks[linkKey]) || seenTitles[titleKey]) return;
    if (linkKey) seenLinks[linkKey] = true;
    seenTitles[titleKey] = true;
    out.push(row);
  });
  out.sort(function (a, b) { return Date.parse(b.publishedAt) - Date.parse(a.publishedAt); });
  return out;
}

/** Fetch feeds in parallel rounds: one fetchAll round per candidate URL
 * index, so the aggregate listNews waits for the slowest feed, not the
 * sum of all feeds plus a dead candidate. Sequential fetch of three
 * feeds (plus Apps Script cold start) regularly exceeded the Preview
 * frontend timeout, so live news never landed even after deploy.
 * Partial failure is reported with its reason; total failure throws. */
function newsCollect_(feedKeys) {
  var rows = [], failed = [], sourceErrors = {}, pending = [];
  feedKeys.forEach(function (feedKey) {
    var cached = newsCacheGet_('disc02_news_v2_' + feedKey);
    if (cached) rows = rows.concat(cached);
    else pending.push({ feedKey: feedKey, candidate: 0, lastError: '' });
  });
  while (pending.length) {
    var requests = pending.map(function (entry) {
      return newsFetchOptions_(NEWS_FEEDS_[entry.feedKey].urls[entry.candidate]);
    });
    var responses;
    // Live TEST 2026-12-27: fetchAll exists but the deployed web app has
    // not been granted its permission, while UrlFetchApp.fetch (already
    // used by this script) is authorized. A fetchAll failure must fall
    // back to sequential fetch in the same request, never fail all news.
    responses = null;
    if (typeof UrlFetchApp.fetchAll === 'function') {
      try { responses = UrlFetchApp.fetchAll(requests); }
      catch (err) { responses = null; }
    }
    if (!responses) {
      responses = requests.map(function (request, index) {
        try { return UrlFetchApp.fetch(request.url, request); }
        catch (err) { pending[index].lastError = newsReason_(err); return null; }
      });
    }
    var nextPending = [];
    pending.forEach(function (entry, index) {
      var feed = NEWS_FEEDS_[entry.feedKey];
      var response = responses[index];
      var parsed = null;
      if (response) {
        if (response.getResponseCode() !== 200) entry.lastError = 'HTTP ' + response.getResponseCode();
        else {
          parsed = newsParseRss_(response.getContentText(), feed);
          if (!parsed.length) { entry.lastError = 'EMPTY_FEED'; parsed = null; }
        }
      } else if (!entry.lastError) entry.lastError = 'FETCH_FAILED';
      if (parsed) {
        newsCachePut_('disc02_news_v2_' + entry.feedKey, parsed);
        rows = rows.concat(parsed);
      } else if (entry.candidate + 1 < feed.urls.length) {
        entry.candidate += 1;
        nextPending.push(entry);
      } else {
        failed.push(feed.source);
        sourceErrors[feed.source] = entry.lastError || 'UNKNOWN';
      }
    });
    pending = nextPending;
  }
  if (!rows.length) {
    var detail = failed.map(function (source) {
      return source + ': ' + (sourceErrors[source] || 'UNKNOWN');
    }).join('; ');
    newsError_('NEWS_FEED_UNAVAILABLE', 'Chưa tải được tin từ nguồn chính thống (' + detail + ').');
  }
  return { items: newsDedupeRows_(rows), sourcesFailed: failed, sourceErrors: sourceErrors };
}

function newsFetchFeed_(feedKey) {
  return newsCollect_([feedKey]).items;
}

/** Tin chính trị thật: so khớp giữ dấu để "đang" không thành "Đảng"
 * (newsFold_ bỏ dấu khiến lọc ' dang ' khớp gần như mọi bài). Nguồn
 * Nhân Dân tự thân không đủ; nội dung phải về Đảng/hệ thống chính trị. */
function newsIsPolitical_(row) {
  var title = ' ' + String((row && row.title) || '').toLowerCase().replace(/\s+/g, ' ') + ' ';
  var summary = ' ' + String((row && row.summary) || '').toLowerCase().replace(/\s+/g, ' ') + ' ';
  var general = ['bóng đá', 'thể thao', 'giá vàng', 'chứng khoán', 'bất động sản',
    'du lịch', 'thời tiết', 'tai nạn', 'showbiz', 'giải trí', 'ẩm thực',
    'thời trang', 'khuyến mãi', 'mua sắm', 'giá xăng', 'dịch bệnh'];
  for (var g = 0; g < general.length; g++) {
    if (title.indexOf(general[g]) >= 0) return false;
  }
  var markers = ['đảng cộng sản', 'xây dựng đảng', 'công tác đảng', 'công tác chính trị',
    'giáo dục chính trị', 'hệ thống chính trị', 'chính trị', 'cấp ủy', 'đảng ủy',
    'chi bộ', 'đảng bộ', 'đảng viên', 'tổng bí thư', 'bộ chính trị', 'ban bí thư',
    'ban chấp hành trung ương', 'trung ương đảng', 'đại hội đảng', 'nghị quyết của đảng',
    'nghị quyết trung ương', 'nghị quyết bộ chính trị', 'ủy ban kiểm tra', 'kỷ luật đảng',
    'kiểm tra đảng', 'công tác tư tưởng', 'tuyên giáo', 'dân vận',
    'bảo vệ nền tảng tư tưởng', 'mặt trận tổ quốc', 'bầu cử', 'quốc hội',
    'ủy ban thường vụ quốc hội', 'nhà nước pháp quyền'];
  for (var i = 0; i < markers.length; i++) {
    if (title.indexOf(markers[i]) >= 0) return true;
  }
  var strong = ['đảng cộng sản', 'xây dựng đảng', 'công tác đảng', 'tổng bí thư',
    'bộ chính trị', 'ban bí thư', 'ban chấp hành trung ương', 'trung ương đảng',
    'đại hội đảng', 'đảng ủy', 'chi bộ', 'đảng bộ'];
  for (var j = 0; j < strong.length; j++) {
    if (summary.indexOf(strong[j]) >= 0) return true;
  }
  var summaryHits = 0;
  for (var k = 0; k < markers.length; k++) {
    if (summary.indexOf(markers[k]) >= 0) summaryHits++;
  }
  return summaryHits >= 2;
}

function actionListNews_(params) {
  var requested = String((params && params.source) || '').trim().toLowerCase();
  var result;
  if (!requested || requested === 'all' || requested === 'latest') {
    result = newsCollect_(['chinhphu', 'nhandan', 'vnexpress']);
  } else if (requested === 'chinhphu' || requested === 'baochinhphu') {
    result = newsCollect_(['chinhphu']);
  } else if (requested === 'vnexpress') {
    result = newsCollect_(['vnexpress']);
  } else if (requested === 'nhandan' || requested === 'dangcongsan') {
    result = newsCollect_(['nhandan']);
  } else if (requested === 'dangcongsan.hoatdong' || requested === 'dangcongsan.xaydung') {
    // Chuyên mục chính trị: chỉ tin chính trị thật từ Nhân Dân, không
    // trả toàn bộ trang chủ Nhân Dân dưới nhãn chính trị.
    result = newsCollect_(['nhandan']);
    result.items = result.items.filter(newsIsPolitical_);
  } else {
    newsError_('NEWS_SOURCE_UNSUPPORTED', 'Nguồn tin chưa được phê duyệt: ' + requested);
  }
  return {
    ok: true, environment: 'test', source: requested || 'all',
    fetchedAt: new Date().toISOString(), sourcesFailed: result.sourcesFailed,
    sourceErrors: result.sourceErrors || {},
    // 30 rows/feed x 3 feeds: slicing the aggregate to the newest 60 let
    // one general feed crowd out the other sources before the frontend
    // relevance filter ever saw them.
    items: result.items.slice(0, 90)
  };
}

/** DISC-03 policy-document lookup: official documents only, parsed
 * server-side from the Công báo Chính phủ (Official Gazette) listing
 * pages, which carry structured metadata (loại, số ký hiệu, cơ quan,
 * ngày ban hành/hiệu lực, trích yếu, người ký) and detail anchors.
 * Related RSS articles are never returned here. The Gazette archive
 * search page loads via an unknown async API, so full-archive search
 * is a link-out (archiveSearchUrl), never a parsed shell. Source
 * failure is an explicit error: no mock, no Production, no related
 * news substituted for official documents. */
var CONGBAO_BASE_ = 'https://congbao.chinhphu.vn';
var CONGBAO_TYPES_ = {
  'nghi dinh': { label: 'Nghị định', path: 'nghi-dinh-l1' },
  'quyet dinh': { label: 'Quyết định', path: 'quyet-dinh-l2' },
  'thong tu': { label: 'Thông tư', path: 'thong-tu-l3' },
  'cong van': { label: 'Công văn', path: 'cong-van-l9' }
};

function congbaoType_(rawType) {
  var folded = newsFold_(String(rawType || '').replace(/_/g, ' '));
  return CONGBAO_TYPES_[folded] || null;
}

function congbaoArchiveUrl_(query, typeInfo) {
  var url = CONGBAO_BASE_ + '/tim-kiem-van-ban.htm?keyword=' +
    encodeURIComponent(String(query || '')) + '&loaiThongTin=2';
  if (typeInfo) url += '&loaiVB=' + encodeURIComponent(typeInfo.label);
  return url;
}

function congbaoPageUrl_(path, page) {
  if (!path) return CONGBAO_BASE_ + '/van-ban-dang-cong-bao.htm';
  return CONGBAO_BASE_ + '/van-ban-dang-cong-bao/' + path +
    (page > 1 ? '/trang-' + page : '') + '.htm';
}

/** Detail anchor for one metadata block: anchors in the raw HTML since
 * the previous block, preferring the one whose slug/text carries the
 * document number (relation links to other documents must not win). */
function congbaoDetailLink_(htmlBefore, so) {
  var anchors = [];
  var re = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/gi;
  var match;
  while ((match = re.exec(htmlBefore)) !== null) {
    var href = newsDecodeEntities_(match[1] || match[2] || '').trim();
    if (/^(https:\/\/congbao\.chinhphu\.vn)?\/van-ban\/[^"'?#]+\.htm$/i.test(href)) {
      anchors.push({ href: href, text: newsStripHtml_(match[3]) });
    }
  }
  if (!anchors.length) return '';
  var soFolded = newsFold_(so).replace(/\s+/g, '');
  var soParts = newsFold_(so).split(' ').filter(function (part) { return part; });
  var best = null, bestScore = -1;
  anchors.forEach(function (anchor, index) {
    var slug = newsFold_(anchor.href).replace(/\s+/g, '');
    var text = newsFold_(anchor.text).replace(/\s+/g, '');
    var score = index; // later anchor wins ties: title link sits nearest the block
    if (soFolded && slug.indexOf(soFolded) >= 0) score += 1000;
    if (soFolded && text.indexOf(soFolded) >= 0) score += 1000;
    soParts.forEach(function (part) {
      if (part.length >= 4 && slug.indexOf(part) >= 0) score += 10;
    });
    if (score > bestScore) { bestScore = score; best = anchor; }
  });
  var link = best.href;
  return /^https:\/\//i.test(link) ? link : CONGBAO_BASE_ + link;
}

/** Parse one Công báo listing page into official-document rows.
 * expectedType (Vietnamese label) fail-closes: blocks whose parsed
 * Loại văn bản differs are dropped, since the site routes by numeric
 * type id and ignores the slug. */
/** Công báo dates are calendar dates (dd/mm/yyyy), not instants: keep
 * the +07:00 wall date so the UI never shows the previous day. */
function congbaoDateIso_(value) {
  var m = String(value || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return '';
  var iso = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) + 'T00:00:00+07:00';
  return isFinite(Date.parse(iso)) ? iso : '';
}

function congbaoParseDocs_(html, expectedType) {
  var text = String(html || '');
  var starts = [];
  var labelRe = /Loại văn bản/g;
  var labelMatch;
  while ((labelMatch = labelRe.exec(text)) !== null) starts.push(labelMatch.index);
  var rows = [];
  var prevBlockStart = 0;
  starts.forEach(function (blockStart, index) {
    var blockEnd = index + 1 < starts.length ? starts[index + 1] : text.length;
    var segment = newsStripHtml_(text.slice(blockStart, blockEnd));
    var congBaoAt = segment.indexOf(' Công báo');
    if (congBaoAt > 0) segment = segment.slice(0, congBaoAt);
    var m = segment.match(/^Loại văn bản\s+(.+?)\s+Số, ký hiệu\s+(.+?)\s+Cơ quan ban hành\s+(.+?)\s+Ngày ban hành\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+Trích yếu\s+(.+)$/);
    if (!m) return;
    var loai = m[1].trim();
    var so = m[2].trim();
    var coquan = m[3].trim();
    var issued = congbaoDateIso_(m[4]);
    var rest = m[5].trim();
    var signer = '', effectiveDate = '';
    var signerMatch = rest.match(/^(.+?)\s+Người ký[,\s]+(.+)$/);
    if (signerMatch) {
      rest = signerMatch[1].trim();
      var tail = signerMatch[2].trim();
      var effMatch = tail.match(/^(.*?)[,\s]*Ngày hiệu lực[,\s]*(\d{1,2}\/\d{1,2}\/\d{4})?\s*$/);
      if (effMatch) {
        signer = effMatch[1].replace(/[,\s]+$/, '').trim();
        effectiveDate = effMatch[2] ? congbaoDateIso_(effMatch[2]) : '';
      } else {
        signer = tail.replace(/[,\s]+$/, '').trim();
      }
    } else {
      var effOnly = rest.match(/^(.+?)[,\s]*Ngày hiệu lực[,\s]*(\d{1,2}\/\d{1,2}\/\d{4})\s*$/);
      if (effOnly) {
        rest = effOnly[1].trim();
        effectiveDate = congbaoDateIso_(effOnly[2]);
      }
    }
    if (!so || !loai || !coquan || !issued || !rest) return;
    if (expectedType && newsFold_(loai) !== newsFold_(expectedType)) return;
    var link = congbaoDetailLink_(text.slice(prevBlockStart, blockStart), so) ||
      congbaoArchiveUrl_(so, congbaoType_(loai));
    prevBlockStart = blockStart;
    rows.push({
      title: rest, summary: rest, so: so, loai: loai, coquan: coquan,
      date: issued, publishedAt: issued, effectiveDate: effectiveDate,
      signer: signer, link: link, pdf: '',
      documentKind: 'official', source: 'congbao',
      sourceLabel: 'Công báo Chính phủ', status: 'published'
    });
  });
  return rows;
}

function congbaoCacheKey_(url) {
  return 'disc03_congbao_v2_' + newsHash_(url);
}

/** Fetch listing pages (cache first; fetchAll with sequential fallback
 * like newsCollect_). Partial failure is reported, never hidden. */
function congbaoCollect_(pageSpecs) {
  var rows = [], failedPages = [], pending = [];
  pageSpecs.forEach(function (spec) {
    var cached = newsCacheGet_(congbaoCacheKey_(spec.url));
    if (cached) rows = rows.concat(cached);
    else pending.push(spec);
  });
  if (pending.length) {
    var requests = pending.map(function (spec) { return newsFetchOptions_(spec.url); });
    var responses = null;
    if (typeof UrlFetchApp.fetchAll === 'function') {
      try { responses = UrlFetchApp.fetchAll(requests); }
      catch (err) { responses = null; }
    }
    if (!responses) {
      responses = requests.map(function (request) {
        try { return UrlFetchApp.fetch(request.url, request); }
        catch (err) { return { getResponseCode: function () { return 0; },
          getContentText: function () { return ''; }, fetchError: newsReason_(err) }; }
      });
    }
    pending.forEach(function (spec, index) {
      var response = responses[index];
      var code = response ? response.getResponseCode() : 0;
      var parsed = code === 200
        ? congbaoParseDocs_(response.getContentText(), spec.expectedType) : [];
      if (parsed.length) {
        newsCachePut_(congbaoCacheKey_(spec.url), parsed);
        rows = rows.concat(parsed);
      } else {
        failedPages.push(spec.url + ' (' +
          (response && response.fetchError ? response.fetchError
            : code === 200 ? 'EMPTY_PAGE' : 'HTTP ' + code) + ')');
      }
    });
  }
  return { rows: rows, failedPages: failedPages };
}

function congbaoDedupeDocs_(rows) {
  var seen = {}, out = [];
  rows.forEach(function (row) {
    // Same số hiệu from different authorities is a different document.
    var key = newsFold_(row.so).replace(/\s+/g, '') + '|' + newsFold_(row.coquan);
    var linkKey = String(row.link || '').split(/[?#]/)[0].toLowerCase();
    if (seen[key] || (linkKey && seen[linkKey])) return;
    seen[key] = true;
    if (linkKey) seen[linkKey] = true;
    out.push(row);
  });
  return out;
}

function actionSearchDocs_(params) {
  var rawQuery = String((params && params.q) || '').trim();
  var query = newsFold_(rawQuery);
  var typeInfo = congbaoType_((params && params.type) || 'all');
  var range = String((params && params.range) || 'all').toLowerCase();
  var limit = Math.max(1, Math.min(50, parseInt((params && params.limit) || '20', 10) || 20));
  var pageSpecs = [];
  var addPages = function (path, expectedType, count) {
    for (var page = 1; page <= count; page++) {
      pageSpecs.push({ url: congbaoPageUrl_(path, page), expectedType: expectedType || '' });
    }
  };
  if (typeInfo) {
    addPages(typeInfo.path, typeInfo.label,
      query ? 8 : Math.min(5, Math.ceil(limit / 10)));
  } else if (query) {
    addPages('', '', 1);
    Object.keys(CONGBAO_TYPES_).forEach(function (key) {
      addPages(CONGBAO_TYPES_[key].path, CONGBAO_TYPES_[key].label, 2);
    });
  } else {
    // Latest page plus each type's first pages: latest-page pagination
    // is unverified, category pagination is.
    addPages('', '', 1);
    var perType = Math.max(1, Math.ceil(limit / 40));
    Object.keys(CONGBAO_TYPES_).forEach(function (key) {
      addPages(CONGBAO_TYPES_[key].path, CONGBAO_TYPES_[key].label, perType);
    });
  }
  var collected = congbaoCollect_(pageSpecs);
  if (!collected.rows.length) {
    newsError_('POLICY_SOURCE_UNAVAILABLE',
      'Chưa tải được văn bản từ Công báo Chính phủ (' +
      collected.failedPages.join('; ') + ').');
  }
  var cutoff = range === 'month' ? Date.now() - 30 * 86400000
    : range === 'year' ? Date.now() - 365 * 86400000 : 0;
  var tokens = query ? query.split(' ').filter(function (t) { return t; }) : [];
  var items = congbaoDedupeDocs_(collected.rows).filter(function (row) {
    if (typeInfo && newsFold_(row.loai) !== newsFold_(typeInfo.label)) return false;
    if (cutoff && Date.parse(row.date) < cutoff) return false;
    if (!tokens.length) return true;
    var haystack = ' ' + newsFold_(
      row.so + ' ' + row.title + ' ' + row.coquan + ' ' + row.loai) + ' ';
    return tokens.every(function (token) { return haystack.indexOf(token) >= 0; });
  });
  var queryCompact = query.replace(/\s+/g, '');
  items.sort(function (a, b) {
    var aExact = queryCompact &&
      newsFold_(a.so).replace(/\s+/g, '') === queryCompact ? 1 : 0;
    var bExact = queryCompact &&
      newsFold_(b.so).replace(/\s+/g, '') === queryCompact ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return Date.parse(b.date) - Date.parse(a.date);
  });
  return {
    ok: true, environment: 'test', fetchedAt: new Date().toISOString(),
    sourcesFailed: collected.failedPages.length ? ['congbao'] : [],
    sourceErrors: collected.failedPages.length
      ? { congbao: collected.failedPages.join('; ') } : {},
    archiveSearchUrl: congbaoArchiveUrl_(rawQuery, typeInfo),
    items: items.slice(0, limit)
  };
}
/* ===== WP-04 DISC-02 NEWS END ===== */

function systemHealth_(){
  const base = ensureTables_();
  const users = listAllUsers_();
  const militia = users.filter(isMilitiaUser_);
  return {ok:true,environment:'test',service:'auth',app:'PTKV3_AUTH',build:WP06_VERIFY_BUILD_,version:WP06_VERIFY_BUILD_,militiaBuild:MILITIA_BUILD_,verifyActions:WP06_VERIFY_ACTIONS_,time:nowISO(),
    units:CANONICAL_UNITS_,villages:VILLAGE_CATALOG_.length,categories:MILITIA_CATEGORIES_.length,
    standingMilitiaPlan:{categoryCode:'standing_militia',statusLabel:'Dự kiến thành lập 1 tiểu đội năm 2027, chưa có danh sách',currentStrength:users.filter(function(u){return normalizeMilitiaCategory_(u.militiaCategory)==='standing_militia';}).length,positions:['Tiểu đội trưởng','Tiểu đội phó','Chiến sĩ']},
    roles:['admin','political_officer','instructor','leader','member'],
    actions:['register','login','me','change_password','admin_list_users','admin_set_role','admin_set_status',
      'admin_set_unit','admin_list_audit','admin_list_villages','admin_rename_village','admin_list_militia',
      'admin_bulk_create_militia','admin_militia_import_preview','admin_set_militia_profile','admin_reset_password','admin_militia_report',
      'assessment_questions_list','assessment_question_upsert','assessment_question_transition','assessment_exam_upsert','assessment_exam_approve','assessment_exam_publish','assessment_exam_archive','assessment_exams','assessment_exam_detail','assessment_exam_start','assessment_exam_save_draft','assessment_submit','assessment_results','assessment_review','assessment_check_answer','ai_verified_context','ai_document_index_get','ai_document_index_put','listBanks','questions','submit','submitResult','results','myResults','leaderboard','remedial_assign','remediation_comparison','achievement_candidates','achievement_propose','achievement_decision','achievement_mine','achievement_published','achievement_stats','centralized_create','centralized_sessions','centralized_transition','centralized_register','centralized_attendance','centralized_makeup','centralized_report','admin_assign_militia','my_assignments','admin_assignment_report','admin_assignment_decision','assignment_progress','admin_confirm_handover','interactive_answer','interactive_aggregate','spaced_review_answer','lesson_file_upload','lesson_file_download','ai_lesson_content','quality_records_list','quality_record_upsert','quality_records_migrate','quality_records_rollback','organization_tree','organization_search','organization_resolve','organization_alias_list','organization_alias_add','organization_merge','organization_members','organization_stats','admin_migrate_user_organizations','persistence.health','analytics.health','listNews','searchDocs','ping','wp06.verify.seedPagination','wp06.verify.backupRestoreRollback','wp06.verify.realBackupRestore']};
}
function installMilitiaForce(){
  const health = systemHealth_();
  Logger.log(JSON.stringify(health));
  return health;
}
function backupBeforeMilitiaImport(){
  const ss = getOrCreateSpreadsheet_();
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
  const copy = DriveApp.getFileById(ss.getId()).makeCopy(CONFIG.SPREADSHEET_NAME + '_BACKUP_' + stamp);
  Logger.log('Đã sao lưu bảng dữ liệu: ' + copy.getName());
  return copy.getName();
}
function preflightMilitiaImport(){
  ensureTables_();
  const users = listAllUsers_();
  const seen = {}, duplicates = [];
  users.forEach(function(u){
    if (!u.username) return;
    if (seen[u.username]) duplicates.push(u.username);
    seen[u.username] = true;
  });
  const report = militiaReport_();
  const result = {ok:duplicates.length === 0,build:MILITIA_BUILD_,totalUsers:users.length,
    militiaTotal:report.total,byCategory:report.byCategory,duplicateUsernames:duplicates,
    villages:report.matrix.map(function(r){ return {code:r.villageCode,name:r.villageName,total:r.total}; })};
  Logger.log(JSON.stringify(result));
  return result;
}
function grantMilitiaScopeByUsername(username){
  const target = findUserByIdOrUsername_(username);
  if (!target) throw new Error('Không tìm thấy tài khoản: ' + username);
  const scopes = target.managementScopes || [];
  if (scopes.indexOf('militia_yen_the') < 0) scopes.push('militia_yen_the');
  setUserFields_(target.rowIndex, {managementScopes:JSON.stringify(scopes)});
  auditLog({user:{id:'owner',username:'apps-script-owner'},event:'grant_militia_scope',
    detail:{username:target.username,scope:'militia_yen_the'},ip:'',ua:'Apps Script editor'});
  Logger.log('Đã cấp phạm vi quản lý dân quân cho: ' + target.username);
  return target.username;
}
function doGet(e){
  const action = String(e && e.parameter && e.parameter.action || '').toLowerCase();
  if (action === 'ping') return j(wp06VerifyPing_());
  if (action === 'system.health' || action === 'militia.health' || (e.parameter && e.parameter.health === '1')) {
    return j(systemHealth_());
  }
  if (action === 'listnews' || action === 'searchdocs') {
    try {
      return j(action === 'listnews' ? actionListNews_(e.parameter || {}) : actionSearchDocs_(e.parameter || {}));
    } catch (err) {
      const message = String(err && err.message || err);
      return j({ok:false, code:errorCodeForMessage_(message), action:action, error:message});
    }
  }
  return doGetLegacy_(e);
}
function errorCodeForMessage_(message){
  const prefix = String(message || '').match(/^([A-Z][A-Z0-9_]{2,})(?::|\b)/);
  if (prefix) return prefix[1];
  const text = foldText_(message || '');
  if (text.indexOf('phien dang nhap') >= 0 || text.indexOf('het han') >= 0) return 'SESSION_EXPIRED';
  if (text.indexOf('khong du quyen') >= 0 || text.indexOf('chi admin') >= 0 || text.indexOf('pham vi quan ly') >= 0 || text.indexOf('chua doi mat khau') >= 0 || text.indexOf('can doi mat khau') >= 0) return 'FORBIDDEN';
  if (text.indexOf('hanh dong khong duoc ho tro') >= 0) return 'UNSUPPORTED_ACTION';
  if (text.indexOf('chua duoc phe duyet') >= 0 || text.indexOf('dang bi khoa') >= 0) return 'ACCOUNT_NOT_ACTIVE';
  return 'SERVER_ERROR';
}
function doPost(e){
  const body = parseBody_(e);
  const action = String((e && e.parameter && e.parameter.action) || body.action || '').toLowerCase();
  const ip = e && e.parameter ? e.parameter.ip || '' : '';
  const ua = e && e.parameter ? e.parameter.ua || '' : '';
  try {
    if (action === 'register') return actionRegister_(body, ip, ua);
    if (action === 'login') return actionLogin_(body, ip, ua);
    if (action === 'me') return actionMe_(body);
    if (action === 'change_password') return actionChangePassword_(body, ip, ua);
    if (action === 'admin_list_users') return actionAdminListUsers_(body);
    if (action === 'admin_set_role') return actionAdminSetRole_(body, ip, ua);
    if (action === 'admin_set_status') return actionAdminSetStatus_(body, ip, ua);
    if (action === 'admin_set_unit') return actionAdminSetUnit_(body, ip, ua);
    if (action === 'admin_list_audit') return actionAdminListAudit_(body);
    if (action === 'admin_reset_password') return actionAdminResetPassword_(body, ip, ua);
    if (action === 'admin_confirm_handover') return actionAdminConfirmHandover_(body, ip, ua);
    if (action === 'admin_list_villages') return actionAdminListVillages_(body);
    if (action === 'admin_rename_village') return actionAdminRenameVillage_(body, ip, ua);
    if (action === 'admin_list_militia') return actionAdminListMilitia_(body);
    if (action === 'admin_bulk_create_militia' || action === 'admin_militia_import_preview') {
      if (action === 'admin_militia_import_preview') body.dryRun = true;
      return actionAdminBulkCreateMilitia_(body, ip, ua);
    }
    if (action === 'admin_set_militia_profile') return actionAdminSetMilitiaProfile_(body, ip, ua);
    if (action === 'admin_militia_report') return actionAdminMilitiaReport_(body);
    if (action === 'admin_assign_militia') return actionAdminAssignMilitia_(body, ip, ua);
    if (action === 'my_assignments') return actionMyAssignments_(body);
    if (action === 'admin_assignment_report') return actionAdminAssignmentReport_(body);
    if (action === 'admin_assignment_decision') return actionAdminAssignmentDecision_(body, ip, ua);
    if (action === 'assignment_progress') return actionAssignmentProgress_(body);
    if (action === 'assessment_questions_list') return actionAssessmentQuestionsList_(body);
    if (action === 'assessment_question_upsert') return actionAssessmentQuestionUpsert_(body);
    if (action === 'assessment_question_transition') return actionAssessmentQuestionTransition_(body);
    if (action === 'assessment_exam_upsert') return actionAssessmentExamUpsert_(body);
    if (action === 'assessment_exam_approve') return actionAssessmentExamTransition_(body,'approved');
    if (action === 'assessment_exam_publish') return actionAssessmentExamTransition_(body,'published');
    if (action === 'assessment_exam_archive') return actionAssessmentExamTransition_(body,'archived');
    if (action === 'assessment_exams') return actionAssessmentExams_(body);
    if (action === 'assessment_exam_detail') return actionAssessmentExamDetail_(body);
    if (action === 'assessment_exam_start') return actionAssessmentExamStart_(body);
    if (action === 'assessment_exam_save_draft') return actionAssessmentExamSaveDraft_(body);
    if (action === 'assessment_submit') return actionAssessmentSubmit_(body);
    if (action === 'assessment_results') return actionAssessmentResults_(body);
    if (action === 'assessment_review') return actionAssessmentReview_(body);
    if (action === 'assessment_check_answer') return actionAssessmentCheckAnswer_(body);
    if (action === 'ai_verified_context') return actionAiVerifiedContext_(body);
    if (action === 'ai_document_index_get') return actionAiDocumentIndexGet_(body);
    if (action === 'ai_document_index_put') return actionAiDocumentIndexPut_(body);
    if (action === 'listbanks') return qbLegacyBanks_(body, body.mode==='mock'||body.folderId?'mock':'official');
    if (action === 'questions') return qbLegacyQuestions_(body, body.mode==='mock'?'mock':'official');
    if (action === 'submit') return qbLegacySubmit_(body,'official');
    if (action === 'submitresult') return qbLegacySubmit_(body,'mock');
    if (action === 'results') return qbLegacyResults_(body,'official');
    if (action === 'myresults') return qbLegacyResults_(body,'mock');
    if (action === 'leaderboard') return qbLegacyLeaderboard_(body, body.mode==='mock'?'mock':'official');
    if (action === 'ping') return j(wp06VerifyPing_());
    if (action === 'wp06.verify.seedpagination') return actionWp06VerifySeedPagination_(body, ip, ua);
    if (action === 'wp06.verify.backuprestorerollback') return actionWp06VerifyBackupRestoreRollback_(body, ip, ua);
    if (action === 'wp06.verify.realbackuprestore') return j(wp06RealBackup_(body));
    if (action === 'remedial_assign') return actionRemedialAssign_(body, ip, ua);
    if (action === 'remediation_comparison') return actionRemediationComparison_(body);
    if (action === 'achievement_candidates') return actionAchievementCandidates_(body);
    if (action === 'achievement_propose') return actionAchievementPropose_(body, ip, ua);
    if (action === 'achievement_decision') return actionAchievementDecision_(body, ip, ua);
    if (action === 'achievement_mine') return actionAchievementMine_(body);
    if (action === 'achievement_published') return actionAchievementPublished_(body);
    if (action === 'achievement_stats') return actionAchievementStats_(body);
    if (action === 'centralized_create') return actionCentralizedCreate_(body);
    if (action === 'centralized_sessions') return actionCentralizedSessions_(body);
    if (action === 'centralized_transition') return actionCentralizedTransition_(body);
    if (action === 'centralized_register') return actionCentralizedRegister_(body);
    if (action === 'centralized_attendance') return actionCentralizedAttendance_(body);
    if (action === 'centralized_makeup') return actionCentralizedMakeup_(body);
    if (action === 'centralized_report') return actionCentralizedReport_(body);
    if (action === 'interactive_answer'){const l=LockService.getScriptLock();l.waitLock(45000);try{return actionInteractiveAnswer_(body);}finally{l.releaseLock();}}
    if (action === 'interactive_aggregate') return actionInteractiveAggregate_(body);
    if (action === 'spaced_review_answer'){const l=LockService.getScriptLock();l.waitLock(20000);try{return actionSpacedReviewAnswer_(body);}finally{l.releaseLock();}}
    if (action === 'lesson_file_upload') return actionLessonFileUpload_(body);
    if (action === 'lesson_file_download') return actionLessonFileDownload_(body);
    if (action === 'ai_lesson_content') return actionAiLessonContent_(body);
    if (action === 'quality_records_list') return actionQualityList_(body);
    if (action === 'quality_record_upsert') return actionQualityUpsert_(body, ip, ua);
    if (action === 'quality_records_migrate') return actionQualityMigrate_(body, ip, ua);
    if (action === 'quality_records_rollback') return actionQualityRollback_(body, ip, ua);
    if (ORGANIZATION_ACTIONS_.indexOf(action) >= 0) return actionOrganization_(action, body, ip, ua);
    if (action === 'system.health' || action === 'militia.health') return j(systemHealth_());
    return doPostLegacy_(e);
  } catch (err) {
    const message = String(err && err.message || err);
    return j({ok:false,code:errorCodeForMessage_(message),action:action,build:MILITIA_BUILD_,error:message});
  }
}




