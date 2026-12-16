const STATE_KEY = 'STATE';
const MSG_PREFIX = 'MSG';
const CHUNK = 8000;
const DAY = 24 * 60 * 60 * 1000;
const MAX_MESSAGES = 20;
const MAX_RECIPIENTS = 20;
const MAX_BODY = 20000;
const MAX_TOTAL = 400000;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index').setTitle("Dead Man's Wish");
}

// Only this entry point is exposed to the web client. Helpers ending in _ are private.
function request(action, data) {
  data = data || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const state = ensure_();
    if (action === 'status') return status_(state);
    if (action === 'save') return save_(state, data);
    if (action === 'checkin') return checkin_(state);
    if (action === 'pause') return pause_(state);
    if (action === 'test') return testSend_(state);
    if (action === 'testCheckin') return testCheckin_(state);
    throw new Error('Unknown action.');
  } finally {
    lock.releaseLock();
  }
}

function properties_() {
  return PropertiesService.getScriptProperties();
}

function blankState_() {
  return {
    phase: 'unconfigured',
    ownerEmail: '',
    practice: true,
    lastCheckin: 0,
    nudged: [],
    sentAt: 0,
    audit: []
  };
}

function legacy_(state) {
  return !!(state && (state.config || state.draftId || state.publishedId || state.verifierNonce));
}

function readState_() {
  const raw = properties_().getProperty(STATE_KEY);
  if (!raw) throw new Error('Not set up yet.');
  const state = JSON.parse(raw);
  if (!legacy_(state)) return state;
  const fresh = blankState_();
  audit_(fresh, 'Updated from the old version. Paste your emails again. Drive is no longer used.');
  writeState_(fresh);
  return fresh;
}

function writeState_(state) {
  properties_().setProperty(STATE_KEY, JSON.stringify(state));
}

function ensure_() {
  if (!properties_().getProperty(STATE_KEY)) {
    const created = blankState_();
    audit_(created, 'Switch created.');
    writeState_(created);
  }
  const haveTrigger = ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === 'tick_');
  if (!haveTrigger) ScriptApp.newTrigger('tick_').timeBased().everyHours(1).create();
  return readState_();
}

function audit_(state, event) {
  const when = new Date().toISOString().slice(0, 16).replace('T', ' ');
  state.audit = (state.audit || []).concat(when + ' ' + event).slice(-40);
}

function readChunks_(prefix) {
  const props = properties_();
  let out = '';
  for (let i = 0; ; i++) {
    const part = props.getProperty(prefix + i);
    if (part == null) return out;
    out += part;
  }
}

function writeChunks_(prefix, text) {
  const props = properties_();
  const existing = props.getKeys().filter(key => key.indexOf(prefix) === 0);
  if (!text) {
    if (existing.length) props.deleteProperties(existing);
    return;
  }
  const chunks = {};
  const count = Math.ceil(text.length / CHUNK);
  for (let i = 0; i < count; i++) chunks[prefix + i] = text.slice(i * CHUNK, (i + 1) * CHUNK);
  props.setProperties(chunks, false);
  const stale = existing.filter(key => !Object.prototype.hasOwnProperty.call(chunks, key));
  if (stale.length) props.deleteProperties(stale);
}

function messages_() {
  const raw = readChunks_(MSG_PREFIX);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function writeMessages_(messages) {
  writeChunks_(MSG_PREFIX, JSON.stringify(messages));
}

function appUrl_() {
  let url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) {
    url = '';
  }
  if (!url) throw new Error('Deploy the web app before mail can include a link.');
  return url;
}

function safeUrl_() {
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (e) {
    return '';
  }
}

function status_(state) {
  return {
    phase: state.phase,
    ownerEmail: state.ownerEmail || '',
    practice: state.practice !== false,
    lastCheckin: state.lastCheckin || 0,
    sentAt: state.sentAt || 0,
    messages: messages_(),
    audit: state.audit || [],
    url: safeUrl_()
  };
}

function withMessage_(state, message) {
  const view = status_(state);
  view.message = message;
  return view;
}

