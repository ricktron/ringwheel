/**
 * Browser checks for PR 10b-3: the student display, Reveal on deck, Peek,
 * keyboard shortcuts and the record export.
 *
 * Runs from e2e/smoke.mjs, in real Chromium against the app's own IndexedDB,
 * in browser profiles of its own. Every student is invented. The clock is
 * fixed at Tuesday 1 December 2026.
 *
 * Step names give the acceptance test of the PR 10b blueprint they cover
 * (A20 to A25 for the display parts, A27 and A28 in smoke.mjs and present.mjs).
 */
import assert from 'node:assert/strict';
import { ALL_CLASSES, PLANT_CLASS, PLANT_FULL, RAW_PUT, READ_CLASS, SNAPSHOT } from './present.mjs';

const STUDENTS = ['Ada Sample', 'Ben Placeholder', 'Cy Demo', 'Dee Fixture', 'Eli Testcase', 'Fay Example', 'Gus Madeup', 'Hal Nobody'];
const DAY1 = '2026-12-01T15:00:00.000Z';
const TEACHER_ONLY_WARNING = 'Teacher only. This screen shows names that have not been revealed. Do not show it on the projector.';
const PEEK_MIRROR_WARNING = 'Do not use Peek while this screen is mirrored to the projector.';
const DISPLAY = {
  begin: 'Presentations will begin shortly',
  between: 'Next presenter coming up',
  finished: 'All presentations are complete',
  notConnected: 'This display is not showing a presentation. Open it from the Run view on the Presentations page.',
  unreadable: 'The display cannot read the presentation right now. It will try again.',
  damaged: 'The presentation record could not be read. Nothing is shown.',
};

/** Everything a projector could carry: the document as HTML (attributes and hidden text too), the tab title and the address. */
const everything = (tab) => tab.evaluate(() => `${document.documentElement.outerHTML}\n${document.title}\n${location.href}`);

