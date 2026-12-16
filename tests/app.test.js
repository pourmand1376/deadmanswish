const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');

function instance() {
  const props = {ADMIN_SECRET: 'a'.repeat(40)};
  const files = new Map();
  const sent = [];
  let serial = 0;
  let now = 1700000000000;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const context = {
    Date: Clock, console, MimeType: {PLAIN_TEXT: 'text/plain'},
    PropertiesService: {getScriptProperties: () => ({
      getProperty: key => props[key] || null,
      setProperty: (key, value) => { props[key] = value; }
    })},
    LockService: {getScriptLock: () => ({waitLock() {}, releaseLock() {}})},
    Utilities: {
      getUuid: () => 'nonce-' + ++serial,
      computeHmacSha256Signature: (value, key) => [...crypto.createHmac('sha256', key).update(value).digest()],
      base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url')
    },
    DriveApp: {
      createFile: (name, content) => {
        const id = 'file-' + ++serial;
        const file = {
          getId: () => id, setContent: value => { content = value; },
          getBlob: () => ({getDataAsString: () => content}), setTrashed() {}
        };
        files.set(id, file);
        return file;
      },
      getFileById: id => {
        if (!files.has(id)) throw new Error('missing file');
        return files.get(id);
      }
    },
    GmailApp: {sendEmail: (...args) => sent.push(args)},
    ScriptApp: {
      getProjectTriggers: () => [],
      newTrigger: () => ({timeBased() { return this; }, everyHours() { return this; }, create() {}}),
      getService: () => ({getUrl: () => 'https://script.google.com/macros/s/test/exec'})
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('Code.gs', 'utf8'), context);
  context.install_();
  const call = (action, data = {}) => context.request(action, data);
  const save = (extra = {}) => call('save', {
    secret: props.ADMIN_SECRET, ownerEmail: 'owner@example.com', verifierEmail: 'trusted@example.com',
    reminderDays: 2, inactiveDays: 5, dryRun: false, content: 'Private wishes', ...extra
  });
  return {call, save, tick: () => context.tick_(), advance: days => { now += days * 86400000; }, sent, props};
}

function tokenFrom(message, kind) {
  return new URL(message.match(/https:\/\/\S+/)[0]).hash.slice(kind.length + 2);
}

test('private content requires authentication and inactivity never publishes', () => {
  const app = instance();
  app.save();
  assert.equal(app.call('public').published, false);
  assert.throws(() => app.call('preview', {secret: 'wrong'}), /Authentication/);
  app.advance(6);
  app.tick();
  assert.equal(app.call('public').published, false);
  assert.equal(app.sent.length, 2);
  assert.throws(() => app.call('verify', {token: 'bad'}), /Invalid/);
});

test('check-in cancels verification and invalidates both capabilities', () => {
  const app = instance();
  const status = app.save();
  const checkin = new URL(status.checkinLink).hash.slice('#checkin='.length);
  app.advance(6);
  app.tick();
  const verify = tokenFrom(app.sent[0][2], 'verify');
  app.call('checkin', {token: checkin});
  assert.throws(() => app.call('verify', {token: verify}), /Invalid/);
  assert.throws(() => app.call('checkin', {token: checkin}), /Invalid/);
  assert.equal(app.call('public').published, false);
});

test('independent confirmation publishes one snapshot, which can be revoked', () => {
  const app = instance();
  app.save();
  app.advance(6);
  app.tick();
  const verify = tokenFrom(app.sent[0][2], 'verify');
  app.call('verify', {token: verify});
  assert.equal(app.call('public').content, 'Private wishes');
  assert.throws(() => app.call('verify', {token: verify}), /Invalid/);
  assert.throws(() => app.save(), /Revoke/);
  app.call('revoke', {secret: app.props.ADMIN_SECRET});
  assert.equal(app.call('public').published, false);
});

test('dry run and missing verifier cannot publish', () => {
  const app = instance();
  app.save({dryRun: true});
  app.advance(6);
  app.tick();
  assert.equal(app.sent.length, 0);
  assert.throws(() => app.call('verify', {token: 'anything'}), /Invalid/);
  app.save({dryRun: false, verifierEmail: ''});
  app.advance(6);
  app.tick();
  assert.equal(app.call('public').published, false);
  assert.throws(() => app.call('verify', {token: 'anything'}), /Invalid/);
});