function emails_(value, label) {
  const parts = String(value || '').split(/[,;\s]+/).map(part => part.trim()).filter(Boolean);
  if (!parts.length) throw new Error(label + ' needs an email address.');
  const cleaned = [];
  parts.forEach(part => {
    const email = part.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(label + ' has an invalid email: ' + part);
    if (cleaned.indexOf(email) === -1) cleaned.push(email);
  });
  if (cleaned.length > MAX_RECIPIENTS) throw new Error(label + ' has too many addresses (' + MAX_RECIPIENTS + ' at most).');
  return cleaned.join(', ');
}

function oneEmail_(value, label) {
  const email = emails_(value, label);
  if (email.indexOf(',') !== -1) throw new Error(label + ' must be a single address.');
  return email;
}

function interval_(value, label) {
  const source = Array.isArray(value) ? value.join(',') : String(value || '');
  const parts = source.split(/[^0-9]+/).filter(Boolean);
  if (!parts.length) throw new Error(label + ' needs an interval, like 15, 30, 60.');
  if (parts.length > 12) throw new Error(label + ' has too many days.');
  const days = parts.map(part => Number(part));
  days.forEach((day, index) => {
    if (!Number.isInteger(day) || day < 1 || day > 3650) {
      throw new Error(label + ' must use whole days from 1 to 3650.');
    }
    if (index && day <= days[index - 1]) {
      throw new Error(label + ' must list days in order. The last day is when it sends.');
    }
  });
  return days;
}

function normalizeMessages_(input) {
  if (!Array.isArray(input) || !input.length) throw new Error('Add at least one email.');
  if (input.length > MAX_MESSAGES) throw new Error('You can store up to ' + MAX_MESSAGES + ' emails.');
  const messages = input.map((item, index) => {
    const label = 'Message ' + (index + 1);
    const subject = String((item && item.subject) || '').trim();
    const body = String((item && item.body) || '').replace(/\r\n/g, '\n');
    if (!subject) throw new Error(label + ' needs a subject.');
    if (subject.length > 200) throw new Error(label + ' has a subject longer than 200 characters.');
    if (!body.trim()) throw new Error(label + ' needs a message.');
    if (body.length > MAX_BODY) throw new Error(label + ' is longer than ' + MAX_BODY + ' characters.');
    return {
      to: emails_(item && item.to, label),
      subject: subject,
      body: body,
      interval: interval_(item && item.interval, label),
      sent: false,
      deliverIndex: 0
    };
  });
  if (JSON.stringify(messages).length > MAX_TOTAL) throw new Error('Those emails are too long to store.');
  return messages;
}

function people_(message) {
  return String(message.to || '').split(/,\s*/).filter(Boolean);
}

function sendDay_(message) {
  const interval = message.interval || [];
  return interval.length ? interval[interval.length - 1] : 0;
}

function save_(state, data) {
  const ownerEmail = oneEmail_(data.ownerEmail, 'Your email');
  const messages = normalizeMessages_(data.messages);
  writeMessages_(messages);
  state.ownerEmail = ownerEmail;
  state.practice = data.practice !== false;
  state.phase = 'armed';
  state.lastCheckin = Date.now();
  state.nudged = [];
  state.sentAt = 0;
  audit_(state, state.practice ? 'Saved in test mode.' : 'Saved in production mode.');
  writeState_(state);
  return withMessage_(state, 'Saved.');
}

function checkin_(state) {
  if (state.phase === 'unconfigured') throw new Error('Save your emails first.');
  const messages = messages_().map(message => {
    message.sent = false;
    message.deliverIndex = 0;
    return message;
  });
  if (messages.length) writeMessages_(messages);
  state.phase = 'armed';
  state.lastCheckin = Date.now();
  state.nudged = [];
  state.sentAt = 0;
  audit_(state, 'Checked in. The timer starts from today.');
  writeState_(state);
  return withMessage_(state, 'Checked in. The timer starts from today.');
}

function pause_(state) {
  if (state.phase === 'unconfigured') throw new Error('Save your emails first.');
  state.phase = 'paused';
  audit_(state, 'Paused. Nothing will be sent until you resume.');
  writeState_(state);
  return withMessage_(state, 'Paused. Nothing will be sent.');
}

