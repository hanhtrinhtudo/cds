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

const CONFIG = {
  SPREADSHEET_NAME: 'PTKV3_AUTH',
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
  quiz_attempts: ['AttemptID','UserID','QuizType','TopicID','StartedAt','SubmittedAt','Score','Correct','Wrong','Skip','Total','AnswersJSON','Status','Device','CreatedAt'],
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

function getOrCreateSpreadsheet_(){
  const savedId = SP.getProperty('SS_ID');
  if (savedId) {
    try { return SpreadsheetApp.openById(savedId); } catch (e) { /* recreated below */ }
  }

  const it = DriveApp.getFilesByName(CONFIG.SPREADSHEET_NAME);
  if (it.hasNext()) {
    const ss = SpreadsheetApp.open(it.next());
    SP.setProperty('SS_ID', ss.getId());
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


function materialQuestionsFromCatalog_(topicId){
  var fileId=String(topicId||'').replace(/^cds_material_/,'');
  var url='';
  try{url=String(SP.getProperty('MATERIAL_QUIZ_API_URL')||'').trim();}catch(e){}
  if(!url) url='';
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
  const attemptId = requireText_(payload.attemptId || payload.AttemptID, 'attemptId', 300);
  const quizType = validateEnum_(payload.quizType || payload.QuizType, QUIZ_TYPES_, 'quizType');
  const score = validateNumber_(payload.score, 'score', 0, 10);
  const correct = validateNumber_(payload.correct, 'correct', 0, null);
  const wrong = validateNumber_(payload.wrong, 'wrong', 0, null);
  const skip = validateNumber_(payload.skip || 0, 'skip', 0, null);
  const total = validateNumber_(payload.total, 'total', 0, null);
  if (correct + wrong + skip !== total) throw new Error('INVALID_ATTEMPT_COUNTS');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getOrCreateSheet_(PERSISTENCE_SHEETS_.quizAttempts);
    const existing = findRowByKey_(makeRowMap_(sheet), { AttemptID: attemptId });
    if (existing) {
      if (String(existing.UserID) !== user.id) throw new Error('ATTEMPT_ID_CONFLICT');
      return { ok: true, created: false, item: publicRow_(existing) };
    }
    const t = nowISO();
    const item = {
      AttemptID: attemptId,
      UserID: user.id,
      QuizType: quizType,
      TopicID: String(payload.topicId || ''),
      StartedAt: payload.startedAt || t,
      SubmittedAt: payload.submittedAt || t,
      Score: score,
      Correct: correct,
      Wrong: wrong,
      Skip: skip,
      Total: total,
      AnswersJSON: safeJsonStringify_(payload.answers || []),
      Status: 'submitted',
      Device: String(payload.device || '').slice(0, 200),
      CreatedAt: t
    };
    writeObjectRow_(sheet, null, item);
    return { ok: true, created: true, item };
  } finally {
    lock.releaseLock();
  }
}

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
        service: 'persistence',
        supportsPersistence: true,
        apiVersion: PERSISTENCE_API_VERSION_,
        schemaVersion: PERSISTENCE_SCHEMA_VERSION_,
        build: PERSISTENCE_BUILD_,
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
    return j({ ok: true, time: nowISO(), app: 'PTKV3_AUTH' });
  }

  if (e.parameter && e.parameter.status === '1') {
    return j({ ok: true, app: 'PTKV3_AUTH', counts: st.counts, createdOrFixed: st.createdOrFixed });
  }

  return j({ ok: true, message: 'PTKV3 AUTH API' });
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
function analyticsSheet_() {
  var sheet = getOrCreateSheet_(ANALYTICS_SHEET_);
  ensureHeaders_(sheet, ANALYTICS_HEADERS_);
  return sheet;
}
function analyticsRows_() {
  return makeRowMap_(analyticsSheet_()).rows;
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
function analyticsFilterRows_(rows, payload, adminMode) {
  var limit = analyticsLimit_(payload.limit, 100, adminMode ? 500 : 200);
  var unit = String(payload.unit || "").toLowerCase();
  var eventType = String(payload.eventType || "");
  var query = String(payload.query || "").toLowerCase();
  var userId = String(payload.userId || "");
  return rows
    .filter(function(row) { return analyticsEventMatchesRange_(row, payload.range || "7d"); })
    .filter(function(row) { return !unit || String(row.Unit || "").toLowerCase().indexOf(unit) >= 0; })
    .filter(function(row) { return !eventType || String(row.EventType || "") === eventType; })
    .filter(function(row) { return !userId || String(row.UserID || "") === userId; })
    .filter(function(row) {
      if (!query) return true;
      return [row.Username,row.FullName,row.Unit,row.ResourceTitle,row.EventType].join(" ").toLowerCase().indexOf(query) >= 0;
    })
    .sort(function(a,b) { return Date.parse(b.CreatedAt || "") - Date.parse(a.CreatedAt || ""); })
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
    service: "analytics",
    supportsAnalytics: true,
    apiVersion: ANALYTICS_API_VERSION_,
    schemaVersion: ANALYTICS_SCHEMA_VERSION_,
    build: ANALYTICS_BUILD_,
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
  var rows = analyticsFilterRows_(analyticsRows_(), Object.assign({}, payload, { userId: userId }), false);
  return { ok: true, items: rows };
}
function analyticsEventsAdminList_(user, payload) {
  analyticsAssertAdmin_(user);
  return { ok: true, items: analyticsFilterRows_(analyticsRows_(), payload, true) };
}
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
  var quizRows = rows.filter(function(r) { return r.EventType === "QUIZ_SUBMIT"; });
  var scoreRows = rows.filter(function(r) { return r.Score !== "" && isFinite(Number(r.Score)); });
  var averageScore = scoreRows.length ? Math.round(scoreRows.reduce(function(s,r){return s+Number(r.Score);},0) / scoreRows.length * 10) / 10 : 0;
  return {
    totalUsers: Object.keys(users).length,
    activeToday: Object.keys(todayRows.reduce(function(m,r){ if(r.UserID) m[r.UserID]=true; return m; }, {})).length,
    loggedInToday: todayRows.filter(function(r){return r.EventType === "LOGIN";}).length,
    learningToday: todayRows.filter(function(r){return ["OPEN_TOPIC","READ_PROGRESS","MARK_COMPLETE","QUIZ_SUBMIT"].indexOf(r.EventType)>=0;}).length,
    completedTopics: rows.filter(function(r){return r.EventType === "MARK_COMPLETE";}).length,
    quizSubmissions: quizRows.length,
    averageScore: averageScore,
    weakLearners: 0,
    units: Object.keys(units).map(function(k) {
      var u = units[k];
      return {
        unit: u.unit,
        users: Object.keys(u.usersMap).length,
        activeUsers: Object.keys(u.activeUsersMap).length,
        completionRate: u.usersMap ? Math.min(100, u.completed * 10) : 0,
        averageScore: u.scoreCount ? Math.round(u.scoreTotal / u.scoreCount * 10) / 10 : 0,
        peqiAverage: u.scoreCount ? Math.round(Math.min(100, (u.scoreTotal / u.scoreCount) * 10)) : 0
      };
    }),
    recentEvents: rows.slice(0, 20)
  };
}
function analyticsSummaryAdmin_(user, payload) {
  analyticsAssertAdmin_(user);
  return { ok: true, data: analyticsSummarize_(analyticsFilterRows_(analyticsRows_(), Object.assign({ limit: 500 }, payload), true)) };
}
function analyticsSummaryUser_(user, payload) {
  analyticsAssertAdmin_(user);
  var rows = analyticsFilterRows_(analyticsRows_(), { userId: payload.userId, range: payload.range || "30d", limit: 500 }, true);
  return { ok: true, data: analyticsSummarize_(rows) };
}
function analyticsSummaryUnit_(user, payload) {
  analyticsAssertAdmin_(user);
  var rows = analyticsFilterRows_(analyticsRows_(), { unit: payload.unit, range: payload.range || "30d", limit: 500 }, true);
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
  var rows = analyticsFilterRows_(analyticsRows_(), { userId: payload.userId, range: payload.range || "30d", limit: 500 }, true);
  return { ok: true, data: analyticsPeqiFromRows_(rows) };
}
function analyticsPeqiUnit_(user, payload) {
  analyticsAssertAdmin_(user);
  var rows = analyticsFilterRows_(analyticsRows_(), { unit: payload.unit, range: payload.range || "30d", limit: 500 }, true);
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
 * VAN HANH THAT: DON VI CHUAN + DAN QUAN BAN CHQS XA YEN THE
 * ============================================================ */
const ORGANIZATION_TREE_=[{organizationId:'ORG_QK1',parentOrganizationId:'',level:1,path:'ORG_QK1',canonicalName:'Quân khu 1'},{organizationId:'ORG_BCHQS_BN',parentOrganizationId:'ORG_QK1',level:2,path:'ORG_QK1/ORG_BCHQS_BN',canonicalName:'Bộ CHQS thành phố Bắc Ninh'},{organizationId:'ORG_YENTHE',parentOrganizationId:'ORG_BCHQS_BN',level:3,path:'ORG_QK1/ORG_BCHQS_BN/ORG_YENTHE',canonicalName:'Ban CHQS xã Yên Thế'},{organizationId:'ORG_PTKV3',parentOrganizationId:'ORG_BCHQS_BN',level:3,path:'ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3',canonicalName:'Ban Chỉ huy PTKV3'}];
const MILITIA_BUILD_ = '2026-12-23-phase01-remediation03-v5-role-leader';
const CANONICAL_UNITS_ = ['Phòng Tham mưu','Phòng Chính trị','Phòng HC-KT','Ban CHQS xã Yên Thế'];
const MILITIA_SCOPES_ = ['militia_yen_the','ban_chqs_yen_the'];
const USER_EXTRA_HEADERS_ = ['email','phone','birthYear','villageId','villageName','militiaCategory','forceStatus','position','joinedForceAt','note','mustChangePassword','passwordChangedAt','managementScopes','forceHistory','activationStatus','handoverConfirmedAt','handoverConfirmedBy','activationExpiresAt','activationCodeHash','activationCodeSalt'];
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
    forceStatus:user.forceStatus || '', position:user.position || '',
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
  if (user.mustChangePassword && user.activationExpiresAt && new Date(user.activationExpiresAt).getTime() < Date.now())
    return j({ok:false,code:'ACTIVATION_EXPIRED',error:'Thời hạn kích hoạt đã hết; liên hệ quản trị viên xác nhận bàn giao lại.'});
  if (user.mustChangePassword && !verifyPasswordHash_(String(body.activationCode || ''), user.activationCodeSalt, user.activationCodeHash)) {
    recordLoginFailure_(login);
    auditLog({user:{username:login},event:'activation_code_fail',detail:{},ip:ip,ua:ua});
    return j({ok:false,code:'ACTIVATION_CODE_INVALID',error:'Mã kích hoạt bàn giao không đúng.'});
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
  if (user.mustChangePassword && user.activationExpiresAt && new Date(user.activationExpiresAt).getTime() < Date.now()) throw new Error('ACTIVATION_EXPIRED: Thời hạn kích hoạt đã hết.');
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
  if (sheet.getLastRow() < 2) return j({ok:true,events:[]});
  const rows = Math.min(sheet.getLastRow(), 1000);
  const values = sheet.getRange(1,1,rows,sheet.getLastColumn()).getValues();
  const h = values[0];
  const ix = {t:h.indexOf('Thời điểm'),uid:h.indexOf('UserID'),acc:h.indexOf('Tài khoản'),ev:h.indexOf('Sự kiện'),det:h.indexOf('Chi tiết JSON')};
  const events = values.slice(1).map(function(r){
    return {time:r[ix.t],userId:r[ix.uid],username:r[ix.acc],event:r[ix.ev],detail:r[ix.det]};
  });
  return j({ok:true,events:events});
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
      averageScore:item.scoreCount ? Math.round(item.scoreTotal / item.scoreCount * 10) / 10 : 0};
  });
  return {total:users.length,villageTotal:matrix.reduce(function(sum,row){return sum+row.total;},0),noVillageTotal:users.filter(function(u){return !u.villageId;}).length,byCategory:byCategory,byStatus:byStatus,matrix:matrix,
    categories:MILITIA_CATEGORIES_,villages:villageCatalogPublic_()};
}
function actionAdminMilitiaReport_(body){
  requireMilitiaScope_(body.token);
  return j({ok:true,report:militiaReport_()});
}
/* ===== WP-03 batch2 ASSIGN+SES guards (mirror src/utils/assignSessionGuards.ts) ===== */
// WP-03 B2 stats mirror: centralized-session subsystem is not yet ported to
// Production source; these pure helpers are synced verbatim from TEST so the
// port cannot reintroduce cancelled-session personnel into actual stats.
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
    var lesson=published[0],planId=txt(lesson.payload&&lesson.payload.planId);
    if(!planId)fail('PLAN_REQUIRED','Bài giảng chưa truy vết kế hoạch.');
    if(txt(input.planId)&&txt(input.planId)!==planId)fail('PLAN_LESSON_MISMATCH','Bài giảng không thuộc kế hoạch đã chọn.');
    var plan=records.filter(function(r){return r&&r.type==='plan'&&r.id===planId;})[0];
    if(!plan)fail('PLAN_NOT_FOUND','Không tìm thấy kế hoạch của bài giảng.');
    if(['approved','active'].indexOf(plan.status)<0)fail('PLAN_NOT_APPROVED','Chỉ giao/tổ chức theo kế hoạch đã phê duyệt hoặc đang thực hiện.');
    var actorUnit=txt(actor.organizationName||actor.unit);
    if(actor.role!=='admin'&&actorUnit&&txt(plan.unit)&&actorUnit!==txt(plan.unit))fail('PLAN_OUT_OF_SCOPE','Kế hoạch không thuộc đơn vị của người giao/tổ chức.');
    if(txt(lesson.unit)&&txt(plan.unit)&&txt(lesson.unit)!==txt(plan.unit))fail('PLAN_LESSON_MISMATCH','Bài giảng và kế hoạch khác đơn vị.');
    return{planId:planId,planVersion:txt((plan.payload&&plan.payload.versionLabel)||plan.version||''),planStatus:plan.status,lessonId:lesson.id,lessonVersion:txt((lesson.payload&&lesson.payload.versionLabel)||lesson.version||''),lessonTitle:txt(lesson.payload&&lesson.payload.title),topicId:txt(lesson.payload&&lesson.payload.topicId)||lesson.id,planStartsAt:txt(plan.payload&&plan.payload.startsAt),planEndsAt:txt(plan.payload&&plan.payload.endsAt)};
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
    var pe=tr&&tr.planEndsAt?tm(tr.planEndsAt):NaN;
    if(isFinite(pe)&&d>pe)fail('DEADLINE_OUTSIDE_PLAN','Hạn hoàn thành vượt thời gian kế hoạch đã phê duyệt.');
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
    var tr2;try{tr2=trace();}catch(e){if(String(e&&e.message||e).indexOf('LESSON_NOT_FOUND')===0&&!txt(input.lessonId)&&!txt(input.planId)&&txt(input.topicId||input.targetId))tr2={planId:'',planVersion:'',planStatus:'legacy',lessonId:'',lessonVersion:'',lessonTitle:'',topicId:txt(input.topicId||input.targetId),planStartsAt:'',planEndsAt:''};else throw e;}var ps=tr2.planStartsAt?tm(tr2.planStartsAt):NaN,pe2=tr2.planEndsAt?tm(tr2.planEndsAt):NaN;
    if((isFinite(ps)&&starts<ps)||(isFinite(pe2)&&ends>pe2))fail('SESSION_OUTSIDE_PLAN','Thời gian buổi học ngoài thời gian kế hoạch đã phê duyệt.');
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
      input={lessonId:s.lessonId,topicId:s.topicId,planId:s.planId};try{trace();}catch(e){if(!(String(e&&e.message||e).indexOf('LESSON_NOT_FOUND')===0&&!txt(s.lessonId)&&!txt(s.planId)&&txt(s.topicId)))throw e;}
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
  const createdParts=recipients.length; /* Production source has no LearningAssignmentParticipants yet (WP03 defect). */
  auditLog({user:actor,event:'admin_assign_militia',detail:{assignmentId:id,targetType:targetType,targetId:targetId,
    scope:scope,scopeLabel:String(village?village.id:'')+' · '+category,villageId:village ? village.id : '',militiaCategory:category,recipientCount:createdParts,subjectIds:recipients.map(function(u){return u.id;}),topicId:targetId,operationId:operationId,planId:trace?trace.planId:'',planVersion:trace?trace.planVersion:'',lessonId:trace?trace.lessonId:'',lessonVersion:trace?trace.lessonVersion:'',assignedBy:actor.id,deadline:deadline},ip:ip,ua:ua});
  return j({ok:true,assignmentId:id,recipientCount:createdParts,assignedCount:createdParts,eligibleCount:recipients.length,operationId:operationId,planId:trace?trace.planId:'',planVersion:trace?trace.planVersion:'',lessonId:trace?trace.lessonId:'',lessonVersion:trace?trace.lessonVersion:'',assignedBy:actor.id,message:'Đã giao cho ' + createdParts + ' đồng chí.'});
  }finally{lock.releaseLock();}
}


