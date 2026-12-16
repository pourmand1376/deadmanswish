const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const DAY = 86400000;
const html = fs.readFileSync('Index.html', 'utf8');

// The real Code.gs, behind the same request() the page calls through google.script.run.
function server() {
  const props = {};
  const sent = [];
  const triggers = [];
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
    MailApp: {sendEmail: message => sent.push(message)},
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: name => ({timeBased() { return this; }, everyHours() { return this; },
        create() { triggers.push({getHandlerFunction: () => name}); }}),
      getService: () => ({getUrl: () => 'https://script.google.com/macros/s/test/exec'})
    }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('Code.gs', 'utf8'), context);
  return {
    request: (action, data) => context.request(action, data || {}),
    tick: () => context.tick_(),
    advance: days => { now += days * DAY; },
    now: () => now,
    sent
  };
}

function saved(backend, extra = {}) {
  backend.request('save', {
    ownerEmail: 'owner@example.com',
    practice: true,
    messages: [{to: 'heir@example.com', subject: 'Hello', body: 'Take care.', interval: '15, 30, 60'}],
    ...extra
  });
  return backend;
}

async function open(backend, hash = '') {
  const calls = [];
  const confirms = [];
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://script.google.com/macros/s/test/exec',
    beforeParse(window) {
      window.matchMedia = () => ({matches: false, addEventListener() {}});
      window.confirm = message => { confirms.push(message); return true; };
      window.google = {script: {
        url: {getLocation: callback => callback({hash})},
        get run() {
          const handlers = {success() {}, failure() {}};
          const api = {
            withSuccessHandler(fn) { handlers.success = fn; return api; },
            withFailureHandler(fn) { handlers.failure = fn; return api; },
            request(action, data) {
              calls.push(action);
              setTimeout(() => {
                let result;
                try {
                  result = JSON.parse(JSON.stringify(backend.request(action, JSON.parse(JSON.stringify(data)))));
                } catch (error) {
                  handlers.failure({message: error.message});
                  return;
                }
                handlers.success(result);
              }, 0);
            }
          };
          return api;
        }
      }};
    }
  });
  const page = {
    window: dom.window,
    $: id => dom.window.document.getElementById(id),
    calls,
    confirms,
    message: () => (dom.window.document.getElementById('message').hidden ? '' : dom.window.document.getElementById('message').textContent),
    async until(check) {
      for (let i = 0; i < 200; i++) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      throw new Error('Timed out. Calls: ' + calls.join(', ') + '. Message: ' + page.message());
    },
    async settle() { await new Promise(resolve => setTimeout(resolve, 30)); },
    type(id, value) {
      const field = page.$(id);
      field.value = value;
      field.dispatchEvent(new dom.window.Event('input', {bubbles: true}));
    },
    key(id, key) {
      page.$(id).dispatchEvent(new dom.window.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
    },
    chips: () => [...dom.window.document.querySelectorAll('#chips .addr')].map(chip => chip.firstChild.textContent)
  };
  await page.until(() => calls.includes('status'));
  await page.settle();
  return page;
}

test('opening the check-in link checks you in', async () => {
  const backend = saved(server());
  backend.advance(20);
  const page = await open(backend, 'checkin');
  await page.until(() => page.message().startsWith('Checked in'));
  assert.deepEqual(page.calls, ['status', 'checkin']);
  assert.equal(backend.request('status').lastCheckin, backend.now());
  backend.advance(10);
  backend.tick();
  assert.equal(backend.sent.length, 0);
});

test('the check-in link does not resume a paused switch', async () => {
  const backend = saved(server());
  backend.request('pause');
  const page = await open(backend, 'checkin');
  assert.deepEqual(page.calls, ['status']);
  assert.equal(page.$('statusActions').classList.contains('due'), true);
  assert.equal(page.$('checkin').textContent, 'Resume');
  assert.equal(backend.request('status').phase, 'paused');
});

test('the check-in link does not restart after letters went out', async () => {
  const backend = saved(server(), {messages: [{to: 'heir@example.com', subject: 'Hello', body: 'Take care.', interval: '1'}]});
  backend.advance(2);
  backend.tick();
  const page = await open(backend, 'checkin');
  assert.deepEqual(page.calls, ['status']);
  assert.equal(backend.request('status').phase, 'sent');
});

test('opening the page without the link does not check in', async () => {
  const backend = saved(server());
  backend.advance(5);
  const page = await open(backend);
  assert.deepEqual(page.calls, ['status']);
  assert.notEqual(backend.request('status').lastCheckin, backend.now());
});

test('the reminder email links to the page that checks you in', () => {
  const backend = saved(server());
  backend.advance(15);
  backend.tick();
  const reminder = backend.sent[0];
  const link = /href="([^"]+)"[^>]*>Check in</.exec(reminder.htmlBody);
  assert.ok(link, 'the reminder has a Check in button');
  assert.equal(link[1], 'https://script.google.com/macros/s/test/exec#checkin');
  assert.match(reminder.htmlBody, /Clicking the button is enough/);
});