function testSend_(state) {
  if (state.phase === 'unconfigured') throw new Error('Save your emails first.');
  const messages = messages_();
  if (!messages.length) throw new Error('Add at least one email.');
  messages.forEach(message => {
    const note = 'Preview. Not sent to ' + people_(message).join(', ') + '.';
    send_(state.ownerEmail, message.subject, note + '\n\n' + message.body,
      letterPage_(message.subject, message.body, note));
  });
  audit_(state, 'Preview email sent to you.');
  writeState_(state);
  return withMessage_(state, 'Preview email sent to ' + state.ownerEmail + '.');
}

// Sends the same reminder the timer sends, without counting it as a reminder day.
function testCheckin_(state) {
  if (state.phase === 'unconfigured') throw new Error('Save your emails first.');
  checkinMail_(state, 'This is the reminder you get on each reminder day until you check in.',
    'Preview of your check-in email.');
  audit_(state, 'Check-in email sent to you.');
  writeState_(state);
  return withMessage_(state, 'Check-in email sent to ' + state.ownerEmail + '.');
}

function checkinMail_(state, intro, note) {
  const url = appUrl_();
  const text = checkinNote_(intro, url);
  send_(state.ownerEmail, "Dead Man's Wish: are you OK?", note ? note + '\n\n' + text : text,
    checkinPage_(intro, url, note));
}

