const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');

function instance(source) {
  const props = {ADMIN_SECRET: 'a'.repeat(40)};
  const files = new Map();
  const sent = [];
  const triggers = [];
  let mailFailures = 0;
  let failWrite = false;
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
          getId: () => id, setContent: value => {
            if (failWrite) throw new Error('Drive unavailable');
            content = value;
          },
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
    GmailApp: {sendEmail: (...args) => {
      if (mailFailures > 0) { mailFailures--; throw new Error('Mail unavailable'); }
      sent.push(args);
    }},
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: name => ({timeBased() { return this; }, everyHours() { return this; },
        create() { triggers.push({getHandlerFunction: () => name}); }}),
      getService: () => ({getUrl: () => 'https://script.google.com/macros/s/test/exec'})
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(source, 'utf8'), context);
  const call = (action, data = {}) => context.request(action, data);
  assert.throws(() => call('install', {secret: 'wrong'}), /Authentication/);
  call('install', {secret: props.ADMIN_SECRET});
  const save = (extra = {}) => call('save', {
    secret: props.ADMIN_SECRET, ownerEmail: 'owner@example.com', verifierEmail: 'trusted@example.com',
    reminderDays: 2, inactiveDays: 5, dryRun: false, content: 'Private wishes', ...extra
  });
  return {
    call, save, tick: () => context.tick_(), advance: days => { now += days * 86400000; }, sent, props, triggers,
    failMail: count => { mailFailures = count; }, failDriveWrite: () => { failWrite = true; }
  };
}

function tokenFrom(message, kind) {
  return new URL(message.match(/https:\/\/\S+/)[0]).hash.slice(kind.length + 2);
}

test('single-file bundle is up to date and serves the original HTML', () => {
  const bundle = fs.readFileSync('DeadMansWish.gs', 'utf8');
  assert.equal(bundle, require('../build-single-file.js')());
  let html;
  const context = {
    HtmlService: {createHtmlOutput: value => {
      html = value;
      return {setTitle: title => title};
    }}
  };
  vm.createContext(context);
  vm.runInContext(bundle, context);
  assert.equal(context.doGet(), "Dead Man's Wish");
  assert.equal(html, fs.readFileSync('Index.html', 'utf8'));
});

for (const source of ['Code.gs', 'DeadMansWish.gs']) {
test(`${source}: private content requires authentication and inactivity never publishes`, () => {
  const app = instance(source);
  app.save();
  assert.equal(app.call('public').published, false);
  assert.throws(() => app.call('preview', {secret: 'wrong'}), /Authentication/);
  app.advance(6);
  app.tick();
  assert.equal(app.call('public').published, false);
  assert.equal(app.sent.length, 2);
  assert.throws(() => app.call('verify', {token: 'bad'}), /Invalid/);
});

test(`${source}: check-in cancels verification and invalidates both capabilities`, () => {
  const app = instance(source);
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

test(`${source}: independent confirmation publishes one snapshot, which can be revoked`, () => {
  const app = instance(source);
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

test(`${source}: dry run and missing verifier cannot publish`, () => {
  const app = instance(source);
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

test(`${source}: installation is authenticated and idempotent`, () => {
  const app = instance(source);
  app.call('install', {secret: app.props.ADMIN_SECRET});
  assert.equal(app.triggers.length, 1);
});

test(`${source}: failed delivery is retried and failed draft saves pause monitoring`, () => {
  const app = instance(source);
  app.save();
  app.advance(6);
  app.failMail(2);
  app.tick();
  assert.equal(app.sent.length, 0);
  app.tick();
  assert.equal(app.sent.length, 2);
  const verify = tokenFrom(app.sent[0][2], 'verify');
  app.failDriveWrite();
  assert.throws(() => app.save({content: 'Replacement'}), /Drive unavailable/);
  assert.throws(() => app.call('verify', {token: verify}), /Invalid/);
  app.tick();
  assert.equal(app.call('public').published, false);
});
}