function actionAdminConfirmHandover_(body, ip, ua){
  const actor = requireAdminActor_(body.token, true);
  const target = findUserByIdOrUsername_(body.id || body.userId || body.username);
  if (!target) throw new Error('Không tìm thấy tài khoản.');
  if (isMilitiaUser_(target) && !canManageMilitiaForce_(actor)) throw new Error('Không có phạm vi xác nhận bàn giao lực lượng này.');
  if (!isMilitiaUser_(target) && actor.role !== 'admin') throw new Error('Chỉ admin hệ thống mới xác nhận bàn giao tài khoản này.');
  if (!target.mustChangePassword) throw new Error('Tài khoản đã kích hoạt/đổi mật khẩu, không cần xác nhận bàn giao.');
  if (body.identityVerified !== true) throw new Error('Cần xác minh đúng người sử dụng khi bàn giao trực tiếp.');
  const now = new Date(), expires = new Date(now.getTime() + 72*60*60*1000);
  const activationCode = String(10000000 + (parseInt(sha256Hex(Utilities.getUuid() + Utilities.getUuid()).slice(0,8),16) % 90000000));
  const codeSalt = newSalt_();
  setUserFields_(target.rowIndex,{activationStatus:'ready',handoverConfirmedAt:now.toISOString(),handoverConfirmedBy:actor.id,activationExpiresAt:expires.toISOString(),activationCodeHash:hashPassword_(activationCode,codeSalt),activationCodeSalt:codeSalt});
  auditLog({user:actor,event:'admin_confirm_handover',detail:{username:target.username,activationExpiresAt:expires.toISOString()},ip:ip,ua:ua});
  return j({ok:true,message:'Đã xác nhận bàn giao; giao mã kích hoạt một lần trực tiếp cho đúng người sử dụng.',activationCode:activationCode,user:publicUser_(getUserById(target.id),false)});
}