/** All of the browser's own storage, as text: every database and every record, plus web storage and cookies. */
const BROWSER_STATE = async () => {
  const dbs = await indexedDB.databases();
  const out = { dbs: dbs.map((db) => `${db.name}@${db.version}`).sort(), data: {}, local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie };
  for (const { name } of dbs) {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    for (const store of db.objectStoreNames) {
      out.data[`${name}/${store}`] = await new Promise((resolve, reject) => {
        const req = db.transaction([store], 'readonly').objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    db.close();
  }
  return JSON.stringify(out);
};

export async function runDisplayChecks({ browser, app, step, shot, unnamedControls, downloadFrom }) {
  const requests = [];
  const errors = [];
  const watch = (context) => {
    context.on('request', (req) => requests.push(req.url()));
    context.on('page', (tab) => {
      tab.on('pageerror', (err) => errors.push(err.message));
      tab.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
    });
  };

  // =========================================================================
  await step('A22: opening the display in a completely empty browser writes nothing at all: no database, no class, no web storage', async () => {
    const empty = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
    watch(empty);
    const d = await empty.newPage();
    // Before anything of the app has run.
    await d.goto(`${app.url}/present/display?class=default-class&draw=some-draw`);
    await d.getByTestId('display-message').waitFor();
    assert.equal((await d.getByTestId('display-message').innerText()).trim(), DISPLAY.notConnected);
    // Longer than the fallback timer, so it has looked again at least once.
    await d.waitForTimeout(3600);
    assert.equal(await d.evaluate(BROWSER_STATE), JSON.stringify({ dbs: [], data: {}, local: {}, session: {}, cookie: '' }));
    // With no ids in the address at all.
    await d.goto(`${app.url}/present/display`);
    await d.getByTestId('display-message').waitFor();
    await d.waitForTimeout(500);
    assert.equal(await d.evaluate(BROWSER_STATE), JSON.stringify({ dbs: [], data: {}, local: {}, session: {}, cookie: '' }));
    await shot(d, 'd01-display-empty-browser');
    await empty.close();
  });

  // =========================================================================
  await step('A22: when another tab deletes the browser database while the display shows a name, the display takes the name down at once and does not bring the database back', async () => {
    const gone = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    watch(gone);
    const c = await gone.newPage();
    await c.goto(`${app.url}/classes`);
    await c.getByTestId('class-list').waitFor();
    await c.evaluate(PLANT_CLASS, { id: 'wipe', name: 'Wipe test', students: STUDENTS.slice(0, 3) });
    await c.goto(`${app.url}/present`);
    await c.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    await c.getByTestId('present-class').selectOption({ label: 'Wipe test' });
    await c.getByTestId('new-draw-title').fill('Wipe talks');
    await c.getByTestId('new-draw').click();
    await c.getByTestId('setup-view').waitFor();
    await c.getByTestId('draw-the-order').click();
    await c.getByTestId('confirm-yes').click();
    await c.getByTestId('run-view').waitFor();
    await c.locator('[data-testid="reveal"]:enabled').waitFor();
    await c.getByTestId('reveal').click();
    await c.getByTestId('presenting-name').waitFor();
    const href = await c.getByTestId('open-display').getAttribute('href');
    const v = await gone.newPage();
    await v.goto(`${app.url}${href}`);
    await v.getByTestId('display-name').waitFor();
    // Another tab clears the site's data: the database is deleted.
    await c.goto(`${app.url}/present/display`);
    const deleted = await c.evaluate(
      () =>
        new Promise((resolve) => {
          const req = indexedDB.deleteDatabase('ringwheel');
          req.onsuccess = () => resolve('deleted');
          req.onerror = () => resolve('error');
          req.onblocked = () => resolve('blocked');
        })
    );
    assert.equal(deleted, 'deleted');
    // Well inside the 3 second timer: the display reacted to losing the database, not to its timer.
    await v.waitForFunction(() => !document.querySelector('[data-testid="display-name"]'), null, { timeout: 1500 });
    await v.locator('[data-testid="display-message"][data-reason="not_connected"]').waitFor({ timeout: 5000 });
    for (const name of STUDENTS) assert.ok(!(await everything(v)).includes(name));
    await v.waitForTimeout(3500);
    assert.deepEqual(await v.evaluate(async () => (await indexedDB.databases()).map((db) => db.name)), [], 'the display brought the database back');
    await gone.close();
  });

  // The main profile: a console tab and a display tab, as a teacher with a projector has.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true, timezoneId: 'America/Chicago', locale: 'en-US' });
  await context.clock.setFixedTime(new Date(DAY1));
  watch(context);
  const t = await context.newPage();
  const d = await context.newPage();
  let displayLoads = 0;
  d.on('load', () => displayLoads++);
  await t.bringToFront();

  async function press(target, tab = t) {
    const before = Number(await tab.getByTestId('save-status').getAttribute('data-count'));
    await target.click();
    await tab.waitForFunction(
      (count) => {
        const el = document.querySelector('[data-testid="save-status"]');
        return el && Number(el.dataset.count) > count && ['saved', 'failed', 'notice'].includes(el.dataset.kind);
      },
      before,
      { timeout: 20000 }
    );
    return { kind: await tab.getByTestId('save-status').getAttribute('data-kind'), text: (await tab.getByTestId('save-status').innerText()).trim() };
  }
  const saved = async (target, tab = t) => {
    const result = await press(target, tab);
    assert.equal(result.kind, 'saved', `expected "Saved.", got: ${result.text}`);
  };
  const ready = (id) => t.locator(`[data-testid="${id}"]:enabled`).waitFor({ timeout: 10000 });
  const openPresent = async (query = '') => {
    await t.goto(`${app.url}/present${query}`);
    await t.locator('[data-testid="present-page"][data-loading="false"]').waitFor({ timeout: 15000 });
  };
  const chooseClass = async (name) => {
    await t.getByTestId('present-class').selectOption({ label: name });
    await t.locator('[data-testid="present-page"][data-loading="false"]').waitFor({ timeout: 15000 });
  };
  const classOf = (id) => t.evaluate(READ_CLASS, id);
  const drawOf = async (id, drawId) => (await classOf(id)).presentation.draws.find((draw) => draw.id === drawId);
  const presenting = async (tab = t) => ((await tab.getByTestId('presenting-name').count()) ? (await tab.getByTestId('presenting-name').innerText()).trim() : null);
  /** Wait until the display shows what storage says, then return what it shows. */
  const displayShows = async (expected, timeout = 8000) => {
    await d.waitForFunction(
      (want) => {
        const name = document.querySelector('[data-testid="display-name"]')?.textContent?.trim() ?? null;
        const state = document.querySelector('[data-testid="display-page"]')?.dataset.state;
        return (want.name === undefined || name === want.name) && (want.state === undefined || state === want.state);
      },
      expected,
      { timeout }
    );
  };
  const unrevealedOf = async (classId, drawId) => {
    const cls = await classOf(classId);
    const draw = cls.presentation.draws.find((item) => item.id === drawId);
    const seen = new Set(draw.entries.filter((entry) => entry.revealedAt !== null).map((entry) => entry.studentId));
    return cls.students.filter((student) => !seen.has(student.id)).map((student) => student.name);
  };
  async function displayHidesUnrevealed(classId, drawId, where) {
    const html = await everything(d);
    for (const name of await unrevealedOf(classId, drawId)) assert.ok(!html.includes(name), `${where}: "${name}" is on the display`);
    assert.ok(!/school\.invalid/.test(html), `${where}: an email address is on the display`);
  }

  const P = 'p7-history';
  let drawId = '';

  // =========================================================================
  await step('A21 and A22: the display follows the console without a reload, shows only revealed names (checked against the whole roster after every press), and never writes', async () => {
    await t.goto(`${app.url}/classes`);
    await t.getByTestId('class-list').waitFor();
    await t.evaluate(PLANT_CLASS, { id: P, name: 'Period 7 History', students: STUDENTS });
    await openPresent();
    await chooseClass('Period 7 History');
    await t.getByTestId('new-draw-title').fill('Revolutions');
    await saved(t.getByTestId('new-draw'));
    drawId = new URL(t.url()).searchParams.get('draw');
    await t.getByTestId('draw-the-order').click();
    await saved(t.getByTestId('confirm-yes'));
    await t.getByTestId('run-view').waitFor();

    // The link opens the display with two ids and nothing else.
    const href = await t.getByTestId('open-display').getAttribute('href');
    assert.equal(href, `/present/display?class=${P}&draw=${drawId}`);
    assert.equal(await t.getByTestId('open-display').getAttribute('target'), 'ringwheel-display');
    const before = await t.evaluate(SNAPSHOT);
    await d.goto(`${app.url}${href}`);
    await displayShows({ state: 'not_started' });
    assert.equal((await d.getByTestId('display-waiting').innerText()).trim(), DISPLAY.begin);
    assert.equal((await d.getByTestId('display-title').innerText()).trim(), 'Revolutions');
    assert.equal(await d.getByTestId('display-name').count(), 0);
    await displayHidesUnrevealed(P, drawId, 'before the first reveal');
    assert.equal(await d.evaluate(() => document.title), 'ringwheel', 'the display put something in the tab title');
    // No controls of any kind.
    assert.equal(await d.locator('button, a[href], input, select, textarea').count(), 0);
    await d.waitForTimeout(3500);
    assert.equal(await t.evaluate(SNAPSHOT), before, 'opening the display changed storage');
    await shot(d, 'd02-display-not-started');

    // A whole sequence in the console. After every saved press: the display catches up by itself, and shows nothing unrevealed.
    const draw = await drawOf(P, drawId);
    const [a, b, c, e] = draw.sequence;
    const nameOf = (index) => draw.entries[index].nameAtDraw;
    const steps = [
      ['absent', async () => {
        await t.getByTestId('toggle-list').click();
        await saved(t.getByLabel(`${nameOf(a)} is absent today`));
        await t.getByTestId('toggle-list').click();
      }, { state: 'not_started' }],
      ['reveal', async () => saved(t.getByTestId('reveal')), { state: 'presenting', name: nameOf(b) }],
      ['on deck', async () => saved(t.getByTestId('on-deck')), { state: 'presenting', name: nameOf(b) }],
      ['done', async () => saved(t.getByTestId('done')), { state: 'between' }],
      ['reveal the one on deck', async () => saved(t.getByTestId('reveal')), { state: 'presenting', name: nameOf(c) }],
      ['undo the reveal', async () => saved(t.getByTestId('undo')), { state: 'between' }],
      ['reveal again', async () => saved(t.getByTestId('reveal')), { state: 'presenting', name: nameOf(c) }],
      ['done', async () => saved(t.getByTestId('done')), { state: 'between' }],
      ['reveal', async () => saved(t.getByTestId('reveal')), { state: 'presenting', name: nameOf(e) }],
    ];
    for (const [what, act, expected] of steps) {
      await ready('undo').catch(() => undefined);
      await t.waitForTimeout(600);
      await act();
      await displayShows(expected);
      // Some presses do not change what the display shows (an absence, a second on-deck name). Make it read
      // storage again and settle, so the check below is of the display after the press, not before it.
      await d.evaluate(() => window.dispatchEvent(new Event('focus')));
      await d.waitForTimeout(400);
      await displayHidesUnrevealed(P, drawId, `after ${what}`);
      if (what === 'on deck') {
        assert.equal((await d.getByTestId('display-ondeck').innerText()).trim(), `On deck: ${nameOf(c)}`);
        await shot(d, 'd03-display-presenting-on-deck');
      }
    }
    assert.equal((await d.getByTestId('display-progress').innerText()).trim(), 'Presentation 3 of 8');
    assert.equal(displayLoads, 1, 'the display was reloaded to catch up');
    // Reloading the display shows the same thing, from storage.
    await d.reload();
    await displayShows({ state: 'presenting', name: nameOf(e) });
    await displayHidesUnrevealed(P, drawId, 'after a reload');
    // In all of that, the display wrote nothing: the only writes were the console's.
    const after = await t.evaluate(SNAPSHOT);
    await d.waitForTimeout(3500);
    assert.equal(await t.evaluate(SNAPSHOT), after);
  });

  // =========================================================================
  await step('A22: with no cross-window notices at all, the display still catches up, on focus and on its timer, and still shows nothing unrevealed', async () => {
    const deaf = await context.newPage();
    // This window never hears a notice: as if every message were missed.
    await deaf.addInitScript(() => {
      window.BroadcastChannel = undefined;
    });
    await deaf.goto(`${app.url}/present/display?class=${P}&draw=${drawId}`);
    await deaf.getByTestId('display-name').waitFor();
    const draw = await drawOf(P, drawId);
    await t.bringToFront();
    await ready('done');
    await saved(t.getByTestId('done'));
    // Timer only: within the 3 second fallback, plus a margin.
    const started = Date.now();
    await deaf.waitForFunction(() => document.querySelector('[data-testid="display-page"]')?.dataset.state === 'between', null, { timeout: 6000 });
    const waited = Date.now() - started;
    assert.ok(waited < 5000, `the display took ${waited} ms to catch up without notices`);
    // Focus is the other trigger.
    await ready('reveal');
    await saved(t.getByTestId('reveal'));
    await deaf.evaluate(() => window.dispatchEvent(new Event('focus')));
    await deaf.waitForFunction(() => document.querySelector('[data-testid="display-page"]')?.dataset.state === 'presenting', null, { timeout: 2000 });
    const now = await drawOf(P, drawId);
    const shownName = (await deaf.getByTestId('display-name').innerText()).trim();
    const current = now.entries.find((entry) => entry.status === 'presenting');
    assert.equal(shownName, current.nameAtDraw);
    const html = await everything(deaf);
    for (const entry of draw.entries) if (!now.entries.find((x) => x.studentId === entry.studentId).revealedAt) assert.ok(!html.includes(entry.nameAtDraw));
    await deaf.close();
  });

  // =========================================================================
  await step('A22: storage that cannot be read, a damaged record and a missing class each show a plain line and no name, and claim nothing; the display recovers when storage answers', async () => {
    const shaky = await context.newPage();
    await shaky.addInitScript(() => {
      const real = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (...args) {
        if (localStorage.getItem('e2e.displayReadFails')) throw new DOMException('The database could not be read.', 'UnknownError');
        return real.apply(this, args);
      };
    });
    await shaky.goto(`${app.url}/present/display?class=${P}&draw=${drawId}`);
    await shaky.getByTestId('display-name').waitFor();
    // A damaged roster around a valid presentation record: the name it was showing is taken down.
    const good = await classOf(P);
    await t.evaluate(RAW_PUT, { ...good, students: null });
    await shaky.evaluate(() => window.dispatchEvent(new Event('focus')));
    await shaky.locator('[data-testid="display-message"][data-reason="damaged"]').waitFor({ timeout: 5000 });
    for (const name of STUDENTS) assert.ok(!(await everything(shaky)).includes(name), `"${name}" stayed on the display with a damaged roster`);
    await t.evaluate(RAW_PUT, good);
    await shaky.evaluate(() => window.dispatchEvent(new Event('focus')));
    await shaky.getByTestId('display-name').waitFor({ timeout: 5000 });

    // Reading starts failing.
    await t.evaluate(() => localStorage.setItem('e2e.displayReadFails', '1'));
    await shaky.evaluate(() => window.dispatchEvent(new Event('focus')));
    await shaky.locator('[data-testid="display-message"][data-reason="unreadable"]').waitFor({ timeout: 5000 });
    assert.equal((await shaky.getByTestId('display-message').innerText()).trim(), DISPLAY.unreadable);
    // It drops the name it was showing rather than present something it can no longer confirm, and says nothing about saving.
    const html = await everything(shaky);
    for (const name of STUDENTS) assert.ok(!html.includes(name), `"${name}" is on the display while storage cannot be read`);
    assert.doesNotMatch(await shaky.locator('main').innerText(), /saved|not saved|nothing was changed/i);
    await shot(shaky, 'd04-display-unreadable');
    await t.evaluate(() => localStorage.removeItem('e2e.displayReadFails'));
    await shaky.evaluate(() => window.dispatchEvent(new Event('focus')));
    await shaky.getByTestId('display-name').waitFor({ timeout: 5000 });
    await shaky.close();

    // A record altered in storage: the seed of the order no longer matches. Nothing is named.
    const healthy = await classOf(P);
    const tampered = JSON.parse(JSON.stringify(healthy));
    tampered.presentation.draws[0].order.seed = tampered.presentation.draws[0].order.seed === 'f'.repeat(16) ? 'e'.repeat(16) : 'f'.repeat(16);
    await t.evaluate(RAW_PUT, tampered);
    await d.evaluate(() => window.dispatchEvent(new Event('focus')));
    await d.locator('[data-testid="display-message"][data-reason="damaged"]').waitFor({ timeout: 5000 });
    assert.equal((await d.getByTestId('display-message').innerText()).trim(), DISPLAY.damaged);
    for (const name of STUDENTS) assert.ok(!(await everything(d)).includes(name));
    await shot(d, 'd05-display-damaged');
    await t.evaluate(RAW_PUT, healthy);
    await d.evaluate(() => window.dispatchEvent(new Event('focus')));
    await d.getByTestId('display-name').waitFor({ timeout: 5000 });

    // A draw that is not in the class, and a class that is not here.
    const wrong = await context.newPage();
    await wrong.goto(`${app.url}/present/display?class=${P}&draw=not-a-draw`);
    await wrong.locator('[data-testid="display-message"][data-reason="not_connected"]').waitFor();
    await wrong.goto(`${app.url}/present/display?class=no-such-class&draw=${drawId}`);
    await wrong.locator('[data-testid="display-message"][data-reason="not_connected"]').waitFor();
    for (const name of STUDENTS) assert.ok(!(await everything(wrong)).includes(name));
    await wrong.close();
  });

  // =========================================================================
  await step('A23: the display follows "Continue in a new class" to the new class by itself, at the same presenter, and keeps following', async () => {
    const C = 'cap-display';
    await t.evaluate(PLANT_FULL, { id: C, name: 'Display 76', fill: 0.76 });
    await openPresent();
    await chooseClass('Display 76');
    await t.getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    const carried = new URL(t.url()).searchParams.get('draw');
    await ready('reveal');
    await saved(t.getByTestId('reveal'));
    const who = await presenting();
    await d.goto(`${app.url}/present/display?class=${C}&draw=${carried}`);
    await displayShows({ state: 'presenting', name: who });
    const loads = displayLoads;

    await t.bringToFront();
    await t.getByTestId('continue-in-new-class').click();
    await t.getByTestId('confirm-yes').click();
    await t.locator('[data-testid="save-status"][data-kind="saved"]').getByText(/Continued in "Display 76 \(continued\)"/).waitFor({ timeout: 20000 });
    const created = (await t.evaluate(ALL_CLASSES)).find((item) => item.name === 'Display 76 (continued)');
    // The display moved to the new class: its address now names the new class by id.
    await d.waitForFunction((id) => new URL(location.href).searchParams.get('class') === id, created.id, { timeout: 8000 });
    assert.equal(new URL(d.url()).searchParams.get('draw'), carried);
    await displayShows({ state: 'presenting', name: who });
    assert.equal(displayLoads, loads, 'the display was reopened to follow the continuation');
    // And it keeps following the new class.
    await t.getByTestId('run-view').waitFor();
    await ready('done');
    await saved(t.getByTestId('done'));
    await displayShows({ state: 'between' });
    await displayHidesUnrevealed(created.id, carried, 'after following a continuation');
    await shot(d, 'd06-display-after-continuation');
  });

  // =========================================================================
  await step('A24: keyboard shortcuts are off on every page load; when on they act outside text fields and dialogs only, held keys and modifier keys do nothing, and a whole meeting runs from the keyboard', async () => {
    const K = 'p8-keys';
    await t.evaluate(PLANT_CLASS, { id: K, name: 'Period 8 Keys', students: STUDENTS.slice(0, 4) });
    await openPresent();
    await chooseClass('Period 8 Keys');
    await t.getByTestId('new-draw-title').fill('Keyboard talks');
    await saved(t.getByTestId('new-draw'));
    const keyDraw = new URL(t.url()).searchParams.get('draw');
    await t.getByTestId('draw-the-order').click();
    await saved(t.getByTestId('confirm-yes'));
    await t.getByTestId('run-view').waitFor();
    const events = async () => (await drawOf(K, keyDraw)).events.length;

    // Off by default: a key does nothing.
    assert.equal(await t.getByTestId('shortcuts-switch').isChecked(), false);
    assert.equal(await t.getByTestId('shortcuts-help').count(), 0);
    const start = await events();
    await t.locator('body').click({ position: { x: 5, y: 5 } });
    await t.keyboard.press('n');
    await t.waitForTimeout(800);
    assert.equal(await events(), start, 'a key acted with shortcuts off');

    // On.
    await t.getByTestId('shortcuts-switch').check();
    assert.match(await t.getByTestId('shortcuts-help').innerText(), /N: Reveal next presenter\. D: Done\. O: Show next on deck\. U: Undo\./);
    await shot(t, 'd07-shortcuts-on');

    // Not while a field has focus: the checkbox in the list of students is an input.
    await t.getByTestId('toggle-list').click();
    await t.getByTestId('student-list').locator('input[type="checkbox"]').first().focus();
    await t.keyboard.press('n');
    await t.waitForTimeout(800);
    assert.equal(await events(), start, 'a key acted while a form field had focus');
    // Not while a question is open.
    await t.getByTestId('student-list').getByRole('button', { name: /^Skip / }).first().click();
    await t.getByTestId('skip-dialog').waitFor();
    await t.keyboard.press('n');
    await t.keyboard.press('d');
    await t.waitForTimeout(800);
    assert.equal(await events(), start, 'a key acted while a dialog was open');
    await t.getByTestId('skip-dialog').getByRole('button', { name: 'Cancel' }).click();
    await t.getByTestId('toggle-list').click();
    // Not with a modifier.
    await t.locator('body').click({ position: { x: 5, y: 5 } });
    await t.keyboard.press('Alt+n');
    await t.keyboard.press('Shift+Alt+N');
    await t.waitForTimeout(800);
    assert.equal(await events(), start, 'a key with a modifier acted');

    // A held key presses once: the browser repeats it, the console ignores the repeats.
    await t.keyboard.down('n');
    await t.keyboard.down('n');
    await t.keyboard.down('n');
    await t.keyboard.up('n');
    await t.getByTestId('presenting-name').waitFor();
    await t.waitForTimeout(800);
    assert.equal(await events(), start + 1, 'a held key revealed more than once');

    // The rest of the meeting from the keyboard: D, O, N, U, N, D, then N and D to the end.
    const key = async (k) => {
      await t.locator('[data-testid="undo"]:enabled, [data-testid="reveal"]:enabled').first().waitFor({ timeout: 5000 });
      await t.waitForTimeout(550);
      const before = await events();
      await t.keyboard.press(k);
      await t.waitForTimeout(200);
      for (let i = 0; i < 30 && (await events()) === before; i++) await t.waitForTimeout(100);
      return (await events()) - before;
    };
    assert.equal(await key('d'), 1);
    assert.equal(await key('o'), 1);
    assert.ok((await t.getByTestId('on-deck-name').count()) === 1, 'O did not put anyone on deck');
    assert.equal(await key('n'), 1);
    assert.equal(await key('u'), 1);
    assert.equal(await presenting(), null, 'U did not undo the reveal');
    for (let i = 0; i < 10 && (await drawOf(K, keyDraw)).status !== 'finished'; i++) {
      await key((await presenting()) ? 'd' : 'n');
    }
    assert.equal((await drawOf(K, keyDraw)).status, 'finished', 'the meeting could not be run to the end from the keyboard');
    assert.equal((await t.getByTestId('nobody-presenting').innerText()).trim(), 'All presentations are complete.');

    // A reload: off again.
    await t.reload();
    await t.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    assert.equal(await t.getByTestId('shortcuts-switch').isChecked(), false);
    assert.equal(await t.evaluate(() => JSON.stringify({ ...localStorage })).then((text) => /shortcut/i.test(text)), false, 'the switch was remembered');
  });

  // =========================================================================
  await step('A25: Peek shows the order only while held, with the teacher-only warnings, and is gone on release, on window blur, when the tab is hidden, and after 10 seconds', async () => {
    await openPresent();
    await chooseClass('Period 7 History');
    await openPresent(`?draw=${drawId}`);
    await t.getByTestId('run-view').waitFor();
    const peek = t.getByTestId('peek-button');
    const panel = t.getByTestId('peek-panel');
    const hidden = await unrevealedOf(P, drawId);
    const noneOnPage = async (where) => {
      const html = await everything(t);
      for (const name of hidden) assert.ok(!html.includes(name), `${where}: "${name}" is on the page`);
    };
    await noneOnPage('before Peek');
    assert.match(await t.getByTestId('peek').innerText(), /Teacher only\. Shows who is coming up while you hold it\. Do not use Peek while this screen is mirrored to the projector\./);

    // Held with the mouse.
    await peek.scrollIntoViewIfNeeded();
    const box = await peek.boundingBox();
    await t.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await t.mouse.down();
    await panel.waitFor();
    assert.equal((await t.getByTestId('peek-warning').innerText()).trim(), TEACHER_ONLY_WARNING);
    assert.match(await panel.innerText(), new RegExp(PEEK_MIRROR_WARNING.replace(/\./g, '\\.')));
    const listed = await t.getByTestId('peek-list').locator('li').allInnerTexts();
    assert.ok(listed.length >= 3);
    assert.ok(hidden.some((name) => listed.some((line) => line.includes(name))), 'Peek did not show who is coming up');
    await shot(t, 'd08-peek-held');
    await t.mouse.up();
    await panel.waitFor({ state: 'detached', timeout: 1000 });
    await noneOnPage('after releasing Peek');

    // Released somewhere else.
    await t.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await t.mouse.down();
    await panel.waitFor();
    await t.mouse.move(5, 5);
    await t.mouse.up();
    await panel.waitFor({ state: 'detached', timeout: 1000 });

    // Window blur while held.
    await peek.focus();
    await t.keyboard.down(' ');
    await panel.waitFor();
    await t.evaluate(() => window.dispatchEvent(new Event('blur')));
    await panel.waitFor({ state: 'detached', timeout: 1000 });
    await t.keyboard.up(' ');

    // Tab hidden while held.
    await peek.focus();
    await t.keyboard.down(' ');
    await panel.waitFor();
    await t.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await panel.waitFor({ state: 'detached', timeout: 1000 });
    await t.keyboard.up(' ');
    await t.evaluate(() => {
      delete document.visibilityState;
    });

    // Held for longer than 10 seconds: it closes by itself while still held.
    await peek.focus();
    await t.keyboard.down(' ');
    await panel.waitFor();
    await t.waitForTimeout(9000);
    assert.equal(await panel.count(), 1, 'Peek closed too early');
    await panel.waitFor({ state: 'detached', timeout: 2500 });
    await noneOnPage('after Peek timed out while held');
    await t.keyboard.up(' ');
    // Holding it again shows it again.
    await t.keyboard.down(' ');
    await panel.waitFor();
    await t.keyboard.up(' ');
    await panel.waitFor({ state: 'detached', timeout: 1000 });

    // Nothing was written by any of this.
    const before = await t.evaluate(SNAPSHOT);
    await t.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await t.mouse.down();
    await t.mouse.up();
    assert.equal(await t.evaluate(SNAPSHOT), before);
  });

  // =========================================================================
  await step('the record downloads as a classroom record (CSV), not a backup: one row per presenter in drawn order, and no cell a spreadsheet would run as a formula', async () => {
    const R = 'p9-record';
    await t.evaluate(PLANT_CLASS, { id: R, name: 'Period 9 Record', students: ['=HYPERLINK("http://x.invalid")', '+SUM(1,2)', 'Ada "Quoted", Sample', '@cmd'] });
    await openPresent();
    await chooseClass('Period 9 Record');
    await t.getByTestId('new-draw-title').fill('-Formula title');
    await saved(t.getByTestId('new-draw'));
    await t.getByTestId('draw-the-order').click();
    await saved(t.getByTestId('confirm-yes'));
    await t.getByTestId('run-view').waitFor();
    await ready('reveal');
    await saved(t.getByTestId('reveal'));
    await ready('done');
    await saved(t.getByTestId('done'));
    await t.getByTestId('tab-record').click();
    // Behind the teacher-only gate, like the rest of the record.
    assert.equal(await t.getByTestId('record-csv').count(), 0);
    await t.getByTestId('show-record').click();
    assert.match(await t.getByTestId('record-csv-note').innerText(), /It is not a backup\. RingWheel cannot restore anything from it\./);
    const file = await downloadFrom(t, () => t.getByTestId('record-csv').click());
    assert.equal(file.name, 'presentation-record-2026-12-01.csv');
    const lines = file.text.trim().split('\r\n');
    assert.equal(lines[0], 'Draw,Place drawn,Presenter,Added later,Place now,Status,Done on,Reason,Revealed,Held until');
    assert.equal(lines.length, 5);
    assert.ok(lines.slice(1).every((line) => line.startsWith("'-Formula title,")), 'the title can start a formula');
    assert.ok(file.text.includes(`"'=HYPERLINK(""http://x.invalid"")"`));
    assert.ok(file.text.includes(`"'+SUM(1,2)"`));
    assert.ok(file.text.includes("'@cmd"));
    assert.ok(file.text.includes('"Ada ""Quoted"", Sample"'));
    assert.equal(lines.filter((line) => /,Done,2026-12-01,/.test(line)).length, 1);
    assert.ok(!/backup/i.test(file.text));
    await shot(t, 'd09-record-export');
  });

  // =========================================================================
  await step('A20 (display and new controls): the display fits and is readable on projector, desktop, tablet and phone, with long names; the new console controls have accessible names', async () => {
    const LONG = 'L1';
    await t.evaluate(PLANT_CLASS, { id: LONG, name: 'Long names', students: ['Maximiliana Wolfeschlegelsteinhausen-Bergerdorff', 'Bo Li'] });
    await openPresent();
    await chooseClass('Long names');
    await t.getByTestId('new-draw-title').fill('The history and future of the Wolfeschlegelsteinhausen family estate, a very long presentation title');
    await saved(t.getByTestId('new-draw'));
    const longDraw = new URL(t.url()).searchParams.get('draw');
    await t.getByTestId('draw-the-order').click();
    await saved(t.getByTestId('confirm-yes'));
    await t.getByTestId('run-view').waitFor();
    await t.getByTestId('shortcuts-switch').check();
    assert.deepEqual(await unnamedControls(t), [], 'a console control has no accessible name');
    for (let i = 0; i < 2; i++) {
      await ready('reveal');
      if ((await t.getByTestId('presenting-name').innerText().catch(() => '')).includes('Maximiliana')) break;
      await saved(t.getByTestId('reveal'));
      if ((await presenting()).includes('Maximiliana')) break;
      await ready('done');
      await saved(t.getByTestId('done'));
    }
    assert.ok((await presenting()).includes('Maximiliana'));
    await d.goto(`${app.url}/present/display?class=${LONG}&draw=${longDraw}`);
    await d.getByTestId('display-name').waitFor();
    for (const [name, width, height] of [
      ['projector-1920', 1920, 1080],
      ['desktop-1440', 1440, 900],
      ['tablet-768', 768, 1024],
      ['phone-390', 390, 844],
    ]) {
      await d.setViewportSize({ width, height });
      await d.waitForTimeout(150);
      const overflow = await d.evaluate(() => Math.max(document.documentElement.scrollWidth - window.innerWidth, 0));
      assert.ok(overflow <= 1, `${name}: the display is ${overflow}px wider than the screen`);
      const box = await d.getByTestId('display-name').boundingBox();
      assert.ok(box.x >= -1 && box.x + box.width <= width + 1, `${name}: the name runs off the screen`);
      await shot(d, `d10-display-long-${name}`);
    }
    // On a projector the name is very large and has high contrast.
    await d.setViewportSize({ width: 1920, height: 1080 });
    await d.goto(`${app.url}/present/display?class=${P}&draw=${drawId}`);
    await d.getByTestId('display-name').waitFor();
    const size = await d.getByTestId('display-name').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(size >= 160, `the name is only ${size}px on a projector`);
    const contrast = await d.getByTestId('display-name').evaluate((el) => {
      const probe = document.createElement('canvas').getContext('2d');
      const rgb = (css) => {
        probe.fillStyle = css;
        probe.fillRect(0, 0, 1, 1);
        return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const fg = lum(rgb(getComputedStyle(el).color));
      const bg = lum(rgb(getComputedStyle(document.body).backgroundColor));
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    assert.ok(contrast >= 7, `contrast is only ${contrast.toFixed(1)}:1`);
    assert.equal(await d.locator('[aria-live="polite"]').count(), 1, 'changes on the display are not announced');
    await shot(d, 'd11-display-projector');
    // The console at the same four sizes, with the new controls.
    await openPresent();
    await chooseClass('Period 7 History');
    await openPresent(`?draw=${drawId}`);
    await t.getByTestId('run-view').waitFor();
    for (const [name, width, height] of [
      ['projector-1920', 1920, 1080],
      ['desktop-1440', 1440, 900],
      ['tablet-768', 768, 1024],
      ['phone-390', 390, 844],
    ]) {
      await t.setViewportSize({ width, height });
      await t.waitForTimeout(150);
      const overflow = await t.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `${name}: the console is ${overflow}px wider than the screen`);
      await shot(t, `d12-console-run-${name}`);
    }
    await t.setViewportSize({ width: 1440, height: 900 });
  });

  await step('the display and the new console features made no request off the site, put only ids in the display address, and raised no page error', async () => {
    const foreign = requests.filter((url) => !url.startsWith(app.url) && !/^(data|blob):/.test(url));
    assert.deepEqual(foreign, []);
    for (const url of requests.filter((item) => new URL(item).pathname === '/present/display')) {
      assert.match(new URL(url).search, /^(|\?class=[A-Za-z0-9-]{1,36}&draw=[A-Za-z0-9-]{1,36})$/, `unexpected display address: ${url}`);
    }
    assert.match(d.url(), /\/present\/display\?class=[A-Za-z0-9-]+&draw=[A-Za-z0-9-]+$/);
    assert.deepEqual(errors, []);
  });

  await context.close();
}