test('save is one click with no confirm', async () => {
  const backend = server();
  const page = await open(backend);
  assert.equal(page.$('intro').hidden, false);
  page.type('toInput', 'heir@example.com');
  page.key('toInput', 'Enter');
  page.type('toInput', 'friend@example.com');
  page.type('subject', 'Hello');
  page.type('body', 'Take care.');
  page.type('ownerEmail', 'owner@example.com');
  page.$('delivery').querySelector('input[value="them"]').click();
  page.$('form').requestSubmit();
  await page.until(() => page.message() === 'Saved.');
  assert.equal(page.confirms.length, 0);
  const status = backend.request('status');
  assert.equal(status.phase, 'armed');
  assert.equal(status.practice, false);
  assert.equal(status.messages[0].to, 'heir@example.com, friend@example.com');
  assert.equal(page.$('intro').hidden, true);
  assert.match(page.$('statusText').textContent, /Next letter goes out/);
  assert.equal(page.$('modeChip').textContent, 'Production mode');
});

test('recipients are typed like an email, one chip per person', async () => {
  const backend = saved(server());
  const page = await open(backend);
  assert.deepEqual(page.chips(), ['heir@example.com']);
  page.type('toInput', 'mina@example.com');
  page.key('toInput', 'Enter');
  page.type('toInput', 'ramin@example.com, sam@example.com,');
  page.type('toInput', 'HEIR@example.com');
  page.key('toInput', ',');
  assert.deepEqual(page.chips(), ['heir@example.com', 'mina@example.com', 'ramin@example.com', 'sam@example.com']);
  assert.equal(page.$('toInput').value, '');

  page.type('toInput', 'not-an-email');
  page.key('toInput', 'Enter');
  assert.equal(page.window.document.querySelector('#chips .addr:last-of-type').classList.contains('bad'), true);
  page.key('toInput', 'Backspace');
  assert.deepEqual(page.chips().length, 4);

  page.window.document.querySelector('#chips .addr button[aria-label="Remove sam@example.com"]').click();
  assert.deepEqual(page.chips(), ['heir@example.com', 'mina@example.com', 'ramin@example.com']);

  page.type('toInput', 'late@example.com');
  page.$('form').requestSubmit();
  await page.until(() => page.message() === 'Saved.');
  assert.equal(backend.request('status').messages[0].to, 'heir@example.com, mina@example.com, ramin@example.com, late@example.com');
  assert.deepEqual(page.chips(), ['heir@example.com', 'mina@example.com', 'ramin@example.com', 'late@example.com']);
});

test('a second letter gets its own recipients', async () => {
  const backend = saved(server());
  const page = await open(backend);
  page.$('add').click();
  assert.deepEqual(page.chips(), []);
  page.type('toInput', 'other@example.com');
  page.type('subject', 'Second');
  page.type('body', 'Another letter.');
  page.$('form').requestSubmit();
  await page.until(() => page.message() === 'Saved.');
  const tabs = [...page.$('switcher').children].map(tab => tab.textContent);
  assert.deepEqual(tabs, ['Letter 1', 'Letter 2']);
  const stored = [...backend.request('status').messages].map(message => message.to);
  assert.deepEqual(stored, ['heir@example.com', 'other@example.com']);
});

test('the timeline shows reminders and the send day', async () => {
  const page = await open(server());
  page.type('interval', '3, 19, 50');
  const steps = [...page.$('steps').children].map(item => item.className + ':' + item.querySelector('strong').textContent);
  assert.deepEqual(steps, ['start:Check-in', 'remind:Day 3', 'remind:Day 19', 'send:Day 50']);
  page.type('interval', '30, 10');
  assert.match(page.$('steps').textContent, /ascending order/);
});

test('both preview buttons email only you', async () => {
  const backend = saved(server(), {practice: false});
  const page = await open(backend);
  page.$('test').click();
  await page.until(() => page.message().startsWith('Preview email sent'));
  page.$('testCheckin').click();
  await page.until(() => page.message().startsWith('Check-in email sent'));
  assert.deepEqual(backend.sent.map(mail => mail.to), ['owner@example.com', 'owner@example.com']);
  assert.equal(backend.sent[0].subject, 'Hello');
  assert.match(backend.sent[0].htmlBody, /Preview\. Not sent to heir@example.com/);
  assert.match(backend.sent[1].subject, /are you OK/);
  assert.match(backend.sent[1].htmlBody, /Preview of your check-in email/);
});

test('previews wait until edits are saved', async () => {
  const backend = saved(server());
  const page = await open(backend);
  page.type('subject', 'Changed');
  page.$('testCheckin').click();
  await page.settle();
  assert.equal(page.message(), 'Save your edits first.');
  assert.deepEqual(page.calls, ['status']);
  assert.equal(backend.sent.length, 0);
});
