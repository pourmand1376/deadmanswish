const STATE_KEY = 'STATE';
const SECRET_KEY = 'ADMIN_SECRET';
const DAY = 24 * 60 * 60 * 1000;
const MAX_CONTENT = 50000;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle("Dead Man's Wish");
}

// Only this entry point is exposed to the web client. Helpers ending in _ are private.
function request(action, data) {
  data = data || {};
  if (action === 'install') {
    authenticate_(data.secret);
    install_();
    return {message: 'Instance initialized.'};
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (action === 'public') return publicRelease_();
    const state = readState_();
    if (action === 'checkin') return checkin_(state, data.token);
    if (action === 'verify') return verify_(state, data.token);
    authenticate_(data.secret);
    if (action === 'status') return status_(state);
    if (action === 'save') return save_(state, data);
    if (action === 'preview') return {content: draft_(state)};
    if (action === 'import') return {content: importDocument_(data.documentId)};
    if (action === 'revoke') return revoke_(state);
    throw new Error('Unknown action.');
  } finally {
    lock.releaseLock();
  }
}

function properties_() {
  return PropertiesService.getScriptProperties();
}

function readState_() {
  const raw = properties_().getProperty(STATE_KEY);
  if (!raw) throw new Error('The owner has not installed this instance.');
  return JSON.parse(raw);
}

function writeState_(state) {
  properties_().setProperty(STATE_KEY, JSON.stringify(state));
}

function audit_(state, event) {
  state.audit = (state.audit || []).concat(new Date().toISOString() + ' ' + event).slice(-100);
}

function equal_(a, b) {
  a = String(a || '');
  b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function authenticate_(secret) {
  const expected = properties_().getProperty(SECRET_KEY);
  if (!expected || !secret || !equal_(secret, expected)) throw new Error('Authentication failed.');
}

function sign_(purpose, nonce) {
  const secret = properties_().getProperty(SECRET_KEY);
  if (!secret) throw new Error('Owner secret is missing.');
  const bytes = Utilities.computeHmacSha256Signature(purpose + ':' + nonce, secret);
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function link_(purpose, nonce) {
  const url = ScriptApp.getService().getUrl();
  if (!url || !/\/exec$/.test(url)) throw new Error('Deploy the web app before sending links.');
  return url + '#' + purpose + '=' + encodeURIComponent(sign_(purpose, nonce));
}

function draft_(state) {
  return state.draftId ? DriveApp.getFileById(state.draftId).getBlob().getDataAsString('UTF-8') : '';
}

function status_(state) {
  return {
    config: state.config,
    phase: state.phase,
    lastCheckin: state.lastCheckin,
    audit: state.audit,
    content: draft_(state),
    checkinLink: link_('checkin', state.checkinNonce)
  };
}

function email_(value, required) {
  value = String(value || '').trim();
  if ((!value && required) || (value && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value))) {
    throw new Error('Enter a valid email address.');
  }
  return value;
}

function days_(value, name) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 3650) throw new Error(name + ' must be 1–3650 days.');
  return n;
}

function save_(state, data) {
  if (state.phase === 'published') throw new Error('Revoke the release before changing the draft or settings.');
  const config = {
    ownerEmail: email_(data.ownerEmail, true),
    verifierEmail: email_(data.verifierEmail, false),
    notifyEmail: email_(data.notifyEmail, false),
    reminderDays: days_(data.reminderDays, 'Reminder interval'),
    inactiveDays: days_(data.inactiveDays, 'Inactivity threshold'),
    dryRun: data.dryRun !== false
  };
  if (config.verifierEmail && config.verifierEmail.toLowerCase() === config.ownerEmail.toLowerCase()) {
    throw new Error('The verifier must be a different person from the owner.');
  }
  const content = String(data.content || '');
  if (content.length > MAX_CONTENT) throw new Error('Content exceeds 50,000 characters.');
  state.phase = 'unconfigured';
  state.checkinNonce = Utilities.getUuid();
  state.verifierNonce = Utilities.getUuid();
  audit_(state, 'Monitoring paused while saving settings.');
  writeState_(state);
  if (state.draftId) DriveApp.getFileById(state.draftId).setContent(content);
  else state.draftId = DriveApp.createFile("Dead Man's Wish - private draft", content, MimeType.PLAIN_TEXT).getId();
  state.config = config;
  state.phase = 'active';
  state.lastCheckin = Date.now();
  state.lastReminder = 0;
  state.lastVerificationMail = 0;
  state.checkinNonce = Utilities.getUuid();
  state.verifierNonce = Utilities.getUuid();
  audit_(state, 'Settings saved; monitoring restarted.');
  writeState_(state);
  return status_(state);
}

function importDocument_(id) {
  const content = DocumentApp.openById(String(id || '').trim()).getBody().getText();
  if (content.length > MAX_CONTENT) throw new Error('Document exceeds 50,000 characters.');
  return content;
}

