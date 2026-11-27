/**
 * 名刺管理アプリ：Googleドライブの名刺フォルダを監視して、アプリに取り込む
 *
 * 【スクリプトプロパティ】（プロジェクトの設定 → スクリプト プロパティ）
 *   INBOX_FOLDER_ID … ScanSnapが名刺PDFを保存するフォルダのID（URLの folders/ の後ろ）
 *   INGEST_URL      … https://（VercelのURL）/api/ingest
 *   INGEST_SECRET   … setup() が自動で作ります（Vercel側にも同じ値を設定）
 *   WEBAPP_TOKEN    … setup() が自動で作ります（Vercel側にも同じ値を設定）
 *
 * 【初回】 INBOX_FOLDER_ID と INGEST_URL を設定 → setup() を実行
 */

const PROPS = PropertiesService.getScriptProperties();
const DONE_FOLDER = '処理済み';
const ERROR_FOLDER = 'エラー';
const MAX_RUN_MS = 4.5 * 60 * 1000; // GASの実行上限（6分）より前に切り上げる
const SETTLE_MS = 30 * 1000;        // 保存直後のファイルは次回に回す（ScanSnapの書き込み途中を避ける）

function cfg_(key) {
  const v = PROPS.getProperty(key);
  if (!v) throw new Error('スクリプトプロパティ ' + key + ' が未設定です');
  return v;
}

function subFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function randomToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

/** 初回に1回だけ実行：合言葉の作成、サブフォルダ作成、10分おきのトリガー登録 */
function setup() {
  ['INGEST_SECRET', 'WEBAPP_TOKEN'].forEach(function (k) {
    if (!PROPS.getProperty(k)) PROPS.setProperty(k, randomToken_());
  });
  const inbox = DriveApp.getFolderById(cfg_('INBOX_FOLDER_ID'));
  subFolder_(inbox, DONE_FOLDER);
  subFolder_(inbox, ERROR_FOLDER);
  cfg_('INGEST_URL');

  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'processInbox'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('processInbox').timeBased().everyMinutes(10).create();

  Logger.log('セットアップ完了。下の2つを Vercel の環境変数に設定してください。');
  Logger.log('INGEST_SECRET=' + PROPS.getProperty('INGEST_SECRET'));
  Logger.log('GAS_WEBAPP_TOKEN=' + PROPS.getProperty('WEBAPP_TOKEN'));
}

/** 名刺フォルダのPDFを順番にアプリへ送る（10分おきに自動実行） */
function processInbox() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { skipped: true }; // 別の実行が動いている
  try {
    const started = Date.now();
    const inbox = DriveApp.getFolderById(cfg_('INBOX_FOLDER_ID'));
    const done = subFolder_(inbox, DONE_FOLDER);
    const error = subFolder_(inbox, ERROR_FOLDER);

    const files = [];
    const it = inbox.getFiles();
    while (it.hasNext()) {
      const f = it.next();
      if (f.getMimeType() === MimeType.PDF) files.push(f);
    }
    files.sort(function (a, b) { return a.getDateCreated() - b.getDateCreated(); });

    let ok = 0, failed = 0;
    for (let i = 0; i < files.length; i++) {
      if (Date.now() - started > MAX_RUN_MS) break;
      const f = files[i];
      if (Date.now() - f.getDateCreated().getTime() < SETTLE_MS) continue;

      let res;
      try {
        res = UrlFetchApp.fetch(cfg_('INGEST_URL'), {
          method: 'post',
          contentType: 'application/json',
          headers: { 'x-ingest-secret': cfg_('INGEST_SECRET') },
          payload: JSON.stringify({
            fileId: f.getId(),
            fileName: f.getName(),
            createdAt: f.getDateCreated().toISOString(),
            pdfBase64: Utilities.base64Encode(f.getBlob().getBytes()),
          }),
          muteHttpExceptions: true,
        });
      } catch (e) {
        console.warn('通信エラー（次回に再試行）: ' + e);
        break;
      }

      const code = res.getResponseCode();
      if (code === 200) {
        f.moveTo(done);
        ok++;
      } else if (code === 400 || code === 422) {
        // 読み取り失敗などはアプリ側にログが残る。アプリの「再実行」で戻せる
        f.moveTo(error);
        failed++;
      } else {
        // 401（合言葉の不一致）や 5xx（一時的な障害）はファイルを残して次回に再試行
        console.warn('取り込みAPIエラー ' + code + ': ' + res.getContentText().slice(0, 300));
        break;
      }
    }
    if (ok || failed) console.log('取り込み 成功:' + ok + ' 失敗:' + failed);
    return { ok: ok, failed: failed };
  } finally {
    lock.releaseLock();
  }
}

/** アプリの「今すぐ取り込む」「再実行」から呼ばれる（Webアプリ） */
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (!p.token || p.token !== PROPS.getProperty('WEBAPP_TOKEN')) {
    return json_({ ok: false, error: 'unauthorized' });
  }
  try {
    if (p.action === 'retry') {
      if (!p.fileId) return json_({ ok: false, error: 'fileId がありません' });
      const inbox = DriveApp.getFolderById(cfg_('INBOX_FOLDER_ID'));
      DriveApp.getFileById(p.fileId).moveTo(inbox);
    } else if (p.action !== 'run') {
      return json_({ ok: false, error: 'invalid action' });
    }
    // 処理に時間がかかるので、すぐ返して裏で実行する
    ScriptApp.newTrigger('runOnce').timeBased().after(1000).create();
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function runOnce() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'runOnce'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  processInbox();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