/* ===== Education quality records: backend SSOT (Phase 01 R03) ===== */
const QUALITY_SHEET_ = 'education_quality_records';
const QUALITY_HEADERS_ = ['id','record_type','learner_id','unit','village_id','militia_category','created_by','assigned_to','status','payload_json','version','migration_batch_id','imported','created_at','updated_at','deleted_at'];
const QUALITY_TYPES_ = ['reflection','remediation','assessment','effectiveness','recognition','plan','lesson'];
const QUALITY_FIELDS_ = {
  reflection:['userId','userName','topicId','topicTitle','topicVersion','situationResponse','commitment','createdAt','assignmentId','sessionId','status','reviewNote','reviewComment','reviewedBy','reviewedAt','submittedAt','history'],
  remediation:['learnerId','learnerName','topicId','topicTitle','reason','action','dueDate','status','createdBy','createdAt','updatedAt'],
  assessment:['learnerId','learnerName','period','mission','evidence','assessorName','createdAt'],
  effectiveness:['cohort','phase','measuredAt','completionRate','knowledgeScore','missionScore','note','createdBy'],
  recognition:['nomineeId','nomineeName','category','evidence','status','proposedBy','createdAt'],
  plan:['title','basis','startsAt','endsAt','audience','program','approver','evidenceRef','planId','history'],
  lesson:['reviewNote','history','title','planId','topicId','reflectionRequired','reflectionReviewRequired','quizRequired','source','instructor','versionLabel','reviewQuestions','lessonsLearned','contentRef','content','assignmentId','objective','contentMethod','fileId','fileName','fileMime','fileSize','fileExt','fileUploadedAt','fileUploadedBy','previousFiles']
};
const QUALITY_STATUSES_ = {reflection:['submitted','reviewed','returned'],remediation:['planned','in_progress','retest','completed'],assessment:['recorded'],effectiveness:['baseline','follow_up'],recognition:['proposed','approved','announced'],plan:['draft','registered','approved','active','closed'],lesson:['draft','submitted','approved','published','retired']};
const QUALITY_CREATION_STATUSES_={plan:['draft','registered','approved','active'],lesson:['draft','submitted','approved']};
const QUALITY_TRANSITIONS_={plan:{draft:['registered'],registered:['approved'],approved:['active'],active:['closed'],closed:[]},lesson:{draft:['submitted'],submitted:['approved','draft'],approved:['published'],published:['retired'],retired:[]}};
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
  if(r.type==='lesson'&&r.status==='published'&&qualitySameUnit_(actor,r))return true;
  if(r.type==='plan'&&['approved','active'].indexOf(r.status)>=0&&qualitySameUnit_(actor,r))return true;
  if(r.type==='recognition')return qualityIsManager_(actor)&&qualitySameUnit_(actor,r);
  return qualityIsManager_(actor)&&qualitySameUnit_(actor,r);
}
function qualityNormalize_(actor,input,existing,backendOrigin){
  const type=String(input&&input.type||''); if(QUALITY_TYPES_.indexOf(type)<0)throw new Error('Loại hồ sơ không hợp lệ.');
  const raw=input.payload||input,payload={};
  if(type==='reflection'){const owner=(existing&&existing.learnerId)||actor.id;const declared=[input.learnerId,raw.userId].filter(Boolean);if(declared.some(function(id){return String(id)!==String(owner);}))throw new Error('FORBIDDEN: Không được ghi bài thu hoạch dưới danh nghĩa người học khác.');}
  QUALITY_FIELDS_[type].forEach(function(f){if(raw[f]!==undefined)payload[f]=typeof raw[f]==='number'?raw[f]:String(raw[f]||'').trim().slice(0,f==='previousFiles'?100000:4000);});
  const required={reflection:['topicId','situationResponse','commitment'],remediation:['learnerId','topicId','reason','action','dueDate'],assessment:['learnerId','period','evidence'],effectiveness:['cohort','phase','measuredAt'],recognition:['nomineeId','nomineeName','category','evidence'],plan:['title','basis','approver'],lesson:['title','planId','source']}[type];
  required.forEach(function(f){if(!String(payload[f]||'').trim())throw new Error('Thiếu trường bắt buộc: '+f);});
  if(type==='assessment')['mission'].forEach(function(f){const n=Number(raw[f]);if(!isFinite(n)||n<1||n>5)throw new Error('Điểm '+f+' phải từ 1 đến 5.');payload[f]=n;});
  let learnerId=String(input.learnerId||payload.learnerId||payload.userId||payload.nomineeId||'');
  if(['remediation','assessment','recognition'].indexOf(type)>=0&&!learnerId)throw new Error('MISSING_SUBJECT_ID: Hồ sơ bắt buộc có ID đối tượng hợp lệ.');
  if(type==='reflection'){if(existing&&qualityIsManager_(actor)){learnerId=existing.learnerId;payload.userId=existing.learnerId;payload.userName=(existing.payload&&existing.payload.userName)||payload.userName||existing.learnerId;payload.reviewedBy=actor.id;payload.reviewedAt=nowISO();}else{learnerId=actor.id;payload.userId=actor.id;payload.userName=actor.fullName||payload.userName||actor.id;}} if(['effectiveness','plan','lesson'].indexOf(type)>=0)learnerId='';
  let status=String(input.status||payload.status||'');
  if(type==='reflection'){status=(existing&&qualityIsManager_(actor)&&['reviewed','returned'].indexOf(status)>=0)?status:'submitted';let hist=[];try{hist=existing&&existing.payload.history?JSON.parse(existing.payload.history):[];}catch(e){}if(!Array.isArray(hist))hist=[];const changed=!existing||existing.status!==status||String(existing.payload.situationResponse||'')!==String(payload.situationResponse||'')||String(existing.payload.commitment||'')!==String(payload.commitment||'');if(changed)hist.push({action:status,at:nowISO(),by:actor.id,from:existing?existing.status:null,reviewNote:String(payload.reviewNote||payload.reviewComment||'')||undefined});payload.history=JSON.stringify(hist);payload.status=status;payload.submittedAt=status==='submitted'?nowISO():String(existing&&existing.payload.submittedAt||nowISO());if(payload.reviewComment&&!payload.reviewNote)payload.reviewNote=payload.reviewComment;} if(type==='assessment')status='recorded'; if(type==='effectiveness')status=String(payload.phase||'');
  if(QUALITY_STATUSES_[type].indexOf(status)<0)throw new Error('Trạng thái hồ sơ không hợp lệ.');
  const id=String(input.id||payload.id||'').trim(); if(!id)throw new Error('Thiếu mã bản ghi.');
  let subject=null;
  if(learnerId){subject=findUserByIdOrUsername_(learnerId);if(!subject)throw new Error('SUBJECT_NOT_FOUND: Đối tượng hồ sơ không tồn tại trong dữ liệu backend chính thức.');
    learnerId=subject.id;
    if(type==='remediation'||type==='assessment'){payload.learnerId=subject.id;payload.learnerName=subject.fullName;}
    if(type==='recognition'){payload.nomineeId=subject.id;payload.nomineeName=subject.fullName;}
  }
  if(type==='recognition')payload.proposedBy=existing&&existing.payload?existing.payload.proposedBy:actor.id;
  if(type==='remediation'||type==='effectiveness')payload.createdBy=existing&&existing.payload?existing.payload.createdBy:actor.id;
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
      throw new Error('PLAN_DUPLICATE: Đã có kế hoạch đang hiệu lực cùng tên, căn cứ và thời gian; hãy cập nhật kế hoạch hiện hữu.');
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
      if(!t(next.payload.instructor)||!t(next.payload.versionLabel)||!t(next.payload.objective)||!hasContent||(next.status==='published'&&!t(next.payload.reviewQuestions)))
        throw new Error('LESSON_INCOMPLETE: Bài giảng trình duyệt/phát hành phải có cán bộ giảng dạy, phiên bản, mục tiêu, nội dung/file đúng phương thức đã chọn; phát hành thêm câu hỏi củng cố.');
    }
    if(existing&&existing.status!==next.status&&[['submitted','approved'],['submitted','draft'],['approved','published'],['published','retired']].some(function(pair){return pair[0]===existing.status&&pair[1]===next.status;})){
      if(!authority)throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới phê duyệt, trả lại, phát hành hoặc lưu trữ bài giảng.');
      if(next.status==='draft'&&!t(next.payload.reviewNote))throw new Error('REVIEW_NOTE_REQUIRED: Trả lại bài giảng phải ghi nhận xét để bổ sung.');
      if(['approved','published'].indexOf(next.status)>=0&&actor.role!=='admin'&&actor.id===existing.createdBy)
        throw new Error('FORBIDDEN: Người soạn bài giảng không tự phê duyệt/phát hành bài của mình.');
    }
    if(!existing&&next.status==='approved'&&!authority)
      throw new Error('FORBIDDEN: Chỉ cấp có thẩm quyền mới ghi nhận bài giảng đã phê duyệt.');
    if(next.status!=='retired'&&t(next.payload.versionLabel)&&allRows.some(function(x){return x.type==='lesson'&&x.unit===next.unit&&x.status!=='retired'&&t(x.payload.planId)===planId&&norm(x.payload.title)===norm(next.payload.title)&&norm(x.payload.versionLabel)===norm(next.payload.versionLabel);}))
      throw new Error('LESSON_DUPLICATE: Đã có bài giảng cùng kế hoạch, tên và phiên bản; hãy cập nhật bản hiện hữu hoặc tạo phiên bản khác.');
    if(next.status==='published'&&allRows.some(function(x){return x.type==='lesson'&&x.status==='published'&&t(x.payload.planId)===planId&&norm(x.payload.title)===norm(next.payload.title);}))
      throw new Error('LESSON_VERSION_PUBLISHED: Đã có phiên bản bài giảng này đang phát hành; lưu trữ bản cũ trước khi phát hành bản mới.');
    if(existing&&['submitted','approved','published','retired'].indexOf(existing.status)>=0
      &&coreChanged(['title','planId','topicId','source','instructor','versionLabel','objective','content','contentRef','contentMethod','fileId','fileName','reviewQuestions']))
      throw new Error('LESSON_LOCKED: Bài giảng đã trình duyệt/phát hành không sửa nội dung tại chỗ; trả lại dự thảo hoặc tạo phiên bản mới.');
  }
  if(existing&&existing.status===next.status){next.payload.history=existing.payload.history;}
  else{var hist=[];try{hist=JSON.parse(String(existing&&existing.payload.history||'[]'));}catch(e){hist=[];}
    if(!Array.isArray(hist))hist=[];
    var entry={action:next.status,at:nowISO(),by:actor.id,from:existing?existing.status:null};
    if(t(next.payload.reviewNote))entry.reviewNote=t(next.payload.reviewNote);
    hist.push(entry);next.payload.history=JSON.stringify(hist);}
}
function qualityAssertWrite_(actor,next,existing){
  lessonFileAssertRecord_(actor,next,existing);
  if(existing&&(next.type!==existing.type||next.learnerId!==existing.learnerId||next.unit!==existing.unit||next.migrationBatchId!==existing.migrationBatchId||!!next.imported!==!!existing.imported||next.createdBy!==existing.createdBy))
    throw new Error('IMMUTABLE_FIELD: Không được thay đổi loại hồ sơ, đối tượng, đơn vị hoặc nguồn gốc bản ghi sau khi tạo.');
  if(existing&&!qualityCanRead_(actor,existing))throw new Error('Không đủ quyền truy cập bản ghi này.');
  if(next.type==='reflection'&&next.learnerId!==actor.id&&!(existing&&qualityIsManager_(actor)&&qualitySameUnit_(actor,next)&&['reviewed','returned'].indexOf(next.status)>=0))throw new Error('Không đủ quyền ghi thảo luận của người khác.'); if(existing&&existing.type==='reflection'&&next.status!==existing.status){const allowed={submitted:['reviewed','returned'],returned:['submitted'],reviewed:[]};if((allowed[existing.status]||[]).indexOf(next.status)<0)throw new Error('INVALID_TRANSITION: Chuyển trạng thái bài thu hoạch không hợp lệ.');if(next.status==='returned'&&!String(next.payload.reviewNote||'').trim())throw new Error('REVIEW_NOTE_REQUIRED: Trả lại phải ghi nhận xét.');}
  if(['remediation','assessment'].indexOf(next.type)>=0&&!(qualityIsManager_(actor)&&qualitySameUnit_(actor,next)))throw new Error('Không đủ quyền ghi hồ sơ trong phạm vi này.');
  if(['plan','lesson'].indexOf(next.type)>=0){
    if(!(qualityIsManager_(actor)&&qualitySameUnit_(actor,next)))throw new Error('Chỉ cán bộ quản lý trong phạm vi mới ghi hồ sơ này.');
    if(!existing&&QUALITY_CREATION_STATUSES_[next.type].indexOf(next.status)<0)throw new Error(next.type==='lesson'&&next.status==='published'?'LESSON_NOT_APPROVED: Bài giảng chỉ phát hành sau khi phê duyệt, không tạo trực tiếp ở trạng thái đã phát hành.':'INVALID_INITIAL_STATUS: Không tạo trực tiếp ở trạng thái '+next.status+'.');
    if(existing&&next.status!==existing.status&&((QUALITY_TRANSITIONS_[next.type]||{})[existing.status]||[]).indexOf(next.status)<0)throw new Error(next.type==='lesson'&&next.status==='published'?'LESSON_NOT_APPROVED: Bài giảng chỉ phát hành sau khi phê duyệt.':'INVALID_TRANSITION: Chuyển trạng thái '+next.type+' từ '+existing.status+' sang '+next.status+' không hợp lệ.');
    const allRows=qualityRows_().filter(function(r){return r.id!==next.id;});
    const planId=String(next.payload.planId||'');
    if(next.type==='lesson'){
      const plan=allRows.filter(function(r){return r.id===planId&&r.type==='plan';})[0];
      if(!plan||['approved','active'].indexOf(plan.status)<0||plan.unit!==next.unit)throw new Error('PLAN_NOT_APPROVED: planId phải tham chiếu kế hoạch đã phê duyệt cùng đơn vị.');
    }
    qualityPlanLessonAssert_(actor,next,existing,allRows);
  }
  if(next.type==='effectiveness'&&!(['admin','political_officer','leader'].indexOf(actor.role)>=0&&qualitySameUnit_(actor,next)))throw new Error('Không đủ quyền ghi mốc hiệu quả.');
  if(next.type==='recognition'){
    if(!qualitySameUnit_(actor,next)&&next.learnerId!==actor.id)throw new Error('Không đủ quyền đề xuất thi đua ngoài phạm vi đơn vị.');
    if(!existing&&next.status!=='proposed')throw new Error('Không đủ quyền phê duyệt đề xuất mới.');
    if(existing&&next.status!==existing.status){
      const allowed=(existing.status==='proposed'&&next.status==='approved')||(existing.status==='approved'&&next.status==='announced');
      if(!allowed)throw new Error('INVALID_TRANSITION: Chuyển trạng thái thi đua không hợp lệ.');
      if(!(['admin','political_officer','leader'].indexOf(actor.role)>=0&&qualitySameUnit_(actor,next)))throw new Error('Không đủ quyền phê duyệt/công bố thi đua.');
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
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const existing=qualityRows_(true).filter(function(r){return r.id===String(input&&input.id||'');})[0];
    if(existing&&existing.deletedAt)throw new Error('RECORD_DELETED: Bản ghi đã rollback/xóa mềm; không được tạo lại hoặc cập nhật cùng ID.');
    const next=qualityNormalize_(actor,input,existing);
    if(next.type==='reflection'&&!existing){const sameScope=function(r){return String(r.payload.assignmentId||'')===String(next.payload.assignmentId||'')&&String(r.payload.sessionId||'')===String(next.payload.sessionId||'');};const unscoped=function(r){return !String(r.payload.assignmentId||'')&&!String(r.payload.sessionId||'');};const exact=function(r){return String(r.payload.situationResponse||'')===String(next.payload.situationResponse||'')&&String(r.payload.commitment||'')===String(next.payload.commitment||'');};const dup=qualityRows_(false).filter(function(r){return r.type==='reflection'&&r.learnerId===next.learnerId&&String(r.payload.topicId||'')===String(next.payload.topicId||'')&&((sameScope(r)&&(r.status==='reviewed'||exact(r)))||((unscoped(r)||unscoped(next))&&exact(r)));})[0];if(dup)throw new Error('REFLECTION_DUPLICATE: Bài thu hoạch đã được ghi nhận; không tạo bản trùng.');}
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
  }finally{lock.releaseLock();}
}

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
const LESSON_FILE_ENV_='production';
const LESSON_FILE_FOLDER_NAME_='CDS_BAI_GIANG';
const LESSON_FILE_FOLDER_PROPERTY_='LESSON_FILE_FOLDER_ID_PRODUCTION';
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
  if(!inFolder||meta.kind!=='cds_lesson_file'||meta.environment!==LESSON_FILE_ENV_||String(meta.folderId||'')!==folder.getId())
    throw new Error('LESSON_FILE_FOLDER_MISMATCH: Tài liệu không thuộc thư mục '+LESSON_FILE_FOLDER_NAME_+' đã ghim của môi trường '+LESSON_FILE_ENV_+'; đã chặn để không mở nhầm môi trường.');
  return meta;
}
function lessonFilePrevious_(payload){
  let list=[];try{list=JSON.parse(String((payload&&payload.previousFiles)||'[]'));}catch(e){list=[];}
  return (Array.isArray(list)?list:[]).filter(function(v){return v&&String(v.fileId||'').trim();});
}
function lessonFileReferences_(fileId){
  return qualityRows_().filter(function(r){return r.type==='lesson'&&r.payload;}).map(function(r){
    if(String(r.payload.fileId||'')===fileId)return{record:r,current:true};
    if(lessonFilePrevious_(r.payload).some(function(v){return String(v.fileId)===fileId;}))return{record:r,current:false};
    return null;
  }).filter(Boolean);
}
function lessonFileCanDownload_(actor,refs,meta){
  const allowed=refs.some(function(ref){
    const record=ref.record;
    if(qualityIsManager_(actor)&&qualitySameUnit_(actor,record))return true;
    // Learners: current file of a published lesson in their own unit only.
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
/* FILE03/04 at record write: a lesson may only reference files stored in
 * this environment's pinned folder and unit, metadata is rewritten from the
 * stored file (client cannot spoof it), and replacing/removing the current
 * file always preserves it in previousFiles even if the client drops the
 * history. Called from qualityAssertWrite_ for lesson records. */
function lessonFileAssertRecord_(actor,next,existing){
  if(!next||next.type!=='lesson')return;
  const payload=next.payload||(next.payload={});
  const direct=String(payload.contentMethod||'')==='direct';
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
  if(next.status==='published'&&String(payload.contentMethod||'')==='upload'&&!currentId)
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
  payload.previousFiles=merged.length?JSON.stringify(merged):'';
  if(payload.previousFiles.length>90000)
    throw new Error('LESSON_FILE_HISTORY_TOO_LARGE: Lịch sử phiên bản file quá dài; không cắt ngắn lịch sử.');
}
/* WP03 FILE01-04 END */
function actionQualityList_(body){const actor=requireActor_(body.token);return j({ok:true,records:qualityRows_().filter(function(r){return qualityCanRead_(actor,r);})});}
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
      qualityAssertWrite_(actor,next,null);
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
    qualityRows_().filter(function(r){return r.imported&&r.migrationBatchId===batchId&&r.version===1&&qualitySameUnit_(actor,r);}).forEach(function(r){
      r.deletedAt=nowISO();r.updatedAt=nowISO();r.version++;qualityWriteRow_(r,r.rowIndex);rolledBack++;});
  }finally{lock.releaseLock();}
  auditLog({user:actor,event:'quality_records_rollback',detail:{batchId:batchId,rolledBack:rolledBack},ip:ip,ua:ua});
  return j({ok:true,batchId:batchId,rolledBack:rolledBack});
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
    if(body.bankStatus&&q.bankStatus!==qbBankStatus_(body.bankStatus))return false;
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
function qbTimeMs_(v){if(v instanceof Date)return v.getTime();var t=Date.parse(String(v||''));return isFinite(t)?t:NaN;}
function qbDateISO_(v){var t=qbTimeMs_(v);return isFinite(t)?new Date(t).toISOString():(v?String(v):'');}
function assessmentExamView_(r){
  return{id:String(r.ExamID),title:r.Title||'',description:r.Description||'',
    topicIds:qbParse_(r.TopicIDsJSON,[]),durationMinutes:Number(r.DurationMinutes)||0,
    questionCount:Number(r.QuestionCount)||0,assessmentType:r.AssessmentType==='mock'?'mock':'official',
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
function qbEligibleQuestions_(exam){
  var type=exam.AssessmentType==='mock'?'mock':'official';
  var topics=qbParse_(exam.TopicIDsJSON,[]).map(String);var seen={};
  return assessmentQuestions_(topics).filter(function(q){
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
  if((start&&isNaN(Date.parse(start)))||(end&&isNaN(Date.parse(end)))||(start&&end&&Date.parse(end)<=Date.parse(start)))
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
    var eligible=qbEligibleQuestions_(r);
    if(eligible.length<Number(r.QuestionCount))
      throw new Error('QUESTION_BANK_NOT_CONFIGURED: Ngân hàng câu hỏi đã công bố chưa đủ '+r.QuestionCount+' câu cho kỳ này (hiện '+eligible.length+').');
  }
  var changes={LifecycleStatus:next,UpdatedAt:nowISO()};
  if(next==='approved'){changes.ApprovedBy=actor.id;changes.ApprovedAt=nowISO();}
  if(next==='published')changes.PublishedAt=nowISO();
  updateObjectRow_(sh,r._rowNumber,r,changes);
  return j({ok:true,item:assessmentExamView_(Object.assign({},r,changes))});
}
function actionAssessmentExams_(body){
  var actor=requireActor_(body.token);var manager=qbIsManager_(actor);
  var items=assessmentExamRows_().filter(function(r){
    if(body.assessmentType&&(r.AssessmentType||'official')!==String(body.assessmentType))return false;
    return manager||(r.LifecycleStatus==='published'&&qbExamAudience_(r,actor));
  }).map(assessmentExamView_);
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
    return ['submitted','graded','reviewed'].indexOf(r.Status)>=0&&!r.RemediationAssignmentID;
  }))throw new Error('ALREADY_SUBMITTED: Đồng chí đã hoàn thành bài kiểm tra chính thức này.');
  if(remediationId&&attempts.some(function(r){
    return String(r.RemediationAssignmentID||'')===remediationId&&['submitted','graded','reviewed'].indexOf(r.Status)>=0;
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
  var eligible=qbEligibleQuestions_(exam);
  if(eligible.length<Number(exam.QuestionCount))
    throw new Error('QUESTION_BANK_NOT_CONFIGURED: Ngân hàng câu hỏi đã công bố chưa đủ cho đề đã công bố.');
  var snapshot=qbSnapshot_(eligible.slice(0,Number(exam.QuestionCount)));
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
  var questions=attempt?qbRedactSnapshot_(qbParse_(attempt.SnapshotJSON,[]))
    :qbRedactSnapshot_(qbSnapshot_(qbEligibleQuestions_(exam).slice(0,Number(exam.QuestionCount))));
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
  var items=qbResultRows_().filter(function(r){
    return(!type||(r.AssessmentType||'official')===type)&&
      (!body.examId||String(r.ExamID)===String(body.examId))&&
      (manager||String(r.UserID)===actor.id);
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
  var banks=assessmentExamRows_().filter(function(r){
    return(r.AssessmentType||'official')===type&&r.LifecycleStatus==='published'&&
      (qbIsManager_(actor)||qbExamAudience_(r,actor));
  }).map(function(r){
    var view=assessmentExamView_(r);
    var nowMs=Date.now(),startMs=qbTimeMs_(view.startDate),endMs=qbTimeMs_(view.endDate);
    var bankStatus=(isFinite(endMs)&&endMs<nowMs)?'closed':(isFinite(startMs)&&startMs>nowMs)?'upcoming':'open';
    return{bankId:view.id,title:view.title,folderId:'',mode:type==='mock'?'mock':'exam',
      status:bankStatus,statusLabel:bankStatus==='open'?'ĐANG MỞ':bankStatus==='upcoming'?'SẮP MỞ':'ĐÃ ĐÓNG',startAt:view.startDate,endAt:view.endDate,
      startAtLocal:view.startDate||'Không giới hạn',endAtLocal:view.endDate||'Không giới hạn',
      durationSec:view.durationMinutes*60,totalOverride:view.questionCount,
      questionCount:view.questionCount,targets:[],apiSource:type,allowReview:view.allowReview};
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


function systemHealth_(){
  const base = ensureTables_();
  const users = listAllUsers_();
  const militia = users.filter(isMilitiaUser_);
  return {ok:true,app:'PTKV3_AUTH',build:MILITIA_BUILD_,time:nowISO(),
    units:CANONICAL_UNITS_,villages:VILLAGE_CATALOG_.length,categories:MILITIA_CATEGORIES_.length,
    standingMilitiaPlan:{categoryCode:'standing_militia',statusLabel:'Dự kiến thành lập 1 tiểu đội năm 2027, chưa có danh sách',currentStrength:users.filter(function(u){return normalizeMilitiaCategory_(u.militiaCategory)==='standing_militia';}).length,positions:['Tiểu đội trưởng','Tiểu đội phó','Chiến sĩ']},
    roles:['admin','political_officer','instructor','leader','member'],
    actions:['register','login','me','change_password','admin_list_users','admin_set_role','admin_set_status',
      'admin_set_unit','admin_list_audit','admin_list_villages','admin_rename_village','admin_list_militia',
      'admin_bulk_create_militia','admin_militia_import_preview','admin_set_militia_profile','admin_reset_password','admin_militia_report',
      'admin_assign_militia','admin_confirm_handover','lesson_file_upload','lesson_file_download','assessment_questions_list','assessment_question_upsert','assessment_question_transition','assessment_exam_upsert','assessment_exam_approve','assessment_exam_publish','assessment_exam_archive','assessment_exams','assessment_exam_detail','assessment_exam_start','assessment_exam_save_draft','assessment_submit','assessment_results','assessment_review','assessment_check_answer','ai_verified_context','listBanks','questions','submit','submitResult','results','myResults','leaderboard','quality_records_list','quality_record_upsert','quality_records_migrate','quality_records_rollback','persistence.health','analytics.health']};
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
  if (action === 'system.health' || action === 'militia.health' || (e.parameter && e.parameter.health === '1')) {
    return j(systemHealth_());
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
    if (action === 'lesson_file_upload') return actionLessonFileUpload_(body);
    if (action === 'lesson_file_download') return actionLessonFileDownload_(body);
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
    if (action === 'listbanks') return qbLegacyBanks_(body, body.mode==='mock'||body.folderId?'mock':'official');
    if (action === 'questions') return qbLegacyQuestions_(body, body.mode==='mock'?'mock':'official');
    if (action === 'submit') return qbLegacySubmit_(body,'official');
    if (action === 'submitresult') return qbLegacySubmit_(body,'mock');
    if (action === 'results') return qbLegacyResults_(body,'official');
    if (action === 'myresults') return qbLegacyResults_(body,'mock');
    if (action === 'leaderboard') return qbLegacyLeaderboard_(body, body.mode==='mock'?'mock':'official');
    if (action === 'ping') return j({ok:true,service:'assessment-bank',time:nowISO()});
    if (action === 'quality_records_list') return actionQualityList_(body);
    if (action === 'quality_record_upsert') return actionQualityUpsert_(body, ip, ua);
    if (action === 'quality_records_migrate') return actionQualityMigrate_(body, ip, ua);
    if (action === 'quality_records_rollback') return actionQualityRollback_(body, ip, ua);
    if (action === 'system.health' || action === 'militia.health') return j(systemHealth_());
    return doPostLegacy_(e);
  } catch (err) {
    const message = String(err && err.message || err);
    return j({ok:false,code:errorCodeForMessage_(message),action:action,build:MILITIA_BUILD_,error:message});
  }
}




