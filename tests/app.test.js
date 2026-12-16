const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function instance(source) {
  const props = {};
  const sent = [];
  const triggers = [];
  let mailFailures = 0;
  let succeedTimes = Infinity;
  let serial = 0;
  let now = 1700000000000;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const context = {
    Date: Clock, console,
    PropertiesService: {getScriptProperties: () => ({
      getProperty: key => (key in props ? props[key] : null),
      setProperty: (key, value) => { props[key] = value; },
      getKeys: () => Object.keys(props),
      setProperties: values => { Object.assign(props, values); },
      deleteProperties: keys => { keys.forEach(key => { delete props[key]; }); }
    })},
    LockService: {getScriptLock: () => ({waitLock() {}, releaseLock() {}})},
    MailApp: {sendEmail: (...args) => {
      if (mailFailures > 0) { mailFailures--; throw new Error('Mail unavailable'); }
      if (succeedTimes <= 0) throw new Error('Mail unavailable');
      succeedTimes -= 1;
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
  const call = (action, data) => context.request(action, data || {});
  const save = (extra = {}) => call('save', {
    ownerEmail: 'owner@example.com',
    practice: false,
    messages: [{to: 'heir@example.com', subject: 'If you are reading this', body: 'Take care of the dog.', interval: '15, 30, 60'}],
    ...extra
  });
  return {
    call, save, tick: () => context.tick_(), advance: days => { now += days * 86400000; },
    sent, props, triggers,
    failMail: count => { mailFailures = count; },
    failAfter: count => { succeedTimes = count; },
    allowMail: () => { mailFailures = 0; succeedTimes = Infinity; }
  };
}

const letter = {to: 'heir@example.com', subject: 'If you are reading this', body: 'Take care of the dog.'};
function mail(entry) { return entry[0]; }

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

test('the bundle keeps the page readable and exact', () => {
  const bundle = fs.readFileSync('DeadMansWish.gs', 'utf8');
  assert.match(bundle, /^\/\/ Dead Man's Wish\. Paste this whole file/);
  assert.match(bundle, /\nconst PAGE_HTML = `<!DOCTYPE html>\n<html lang="en">\n/);
  const { templateLiteral } = require('../build-single-file.js');
  const tricky = 'a `tick` ${notCode} back\\slash \\` end';
  assert.equal(vm.runInNewContext(templateLiteral(tricky)), tricky);
});

test('permissions are send-mail and the timer only', () => {
  const manifest = JSON.parse(fs.readFileSync('appsscript.json', 'utf8'));
  assert.deepEqual(manifest.oauthScopes, [
    'https://www.googleapis.com/auth/script.send_mail',
    'https://www.googleapis.com/auth/script.scriptapp'
  ]);
  assert.equal(manifest.webapp.access, 'MYSELF');
  assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
  const source = fs.readFileSync('Code.gs', 'utf8') + fs.readFileSync('Index.html', 'utf8');
  assert.equal(/\b(DriveApp|DocumentApp|GmailApp)\b/.test(source), false);
});

for (const source of ['Code.gs', 'DeadMansWish.gs']) {
  test(`${source}: opening the page installs one trigger and stores nothing in Drive`, () => {
    const app = instance(source);
    const status = app.call('status');
    assert.equal(status.phase, 'unconfigured');
    assert.equal(status.practice, true);
    assert.equal(status.messages.length, 0);
    app.call('status');
    assert.equal(app.triggers.length, 1);
    assert.equal(app.sent.length, 0);
  });

  test(`${source}: a long letter round-trips without Drive`, () => {
    const app = instance(source);
    const body = 'x'.repeat(9000);
    const status = app.save({messages: [{to: 'heir@example.com', subject: 'Long', body, interval: '30, 60'}]});
    assert.equal(status.messages[0].body, body);
    assert.ok(app.props.MSG0 && app.props.MSG1);
    assert.equal(app.props.MSG0.length <= 8000, true);
  });

  test(`${source}: check-ins come on every day but the last, then the letter goes once`, () => {
    const app = instance(source);
    app.save();
    app.advance(15);
    app.tick();
    assert.equal(app.sent.length, 1);
    assert.equal(mail(app.sent[0]).to, 'owner@example.com');
    assert.match(mail(app.sent[0]).subject, /are you OK/);
    assert.match(mail(app.sent[0]).body, /#checkin/);
    assert.match(mail(app.sent[0]).htmlBody, /exec#checkin"[^>]*>Check in</);
    assert.match(mail(app.sent[0]).htmlBody, /15 days since your last check-in/);
    app.tick();
    assert.equal(app.sent.length, 1);
    app.advance(15);
    app.tick();
    assert.match(mail(app.sent[1]).body, /30 days since/);
    assert.equal(app.sent.some(entry => mail(entry).to === 'heir@example.com'), false);
    app.advance(30);
    app.tick();
    assert.equal(mail(app.sent[2]).to, 'heir@example.com');
    assert.equal(mail(app.sent[2]).subject, letter.subject);
    assert.equal(mail(app.sent[2]).body, letter.body);
    assert.match(mail(app.sent[2]).htmlBody, /Dead Man&#39;s Wish/);
    assert.match(mail(app.sent[2]).htmlBody, /If you are reading this/);
    assert.match(mail(app.sent[2]).htmlBody, /Take care of the dog\./);
    assert.match(mail(app.sent[3]).subject, /was sent/);
    assert.equal(app.call('status').phase, 'sent');
    const delivered = app.sent.length;
    app.tick();
    assert.equal(app.sent.length, delivered);
  });

  test(`${source}: shorter intervals send first, and a check-in resets the rest`, () => {
    const app = instance(source);
    app.save({messages: [
      {to: 'early@example.com', subject: 'Early', body: 'First letter', interval: '5'},
      {to: 'later@example.com', subject: 'Later', body: 'Second letter', interval: '3, 10'}
    ]});
    app.advance(3);
    app.tick();
    assert.deepEqual(app.sent.map(entry => mail(entry).to), ['owner@example.com']);
    app.advance(2);
    app.tick();
    assert.equal(app.sent.filter(entry => mail(entry).to === 'early@example.com').length, 1);
    assert.equal(app.sent.some(entry => mail(entry).to === 'later@example.com'), false);
    app.call('checkin');
    app.advance(10);
    app.tick();
    assert.equal(app.sent.filter(entry => mail(entry).to === 'later@example.com').length, 1);
    assert.equal(app.call('status').messages.find(message => message.subject === 'Later').sent, true);
  });

  test(`${source}: a list of recipients each get their own email`, () => {
    const app = instance(source);
    app.save({messages: [{
      to: 'a@example.com, b@example.com', subject: 'Hello', body: 'Just you.', interval: '1'
    }]});
    assert.equal(app.call('status').messages[0].to, 'a@example.com, b@example.com');
    app.advance(1);
    app.tick();
    const letters = app.sent.filter(entry => mail(entry).subject === 'Hello');
    assert.deepEqual(letters.map(entry => mail(entry).to), ['a@example.com', 'b@example.com']);
    assert.equal(letters.every(entry => mail(entry).body === 'Just you.'), true);
    assert.match(mail(letters[0]).htmlBody, /Just you\./);
    app.call('pause');
    app.advance(5);
    app.tick();
    assert.equal(app.sent.filter(entry => mail(entry).subject === 'Hello').length, 2);
  });

  test(`${source}: test mode and the preview email never reach recipients`, () => {
    const app = instance(source);
    app.save({practice: true, messages: [{
      to: 'a@example.com, b@example.com', subject: 'Hello', body: 'Just you.', interval: '2'
    }]});
    const tested = app.call('test');
    assert.equal(tested.phase, 'armed');
    assert.deepEqual(app.sent.map(entry => mail(entry).to), ['owner@example.com']);
    assert.equal(mail(app.sent[0]).subject, 'Hello');
    assert.match(mail(app.sent[0]).body, /a@example.com, b@example.com/);
    assert.match(mail(app.sent[0]).htmlBody, /Preview\. Not sent to a@example.com, b@example.com/);
    assert.match(mail(app.sent[0]).htmlBody, /Just you\./);
    app.advance(2);
    app.tick();
    assert.equal(app.sent.every(entry => mail(entry).to === 'owner@example.com'), true);
    assert.match(mail(app.sent[1]).htmlBody, /Test mode\. Not sent to a@example.com/);
    assert.equal(app.call('status').phase, 'sent');
  });

  test(`${source}: the check-in email preview comes to you with the link and changes nothing`, () => {
    const app = instance(source);
    assert.throws(() => app.call('testCheckin'), /Save your emails/);
    app.save();
    app.advance(5);
    const before = app.call('status');
    const result = app.call('testCheckin');
    assert.match(result.message, /owner@example.com/);
    assert.equal(app.sent.length, 1);
    const email = mail(app.sent[0]);
    assert.equal(email.to, 'owner@example.com');
    assert.equal(email.subject, "Dead Man's Wish: are you OK?");
    assert.match(email.body, /Preview of your check-in email/);
    assert.match(email.body, /https:\/\/script\.google\.com\/macros\/s\/test\/exec#checkin/);
    assert.match(email.htmlBody, /Are you OK\?/);
    assert.match(email.htmlBody, /href="https:\/\/script\.google\.com\/macros\/s\/test\/exec#checkin"[^>]*>Check in</);
    const after = app.call('status');
    assert.equal(after.lastCheckin, before.lastCheckin);
    assert.equal(after.phase, 'armed');
    app.advance(10);
    app.tick();
    assert.equal(app.sent.length, 2);
    assert.match(mail(app.sent[1]).body, /15 days since/);
  });

  test(`${source}: save is a plain save`, () => {
    const app = instance(source);
    assert.equal(app.save({practice: true}).message, 'Saved.');
    assert.equal(app.save().message, 'Saved.');
    assert.equal(app.sent.length, 0);
  });

  test(`${source}: a failed send retries the unsent recipient only`, () => {
    const app = instance(source);
    app.save({messages: [{
      to: 'one@example.com, two@example.com', subject: 'Hello', body: 'A letter', interval: '2'
    }]});
    app.advance(2);
    app.failAfter(1);
    app.tick();
    assert.deepEqual(app.sent.map(entry => mail(entry).to), ['one@example.com']);
    app.allowMail();
    app.tick();
    assert.deepEqual(app.sent.map(entry => mail(entry).to), [
      'one@example.com', 'two@example.com', 'owner@example.com'
    ]);
    app.tick();
    assert.equal(app.sent.length, 3);
  });

  test(`${source}: a failed reminder is retried on the next run`, () => {
    const app = instance(source);
    app.save();
    app.advance(30);
    app.failMail(1);
    app.tick();
    assert.equal(app.sent.length, 0);
    app.tick();
    assert.equal(app.sent.length, 1);
    app.tick();
    assert.equal(app.sent.length, 1);
  });

  test(`${source}: a letter is an html page and escapes the message`, () => {
    const app = instance(source);
    app.save({messages: [{to: 'heir@example.com', subject: 'A <b> & "c"', body: 'Line\n<tag>', interval: '1'}]});
    app.advance(1);
    app.tick();
    const page = mail(app.sent.find(entry => mail(entry).to === 'heir@example.com')).htmlBody;
    assert.match(page, /A &lt;b&gt; &amp; &quot;c&quot;/);
    assert.match(page, /Line<br>&lt;tag&gt;/);
    assert.equal(/<b>|<tag>/.test(page), false);
  });

  test(`${source}: setup rejects a short deadline, a bad address, and the old actions`, () => {
    const app = instance(source);
    assert.throws(() => app.save({messages: [{to: 'heir@example.com', subject: 'Hi', body: 'Hello', interval: '60, 15'}]}), /in order/);
    assert.throws(() => app.save({messages: [{to: 'not-an-email', subject: 'Hi', body: 'Hello', interval: '1, 2'}]}), /invalid email/);
    assert.throws(() => app.save({ownerEmail: 'a@b.co, c@d.co'}), /single address/);
    assert.throws(() => app.call('checkin'), /Save your emails/);
    assert.throws(() => app.call('import'), /Unknown action/);
    assert.throws(() => app.call('verify'), /Unknown action/);
    assert.throws(() => app.call('public'), /Unknown action/);
  });

  test(`${source}: an old Drive-based switch is retired without reading Drive`, () => {
    const app = instance(source);
    app.props.STATE = JSON.stringify({
      config: {ownerEmail: 'owner@example.com', dryRun: false},
      phase: 'active',
      draftId: 'file-1',
      verifierNonce: 'secret'
    });
    const status = app.call('status');
    assert.equal(status.phase, 'unconfigured');
    assert.equal(status.messages.length, 0);
    assert.match(status.audit.join('\n'), /Drive is no longer used/);
  });
}