function checkin_(state, token) {
  if (!equal_(token, sign_('checkin', state.checkinNonce))) throw new Error('Invalid or expired link.');
  if (state.phase === 'published') throw new Error('This release has already been published; contact the owner.');
  state.lastCheckin = Date.now();
  state.lastReminder = 0;
  state.lastVerificationMail = 0;
  state.phase = 'active';
  state.checkinNonce = Utilities.getUuid();
  state.verifierNonce = Utilities.getUuid();
  audit_(state, 'Owner checked in; outstanding verification canceled.');
  writeState_(state);
  return {message: 'Check-in recorded. Previous links are now invalid.'};
}

function verify_(state, token) {
  if (state.phase !== 'pending' || !state.config.verifierEmail || state.config.dryRun ||
      !equal_(token, sign_('verify', state.verifierNonce))) {
    throw new Error('Invalid or expired verification link.');
  }
  const content = draft_(state);
  if (!content.trim()) throw new Error('There is no content to publish.');
  const snapshot = DriveApp.createFile("Dead Man's Wish - published snapshot", content, MimeType.PLAIN_TEXT);
  state.publishedId = snapshot.getId();
  state.phase = 'published';
  state.verifierNonce = Utilities.getUuid();
  state.publicationNoticeSent = false;
  audit_(state, 'Verifier confirmed death; release published.');
  writeState_(state);
  return {message: 'Confirmation recorded and the release is public.'};
}

function publicRelease_() {
  const raw = properties_().getProperty(STATE_KEY);
  if (!raw) return {published: false};
  const state = JSON.parse(raw);
  if (state.phase !== 'published' || !state.publishedId) return {published: false};
  return {published: true, content: DriveApp.getFileById(state.publishedId).getBlob().getDataAsString('UTF-8')};
}

function revoke_(state) {
  if (state.phase !== 'published') throw new Error('There is no published release.');
  const oldId = state.publishedId;
  state.phase = 'active';
  state.publishedId = '';
  state.lastCheckin = Date.now();
  state.lastReminder = 0;
  state.lastVerificationMail = 0;
  state.checkinNonce = Utilities.getUuid();
  state.verifierNonce = Utilities.getUuid();
  audit_(state, 'Owner revoked the release and restarted monitoring.');
  writeState_(state);
  try { DriveApp.getFileById(oldId).setTrashed(true); } catch (e) { console.error('Snapshot cleanup failed: ' + e); }
  return status_(state);
}

function send_(to, subject, body) {
  GmailApp.sendEmail(to, subject, body);
}

// Initialize from the authenticated setup flow after setting ADMIN_SECRET.
function install_() {
  const secret = properties_().getProperty(SECRET_KEY) || '';
  if (secret.length < 32) throw new Error('Set ADMIN_SECRET to a random secret of at least 32 characters first.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (!properties_().getProperty(STATE_KEY)) {
      const state = {
        config: null, phase: 'unconfigured', lastCheckin: Date.now(),
        checkinNonce: Utilities.getUuid(), verifierNonce: Utilities.getUuid(), audit: []
      };
      audit_(state, 'Instance installed.');
      writeState_(state);
    }
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'tick_')) {
      ScriptApp.newTrigger('tick_').timeBased().everyHours(1).create();
    }
  } finally {
    lock.releaseLock();
  }
}

// A failed mail remains due and is retried on the next hourly trigger.
function tick_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const state = readState_();
    const c = state.config;
    if (!c || state.phase === 'unconfigured') return;
    const now = Date.now();
    if (state.phase === 'published') {
      if (c.notifyEmail && !state.publicationNoticeSent) {
        try {
          send_(c.notifyEmail, "Dead Man's Wish published", 'A release is available at ' + ScriptApp.getService().getUrl());
          state.publicationNoticeSent = true;
          audit_(state, 'Publication notification sent.');
        } catch (e) { console.error('Publication notification failed: ' + e); }
        writeState_(state);
      }
      return;
    }
    if (now - state.lastCheckin >= c.inactiveDays * DAY && state.phase === 'active') {
      state.phase = 'pending';
      audit_(state, c.dryRun ? 'Dry run: verification would begin; nothing was sent or published.' : 'Inactivity threshold reached; verification required.');
      writeState_(state);
    }
    if (c.dryRun) return;
    if (state.phase === 'pending') {
      if (c.verifierEmail && now - (state.lastVerificationMail || 0) >= c.reminderDays * DAY) {
        try {
          send_(c.verifierEmail, "Dead Man's Wish: independent verification requested",
            'Inactivity is not proof of death. Independently verify the death before confirming. Do not confirm if uncertain.\n\n' + link_('verify', state.verifierNonce));
          state.lastVerificationMail = now;
          audit_(state, 'Verification request sent.');
        } catch (e) { console.error('Verification request failed: ' + e); }
        writeState_(state);
      }
    }
    if (now - state.lastCheckin >= c.reminderDays * DAY && now - (state.lastReminder || 0) >= c.reminderDays * DAY) {
      try {
        send_(c.ownerEmail, "Dead Man's Wish: check in", 'Confirm you are active using this link:\n\n' + link_('checkin', state.checkinNonce));
        state.lastReminder = now;
        audit_(state, 'Owner reminder sent.');
      } catch (e) { console.error('Owner reminder failed: ' + e); }
      writeState_(state);
    }
  } finally {
    lock.releaseLock();
  }
}