function escapeHtml_(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SANS_ = 'font-family:Segoe UI,Helvetica,Arial,sans-serif;';

// Arguments are already-escaped HTML.
function emailPage_(note, title, inner, footer) {
  const noteRow = note
    ? '<tr><td style="padding:0 0 14px;"><span style="display:inline-block;padding:4px 12px;border-radius:999px;background:#e3f3f0;' + SANS_ + 'font-size:13px;font-weight:700;color:#0f766e;">' + note + '</span></td></tr>'
    : '';
  return '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f2f4f7;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f7;border-collapse:collapse;">' +
    '<tr><td style="padding:32px 16px 48px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;border-collapse:separate;border-spacing:0;">' +
    '<tr><td style="padding:0 0 18px;' + SANS_ + 'font-size:15px;font-weight:700;color:#121a2b;">' +
    '<span style="display:inline-block;width:26px;height:26px;line-height:26px;border-radius:8px;background:#121a2b;color:#ffffff;text-align:center;font-size:14px;margin-right:8px;">&#9993;</span>Dead Man&#39;s Wish</td></tr>' +
    noteRow +
    '<tr><td style="background:#ffffff;border:1px solid #e1e6ee;border-radius:16px;padding:32px 36px 36px;">' +
    '<div style="' + SANS_ + 'font-size:24px;line-height:1.3;font-weight:700;color:#121a2b;margin:0 0 18px;">' + title + '</div>' +
    inner +
    '</td></tr>' +
    (footer ? '<tr><td style="padding:18px 4px 0;' + SANS_ + 'font-size:12px;line-height:1.5;color:#8a93a3;">' + footer + '</td></tr>' : '') +
    '</table></td></tr></table></body></html>';
}

function letterPage_(subject, body, note) {
  return emailPage_(note ? escapeHtml_(note) : '', escapeHtml_(subject),
    '<div style="font-family:Georgia,Times New Roman,serif;font-size:17px;line-height:1.7;color:#121a2b;">' +
    escapeHtml_(body).replace(/\n/g, '<br>') + '</div>',
    note ? '' : 'This email was sent automatically because the sender stopped checking in.');
}

function checkinPage_(intro, url, note) {
  const link = escapeHtml_(url + '#checkin');
  return emailPage_(note ? escapeHtml_(note) : '', 'Are you OK?',
    '<div style="' + SANS_ + 'font-size:16px;line-height:1.6;color:#121a2b;">' + escapeHtml_(intro) + '</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 0;border-collapse:separate;"><tr>' +
    '<td style="background:#2f45c8;border-radius:10px;"><a href="' + link + '" style="display:inline-block;padding:13px 26px;' + SANS_ + 'font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;">Check in</a></td>' +
    '</tr></table>' +
    '<div style="margin:18px 0 0;' + SANS_ + 'font-size:13px;line-height:1.5;color:#5b6578;">The button opens your page. Press I&#39;m OK there. You need to be signed in to the Google account that runs it.</div>',
    'Only you get this reminder. Nobody else is told until a letter goes out.');
}

function send_(to, subject, body, html) {
  const message = {to: to, subject: subject, body: body};
  if (html) message.htmlBody = html;
  MailApp.sendEmail(message);
}

function checkinNote_(intro, url) {
  return intro + '\n\nOpen your page and press I\'m OK:\n' + url +
    '#checkin\n\nSign in to the Google account that owns this script.';
}

function nudge_(state, days) {
  const list = days.map(day => 'day ' + day).join(', ');
  const latest = days[days.length - 1];
  checkinMail_(state, 'It has been ' + latest + (latest === 1 ? ' day' : ' days') +
    ' since your last check-in. If you do not check in, your letters go out on their last day.');
  state.nudged = (state.nudged || []).concat(days);
  audit_(state, 'Check-in reminder sent for ' + list + '.');
  writeState_(state);
}

function dueNudges_(messages, elapsed, nudged) {
  const days = [];
  messages.forEach(message => {
    if (message.sent) return;
    (message.interval || []).slice(0, -1).forEach(day => {
      if (elapsed >= day * DAY && nudged.indexOf(day) === -1 && days.indexOf(day) === -1) days.push(day);
    });
  });
  return days.sort((a, b) => a - b);
}

// Returns false when a send fails. The finished recipients stay recorded and the rest retry next hour.
function deliver_(state, messages, index) {
  const message = messages[index];
  const people = people_(message);
  const practice = state.practice !== false;
  let cursor = message.deliverIndex || 0;
  try {
    for (; cursor < people.length; cursor++) {
      const person = people[cursor];
      if (practice) {
        const note = 'Test mode. Not sent to ' + person + '.';
        send_(state.ownerEmail, message.subject, note + '\n\n' + message.body,
          letterPage_(message.subject, message.body, note));
      } else {
        send_(person, message.subject, message.body, letterPage_(message.subject, message.body));
      }
      message.deliverIndex = cursor + 1;
      writeMessages_(messages);
    }
  } catch (e) {
    console.error('Sending failed: ' + e);
    writeMessages_(messages);
    return false;
  }
  message.sent = true;
  message.deliverIndex = 0;
  writeMessages_(messages);
  audit_(state, practice ? 'Test mode sent a message to you.' : 'A message was sent to its recipients.');
  writeState_(state);
  return true;
}

function notice_(state, practice, done) {
  try {
    send_(state.ownerEmail,
      practice ? "Dead Man's Wish: test mode" : "Dead Man's Wish: a message was sent",
      done
        ? (practice ? 'Test mode. Nothing went to the recipients.' : 'Sent. Press I\'m OK to start again.')
        : (practice ? 'Test mode. Some messages are still waiting.' : 'Sent what was due. Others are still waiting.'));
  } catch (e) {
    console.error('Owner notice failed: ' + e);
  }
}

// A failed mail stays due and is retried on the next hourly run.
function tick_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (!properties_().getProperty(STATE_KEY)) return;
    const state = readState_();
    if (state.phase !== 'armed') return;
    const now = Date.now();
    const elapsed = now - (state.lastCheckin || 0);
    const messages = messages_();
    const due = messages.map((message, index) => ({message: message, index: index}))
      .filter(item => !item.message.sent && sendDay_(item.message) && elapsed >= sendDay_(item.message) * DAY)
      .sort((a, b) => sendDay_(a.message) - sendDay_(b.message));
    let completed = 0;
    for (let i = 0; i < due.length; i++) {
      if (!deliver_(state, messages, due[i].index)) return;
      completed++;
    }
    const waiting = messages.some(message => !message.sent);
    const practice = state.practice !== false;
    if (!waiting && completed) {
      state.phase = 'sent';
      state.sentAt = now;
      writeState_(state);
      notice_(state, practice, true);
      return;
    }
    if (completed) notice_(state, practice, false);
    const nudges = dueNudges_(messages, elapsed, state.nudged || []);
    if (!nudges.length) return;
    try {
      nudge_(state, nudges);
    } catch (e) {
      console.error('Reminder failed: ' + e);
    }
  } finally {
    lock.releaseLock();
  }
}
