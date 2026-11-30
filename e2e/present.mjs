/**
 * Browser checks for the teacher console of Presentation Draw (PR 10b-2).
 *
 * Runs from e2e/smoke.mjs, in real Chromium against the app's real
 * IndexedDB. Every student is invented. The clock is fixed, so "today" is
 * Tuesday 1 December 2026 until a step moves it.
 *
 * The step names say which acceptance test of the PR 10b blueprint they cover
 * (A5 to A20, and A26 in smoke.mjs's hosted-build part).
 */
import assert from 'node:assert/strict';

const STUDENTS = ['Ada Sample', 'Ben Placeholder', 'Cy Demo', 'Dee Fixture', 'Eli Testcase', 'Fay Example', 'Gus Madeup', 'Hal Nobody', 'Ivy Pretend', 'Jo Invented'];
const MIRROR_NOTE = 'This view shows only names you have revealed, except while you hold Peek. For the projector, use the student display.';
const TEACHER_SCREEN_NOTE = 'Teacher screen. For the projector, use the student display: open it from the Run view.';
const TEACHER_ONLY_WARNING = 'Teacher only. This screen shows names that have not been revealed. Do not show it on the projector.';
const HIDDEN_NOT_LOCKED = "Hidden from the projector, not locked. Anyone who can use this computer's browser, or open a backup file, can see the order.";
const STALE = 'This class changed in another tab or window. Showing the current state.';
const DAY1 = '2026-12-01T15:00:00.000Z';
const DAY8 = '2026-12-08T15:00:00.000Z';

// ---------------------------------------------------------------------------
// Code that runs inside the page, against the app's own database, exactly as
// another tab of the app would.
// ---------------------------------------------------------------------------

export const READ_CLASS = async (id) => {
  const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
  const store = await IndexedDbStore.open(indexedDB);
  const found = await store.getWorkspace(id);
  store.close();
  return found;
};

/** Everything in browser storage, as text, for "nothing changed" checks. */
export const SNAPSHOT = async () => {
  const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
  const store = await IndexedDbStore.open(indexedDB);
  const classes = await store.listWorkspaces();
  const bundles = [];
  for (const workspace of classes) bundles.push(await store.getBundle(workspace.id));
  const recovery = await store.listRecoveryPoints();
  store.close();
  return JSON.stringify({ bundles, recovery });
};

export const ALL_CLASSES = async () => {
  const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
  const store = await IndexedDbStore.open(indexedDB);
  const classes = await store.listWorkspaces();
  store.close();
  return classes.map((workspace) => ({ id: workspace.id, name: workspace.name, moved: workspace.presentation?.movedTo ?? null, from: workspace.presentation?.continuedFrom ?? null }));
};

/** Put a ready-made class into storage, the way a restore does. */
export const PLANT_CLASS = async ({ id, name, students }) => {
  const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
  const { createWorkspace } = await import('/src/data/local/schema.ts');
  const store = await IndexedDbStore.open(indexedDB);
  const at = '2026-11-01T14:00:00.000Z';
  const base = createWorkspace(name, new Date(at));
  const roster = students.map((student, i) => ({ id: `s${String(i + 1).padStart(2, '0')}`, name: student, email: '', active: true, createdAt: at }));
  await store.putBundles([{ workspace: { ...base, id, rev: 3, students: roster }, spins: [] }]);
  store.close();
};

/** A class whose presentation history really is this full, measured in the bytes a backup file holds. */
export const PLANT_FULL = async ({ id, name, fill }) => {
  const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
  const { createWorkspace } = await import('/src/data/local/schema.ts');
  const { PRESENTATION_LIMITS } = await import('/src/presentation/types.ts');
  const { presentationUsage } = await import('/src/presentation/capacity.ts');
  const { validatePresentation } = await import('/src/presentation/validate.ts');
  const { nearlyFull } = await import('/tests/presentation/scenarios.ts');
  const { plantLargeClass } = await import('/tests/presentation/continuation-scenarios.ts');
  const { rosterOf, T0 } = await import('/tests/presentation/random-actions.ts');
  const store = await IndexedDbStore.open(indexedDB);
  if (fill === 'limit') {
    await plantLargeClass(store, 'at the limit', { id, name });
  } else {
    const checked = validatePresentation(nearlyFull(Math.round(PRESENTATION_LIMITS.budgetBytes * fill) + 3000));
    if (!checked.ok) throw new Error(checked.problems[0]);
    const students = rosterOf(8).map((s) => ({ id: s.id, name: s.name, email: '', active: true, createdAt: T0 }));
    await store.putBundles([{ workspace: { ...createWorkspace(name, new Date(T0)), id, schemaVersion: 2, rev: 2, students, presentation: checked.value }, spins: [] }]);
  }
  const usage = presentationUsage((await store.getWorkspace(id)).presentation);
  store.close();
  return { level: usage.level, percent: Math.floor(usage.fraction * 100), bytes: usage.bytes };
};

/** Write a class record straight into IndexedDB, with none of the app's checks. This is how damage is simulated. */
export const RAW_PUT = async (workspace) => {
  await new Promise((resolve, reject) => {
    const open = indexedDB.open('ringwheel');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['workspaces'], 'readwrite');
      tx.objectStore('workspaces').put(workspace);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
};

// ---------------------------------------------------------------------------

export async function runPresentChecks({ browser, app, step, shot, unnamedControls, downloadFrom, asFile, spinOnce, waitForLogStatus }) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    acceptDownloads: true,
    timezoneId: 'America/Chicago',
    locale: 'en-US',
  });
  await context.clock.setFixedTime(new Date(DAY1));
  const requests = [];
  context.on('request', (req) => requests.push(req.url()));
  /** Every address a tab showed, including ones the app set without loading a page. */
  const addresses = [];
  context.on('page', (tab) => tab.on('framenavigated', (frame) => frame === tab.mainFrame() && addresses.push(frame.url())));
  const errors = [];
  const t = await context.newPage();
  const t2 = await context.newPage();
  for (const tab of [t, t2]) {
    tab.on('pageerror', (err) => errors.push(err.message));
    tab.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
  }
  await t.bringToFront();

  const classOf = (id, tab = t) => tab.evaluate(READ_CLASS, id);
  const drawOf = async (id, drawId, tab = t) => (await classOf(id, tab)).presentation.draws.find((draw) => draw.id === drawId);
  const status = (tab = t) => tab.getByTestId('save-status');
  const statusText = async (tab = t) => (await status(tab).innerText()).trim();

  /** Click, then wait for the page to say what happened. Returns the kind ('saved', 'failed', 'notice') and the words. */
  async function press(target, tab = t) {
    const before = Number(await status(tab).getAttribute('data-count'));
    await target.click();
    await tab.waitForFunction(
      (count) => {
        const el = document.querySelector('[data-testid="save-status"]');
        return el && Number(el.dataset.count) > count && ['saved', 'failed', 'notice'].includes(el.dataset.kind);
      },
      before,
      { timeout: 20000 }
    );
    return { kind: await status(tab).getAttribute('data-kind'), text: await statusText(tab) };
  }
  const saved = async (target, tab = t) => {
    const result = await press(target, tab);
    assert.equal(result.kind, 'saved', `expected "Saved.", got: ${result.text}`);
    return result;
  };
  /** Answer the open confirmation with its confirm button. */
  const confirm = (tab = t) => saved(tab.getByTestId('confirm-yes'), tab);
  /**
   * The controls stay off for half a second after every press. Before asserting that a control is off
   * for a reason of its own, wait that out, so the assertion cannot pass by accident.
   */
  const settled = (tab = t) => tab.waitForTimeout(700);

  const openPresent = async (query = '', tab = t) => {
    await tab.goto(`${app.url}/present${query}`);
    await tab.locator('[data-testid="present-page"][data-loading="false"]').waitFor({ timeout: 15000 });
  };
  const chooseClass = async (name, tab = t) => {
    await tab.getByTestId('present-class').selectOption({ label: name });
    await tab.locator('[data-testid="present-page"][data-loading="false"]').waitFor({ timeout: 15000 });
  };
  const tabTo = async (view, tab = t) => {
    await tab.getByTestId(`tab-${view}`).click();
    await tab.locator(`[data-testid="present-page"][data-view="${view}"]`).waitFor();
  };
  const nameOfEntry = (cls, draw, index) => cls.students.find((s) => s.id === draw.entries[index].studentId)?.name ?? draw.entries[index].nameAtDraw;
  const presentingName = async (tab = t) => ((await tab.getByTestId('presenting-name').count()) ? (await tab.getByTestId('presenting-name').innerText()).trim() : null);

  /**
   * Everything a projector would carry: the whole document as HTML (so
   * attributes and hidden text count too), the tab title and the address.
   */
  const everythingShown = (tab = t) => tab.evaluate(() => `${document.documentElement.outerHTML}\n${document.title}\n${location.href}`);
  async function assertNoneShown(names, where, tab = t) {
    const html = await everythingShown(tab);
    for (const name of names) assert.ok(!html.includes(name), `${where}: "${name}" is on the page, in the tab title or in the address`);
    assert.doesNotMatch(html, /projector[- ]safe/i, `${where}: a screen is described as projector-safe`);
  }
  /** Names the class has not been shown: unrevealed presenters, and anyone on the roster who is not in the draw. */
  const unrevealedNames = (cls, draw) => {
    const shown = new Set(draw.entries.filter((entry) => entry.revealedAt !== null).map((entry) => entry.studentId));
    const names = new Set(cls.students.filter((s) => !shown.has(s.id)).map((s) => s.name));
    draw.entries.forEach((entry) => {
      if (entry.revealedAt === null) names.add(entry.nameAtDraw);
    });
    return [...names];
  };
  const noOverflow = async (label, tab = t) => {
    const overflow = await tab.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `${label}: the page is ${overflow}px wider than the screen`);
  };

  const P5 = 'p5-biology';
  let drawId = '';
  let labId = '';
  const roles = {};

  // =========================================================================
  await step('A5: a teacher sets up a draw, draws the order, reveals and marks Done; a reload shows the same presenter and progress', async () => {
    await t.goto(`${app.url}/classes`);
    await t.getByTestId('class-list').waitFor();
    await t.evaluate(PLANT_CLASS, { id: P5, name: 'Period 5 Biology', students: STUDENTS });
    await t.reload();
    await t.getByTestId('class-list').waitFor();

    // Opening the page writes nothing: presentation data appears only when the teacher makes something.
    const before = await t.evaluate(SNAPSHOT);
    await t.getByRole('link', { name: 'Presentations' }).click();
    await t.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    assert.match(t.url(), /\/present$/);
    await chooseClass('Period 5 Biology');
    await t.getByTestId('home-view').waitFor();
    assert.equal((await t.getByTestId('no-draws').innerText()).trim(), 'This class has no presentation draws yet.');
    assert.equal((await t.getByTestId('hidden-not-locked').innerText()).trim(), HIDDEN_NOT_LOCKED);
    assert.equal(await statusText(), 'Nothing has been changed on this page yet.');
    assert.equal((await t.getByTestId('today-line').innerText()).trim(), 'Today is Tuesday, December 1, 2026.');
    assert.equal(await t.evaluate(SNAPSHOT), before, 'opening the Presentations page changed storage');
    assert.equal((await t.getByTestId('screen-notice').innerText()).trim(), TEACHER_SCREEN_NOTE);
    await shot(t, 'p01-home-empty');

    // Create a draft. The address carries ids only.
    await t.getByTestId('new-draw-title').fill('Biome talks');
    await saved(t.getByTestId('new-draw'));
    await t.getByTestId('setup-view').waitFor();
    assert.match(t.url(), /\/present\?draw=[0-9a-f-]{36}&view=setup$/);
    drawId = new URL(t.url()).searchParams.get('draw');
    assert.equal((await classOf(P5)).presentation.draws[0].status, 'draft');

    // Timing, with the arithmetic in a sentence before anything is saved.
    await t.getByLabel('Minutes per presentation').fill('6');
    assert.equal((await t.getByTestId('timing-sentence').innerText()).trim(), '6 minutes each, 1 minute between, 45 minutes available: 6 presentations per meeting.');
    assert.equal((await drawOf(P5, drawId)).timing.minutesPerPresentation, 5, 'typing in the box saved something');
    await saved(t.getByTestId('save-timing'));
    assert.equal((await drawOf(P5, drawId)).timing.minutesPerPresentation, 6);

    // Dates: one, several by weekday, skip one, a different length for one, remove one.
    await t.getByTestId('one-date').fill('2026-12-01');
    await saved(t.getByTestId('add-date'));
    await t.getByTestId('several-start').fill('2026-12-03');
    await t.getByLabel('Tue', { exact: true }).check();
    await t.getByLabel('Thu', { exact: true }).check();
    await t.getByLabel('How many dates').fill('4');
    assert.equal((await t.getByTestId('add-several').innerText()).trim(), 'Add 4 dates');
    await saved(t.getByTestId('add-several'));
    await saved(t.getByRole('button', { name: 'Skip Thursday, December 3, 2026' }));
    await t.getByRole('button', { name: 'Change the time for Tuesday, December 8, 2026' }).click();
    await t.getByLabel('Minutes on this date (blank: the usual)').fill('20');
    await saved(t.getByRole('button', { name: 'Save this date' }));
    await saved(t.getByRole('button', { name: 'Remove Tuesday, December 15, 2026' }));
    assert.deepEqual((await drawOf(P5, drawId)).meetings, [
      { date: '2026-12-01', state: 'planned', minutesAvailable: null, fixedCount: null },
      { date: '2026-12-03', state: 'skipped', minutesAvailable: null, fixedCount: null },
      { date: '2026-12-08', state: 'planned', minutesAvailable: 20, fixedCount: null },
      { date: '2026-12-10', state: 'planned', minutesAvailable: null, fixedCount: null },
    ]);

    // Who is in: one student left out for good, one until a date, one not presenting in this class at all.
    await t.getByRole('button', { name: 'Leave Ben Placeholder out of this draw' }).click();
    await t.getByTestId('exclude-dialog').waitFor();
    await confirm();
    await t.getByRole('button', { name: 'Leave Cy Demo out of this draw' }).click();
    await t.getByLabel('Back on (optional)').fill('2026-12-08');
    await confirm();
    await t.getByRole('button', { name: 'Who is presenting in this class…' }).click();
    await t.getByTestId('students-view').waitFor();
    await t.getByRole('button', { name: 'Ada Sample is not presenting in this class' }).click();
    await t.getByTestId('inactive-dialog').getByLabel('Reason').selectOption({ label: 'Left the class' });
    await confirm();
    await shot(t, 'p02-who-is-presenting');
    await t.getByTestId('tab-home').click();
    await t.getByTestId('draw-list').locator('li').filter({ hasText: 'Biome talks' }).getByTestId('open-draw').click();
    await t.getByTestId('setup-view').waitFor();
    assert.equal(
      (await t.getByTestId('draft-summary').innerText()).trim(),
      '8 students will be placed in the order. 2 students are left out. 2 meetings are needed at 6 presentations per meeting. 3 dates are entered.'
    );
    await shot(t, 'p03-setup');

    // "Draw the order" asks first, and says what it means.
    await t.getByTestId('draw-the-order').click();
    const dialog = t.getByTestId('draw-dialog');
    await dialog.waitFor();
    const said = await dialog.innerText();
    assert.match(said, /8 students will be put into a random order\. 2 students are left out and will not be in it\./);
    assert.match(said, /Once drawn, the order is fixed/);
    assert.match(said, /redrawn up to 5 times, and only until the first presenter is revealed/);
    assert.match(said, /Every order, including one that is replaced, is kept in the record/);
    assert.ok(said.includes(HIDDEN_NOT_LOCKED));
    await shot(t, 'p04-draw-dialog');
    assert.equal((await drawOf(P5, drawId)).order, null, 'the order was drawn before the teacher confirmed');
    await confirm();
    await t.getByTestId('run-view').waitFor();
    assert.match(t.url(), /\/present\?draw=[0-9a-f-]{36}$/, 'the address should hold the draw id and nothing else');
    let draw = await drawOf(P5, drawId);
    assert.equal(draw.status, 'ready');
    assert.equal(draw.order.inputIds.length, 8);
    assert.deepEqual(draw.order.inputIds, ['s03', 's04', 's05', 's06', 's07', 's08', 's09', 's10']);
    assert.match(draw.order.seed, /^[0-9a-f]{16}$/);

    // Redraw, while nobody has been revealed. The first order is kept.
    await tabTo('setup');
    assert.match(await t.getByTestId('redraws-left').innerText(), /5 redraws left/);
    await t.getByTestId('redraw').click();
    assert.match(await t.getByTestId('redraw-dialog').innerText(), /The current order is not deleted\. It stays in the record, marked as replaced\./);
    await confirm();
    await t.getByTestId('run-view').waitFor();
    const redrawn = await drawOf(P5, drawId);
    assert.equal(redrawn.order.superseded.length, 1);
    assert.deepEqual(redrawn.order.superseded[0].drawn, draw.order.drawn);
    assert.equal(redrawn.order.superseded[0].seed, draw.order.seed);
    await tabTo('setup');
    assert.match(await t.getByTestId('redraws-left').innerText(), /4 redraws left/);
    await tabTo('run');
    draw = redrawn;

    // Reveal: one press, no dialog. The presenter is the first in the order who may present today.
    const cls = await classOf(P5);
    const today = draw.sequence.filter((index) => draw.entries[index].studentId !== 's03');
    assert.equal((await t.getByTestId('nobody-presenting').innerText()).trim(), 'Nobody is presenting.');
    assert.equal((await saved(t.getByTestId('reveal'))).text, 'Saved.');
    assert.equal(await presentingName(), nameOfEntry(cls, draw, today[0]));
    assert.equal(await t.getByTestId('confirm-dialog').count(), 0);
    await shot(t, 'p05-run-presenting');
    await saved(t.getByTestId('done'));
    assert.equal((await t.getByTestId('run-progress').innerText()).trim(), '1 of 8 done. 1 presented today.');
    await saved(t.getByTestId('reveal'));
    assert.equal(await presentingName(), nameOfEntry(cls, draw, today[1]));

    // Reload: the same draw, presenter and progress, from the address and storage.
    const address = t.url();
    await t.reload();
    await t.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    assert.equal(t.url(), address);
    assert.equal(await presentingName(), nameOfEntry(cls, draw, today[1]));
    assert.equal((await t.getByTestId('run-progress').innerText()).trim(), '1 of 8 done. 1 presented today.');
    assert.equal((await t.getByTestId('draw-header-status').innerText()).trim(), 'In progress');
    // The rest of the order, for the eligibility step: who is still waiting, in drawn order.
    roles.waiting = today.slice(2).map((index) => ({ index, id: draw.entries[index].studentId, name: nameOfEntry(cls, draw, index) }));
    assert.equal(roles.waiting.length, 5);
  });

  // =========================================================================
  await step('A6: the Run view as it opens shows no name the class has not seen: checked against the whole roster, in the page, its attributes, the tab title and the address', async () => {
    const cls = await classOf(P5);
    const draw = await drawOf(P5, drawId);
    const hidden = unrevealedNames(cls, draw);
    assert.equal(hidden.length, 8, 'eight of the ten students have not been revealed');
    assert.equal((await t.getByTestId('screen-notice').innerText()).trim(), MIRROR_NOTE);
    assert.equal(await t.getByTestId('student-list').count(), 0, 'the list of students is open before the teacher asked for it');
    await assertNoneShown(hidden, 'Run view, someone presenting');
    // The order is random, so the student who is left out until next week may or may not be ahead of the next presenter.
    assert.match((await t.getByTestId('next-line').innerText()).trim(), /^The next presenter is ready\.( 1 presenter ahead of them will be passed over: 1 left out of this draw\.)?$/);
    // The undo label names the presenter the class is looking at, and nobody else.
    assert.equal((await t.getByTestId('undo').innerText()).trim(), `Undo: Reveal (${await presentingName()})`);

    // Actions on students who have not been revealed, taken from the list, then the list closed again.
    const [w1, w2] = roles.waiting;
    await t.getByTestId('toggle-list').click();
    await t.getByTestId('student-list').waitFor();
    assert.match(await t.getByTestId('student-list').innerText(), /In alphabetical order\. This list says nothing about the order that was drawn\./);
    const listed = await t.getByTestId('student-list').locator('li .font-semibold').allInnerTexts();
    assert.deepEqual(listed, [...listed].sort((a, b) => a.localeCompare(b)), 'the list is not alphabetical');
    assert.equal(listed.length, 8);
    await shot(t, 'p06-run-list-open');
    await saved(t.getByLabel(`${w1.name} is absent today`));
    await t.getByRole('button', { name: `Defer ${w2.name}` }).click();
    await t.getByTestId('defer-dialog').getByLabel(/Next meeting/).check();
    await confirm();
    await t.getByTestId('toggle-list').click();
    await t.getByTestId('student-list').waitFor({ state: 'detached' });
    // The Undo button now refers to someone unrevealed. It must not name them.
    assert.equal((await t.getByTestId('undo').innerText()).trim(), 'Undo: Defer (a presenter who has not been revealed)');
    await assertNoneShown(hidden, 'Run view after an absence and a deferral of unrevealed students');
    // Undo both, so the next step starts clean.
    await saved(t.getByTestId('undo'));
    assert.equal((await t.getByTestId('undo').innerText()).trim(), 'Undo: Absent today (a presenter who has not been revealed)');
    await saved(t.getByTestId('undo'));
    await assertNoneShown(hidden, 'Run view after the undos');

    // A refused press: the message must not name anyone either.
    await t2.goto(t.url());
    await t2.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    await saved(t2.getByTestId('done'), t2);
    const refused = await press(t.getByTestId('done'));
    assert.equal(refused.kind, 'failed');
    await assertNoneShown(unrevealedNames(await classOf(P5), await drawOf(P5, drawId)), 'Run view after a refused press');

    // The other views a teacher might land on while mirroring: no name at all on Home, Order and Schedule.
    for (const view of ['schedule', 'setup']) {
      await tabTo(view);
      await assertNoneShown(STUDENTS, `${view} view`);
      assert.equal((await t.getByTestId('screen-notice').innerText()).trim(), TEACHER_SCREEN_NOTE);
    }
    await t.getByTestId('tab-home').click();
    await t.getByTestId('home-view').waitFor();
    await assertNoneShown(STUDENTS, 'Home');
    assert.match(await t.getByTestId('draw-list').innerText(), /Biome talks\s+In progress\. 2 of 8 done\./);

    // The record: the warning and a button first. The names come only after the teacher asks.
    await t.getByTestId('open-draw').click();
    await tabTo('record');
    assert.equal((await t.getByTestId('teacher-only-warning').innerText()).trim(), TEACHER_ONLY_WARNING);
    assert.equal(await t.getByTestId('screen-notice').count(), 0, 'the record must carry the teacher-only warning, not a milder note');
    assert.equal(await t.getByTestId('record-view').count(), 0);
    await assertNoneShown(unrevealedNames(await classOf(P5), await drawOf(P5, drawId)), 'Record before the teacher chose to show it');
    await shot(t, 'p07-record-gate');
    await tabTo('run');
  });

  // =========================================================================
  await step('A7: every row of the eligibility table on screen; unticking "In queue" changes nothing in a draw', async () => {
    const [w1, w2, w3, w4, w5] = roles.waiting;
    Object.assign(roles, { absent: w1, removed: w2, inactive: w3, queueOff: w4, plain: w5 });

    // Before the draw (set up in A5): the draft said who would be placed and who would not.
    const base = (await drawOf(P5, drawId)).base;
    assert.deepEqual(base.leftOut.map((item) => [item.name, item.why]), [
      ['Ada Sample', 'not_presenting'],
      ['Ben Placeholder', 'excluded'],
    ]);

    // After the draw. Absent today:
    await t.getByTestId('toggle-list').click();
    await saved(t.getByLabel(`${w1.name} is absent today`));
    assert.match(await t.getByTestId('student-list').locator(`li[data-entry="${w1.index}"]`).innerText(), /Waiting, absent today/);
    await t.getByTestId('toggle-list').click();
    // Not presenting in this class (class level, after the draw):
    await t.getByTestId('tab-home').click();
    await t.getByTestId('open-students').click();
    await t.getByRole('button', { name: `${w3.name} is not presenting in this class` }).click();
    await confirm();
    assert.equal(await t.getByTestId('queue-note').count(), 0);

    // On the Classes page: remove one student from the roster, and take another out of the spin queue.
    const beforeRoster = JSON.stringify((await classOf(P5)).presentation);
    await t.goto(`${app.url}/classes`);
    await t.getByTestId('class-list').waitFor();
    await t.getByRole('heading', { name: 'Roster for "Period 5 Biology"' }).waitFor();
    await t.getByTestId('roster-table').getByLabel(`${w4.name} is in the spin queue`).uncheck();
    await t.getByText('10 students, 9 in the spin queue').waitFor();
    await t.getByTestId('roster-table').getByLabel(`Remove ${w2.name}`).click();
    await t.getByTestId('roster-table').getByLabel(`Name of ${w2.name}`).waitFor({ state: 'detached', timeout: 10000 });
    const afterRoster = await classOf(P5);
    assert.equal(afterRoster.students.find((s) => s.id === w4.id).active, false);
    assert.ok(!afterRoster.students.some((s) => s.id === w2.id));
    // Neither roster change touched the presentation record: not the order, not a single byte.
    assert.equal(JSON.stringify(afterRoster.presentation), beforeRoster, 'a roster change altered the presentation record');

    // The class-level screen notes the spin queue, for information only.
    await openPresent('?view=students');
    assert.equal((await t.locator(`li[data-student="${w4.id}"]`).getByTestId('queue-note').innerText()).trim(), 'Spin queue: off.');
    assert.match(await t.getByTestId('students-view').innerText(), /"In queue" on the Classes page is not changed here, and has no effect on a draw/);
    assert.equal(await t.locator(`li[data-student="${w4.id}"]`).getAttribute('data-presenting'), 'true');

    // Run: the student with "In queue" off is next, in their own place. Everyone ahead of them is passed over for a stated reason.
    await openPresent(`?draw=${drawId}`);
    const draw = await drawOf(P5, drawId);
    const reasonOf = { s03: 'left out of this draw', [w1.id]: 'absent today', [w2.id]: 'no longer on the roster', [w3.id]: 'not presenting in this class' };
    const countsBefore = (stop) => {
      const counts = new Map();
      for (const index of draw.sequence) {
        const entry = draw.entries[index];
        if (stop !== null && index === stop) break;
        if (entry.status !== 'waiting') continue;
        const reason = reasonOf[entry.studentId];
        if (reason) counts.set(reason, (counts.get(reason) ?? 0) + 1);
      }
      return { total: [...counts.values()].reduce((a, b) => a + b, 0), text: [...counts].map(([reason, count]) => `${count} ${reason}`).join(', ') };
    };
    const ahead = countsBefore(w4.index);
    assert.ok(ahead.total >= 3, 'the absent, removed and not-presenting students are ahead of the next presenter');
    assert.equal(
      (await t.getByTestId('next-line').innerText()).trim(),
      `The next presenter is ready. ${ahead.total} presenters ahead of them will be passed over: ${ahead.text}.`
    );
    await shot(t, 'p08-run-passed-over');
    await saved(t.getByTestId('reveal'));
    assert.equal(await presentingName(), w4.name, 'the student taken out of the spin queue should present in their own place');
    await saved(t.getByTestId('done'));
    await saved(t.getByTestId('reveal'));
    assert.equal(await presentingName(), w5.name);
    await saved(t.getByTestId('done'));

    // Nobody else may present today. The page says why, in counts, and Reveal is off. No hidden override.
    const all = countsBefore(null);
    assert.equal(all.total, 4);
    assert.equal((await t.getByTestId('next-line').innerText()).trim(), `Nobody is available right now (${all.text}).`);
    await settled();
    assert.ok(await t.getByTestId('reveal').isDisabled());
    await assertNoneShown(['Cy Demo', w1.name, w2.name, w3.name, 'Ada Sample', 'Ben Placeholder'], 'Run view with four students passed over');

    // The same facts, by name, on the teacher's "Who is in" screen.
    await tabTo('people');
    const person = async (id) => (await t.locator(`[data-testid="people-list"] li[data-student="${id}"]`).getByTestId('person-state').innerText()).trim();
    assert.equal(await person('s03'), 'In the order: waiting. left out until Tuesday, December 8, 2026 (Excused). passed over today: left out of this draw.');
    assert.equal(await person(w1.id), 'In the order: waiting. passed over today: absent today.');
    assert.match(await person(w2.id), /^In the order: waiting\. no longer on the roster, so passed over\./);
    assert.equal(await person(w3.id), 'In the order: waiting. not presenting in this class. passed over today: not presenting in this class.');
    assert.equal(await person('s01'), 'On the roster, not in this draw. not presenting in this class.');
    assert.equal(await person('s02'), 'On the roster, not in this draw. left out of this draw (Excused).');
    assert.equal((await t.getByTestId('screen-notice').innerText()).trim(), TEACHER_SCREEN_NOTE);
    await shot(t, 'p09-who-is-in');

    // "When it ends": a week later. The date changed while the page was open, and the page says so.
    await context.clock.setFixedTime(new Date(DAY8));
    await t.evaluate(() => window.dispatchEvent(new Event('focus')));
    await t.getByTestId('day-changed').waitFor();
    assert.equal((await t.getByTestId('today-line').innerText()).trim(), 'Today is Tuesday, December 8, 2026.');
    assert.match(await t.getByTestId('day-changed').innerText(), /The date changed while this page was open\. Absences and "today" now mean Tuesday, December 8, 2026\./);
    // The dated exclusion and the absence are over, with nothing written to end them.
    assert.equal(await person('s03'), 'In the order: waiting. left out until Tuesday, December 8, 2026 (Excused).');
    assert.equal(await person(w1.id), 'In the order: waiting.');
    // Class level: presenting again.
    await t.getByRole('button', { name: 'Who is presenting in this class…' }).click();
    await saved(t.getByRole('button', { name: `${w3.name} is presenting again` }));
    // The student who left the roster: the teacher marks them skipped.
    await openPresent(`?draw=${drawId}`);
    await t.getByTestId('toggle-list').click();
    assert.match(await t.getByTestId('student-list').locator(`li[data-entry="${w2.index}"]`).innerText(), /No longer on the roster/);
    await t.getByRole('button', { name: `Skip ${w2.name}` }).click();
    await t.getByTestId('skip-dialog').getByLabel('Reason').selectOption({ label: 'Will not present' });
    assert.match((await confirm()).text, /This can be reversed with Restore/);
    await t.getByTestId('toggle-list').click();

    // Everyone is back in line at their own place: the rest present in drawn order.
    const order = (await drawOf(P5, drawId)).sequence.filter((index) => ['s03', w1.id, w3.id].includes(draw.entries[index].studentId));
    const cls = await classOf(P5);
    for (const index of order) {
      await saved(t.getByTestId('reveal'));
      assert.equal(await presentingName(), nameOfEntry(cls, draw, index));
      await saved(t.getByTestId('done'));
    }
    assert.equal((await t.getByTestId('nobody-presenting').innerText()).trim(), 'All presentations are complete.');
    assert.equal((await t.getByTestId('run-progress').innerText()).trim(), '7 of 7 done. 3 presented today.');
    assert.equal((await t.getByTestId('draw-header-status').innerText()).trim(), 'Finished');
    assert.equal((await drawOf(P5, drawId)).status, 'finished');
    await shot(t, 'p10-run-finished');
  });

  // =========================================================================
  await step('A8: Defer three ways, Skip and Restore, Absent and back, each then undone; the Undo button names what it will reverse', async () => {
    await t.getByTestId('tab-home').click();
    await t.getByTestId('new-draw-title').fill('Lab reports');
    await saved(t.getByTestId('new-draw'));
    labId = new URL(t.url()).searchParams.get('draw');
    await t.getByTestId('one-date').fill('2026-12-15');
    await saved(t.getByTestId('add-date'));
    await t.getByTestId('draw-the-order').click();
    await confirm();
    await t.getByTestId('run-view').waitFor();
    await saved(t.getByTestId('reveal'));
    const who = await presentingName();
    const stateOf = async () => {
      const draw = await drawOf(P5, labId);
      return { text: JSON.stringify([draw.entries, draw.sequence, draw.absences, draw.status]), draw };
    };
    const start = await stateOf();
    const me = start.draw.entries.findIndex((entry) => entry.status === 'presenting');
    assert.equal(start.draw.sequence[0], me);
    const undoLabel = async () => (await t.getByTestId('undo').innerText()).trim();
    const undoAndCheck = async (label) => {
      assert.equal(await undoLabel(), label);
      const events = (await stateOf()).draw.events.length;
      assert.match((await saved(t.getByTestId('undo'))).text, /The action was undone\. It stays in the record\./);
      // Undo adds to the record. It never removes from it.
      assert.equal((await stateOf()).draw.events.length, events + 1);
    };

    // 1. After the next presenter.
    await t.getByTestId('defer').click();
    const dialog = t.getByTestId('defer-dialog');
    assert.match(await dialog.innerText(), /After the next presenter\s+They go back into the order, right after the next available presenter\./);
    assert.match(await dialog.innerText(), /Next meeting\s+They keep their place and are held until Tuesday, December 15, 2026\./);
    assert.match(await dialog.innerText(), /End of the order\s+They move to the last place in the order\./);
    assert.match(await dialog.innerText(), /Their name has already been seen/);
    await shot(t, 'p11-defer-dialog');
    await confirm();
    let now = await stateOf();
    assert.equal(now.draw.entries[me].status, 'waiting');
    assert.equal(now.draw.sequence[1], me, 'deferred to just after the next presenter');
    await undoAndCheck(`Undo: Defer (${who})`);
    assert.equal((await stateOf()).text, start.text);
    assert.equal(await presentingName(), who);

    // 2. Next meeting.
    await t.getByTestId('defer').click();
    await dialog.getByLabel(/Next meeting/).check();
    await confirm();
    now = await stateOf();
    assert.equal(now.draw.entries[me].notBefore, '2026-12-15');
    assert.equal(now.draw.sequence[0], me, 'a hold keeps the place in the order');
    await undoAndCheck(`Undo: Defer (${who})`);
    assert.equal((await stateOf()).text, start.text);

    // 3. End of the order.
    await t.getByTestId('defer').click();
    await dialog.getByLabel(/End of the order/).check();
    await confirm();
    now = await stateOf();
    assert.equal(now.draw.sequence[now.draw.sequence.length - 1], me);
    await undoAndCheck(`Undo: Defer (${who})`);
    assert.equal((await stateOf()).text, start.text);

    // 4. Skip with a reason, Restore, and both undone.
    await t.getByTestId('skip').click();
    assert.match(await t.getByTestId('skip-dialog').innerText(), /This can be reversed/);
    await t.getByTestId('skip-dialog').getByLabel('Reason').selectOption({ label: 'Presented another way' });
    await confirm();
    now = await stateOf();
    assert.deepEqual([now.draw.entries[me].status, now.draw.entries[me].skipReason], ['skipped', 'presented_another_way']);
    await t.getByTestId('toggle-list').click();
    assert.match(await t.getByTestId('student-list').locator(`li[data-entry="${me}"]`).innerText(), /Will not present in this draw \(Presented another way\)/);
    await saved(t.getByRole('button', { name: `Restore ${who}` }));
    assert.equal((await stateOf()).draw.entries[me].status, 'waiting');
    await undoAndCheck(`Undo: Restore (${who})`);
    assert.equal((await stateOf()).draw.entries[me].status, 'skipped');
    await undoAndCheck(`Undo: Skip (${who})`);
    assert.equal((await stateOf()).text, start.text);

    // 5. Absent today, and back.
    const gone = await saved(t.getByLabel(`${who} is absent today`));
    assert.equal(gone.text, 'Saved. They are back in the order at their place. Their name has already been seen.');
    now = await stateOf();
    assert.equal(now.draw.entries[me].status, 'waiting');
    assert.deepEqual(now.draw.absences, [{ entry: me, date: '2026-12-08' }]);
    await saved(t.getByLabel(`${who} is absent today`));
    assert.deepEqual((await stateOf()).draw.absences, []);
    await undoAndCheck(`Undo: Present again (${who})`);
    await undoAndCheck(`Undo: Absent today (${who})`);
    assert.equal((await stateOf()).text, start.text);
    await t.getByTestId('toggle-list').click();

    // 6. Undoing a reveal says what the page cannot take back.
    assert.equal(await undoLabel(), `Undo: Reveal (${who})`);
    assert.equal((await t.getByTestId('undo-caution').innerText()).trim(), 'Students may already have seen this name.');
    await saved(t.getByTestId('undo'));
    assert.equal(await presentingName(), null);
    const end = await drawOf(P5, labId);
    assert.equal(end.status, 'ready');
    assert.equal(end.entries[me].revealedAt, null);
    // Every action and every undo is still in the record: the draw, the reveal, 7 actions and 8 undos.
    assert.equal(end.events.length, 17);
    assert.equal(end.events.filter((event) => event.t === 'undo').length, 8);
    await assertNoneShown([who], 'Run view after the reveal was undone');
    await settled();
    assert.ok(await t.getByTestId('undo').isDisabled(), 'nothing is left to undo');
    assert.ok(await t.getByTestId('reveal').isEnabled(), 'the controls did not come back after the press');
  });

  // =========================================================================
  await step('A9: a schedule change shows a preview first, changes the counts, and leaves the drawn order unchanged', async () => {
    await tabTo('schedule');
    const lines = async () => (await t.getByTestId('schedule-sentences').locator('li').allInnerTexts()).map((line) => line.trim());
    assert.deepEqual(await lines(), ['8 presenters still to present. 7 presentations fit in a usual meeting.', '1 presenter does not fit in the dates entered. About 1 more meeting needed.']);
    const before = await drawOf(P5, labId);

    await t.getByLabel('Minutes available per meeting').fill('12');
    await t.getByTestId('save-timing').click();
    const preview = t.getByTestId('schedule-preview');
    await preview.waitFor();
    const row = async (key) => (await preview.locator(`tr[data-row="${key}"] td`).allInnerTexts()).map((cell) => cell.trim());
    assert.equal((await t.getByTestId('preview-order-line').innerText()).trim(), 'The drawn order does not change: the same presenters, in the same order.');
    assert.deepEqual(await row('per-meeting'), ['7', '2']);
    assert.deepEqual(await row('2026-12-15'), ['7 of 7', '2 of 2']);
    assert.deepEqual(await row('unscheduled'), ['1', '6']);
    assert.deepEqual(await row('needed'), ['1', '3']);
    await shot(t, 'p12-schedule-preview');
    // A preview stores nothing.
    assert.equal(JSON.stringify(await drawOf(P5, labId)), JSON.stringify(before), 'the preview changed storage');
    await t.getByTestId('cancel-schedule-change').click();
    await preview.waitFor({ state: 'detached' });
    assert.equal(JSON.stringify(await drawOf(P5, labId)), JSON.stringify(before), 'cancelling changed storage');

    await t.getByLabel('Minutes available per meeting').fill('12');
    await t.getByTestId('save-timing').click();
    await saved(t.getByTestId('save-schedule-change'));
    let after = await drawOf(P5, labId);
    assert.equal(after.timing.minutesAvailable, 12);
    assert.equal(JSON.stringify(after.sequence), JSON.stringify(before.sequence), 'a schedule change moved someone in the order');
    assert.equal(JSON.stringify(after.order), JSON.stringify(before.order));
    assert.equal(JSON.stringify(after.entries), JSON.stringify(before.entries));
    assert.equal(after.events.length, before.events.length + 1);
    assert.equal(after.events[after.events.length - 1].t, 'schedule');
    assert.deepEqual(await lines(), ['8 presenters still to present. 2 presentations fit in a usual meeting.', '6 presenters do not fit in the dates entered. About 3 more meetings needed.']);

    // Add a date: previewed, then saved.
    await t.getByTestId('one-date').fill('2026-12-17');
    await t.getByTestId('add-date').click();
    await preview.waitFor();
    assert.deepEqual(await row('2026-12-17'), ['no meeting', '2 of 2']);
    assert.deepEqual(await row('unscheduled'), ['6', '4']);
    await saved(t.getByTestId('save-schedule-change'));
    after = await drawOf(P5, labId);
    assert.deepEqual(after.meetings.map((meeting) => meeting.date), ['2026-12-15', '2026-12-17']);
    assert.equal(JSON.stringify(after.sequence), JSON.stringify(before.sequence));
    assert.deepEqual((await t.getByTestId('schedule-table').locator('tbody tr').allInnerTexts()).map((line) => line.replace(/\s+/g, ' ').trim()), ['Tuesday, December 15, 2026 2 2', 'Thursday, December 17, 2026 2 2']);
    // Counts only: the schedule never shows who presents when.
    await assertNoneShown(STUDENTS, 'Schedule view');
    await shot(t, 'p13-schedule');
    // A saved schedule change is an action like any other: it can be undone from the Run view.
    await tabTo('run');
    assert.equal((await t.getByTestId('undo').innerText()).trim(), 'Undo: Schedule change');
  });

  // =========================================================================
  await step('A10: a student who joins is offered "Add to the end" or "Leave out"; nobody else\'s place changes', async () => {
    await t.goto(`${app.url}/classes`);
    await t.getByRole('heading', { name: 'Roster for "Period 5 Biology"' }).waitFor();
    for (const name of ['Kit Fictional', 'Lee Imaginary']) {
      await t.getByLabel('Student name').fill(name);
      await t.getByRole('button', { name: 'Add student' }).click();
      await t.getByTestId('roster-table').getByLabel(`Name of ${name}`).waitFor();
    }
    const cls = await classOf(P5);
    const kit = cls.students.find((s) => s.name === 'Kit Fictional').id;
    const lee = cls.students.find((s) => s.name === 'Lee Imaginary').id;
    const before = await drawOf(P5, labId);
    assert.ok(!before.entries.some((entry) => entry.studentId === kit), 'a student who joined later was put in a drawn order by themselves');

    await openPresent(`?draw=${labId}&view=people`);
    // Ada (not presenting in this class), Kit and Lee are on the roster but not in this draw.
    assert.match(await t.getByTestId('joined-note').innerText(), /3 students are on the roster but not in this draw\. For each, choose "Add to the end" or "Leave out"\. Nobody else's place changes\./);
    await saved(t.getByRole('button', { name: 'Add Kit Fictional to the end of the order' }));
    let after = await drawOf(P5, labId);
    const added = after.entries.findIndex((entry) => entry.studentId === kit);
    assert.deepEqual([after.entries[added].origin, after.entries[added].drawnPosition], ['added_later', null]);
    assert.deepEqual(after.sequence, [...before.sequence, added], 'adding a student moved someone else');

    await t.getByRole('button', { name: 'Leave Lee Imaginary out of this draw' }).click();
    assert.match(await t.getByTestId('exclude-dialog').innerText(), /They are recorded as left out, so this draw stops asking about them\./);
    await t.getByTestId('exclude-dialog').getByLabel('Reason').selectOption({ label: "Teacher's choice" });
    await confirm();
    after = await drawOf(P5, labId);
    assert.deepEqual(after.exclusions, [{ studentId: lee, reason: 'teacher_choice', backOn: null }]);
    assert.ok(!after.entries.some((entry) => entry.studentId === lee));
    assert.match(await t.getByTestId('joined-note').innerText(), /^One student is on the roster/);
    await shot(t, 'p14-joined-later');
  });

  // =========================================================================
  await step('A11: two real tabs: a stale Reveal is refused, shown the current state and never retried; a stale Delete on the Classes page is refused after a presentation action', async () => {
    await openPresent(`?draw=${labId}`);
    await openPresent(`?draw=${labId}`, t2);
    assert.equal(await presentingName(t2), null);
    const eventsBefore = (await drawOf(P5, labId)).events.length;

    await t.bringToFront();
    await saved(t.getByTestId('reveal'));
    const who = await presentingName();
    // The second tab still shows "nobody presenting" and an enabled Reveal. Its press is stale.
    assert.ok(await t2.getByTestId('reveal').isEnabled());
    const refused = await press(t2.getByTestId('reveal'), t2);
    assert.equal(refused.kind, 'failed');
    assert.equal(refused.text, `NOT SAVED. Nothing was changed. ${STALE} Check it, then press again if you still want to.`);
    // It now shows what storage holds, and it did not press again by itself.
    assert.equal(await presentingName(t2), who);
    await t2.waitForTimeout(400);
    const draw = await drawOf(P5, labId);
    assert.equal(draw.events.length, eventsBefore + 1, 'exactly one reveal was recorded');
    assert.equal(draw.entries.filter((entry) => entry.status === 'presenting').length, 1);
    await shot(t2, 'p15-stale-press-refused');

    // Coming back to a tab that fell behind: it shows the current state and says so, before anything is pressed.
    await saved(t.getByTestId('done'));
    assert.equal(await presentingName(t2), who, 'the second tab is behind, as expected');
    await t2.evaluate(() => window.dispatchEvent(new Event('focus')));
    await t2.locator('[data-testid="save-status"][data-kind="notice"]').waitFor();
    assert.equal(await statusText(t2), STALE);
    assert.equal(await presentingName(t2), null);

    // The Classes page in the second tab shows the class. A presentation action then happens in the first.
    await t2.goto(`${app.url}/classes`);
    const row = t2.getByTestId('class-list').locator('li').filter({ hasText: 'Period 5 Biology' });
    await row.getByText(/11 students, 0 spins/).waitFor();
    await saved(t.getByTestId('reveal'));
    const stored = JSON.stringify(await classOf(P5));
    await row.getByRole('button', { name: 'Delete' }).click();
    await row.getByRole('button', { name: 'Yes, delete "Period 5 Biology"' }).click();
    await t2.getByTestId('classes-notice').getByText(/changed in another tab or window after this page last showed it\. Nothing was deleted or replaced/).waitFor({ timeout: 10000 });
    assert.equal(JSON.stringify(await classOf(P5)), stored, 'the stale delete changed the class');
    await saved(t.getByTestId('done'));
  });

  // =========================================================================
  await step('A12: "Saved." appears only after storage accepted the write; a second press while saving is ignored; a storage failure shows NOT SAVED and changes nothing', async () => {
    await openPresent(`?draw=${labId}`);
    // Hold the write inside storage, to look at the page while it is in flight.
    await t.evaluate(async () => {
      const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
      const real = IndexedDbStore.prototype.updatePresentation;
      window.__calls = 0;
      window.__release = null;
      IndexedDbStore.prototype.updatePresentation = async function (...args) {
        window.__calls += 1;
        await new Promise((resolve) => (window.__release = resolve));
        return real.apply(this, args);
      };
      window.__restore = () => (IndexedDbStore.prototype.updatePresentation = real);
    });
    const before = JSON.stringify(await classOf(P5));
    // A fast double-click: two presses with no time between them.
    await t.getByTestId('reveal').evaluate((button) => {
      button.click();
      button.click();
    });
    await t.locator('[data-testid="save-status"][data-kind="saving"]').waitFor();
    assert.equal(await statusText(), 'Saving…');
    assert.equal(await presentingName(), null, 'a name was shown before storage accepted the reveal');
    assert.ok(await t.getByTestId('reveal').isDisabled(), 'the button can be pressed again while its write is in flight');
    // And a third, while the first is still in flight. (A double-click after a write has finished is in the review step below.)
    await t.getByTestId('reveal').dispatchEvent('click');
    await t.waitForTimeout(200);
    assert.equal(await t.evaluate(() => window.__calls), 1, 'a second press started a second write');
    assert.equal(JSON.stringify(await classOf(P5)), before);
    await t.evaluate(() => window.__release());
    await t.locator('[data-testid="save-status"][data-kind="saved"]').waitFor();
    assert.equal(await statusText(), 'Saved.');
    const who = await presentingName();
    assert.ok(who);
    await t.evaluate(() => window.__restore());
    assert.equal((await drawOf(P5, labId)).entries.filter((entry) => entry.status === 'presenting').length, 1);

    // Storage refuses the write, the way a full disk does.
    await t.evaluate(() => {
      const real = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
      window.__restore = () => (IDBObjectStore.prototype.put = real);
    });
    const stored = JSON.stringify(await classOf(P5));
    const failed = await press(t.getByTestId('done'));
    assert.equal(failed.kind, 'failed');
    assert.equal(failed.text, 'NOT SAVED. Nothing was changed. The browser could not save it (The quota has been exceeded.).');
    assert.equal(await status().getAttribute('role'), 'alert');
    assert.equal(JSON.stringify(await classOf(P5)), stored, 'a failed write changed storage');
    assert.equal(await presentingName(), who, 'the page shows something storage does not hold');
    await shot(t, 'p16-not-saved');
    await t.evaluate(() => window.__restore());
    // The same press works once storage does. The page did not repeat it by itself.
    assert.equal(JSON.stringify(await classOf(P5)), stored);
    await saved(t.getByTestId('done'));
    assert.equal(await presentingName(), null);
  });

  // =========================================================================
  let warn;
  let nearly;
  let full;
  await step('A13: capacity on screen with real-size classes: the notice at 76%, new draws refused at 91%, and a full class refuses a press and offers "Continue in a new class"', async () => {
    await context.clock.setFixedTime(new Date(DAY1));
    warn = await t.evaluate(PLANT_FULL, { id: 'cap-76', name: 'History 76', fill: 0.76 });
    nearly = await t.evaluate(PLANT_FULL, { id: 'cap-91', name: 'History 91', fill: 0.91 });
    full = await t.evaluate(PLANT_FULL, { id: 'cap-full', name: 'History full', fill: 'limit' });
    assert.deepEqual([warn.level, nearly.level], ['warn', 'new_work_refused']);
    assert.ok(warn.bytes > 1.5 * 1024 * 1024 && full.bytes > 2 * 1024 * 1024 - 17 * 1024, 'the planted classes are real-size');
    await openPresent();
    const line = () => t.getByTestId('capacity-line');

    // An ordinary class: one small line.
    await chooseClass('Period 5 Biology');
    assert.equal(await line().getAttribute('data-tone'), 'info');
    assert.match((await line().innerText()).trim(), /^Presentation history: [0-2]% used\.$/);
    assert.equal(await t.getByTestId('continue-in-new-class').count(), 0);

    // 76%: a notice. Work goes on.
    await chooseClass('History 76');
    assert.equal(await line().getAttribute('data-level'), 'warn');
    assert.match(await line().innerText(), new RegExp(`This class's presentation history is ${warn.percent}% full\\. You can keep working\\. When it fills up you will continue in a new class; nothing is deleted\\.`));
    assert.ok(await t.getByTestId('continue-in-new-class').isVisible());
    await t.getByTestId('new-draw-title').fill('Still room');
    await saved(t.getByTestId('new-draw'));
    await shot(t, 'p17-capacity-76');

    // 91%: new draws are refused by storage, and the page says so. Existing work goes on.
    await chooseClass('History 91');
    assert.equal(await line().getAttribute('data-level'), 'new_work_refused');
    assert.match(await line().innerText(), new RegExp(`${nearly.percent}% full\\. New draws and redraws are not available here\\. Finish the current draws, or continue in a new class\\.`));
    const stored91 = JSON.stringify((await classOf('cap-91')).presentation);
    await t.getByTestId('new-draw-title').fill('One too many');
    const refused = await press(t.getByTestId('new-draw'));
    assert.equal(refused.kind, 'failed');
    assert.match(refused.text, /^NOT SAVED\. Nothing was changed\. This class's presentation history is nearly full\. New draws and redraws are not available here\./);
    assert.equal(JSON.stringify((await classOf('cap-91')).presentation), stored91);
    await t.getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    await saved(t.getByTestId('reveal'));
    await shot(t, 'p18-capacity-91');

    // Full: one more action does not fit. Nothing is deleted to make room.
    await chooseClass('History full');
    assert.equal(await line().getAttribute('data-tone'), 'stop');
    const storedFull = JSON.stringify((await classOf('cap-full')).presentation);
    await t.getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    // The class has room for less than one more ordinary action. Keep working until storage says no.
    let tooFull = null;
    let lastStored = storedFull;
    for (let i = 0; i < 8 && !tooFull; i++) {
      const result = await press((await presentingName()) ? t.getByTestId('done') : t.getByTestId('reveal'));
      if (result.kind === 'failed') tooFull = result;
      else lastStored = JSON.stringify((await classOf('cap-full')).presentation);
    }
    assert.ok(tooFull, 'the class never filled up');
    assert.equal(tooFull.text, "NOT SAVED. Nothing was changed. This class's presentation history is full. Nothing was changed. Continue in a new class: every order and record here is kept.");
    // The refused press stored nothing, and nothing was removed to make room for it.
    assert.equal(JSON.stringify((await classOf('cap-full')).presentation), lastStored);
    assert.ok(lastStored.length >= storedFull.length);
    assert.ok(await t.getByTestId('continue-in-new-class').isVisible());
    await shot(t, 'p19-capacity-full');
  });

  // =========================================================================
  let fullDrawId = '';
  let firstCreation = '';
  let continuedId = '';
  await step('A14: "Continue in a new class" says exactly what it will do, and cancelling changes nothing; the old class is read-only for presentations and still spins; the new class resumes at the same presenter', async () => {
    // Someone is presenting in the 91% class when it is continued.
    await chooseClass('History 91');
    await t.getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    const who = await presentingName();
    assert.ok(who);
    fullDrawId = new URL(t.url()).searchParams.get('draw');
    const classesBefore = await t.evaluate(ALL_CLASSES);

    await t.getByTestId('continue-in-new-class').click();
    const steps = (await t.getByTestId('continue-steps').locator('li').allInnerTexts()).map((line) => line.trim());
    assert.deepEqual(steps, [
      'A new class is created, named "History 91 (continued)" (with a number added if that name is taken), with the same students, settings and ring weights.',
      'Presenters who have not finished keep their place and their state in the new class. Nothing is reshuffled.',
      'Finished draws and the full record stay in this class.',
      "This class's presentations become read-only.",
      'The wheel, the roster and the spins in this class keep working.',
    ]);
    await shot(t, 'p20-continue-dialog');
    // Cancel first: nothing happens.
    await t.getByTestId('continue-dialog').getByRole('button', { name: 'Cancel' }).click();
    assert.deepEqual(await t.evaluate(ALL_CLASSES), classesBefore);

    await t.getByTestId('continue-in-new-class').click();
    await t.getByTestId('confirm-yes').click();
    // The page switches to the new class and says so.
    await t.locator('[data-testid="save-status"][data-kind="saved"]').getByText('Saved. Continued in "History 91 (continued)". "History 91" keeps the full record.').waitFor({ timeout: 20000 });
    assert.equal(await t.getByTestId('present-class').evaluate((el) => el.selectedOptions[0].textContent), 'History 91 (continued)');
    const classes = await t.evaluate(ALL_CLASSES);
    assert.equal(classes.length, classesBefore.length + 1);
    const created = classes.find((item) => item.name === 'History 91 (continued)');
    assert.equal(created.from.classId, 'cap-91');
    assert.equal(classes.find((item) => item.id === 'cap-91').moved.classId, created.id);
    continuedId = created.id;
    // The same draw, by id, at the same presenter.
    assert.equal(new URL(t.url()).searchParams.get('draw'), fullDrawId);
    await t.getByTestId('run-view').waitFor();
    assert.equal(await presentingName(), who, 'the new class does not resume at the same presenter');
    assert.equal((await t.getByTestId('capacity-line').innerText()).trim(), 'Presentation history: 0% used.');
    await saved(t.getByTestId('done'));
    await t.getByTestId('tab-home').click();
    assert.equal((await t.getByTestId('continued-from').innerText()).trim(), 'Continued from "History 91" on Tuesday, December 1, 2026. That class keeps the full record.');
    await shot(t, 'p21-continued-new-class');

    // The old class: read-only for presentations, with the reason and a way to the new class.
    await chooseClass('History 91');
    const panel = t.getByTestId('continuation-panel');
    await t.locator('[data-testid="continuation-panel"][data-state="continued"]').waitFor();
    assert.equal(
      (await t.getByTestId('continuation-message').innerText()).trim(),
      'Presentations continued in "History 91 (continued)" on Tuesday, December 1, 2026. The record here is kept and can no longer change.'
    );
    assert.match(await panel.innerText(), /The wheel, the roster and the spins in this class keep working\./);
    assert.ok(await t.getByTestId('new-draw').isDisabled());
    assert.ok(await t.getByTestId('new-draw-title').isDisabled());
    await t.getByTestId('open-draw').first().click();
    await t.getByTestId('run-view').waitFor();
    for (const id of ['reveal', 'done', 'defer', 'skip', 'undo']) assert.ok(await t.getByTestId(id).isDisabled(), `${id} can still be pressed in a class that was continued elsewhere`);
    assert.equal(await presentingName(), who, 'the old class keeps its record as it was');
    await shot(t, 'p22-old-class-read-only');
    // The wheel still works here.
    const moved = JSON.stringify((await classOf('cap-91')).presentation);
    await t.goto(`${app.url}/spin`);
    await t.locator('[data-testid="storage-badge"][data-mode="local"]').waitFor();
    assert.match(await t.getByTestId('storage-badge').innerText(), /Class "History 91"/);
    await spinOnce(t);
    await waitForLogStatus(t, 'logged');
    assert.equal(JSON.stringify((await classOf('cap-91')).presentation), moved, 'a spin changed the presentation record');
    // Back on Presentations, the link in the panel opens the new class.
    await openPresent();
    await t.getByTestId('choice-open_new_class').click();
    await t.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    assert.equal(await t.getByTestId('present-class').evaluate((el) => el.selectedOptions[0].textContent), 'History 91 (continued)');
  });

  // =========================================================================
  await step('A15: recovery when the new class is missing: "Create it again" rebuilds the same class; a changed class creates nothing until the teacher chooses; a full class cannot be reopened; "Reopen" works where it fits; a class in the way is never overwritten', async () => {
    const essential = (workspace) => JSON.stringify({ ...workspace, presentation: { ...workspace.presentation, epoch: '', updatedAt: '', rev: 0 } });
    const deleteClass = async (name) => {
      await t.goto(`${app.url}/classes`);
      const row = t.getByTestId('class-list').locator('li').filter({ hasText: name });
      // The page refuses a delete it is asked for before it has shown this class's details: it has nothing to
      // check the class against yet. A teacher sees the counts first, so wait for them as a teacher would.
      await row.getByText(/\d+ students?, \d+ spins?\./).waitFor({ timeout: 30000 });
      await row.getByRole('button', { name: 'Delete' }).click();
      await row.getByRole('button', { name: `Yes, delete "${name}"` }).click();
      await t.getByTestId('classes-notice').getByText(new RegExp(`Class "${name.replace(/[()]/g, '\\$&')}" was deleted`)).waitFor({ timeout: 10000 });
    };
    const panelState = (state) => t.locator(`[data-testid="continuation-panel"][data-state="${state}"]`).waitFor({ timeout: 15000 });
    const choices = async () => (await t.getByTestId('continuation-choices').locator('button, a, [data-testid="no-recovery-copy"]').evaluateAll((els) => els.map((el) => el.dataset.testid)));

    // --- The full class: continue it, then lose the new class. ---
    await openPresent();
    await chooseClass('History full');
    await t.getByTestId('continue-in-new-class').click();
    await t.getByTestId('confirm-yes').click();
    await t.locator('[data-testid="save-status"][data-kind="saved"]').getByText(/Continued in "History full \(continued\)"/).waitFor({ timeout: 20000 });
    const newId = (await t.evaluate(ALL_CLASSES)).find((item) => item.name === 'History full (continued)').id;
    firstCreation = essential(await classOf(newId));
    await deleteClass('History full (continued)');

    await openPresent();
    await chooseClass('History full');
    await panelState('missing_unchanged');
    assert.equal(
      (await t.getByTestId('continuation-message').innerText()).trim(),
      'The class these presentations continued in on Tuesday, December 1, 2026 is no longer in this browser. Nothing has changed in this class since then.'
    );
    // A full class cannot be reopened, and the page says so before anything is pressed. No Reopen button is offered.
    assert.equal((await t.getByTestId('reopen-not-available').innerText()).trim(), "This class's presentation history is too full to be reopened here.");
    assert.deepEqual(await choices(), ['choice-put_it_back', 'choice-create_again']);
    assert.equal(await t.getByTestId('choice-put_it_back').getAttribute('href'), '/classes');
    await shot(t, 'p23-recovery-full-class');
    // Looking at the panel created nothing.
    assert.ok(!(await t.evaluate(ALL_CLASSES)).some((item) => item.id === newId));

    await t.getByTestId('choice-create_again').click();
    assert.match(await t.getByTestId('create-again-dialog').innerText(), /rebuilt exactly as it was first created on Tuesday, December 1, 2026/);
    assert.match((await confirm()).text, /The class these presentations continue in was created\./);
    await panelState('continued');
    assert.equal(essential(await classOf(newId)), firstCreation, '"Create it again" did not give the same class');
    assert.equal((await t.evaluate(ALL_CLASSES)).filter((item) => item.name.startsWith('History full (continued)')).length, 1);

    // --- The old class changes, then the new class is lost again. ---
    await deleteClass('History full (continued)');
    await t.getByTestId('class-list').locator('li').filter({ hasText: 'History full' }).getByRole('radio').check();
    await t.getByRole('heading', { name: 'Roster for "History full"' }).waitFor();
    await t.getByLabel('Student name').fill('Kit Fictional');
    await t.getByRole('button', { name: 'Add student' }).click();
    await t.getByTestId('roster-table').getByLabel('Name of Kit Fictional').waitFor();
    await openPresent();
    await panelState('missing_changed');
    assert.match(await t.getByTestId('continuation-message').innerText(), /this class's roster, settings or ring weights have changed since then\. It cannot be rebuilt as it was\. Nothing is created unless you choose it\./);
    assert.deepEqual(await choices(), ['choice-put_it_back', 'choice-create_from_current']);
    await t.waitForTimeout(300);
    assert.ok(!(await t.evaluate(ALL_CLASSES)).some((item) => item.id === newId), 'a class was created without the teacher choosing it');
    await t.getByTestId('choice-create_from_current').click();
    const explain = await t.getByTestId('create-from-current-dialog').innerText();
    assert.match(explain, /will get this class's roster, settings and ring weights as they are today, not as they were on Tuesday, December 1, 2026/);
    await shot(t, 'p24-create-from-current');
    // Cancel: still nothing.
    await t.getByTestId('create-from-current-dialog').getByRole('button', { name: 'Cancel' }).click();
    assert.ok(!(await t.evaluate(ALL_CLASSES)).some((item) => item.id === newId));
    await t.getByTestId('choice-create_from_current').click();
    await confirm();
    await panelState('continued');
    const rebuilt = await classOf(newId);
    assert.ok(rebuilt.students.some((s) => s.name === 'Kit Fictional'), 'the class was not built from the class as it is now');
    assert.equal(rebuilt.presentation.continuedFrom.classId, 'cap-full');

    // --- Putting it back from Recovery is the other way, when a recovery copy exists. ---
    await deleteClass('History full (continued)');
    const point = t.getByTestId('recovery-list').locator('li').filter({ hasText: 'Before deleting "History full (continued)"' }).first();
    await point.getByRole('button', { name: 'Put it back' }).click();
    await t.getByTestId('classes-notice').getByText(/Restored: History full \(continued\)/).waitFor({ timeout: 10000 });
    await openPresent();
    await chooseClass('History full');
    await panelState('continued');

    // --- A class that is not full can be reopened. ---
    await chooseClass('History 76');
    await t.getByTestId('continue-in-new-class').click();
    await t.getByTestId('confirm-yes').click();
    await t.locator('[data-testid="save-status"][data-kind="saved"]').getByText(/Continued in "History 76 \(continued\)"/).waitFor({ timeout: 20000 });
    const id76 = (await t.evaluate(ALL_CLASSES)).find((item) => item.name === 'History 76 (continued)').id;
    await deleteClass('History 76 (continued)');
    await openPresent();
    await chooseClass('History 76');
    await panelState('missing_unchanged');
    assert.deepEqual(await choices(), ['choice-put_it_back', 'choice-create_again', 'choice-reopen_here']);
    assert.equal(await t.getByTestId('reopen-not-available').count(), 0);
    await t.getByTestId('choice-reopen_here').click();
    assert.match(await t.getByTestId('reopen-dialog').innerText(), /Work will continue here instead of in a new class\./);
    assert.equal((await confirm()).text, 'Saved. Presentations are reopened in this class.');
    await t.getByTestId('continuation-panel').waitFor({ state: 'detached' });
    assert.equal((await classOf('cap-76')).presentation.movedTo, null);
    await t.locator('[data-testid="new-draw-title"]:enabled').waitFor({ timeout: 5000 });
    await t.getByTestId('capacity-line').waitFor();
    // Reopen and "create again" can never both happen: the missing class was not recreated.
    assert.ok(!(await t.evaluate(ALL_CLASSES)).some((item) => item.id === id76));

    // --- Another class is where the continuation was going. It is never overwritten. ---
    await t.getByTestId('continue-in-new-class').click();
    await t.getByTestId('confirm-yes').click();
    await t.locator('[data-testid="save-status"][data-kind="saved"]').getByText(/Continued in "History 76 \(continued\)"/).waitFor({ timeout: 20000 });
    const again = (await t.evaluate(ALL_CLASSES)).find((item) => item.name === 'History 76 (continued)').id;
    await deleteClass('History 76 (continued)');
    await t.evaluate(PLANT_CLASS, { id: again, name: 'Somebody else', students: ['Hal Nobody'] });
    const intruder = JSON.stringify(await classOf(again));
    await t.reload();
    await openPresent();
    await chooseClass('History 76');
    await panelState('blocked');
    assert.equal((await t.getByTestId('continuation-message').innerText()).trim(), 'A different class, "Somebody else", is where the continuation was going. Nothing was overwritten.');
    assert.deepEqual(await choices(), ['choice-reopen_here']);
    await shot(t, 'p25-recovery-blocked');
    assert.equal(JSON.stringify(await classOf(again)), intruder, 'the class in the way was changed');
  });

  // =========================================================================
  await step('A17: the record shows the drawn order beside the current order, lists replaced orders, and "Verify the order" matches', async () => {
    await context.clock.setFixedTime(new Date(DAY8));
    await openPresent();
    await chooseClass('Period 5 Biology');
    await t.getByTestId('draw-list').locator('li').filter({ hasText: 'Biome talks' }).getByTestId('open-draw').click();
    await tabTo('record');
    await t.getByTestId('show-record').click();
    await t.getByTestId('record-view').waitFor();
    assert.equal((await t.getByTestId('teacher-only-warning').innerText()).trim(), TEACHER_ONLY_WARNING);
    const cls = await classOf(P5);
    const draw = await drawOf(P5, drawId);

    // One row per presenter, in the order that was drawn, with where they are now.
    const rows = await t.getByTestId('record-order').locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((cell) => cell.textContent.trim())));
    assert.equal(rows.length, 8);
    assert.deepEqual(rows.map((row) => row[0]), ['1', '2', '3', '4', '5', '6', '7', '8']);
    assert.deepEqual(rows.map((row) => row[1]), draw.order.drawn.map((index) => nameOfEntry(cls, draw, index)));
    assert.deepEqual(rows.map((row) => Number(row[2])), draw.order.drawn.map((index) => draw.sequence.indexOf(index) + 1));
    assert.equal(rows.filter((row) => /^Done on 2026-12-0[18]$/.test(row[3])).length, 7);
    assert.equal(rows.filter((row) => row[3] === 'Will not present in this draw (Will not present)').length, 1);
    assert.match(await t.getByTestId('record-left-out').innerText(), /Ada Sample \(not presenting in this class\), Ben Placeholder \(left out of this draw\)/);

    // The order replaced by the redraw is listed in full.
    const replaced = await t.getByTestId('superseded-list').locator('li').allInnerTexts();
    assert.equal(replaced.length, 1);
    assert.ok(replaced[0].includes(`Seed ${draw.order.superseded[0].seed}`));
    const firstOrder = draw.order.superseded[0];
    const expectedFirst = firstOrder.drawn.map((position, place) => `${place + 1}. ${cls.students.find((s) => s.id === firstOrder.inputIds[position])?.name ?? draw.entries.find((entry) => entry.studentId === firstOrder.inputIds[position]).nameAtDraw}`);
    for (const item of expectedFirst) assert.ok(replaced[0].includes(item), `the replaced order does not list "${item}"`);

    // Every action, newest first, in sentences. Who was passed over is named here, and only here.
    const log = await t.getByTestId('record-log').locator('li').allInnerTexts();
    assert.equal(log.length, draw.events.length);
    assert.match(log[log.length - 1], /The order was drawn\./);
    assert.match(log[log.length - 2], /The order was redrawn\. The earlier order is kept in the record\./);
    assert.ok(log.some((line) => /was revealed as the presenter\. \d passed over: /.test(line) && /Passed over: .*\(absent today\)/.test(line)));
    assert.ok(log.some((line) => /Action \d+ was undone\./.test(line)));
    assert.match(await t.getByTestId('class-log').innerText(), /was marked as not presenting in this class \(Left the class\)/);

    await t.getByTestId('verify-order').click();
    assert.equal(await t.getByTestId('verify-result').getAttribute('data-ok'), 'true');
    assert.equal((await t.getByTestId('verify-current').innerText()).trim(), 'The stored order matches its seed.');
    assert.match(await t.getByTestId('verify-result').innerText(), /Replaced order 1: matches its seed\./);
    await shot(t, 'p26-record');
  });

  // =========================================================================
  await step('A16: a draw altered directly in storage makes the whole class read-only with a plain explanation, a changed seed is reported, and the stored record is byte-identical afterwards', async () => {
    // A class of its own, so the damage is the only thing wrong with it.
    await t.evaluate(PLANT_CLASS, { id: 'damaged-class', name: 'Period 6 Damaged', students: STUDENTS.slice(0, 6) });
    await t.reload();
    await openPresent();
    await chooseClass('Period 6 Damaged');
    for (const title of ['Good draw', 'Altered draw']) {
      await openPresent();
      await t.getByTestId('new-draw-title').fill(title);
      await saved(t.getByTestId('new-draw'));
      await t.getByTestId('draw-the-order').click();
      await confirm();
      await t.getByTestId('run-view').waitFor();
      await saved(t.getByTestId('reveal'));
    }
    const healthy = await classOf('damaged-class');
    const target = healthy.presentation.draws.find((draw) => draw.title === 'Altered draw');
    // Someone edits the stored order's seed by hand. Nothing in the app can do this.
    const tampered = JSON.parse(JSON.stringify(healthy));
    tampered.presentation.draws.find((draw) => draw.id === target.id).order.seed = target.order.seed === 'f'.repeat(16) ? 'e'.repeat(16) : 'f'.repeat(16);
    await t.evaluate(RAW_PUT, tampered);
    const stored = JSON.stringify(await classOf('damaged-class'));

    await openPresent();
    const banner = t.getByTestId('damaged-banner');
    await banner.waitFor();
    const said = await banner.innerText();
    assert.match(said, /Presentations in this class are read-only/);
    assert.match(said, /The presentation record stored for this class does not check out\. Draw "Altered draw" The order does not match its seed\./);
    assert.match(said, /Nothing was changed, and nothing in this class's presentations can be changed until the record is restored\./);
    assert.match(said, /use Recovery on the Classes page, or restore a backup file/);
    assert.match(said, /The wheel, the roster and the spin history are not affected\./);
    await shot(t, 'p27-damaged-banner');
    // Class level, not per draw: the good draw cannot be changed either.
    assert.ok(await t.getByTestId('new-draw').isDisabled());
    assert.equal(await t.getByTestId('capacity-line').count(), 0);
    const rows = t.getByTestId('draw-list').locator('li');
    assert.match(await rows.filter({ hasText: 'Altered draw' }).innerText(), /This draw's stored record does not check out\./);
    assert.equal(await rows.filter({ hasText: 'Altered draw' }).getByRole('button', { name: /Archive/ }).count(), 0);
    await rows.filter({ hasText: 'Good draw' }).getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    for (const id of ['reveal', 'done', 'defer', 'skip', 'undo']) assert.ok(await t.getByTestId(id).isDisabled(), `${id} can be pressed in a class whose record is damaged`);

    // The altered draw opens on its record only, and the check reports the seed.
    await t.getByTestId('tab-home').click();
    await rows.filter({ hasText: 'Altered draw' }).getByTestId('open-draw').click();
    await t.getByTestId('record-gate').waitFor();
    assert.equal(await t.getByTestId('tab-run').count(), 0);
    await t.getByTestId('show-record').click();
    assert.match(await t.getByTestId('record-damage').innerText(), /This draw's stored record does not check out, so it is not shown in detail\. Draw "Altered draw" The order does not match its seed\./);
    await t.getByTestId('verify-order').click();
    assert.equal(await t.getByTestId('verify-result').getAttribute('data-ok'), 'false');
    assert.equal((await t.getByTestId('verify-current').innerText()).trim(), 'The stored order does NOT match its seed. The seed or the order was changed after it was drawn.');
    await shot(t, 'p28-tampered-seed');
    assert.equal(JSON.stringify(await classOf('damaged-class')), stored, 'looking at a damaged record changed it');

    // A record damaged in a way that cannot even be drawn does not blank the page.
    const mangled = JSON.parse(JSON.stringify(healthy));
    mangled.presentation.draws[0].entries = 'not a list';
    mangled.presentation.draws[1].title = { not: 'text' };
    await t.evaluate(RAW_PUT, mangled);
    const storedMangled = JSON.stringify(await classOf('damaged-class'));
    await openPresent();
    await t.getByTestId('damaged-banner').waitFor();
    assert.equal(await t.getByTestId('draw-list').locator('li').count(), 2);
    assert.match(await t.getByTestId('draw-list').innerText(), /A draw with no readable title/);
    await t.getByTestId('open-draw').first().click();
    await t.getByTestId('record-gate').waitFor();
    await t.getByTestId('show-record').click();
    await t.getByTestId('record-damage').waitFor();
    assert.equal(JSON.stringify(await classOf('damaged-class')), storedMangled);

    // The wheel is not affected.
    await t.goto(`${app.url}/spin`);
    await t.locator('[data-testid="storage-badge"][data-mode="local"]').waitFor();
    await spinOnce(t);
    await waitForLogStatus(t, 'logged');
    // Put the healthy record back, as "restore a backup" would, and the class works again.
    await t.evaluate(RAW_PUT, healthy);
    await openPresent();
    assert.equal(await t.getByTestId('damaged-banner').count(), 0);
    assert.ok(await t.getByTestId('new-draw-title').isEnabled());
  });

  // =========================================================================
  await step('A18: a backup made mid-draw restores in a fresh browser profile and continues at the same presenter; a backup from before this feature still restores', async () => {
    await openPresent();
    await chooseClass('Period 5 Biology');
    await t.getByTestId('draw-list').locator('li').filter({ hasText: 'Lab reports' }).getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    await saved(t.getByTestId('reveal'));
    const who = await presentingName();
    const progress = (await t.getByTestId('run-progress').innerText()).trim();

    await t.goto(`${app.url}/classes`);
    await t.getByTestId('class-list').locator('li').filter({ hasText: 'Period 5 Biology' }).getByRole('radio').check();
    const file = await downloadFrom(t, () => t.getByRole('button', { name: 'Back up "Period 5 Biology"' }).click());
    assert.equal((await t.getByTestId('backup-order-warning').innerText()).trim(), 'A backup of a class with an unfinished draw contains the order.');
    await t.getByTestId('backup-confirm-no').click();
    assert.equal(JSON.parse(file.text).formatVersion, 2);

    // A different browser profile: nothing of this one's storage exists there.
    const other = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', timezoneId: 'America/Chicago', locale: 'en-US' });
    await other.clock.setFixedTime(new Date(DAY8));
    const o = await other.newPage();
    o.on('pageerror', (err) => errors.push(err.message));
    await o.goto(`${app.url}/classes`);
    await o.getByTestId('class-list').waitFor();
    await o.getByTestId('restore-file').setInputFiles(asFile('period-5.json', file.text));
    await o.getByTestId('restore-preview').waitFor();
    assert.match(await o.getByTestId('restore-preview').innerText(), /Period 5 Biology: 11 students, 0 spins, 2 presentation draws/);
    await o.getByTestId('restore-add').click();
    await o.getByTestId('classes-notice').getByText(/Restore finished\. Added: Period 5 Biology\./).waitFor({ timeout: 10000 });
    await o.getByRole('link', { name: 'Presentations' }).click();
    await o.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    await o.getByTestId('present-class').selectOption({ label: 'Period 5 Biology' });
    await o.getByTestId('draw-list').locator('li').filter({ hasText: 'Lab reports' }).getByTestId('open-draw').click();
    await o.getByTestId('run-view').waitFor();
    assert.equal((await o.getByTestId('presenting-name').innerText()).trim(), who);
    assert.equal((await o.getByTestId('run-progress').innerText()).trim(), progress);
    // And work goes on from there.
    await saved(o.getByTestId('done'), o);
    await saved(o.getByTestId('reveal'), o);
    assert.notEqual((await o.getByTestId('presenting-name').innerText()).trim(), who);

    // A file written before presentations existed: format 1, no presentation data.
    const old = JSON.stringify({
      format: 'ringwheel-backup',
      formatVersion: 1,
      exportedAt: '2026-11-20T00:00:00.000Z',
      workspaces: [
        {
          workspace: {
            id: 'older-class',
            schemaVersion: 1,
            name: 'Period 2 Older',
            createdAt: '2026-11-01T00:00:00.000Z',
            updatedAt: '2026-11-01T00:00:00.000Z',
            rev: 3,
            students: STUDENTS.slice(0, 3).map((name, i) => ({ id: `k${i + 1}`, name, email: '', active: true, createdAt: '2026-11-01T00:00:00.000Z' })),
            settings: [],
            rings: [],
            lastBackupAt: null,
          },
          spins: [],
        },
      ],
    });
    await o.goto(`${app.url}/classes`);
    await o.getByTestId('restore-file').setInputFiles(asFile('older.json', old));
    await o.getByTestId('restore-preview').waitFor();
    assert.match(await o.getByTestId('restore-preview').innerText(), /Period 2 Older: 3 students, 0 spins(?!, \d+ presentation)/);
    await o.getByTestId('restore-add').click();
    await o.getByTestId('classes-notice').getByText(/Added: Period 2 Older/).waitFor({ timeout: 10000 });
    const restored = await o.evaluate(READ_CLASS, 'older-class');
    assert.equal(restored.schemaVersion, 1);
    assert.ok(!('presentation' in restored), 'restoring an older file added presentation data');
    await o.goto(`${app.url}/present`);
    await o.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    await o.getByTestId('present-class').selectOption({ label: 'Period 2 Older' });
    await o.getByTestId('no-draws').waitFor();
    await o.getByTestId('new-draw-title').fill('First ever');
    await saved(o.getByTestId('new-draw'), o);
    await other.close();
    // Back in the first profile, finish the presenter who was up when the backup was made.
    await openPresent(`?draw=${labId}`);
    assert.equal(await presentingName(), who);
    await saved(t.getByTestId('done'));
  });

  // =========================================================================
  await step('A19: rollback: the older build\'s own code works on the app\'s real database after the console has been used, and every draw is intact', async () => {
    const outcome = await t.evaluate(async (classId) => {
      const { indexedDbPair } = await import('/tests/compat/pair.ts');
      const baseline = await import('/tests/compat/baseline-a785855/workspaces.ts');
      const { validatePresentation } = await import('/src/presentation/validate.ts');
      // The app's own database, opened by the current build and by the build from before this feature.
      const pair = await indexedDbPair(indexedDB);
      const before = await pair.fresh.getWorkspace(classId);
      // What a rolled-back site does in a normal class period: list the classes, edit the roster, log a spin, export a backup.
      const seen = await pair.old.listWorkspaces();
      const oldView = await pair.old.getWorkspace(classId);
      const edited = await baseline.addStudents(pair.old, oldView, [{ name: 'Rollback Visitor', email: '' }]);
      const backup = await baseline.exportBackup(pair.old, [classId]);
      const after = await pair.fresh.getWorkspace(classId);
      const check = validatePresentation(after.presentation);
      pair.close();
      return {
        classesSeen: seen.length,
        rosterGrew: after.students.length === before.students.length + 1 && edited.students.some((s) => s.name === 'Rollback Visitor'),
        presentationSame: JSON.stringify(after.presentation) === JSON.stringify(before.presentation),
        draws: after.presentation.draws.map((draw) => [draw.title, draw.status, draw.events.length]),
        valid: check.ok,
        problem: check.ok ? '' : check.problems[0],
        backupCarriesIt: JSON.stringify(backup.workspaces[0].workspace.presentation) === JSON.stringify(before.presentation),
        schema: after.schemaVersion,
      };
    }, P5);
    assert.ok(outcome.classesSeen >= 5, 'the older build could not list the classes');
    assert.ok(outcome.rosterGrew, 'the older build could not edit the roster');
    assert.ok(outcome.presentationSame, 'the older build altered the presentation record');
    assert.ok(outcome.valid, `the record no longer checks out after the older build used the class: ${outcome.problem}`);
    assert.ok(outcome.backupCarriesIt, 'a backup made by the older build dropped the presentation record');
    assert.equal(outcome.schema, 2);
    assert.deepEqual(outcome.draws.map((draw) => draw.slice(0, 2)), [
      ['Biome talks', 'finished'],
      ['Lab reports', 'in_progress'],
    ]);
    // And the current build carries on in the console afterwards.
    await openPresent(`?draw=${labId}`);
    assert.equal(await t.getByTestId('damaged-banner').count(), 0);
    await saved(t.getByTestId('reveal'));
    await saved(t.getByTestId('done'));
    // The student the older build added is offered to the teacher, not slipped into the order.
    await tabTo('people');
    assert.match(await t.getByTestId('people-list').innerText(), /Rollback Visitor\s+On the roster, not in this draw\./);
  });

  // =========================================================================
  await step('A20: every control has an accessible name, focus is visible, dialogs keep focus inside and give it back, and no view scrolls sideways on projector, laptop, tablet or phone', async () => {
    const SIZES = [
      ['projector-1920', 1920, 1080],
      ['laptop-1366', 1366, 768],
      ['tablet-768', 768, 1024],
      ['phone-390', 390, 844],
    ];
    const everySize = async (label) => {
      for (const [name, width, height] of SIZES) {
        await t.setViewportSize({ width, height });
        await t.waitForTimeout(120);
        await noOverflow(`${label} at ${name}`);
        if (name === 'phone-390' || name === 'projector-1920') await shot(t, `p30-${label}-${name}`);
      }
      await t.setViewportSize({ width: 1440, height: 900 });
      assert.deepEqual(await unnamedControls(t), [], `${label}: a control has no accessible name`);
    };

    await openPresent();
    await chooseClass('Period 5 Biology');
    await everySize('home');
    await t.getByTestId('open-students').click();
    await t.getByTestId('students-view').waitFor();
    await everySize('students');

    // A draft: the setup view, with a long title that must wrap, not widen the page.
    await t.getByTestId('tab-home').click();
    await t.getByTestId('new-draw-title').fill('Ecosystems and biomes of the world: final presentations, second attempt after the snow days');
    await saved(t.getByTestId('new-draw'));
    await t.getByTestId('one-date').fill('2026-12-15');
    await saved(t.getByTestId('add-date'));
    await t.getByRole('button', { name: 'Change the time for Tuesday, December 15, 2026' }).click();
    await everySize('setup');

    // A dialog: focus starts on Cancel, Tab stays inside, Escape cancels, and focus returns to the button that opened it.
    await t.getByTestId('draw-the-order').focus();
    await t.keyboard.press('Enter');
    const dialog = t.getByTestId('draw-dialog');
    await dialog.waitFor();
    assert.equal(await t.evaluate(() => document.activeElement?.textContent?.trim()), 'Cancel', 'focus should start on Cancel, so a stray Enter confirms nothing');
    assert.equal(await dialog.evaluate((el) => el.matches(':modal')), true, 'the dialog is not modal');
    assert.equal(await dialog.getAttribute('aria-labelledby') !== null, true);
    const seen = new Set();
    for (let i = 0; i < 7; i++) {
      await t.keyboard.press(i === 3 ? 'Shift+Tab' : 'Tab');
      assert.ok(await t.evaluate(() => document.querySelector('[data-testid="draw-dialog"]').contains(document.activeElement)), 'Tab left the dialog');
      seen.add(await t.evaluate(() => document.activeElement.textContent.trim()));
    }
    assert.deepEqual([...seen].sort(), ['Cancel', 'Draw the order']);
    for (const [name, width, height] of SIZES) {
      await t.setViewportSize({ width, height });
      const box = await dialog.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, `the dialog does not fit at ${name}`);
    }
    await t.setViewportSize({ width: 1440, height: 900 });
    assert.deepEqual(await unnamedControls(t), []);
    await t.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await t.evaluate(() => document.activeElement?.dataset.testid), 'draw-the-order', 'focus did not return to the button that opened the dialog');
    assert.equal((await classOf(P5)).presentation.draws.at(-1).order, null, 'Escape confirmed the dialog');

    // Focus is visible: the app's 3px outline, on a button reached with the keyboard.
    await t.keyboard.press('Tab');
    const outline = await t.evaluate(() => {
      const style = getComputedStyle(document.activeElement);
      return { width: style.outlineWidth, style: style.outlineStyle, tag: document.activeElement.tagName };
    });
    assert.deepEqual([outline.width, outline.style], ['3px', 'solid'], `no visible focus on ${outline.tag}`);

    // The whole in-class flow from the keyboard: draw, reveal, done.
    await t.getByTestId('draw-the-order').focus();
    await t.keyboard.press('Enter');
    await dialog.waitFor();
    await t.keyboard.press('Tab');
    await t.keyboard.press('Enter');
    await t.getByTestId('run-view').waitFor();
    // The controls come back half a second after a press. A key pressed before that does nothing, by design.
    await t.locator('[data-testid="reveal"]:enabled').waitFor();
    await t.getByTestId('reveal').focus();
    await t.keyboard.press('Enter');
    await t.getByTestId('presenting-name').waitFor();
    await t.getByTestId('toggle-list').click();
    await everySize('run');

    // Projector readability at 1920 by 1080: the presenter's name is large and the main buttons are big targets.
    await t.setViewportSize({ width: 1920, height: 1080 });
    const size = await t.getByTestId('presenting-name').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(size >= 64, `the presenter's name is only ${size}px on a projector`);
    for (const id of ['reveal', 'done']) {
      const box = await t.getByTestId(id).boundingBox();
      assert.ok(box.height >= 44, `${id} is only ${box.height}px tall`);
    }
    const contrast = await t.getByTestId('presenting-name').evaluate((el) => {
      const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const probe = document.createElement('canvas').getContext('2d');
      const rgb = (css) => {
        probe.fillStyle = css;
        probe.fillRect(0, 0, 1, 1);
        return [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const fg = lum(rgb(getComputedStyle(el).color));
      const bg = lum(rgb(getComputedStyle(document.body).backgroundColor));
      return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    });
    assert.ok(contrast >= 7, `the presenter's name has a contrast of only ${contrast.toFixed(1)}:1`);
    await shot(t, 'p31-projector-1920-run');
    await t.setViewportSize({ width: 1440, height: 900 });
    await t.getByTestId('toggle-list').click();

    await tabTo('schedule');
    await t.getByLabel('Minutes available per meeting').fill('20');
    await t.getByTestId('save-timing').click();
    await t.getByTestId('schedule-preview').waitFor();
    await everySize('schedule');
    await t.getByTestId('cancel-schedule-change').click();
    await tabTo('people');
    await everySize('people');
    await tabTo('setup');
    await everySize('order');
    await tabTo('record');
    await everySize('record-gate');
    await t.getByTestId('show-record').click();
    await t.getByTestId('record-view').waitFor();
    await everySize('record');

    // The continuation panel and the capacity banner, on a phone as well.
    await chooseClass('History full');
    await t.locator('[data-testid="continuation-panel"][data-state="continued"]').waitFor();
    await everySize('continued');
    await chooseClass('History 91 (continued)');
    await everySize('new-class');
  });

  // =========================================================================
  await step('the rest of the console: rename, archive and restore from archive, discard a draft only after a confirmation, a draw that is not in this class, a class deleted elsewhere, Connected Mode, and a browser that is not keeping data', async () => {
    await openPresent();
    await chooseClass('Period 5 Biology');
    const home = () => t.getByTestId('draw-list').locator('li');

    // Rename: the title is a label. The order and its history do not change.
    await home().filter({ hasText: 'Lab reports' }).getByTestId('open-draw').click();
    await tabTo('setup');
    const beforeRename = await drawOf(P5, labId);
    await t.getByTestId('draw-title-input').fill('Lab reports, period 5');
    await saved(t.getByTestId('save-title'));
    const renamed = await drawOf(P5, labId);
    assert.equal(renamed.title, 'Lab reports, period 5');
    assert.equal(JSON.stringify({ ...renamed, title: '' }), JSON.stringify({ ...beforeRename, title: '' }));
    assert.match(await t.getByTestId('redraw-closed').innerText(), /can no longer be redrawn/);
    assert.equal(await t.getByTestId('redraw').count(), 0);

    // Archive is reversible and says so. An archived draw cannot be run until it is restored.
    await t.getByTestId('tab-home').click();
    const archived = await saved(home().filter({ hasText: 'Biome talks' }).getByRole('button', { name: 'Archive Biome talks' }));
    assert.equal(archived.text, 'Saved. The draw is archived. It can be restored from the archive at any time.');
    assert.match(await home().filter({ hasText: 'Biome talks' }).innerText(), /Archived\. 7 of 7 done\./);
    await home().filter({ hasText: 'Biome talks' }).getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    assert.equal((await t.getByTestId('nobody-presenting').innerText()).trim(), 'This draw is archived.');
    await settled();
    assert.ok(await t.getByTestId('reveal').isDisabled());
    await saved(t.getByTestId('unarchive'));
    assert.equal((await drawOf(P5, drawId)).status, 'finished');
    // A drawn order is kept permanently: there is no way to discard it.
    await t.getByTestId('tab-home').click();
    assert.equal(await home().filter({ hasText: 'Biome talks' }).getByRole('button', { name: /Discard/ }).count(), 0);

    // A draft is discarded only after a confirmation.
    await t.getByTestId('new-draw-title').fill('Throwaway');
    await saved(t.getByTestId('new-draw'));
    await t.getByTestId('tab-home').click();
    const count = (await classOf(P5)).presentation.draws.length;
    await home().filter({ hasText: 'Throwaway' }).getByRole('button', { name: 'Discard the draft Throwaway' }).click();
    assert.match(await t.getByTestId('discard-dialog').innerText(), /has no drawn order\. Its title, timing, dates and exclusions will be removed\. This cannot be undone\./);
    await t.getByTestId('discard-dialog').getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await classOf(P5)).presentation.draws.length, count);
    await home().filter({ hasText: 'Throwaway' }).getByRole('button', { name: 'Discard the draft Throwaway' }).click();
    assert.equal((await confirm()).text, 'Saved. The draft was discarded.');
    assert.equal((await classOf(P5)).presentation.draws.length, count - 1);

    // An address that names a draw from somewhere else shows the class's own draws, and says so.
    await openPresent('?draw=not-a-draw-here');
    assert.equal((await t.getByTestId('draw-not-here').innerText()).trim(), 'That draw is not in this class. Showing all draws.');
    await t.getByTestId('home-view').waitFor();

    // A class deleted in another tab while this page shows it.
    await t.evaluate(PLANT_CLASS, { id: 'gone-soon', name: 'Gone soon', students: STUDENTS.slice(0, 3) });
    await t.reload();
    await openPresent();
    await chooseClass('Gone soon');
    await t2.goto(`${app.url}/classes`);
    const row = t2.getByTestId('class-list').locator('li').filter({ hasText: 'Gone soon' });
    await row.getByText(/\d+ students?, \d+ spins?\./).waitFor({ timeout: 30000 });
    await row.getByRole('button', { name: 'Delete' }).click();
    await row.getByRole('button', { name: 'Yes, delete "Gone soon"' }).click();
    await t2.getByTestId('classes-notice').getByText(/Class "Gone soon" was deleted/).waitFor({ timeout: 10000 });
    await t.getByTestId('new-draw-title').fill('Too late');
    const gone = await press(t.getByTestId('new-draw'));
    assert.equal(gone.kind, 'failed');
    assert.equal(gone.text, 'NOT SAVED. Nothing was changed. This class is no longer in this browser.');
    assert.match(await t.getByTestId('class-missing').innerText(), /This class is no longer in this browser\.\s+If it was deleted or replaced, it may be under Recovery on the Classes page/);
    assert.equal(await t.getByTestId('home-view').count(), 0);
    assert.equal(await t.getByTestId('class-missing').getByRole('link', { name: 'Classes page' }).getAttribute('href'), '/classes');
    // The class was not brought back by the refused press.
    assert.ok(!(await t.evaluate(ALL_CLASSES)).some((item) => item.id === 'gone-soon'));

    // Connected Mode: presentations stay in this browser, and the page says so. (No backend is configured or contacted here.)
    await openPresent();
    await chooseClass('Period 5 Biology');
    await t.evaluate(() => localStorage.setItem('ringwheel.mode', 'connected'));
    await openPresent();
    assert.match(await t.getByTestId('present-connected-note').innerText(), /Presentations are separate: they use the classes stored in this browser, and nothing here is sent to the Sheet\./);
    assert.equal(await t.getByTestId('present-class').evaluate((el) => el.selectedOptions[0].textContent), 'Period 5 Biology');
    await t.getByTestId('new-draw-title').fill('While connected');
    await saved(t.getByTestId('new-draw'));
    assert.ok((await classOf(P5)).presentation.draws.some((draw) => draw.title === 'While connected'));
    await t.getByTestId('discard-draft').click();
    await confirm();
    await t.evaluate(() => localStorage.setItem('ringwheel.mode', 'local'));

    // A browser that will not store data: the console still works, and says plainly that it will not last.
    const memory = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await memory.addInitScript(() => Object.defineProperty(window, 'indexedDB', { get: () => undefined }));
    const m = await memory.newPage();
    m.on('pageerror', (err) => errors.push(err.message));
    await m.goto(`${app.url}/present`);
    await m.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    const problem = await m.getByTestId('storage-problem').innerText();
    assert.match(problem, /held in memory only and will be lost when this tab closes/);
    assert.match(problem, /Presentation progress will be lost when this tab closes\.$/);
    await m.getByTestId('new-draw-title').fill('In memory');
    await saved(m.getByTestId('new-draw'), m);
    await m.reload();
    await m.locator('[data-testid="present-page"][data-loading="false"]').waitFor();
    await m.getByTestId('no-draws').waitFor();
    await memory.close();
  });

  // =========================================================================
  // Failure injection for the save line. Three different failures around one write ("Create it again",
  // which stores a class and then has the page read storage back) must give three different, true answers.
  const ARM = async (mode) => {
    const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
    if (!window.__real) {
      window.__real = { get: IndexedDbStore.prototype.getWorkspace, write: IndexedDbStore.prototype.continuePresentation, add: IDBObjectStore.prototype.add };
      IndexedDbStore.prototype.getWorkspace = function (...args) {
        if (window.__reads === 'throw') return Promise.reject(new DOMException('The database connection is closing.', 'InvalidStateError'));
        if (window.__reads === 'gone') return Promise.resolve(null);
        return window.__real.get.apply(this, args);
      };
      IndexedDbStore.prototype.continuePresentation = async function (...args) {
        const result = await window.__real.write.apply(this, args);
        // The write is committed. Only now do reads start to fail.
        if (window.__afterWrite) window.__reads = window.__afterWrite;
        return result;
      };
      IDBObjectStore.prototype.add = function (...args) {
        if (window.__writes === 'throw') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        return window.__real.add.apply(this, args);
      };
    }
    // 'reads_fail': reading the class fails from now on, while writes still work.
    window.__reads = mode === 'reads_fail' ? 'throw' : null;
    window.__writes = mode === 'write_fails' ? 'throw' : null;
    window.__afterWrite = mode === 'read_fails_after' ? 'throw' : mode === 'class_gone_after' ? 'gone' : null;
  };
  const LOSE_CLASS = async (id) => {
    const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
    const { seenClasses } = await import('/src/data/local/workspaces.ts');
    const store = await IndexedDbStore.open(indexedDB);
    await store.replaceClasses({ remove: [{ id, expected: (await seenClasses(store))[id], recover: false }], put: [] });
    store.close();
  };

  await step('F1: a write that storage accepted is never reported as "NOT SAVED. Nothing was changed", whatever fails afterwards: the write failing, the read-back failing, and the class vanishing give three different, true answers', async () => {
    await context.clock.setFixedTime(new Date(DAY1));
    await t.evaluate(PLANT_FULL, { id: 'inject', name: 'Injection class', fill: 0.76 });
    await t.reload();
    await openPresent();
    await chooseClass('Injection class');
    await t.getByTestId('continue-in-new-class').click();
    await t.getByTestId('confirm-yes').click();
    await t.locator('[data-testid="save-status"][data-kind="saved"]').getByText(/Continued in "Injection class \(continued\)"/).waitFor({ timeout: 20000 });
    const destination = (await t.evaluate(ALL_CLASSES)).find((item) => item.name === 'Injection class (continued)').id;
    const exists = async () => (await t.evaluate(ALL_CLASSES)).some((item) => item.id === destination);
    const lost = async () => {
      await t.evaluate(LOSE_CLASS, destination);
      await t.reload();
      await openPresent();
      await chooseClass('Injection class');
      await t.locator('[data-testid="continuation-panel"][data-state="missing_unchanged"]').waitFor({ timeout: 15000 });
      assert.equal(await exists(), false);
    };
    const createAgain = async () => {
      await t.getByTestId('choice-create_again').click();
      return press(t.getByTestId('confirm-yes'));
    };

    // 1. The write itself fails. Nothing is stored, and the page says exactly that.
    await lost();
    await t.evaluate(ARM, 'write_fails');
    const failed = await createAgain();
    assert.equal(failed.kind, 'failed');
    assert.equal(failed.text, 'NOT SAVED. Nothing was changed. The browser could not save it (The quota has been exceeded.).');
    assert.equal(await exists(), false, 'a failed write stored a class');
    assert.equal(await t.getByTestId('class-unread').count(), 0, 'the class was read back fine, so nothing should be locked');
    await t.locator('[data-testid="continuation-panel"][data-state="missing_unchanged"]').waitFor();

    // 2. The write is committed, and then the page cannot read storage back.
    await t.evaluate(ARM, 'read_fails_after');
    const unread = await createAgain();
    assert.equal(await exists(), true, 'the write was not committed, so this case tests nothing');
    assert.equal(unread.kind, 'saved', `storage accepted the write, but the page said: ${unread.text}`);
    assert.doesNotMatch(unread.text, /NOT SAVED|Nothing was changed/);
    assert.equal(unread.text, 'Saved. The class these presentations continue in was created. The page could not read this class back from browser storage afterwards, so what is shown below may be out of date.');
    // The page no longer knows what storage holds, so nothing can be pressed until it has read it again.
    const alert = t.getByTestId('class-unread');
    await alert.waitFor();
    assert.match(await alert.innerText(), /This class could not be read from browser storage \(The database connection is closing\.\)\.\s+Nothing here can be changed until it has been read\./);
    await settled();
    assert.ok(await t.getByTestId('new-draw').isDisabled());
    assert.ok(await t.getByTestId('new-draw-title').isDisabled());
    for (const button of await t.getByTestId('capacity-area').getByRole('button').all()) assert.ok(await button.isDisabled(), 'a continuation button can be pressed while the class is unread');
    await shot(t, 'p32-saved-but-unread');
    // Reading again fails while storage is still failing, and says so. It does not unlock anything.
    await t.getByTestId('read-again').click();
    await t.waitForTimeout(300);
    assert.equal(await alert.count(), 1);
    await t.evaluate(ARM, 'nothing');
    await t.getByTestId('read-again').click();
    await alert.waitFor({ state: 'detached' });
    await t.locator('[data-testid="continuation-panel"][data-state="continued"]').waitFor({ timeout: 15000 });

    // 3. The write is committed, and then the class is no longer there to read.
    await lost();
    await t.evaluate(ARM, 'class_gone_after');
    const gone = await createAgain();
    assert.equal(await exists(), true, 'the write was not committed, so this case tests nothing');
    assert.equal(gone.kind, 'saved', `storage accepted the write, but the page said: ${gone.text}`);
    assert.doesNotMatch(gone.text, /NOT SAVED|Nothing was changed/);
    assert.equal(gone.text, 'Saved. The class these presentations continue in was created.');
    await t.getByTestId('class-missing').waitFor();
    assert.equal(await t.getByTestId('home-view').count(), 0);
    await shot(t, 'p33-saved-then-class-gone');
    await t.evaluate(ARM, 'nothing');
    await t.reload();
    await openPresent();
    await t.locator('[data-testid="continuation-panel"][data-state="continued"]').waitFor({ timeout: 15000 });
  });

  await step('F2: when the class cannot be read as the page opens, nothing of it is shown and nothing can be pressed until it has been read; when a later re-read fails, what is shown stays but is locked', async () => {
    const t3 = await context.newPage();
    t3.on('pageerror', (err) => errors.push(err.message));
    // In this tab, reading one class from the database fails for as long as the flag is set. Listing the classes still works.
    await t3.addInitScript(() => {
      const real = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (...args) {
        if (localStorage.getItem('e2e.failRead')) throw new DOMException('The database could not be read.', 'UnknownError');
        return real.apply(this, args);
      };
    });
    await openPresent();
    await chooseClass('Period 5 Biology');
    const before = await t.evaluate(SNAPSHOT);
    await t.evaluate(() => localStorage.setItem('e2e.failRead', '1'));
    await t3.goto(`${app.url}/present?draw=${labId}`);
    await t3.locator('[data-testid="present-page"][data-loading="false"]').waitFor({ timeout: 15000 });
    const alert = t3.getByTestId('class-unread');
    await alert.waitFor();
    assert.match(await alert.innerText(), /This class could not be read from browser storage \(The database could not be read\.\)\.\s+Nothing here can be changed until it has been read\./);
    assert.equal(await alert.getAttribute('role'), 'alert');
    // Nothing from the class is on the page: no draw, no presenter, no button that writes.
    for (const id of ['run-view', 'home-view', 'presenting-name', 'reveal', 'done', 'undo', 'new-draw', 'draw-header', 'capacity-line', 'continue-in-new-class']) {
      assert.equal(await t3.getByTestId(id).count(), 0, `${id} is on the page although the class was never read`);
    }
    await assertNoneShown([...STUDENTS, 'Kit Fictional', 'Lee Imaginary', 'Lab reports'], 'a class that could not be read', t3);
    await shot(t3, 'p34-class-not-read');
    // Still failing: "Read this class again" does not unlock the page.
    await t3.getByTestId('read-again').click();
    await t3.waitForTimeout(300);
    assert.equal(await t3.getByTestId('run-view').count(), 0);
    assert.equal(await alert.count(), 1);
    assert.equal(await t.evaluate(SNAPSHOT), before, 'a page that could not read the class changed storage');
    // Once storage answers, the page shows the class and works.
    await t.evaluate(() => localStorage.removeItem('e2e.failRead'));
    await t3.getByTestId('read-again').click();
    await t3.getByTestId('run-view').waitFor();
    assert.equal(await alert.count(), 0);
    await saved(t3.getByTestId('reveal'), t3);
    await saved(t3.getByTestId('done'), t3);

    // Later, with the class on screen, storage stops answering (the teacher comes back to the tab and the re-read fails).
    // What was read before stays visible, but nothing can be pressed against it until a read succeeds.
    await t3.locator('[data-testid="reveal"]:enabled').waitFor();
    assert.ok(await t3.getByTestId('undo').isEnabled());
    await t.evaluate(() => localStorage.setItem('e2e.failRead', '1'));
    await t3.evaluate(() => window.dispatchEvent(new Event('focus')));
    await alert.waitFor();
    assert.equal(await t3.getByTestId('run-view').count(), 1);
    await settled(t3);
    for (const id of ['reveal', 'undo']) assert.ok(await t3.getByTestId(id).isDisabled(), `${id} can be pressed although the class could not be re-read`);
    await t3.getByTestId('tab-home').click();
    assert.ok(await t3.getByTestId('new-draw-title').isDisabled(), 'a new draw can be started although the class could not be re-read');
    const unreadStored = await t.evaluate(SNAPSHOT);
    await shot(t3, 'p37-re-read-failed-locked');
    await t.evaluate(() => localStorage.removeItem('e2e.failRead'));
    await t3.getByTestId('read-again').click();
    await alert.waitFor({ state: 'detached' });
    await t3.locator('[data-testid="new-draw-title"]:enabled').waitFor();
    assert.equal(await t.evaluate(SNAPSHOT), unreadStored);
    await t3.close();
  });

  // =========================================================================
  await step('F3: a confirmation dialog that was already open cannot write once the class is unread: Confirm is off, Cancel still works, and storage does not change, in four different dialogs', async () => {
    await context.clock.setFixedTime(new Date(DAY8));
    const unreadAlert = t.getByTestId('class-unread');
    /** With a dialog open: make reads fail (writes still work), bring the page back to the tab, and try every way to confirm. */
    const tryToConfirm = async (dialogId, what) => {
      const dialog = t.getByTestId(dialogId);
      await dialog.waitFor();
      const before = await t.evaluate(SNAPSHOT);
      await t.evaluate(ARM, 'reads_fail');
      await t.evaluate(() => window.dispatchEvent(new Event('focus')));
      await unreadAlert.waitFor();
      // The question is still on screen. It was about a class the page can no longer vouch for.
      assert.equal(await dialog.count(), 1, `${what}: the dialog should stay open so it can be cancelled`);
      const yes = t.getByTestId('confirm-yes');
      // 1. An ordinary click.
      await yes.click({ force: true });
      await t.waitForTimeout(700);
      assert.equal(await t.evaluate(SNAPSHOT), before, `${what}: a presentation write happened while the class was unread`);
      assert.ok(await yes.isDisabled(), `${what}: Confirm can be pressed while the class is unread`);
      assert.ok(await dialog.getByRole('button', { name: 'Cancel' }).isEnabled(), `${what}: Cancel must stay available`);
      // 2. A click delivered straight to the button, as a script or an assistive tool might.
      await yes.dispatchEvent('click');
      await t.waitForTimeout(700);
      assert.equal(await t.evaluate(SNAPSHOT), before, `${what}: a dispatched click wrote while the class was unread`);
      // The page did not claim anything was saved.
      assert.notEqual(await status().getAttribute('data-kind'), 'saved');
      // 3. Cancel closes the question.
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await dialog.waitFor({ state: 'detached' });
      // Once storage answers, the page unlocks, and nothing happened in between.
      await t.evaluate(ARM, 'nothing');
      await t.getByTestId('read-again').click();
      await unreadAlert.waitFor({ state: 'detached' });
      assert.equal(await t.evaluate(SNAPSHOT), before);
    };

    // Flow 1: Skip, from the list on the Run view.
    await openPresent();
    await chooseClass('Period 5 Biology');
    await t.getByTestId('draw-list').locator('li').filter({ hasText: 'Lab reports' }).getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    await t.getByTestId('toggle-list').click();
    await t.getByTestId('student-list').locator('li[data-status="waiting"]').first().getByRole('button', { name: /^Skip / }).click();
    await tryToConfirm('skip-dialog', 'Skip');
    await shot(t, 'p38-unread-after-dialog');

    // Flow 2: Defer, same view.
    await t.getByTestId('student-list').locator('li[data-status="waiting"]').first().getByRole('button', { name: /^Defer / }).click();
    await tryToConfirm('defer-dialog', 'Defer');

    // Flow 3: a class-level change, "Not presenting", on another screen.
    await openPresent('?view=students');
    await t.getByTestId('class-eligibility').locator('li[data-presenting="true"]').first().getByRole('button', { name: /is not presenting in this class$/ }).click();
    await tryToConfirm('inactive-dialog', 'Not presenting');

    // Flow 4: "Leave out", on the Who is in screen.
    await openPresent(`?draw=${labId}&view=people`);
    await t.getByTestId('people-list').getByRole('button', { name: /^Leave .* out of this draw$/ }).first().click();
    await tryToConfirm('exclude-dialog', 'Leave out');

    // And the same dialogs still work when the class is readable.
    await t.getByTestId('people-list').getByRole('button', { name: /^Leave .* out of this draw$/ }).first().click();
    await confirm();
    await saved(t.getByTestId('people-list').getByRole('button', { name: /^Put .* back in this draw$/ }).first());
  });

  // =========================================================================
  await step('review findings: a real double-click presses once; no email reaches the Run view; a question left open across a re-read is dropped, not applied to someone else; a damaged class-level field does not blank the page; the recovery panel looks again when the teacher comes back, and never claims a creation that did not happen; focus is not lost after a dialog', async () => {
    await context.clock.setFixedTime(new Date(DAY1));
    const TWINS = 'twins-class';
    await t.evaluate(async (id) => {
      const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
      const { createWorkspace } = await import('/src/data/local/schema.ts');
      const store = await IndexedDbStore.open(indexedDB);
      const at = '2026-11-01T14:00:00.000Z';
      const students = [
        ['s01', 'Kit Fictional', 'kit.one@school.invalid'],
        ['s02', 'Kit Fictional', 'kit.two@school.invalid'],
        ['s03', 'Lee Imaginary', 'lee@school.invalid'],
        ['s04', 'Ivy Pretend', ''],
      ].map(([sid, name, email]) => ({ id: sid, name, email, active: true, createdAt: at }));
      await store.putBundles([{ workspace: { ...createWorkspace('Period 8 Twins', new Date(at)), id, rev: 3, students }, spins: [] }]);
      store.close();
    }, TWINS);
    await t.reload();
    await openPresent();
    await chooseClass('Period 8 Twins');
    await t.getByTestId('new-draw-title').fill('Twin talks');
    await saved(t.getByTestId('new-draw'));
    const twinDraw = new URL(t.url()).searchParams.get('draw');
    // The teacher's own screen tells the two apart by email.
    assert.match(await t.getByTestId('draft-people').innerText(), /Kit Fictional \(kit\.one@school\.invalid\)/);
    await t.getByTestId('draw-the-order').click();
    await confirm();
    await t.getByTestId('run-view').waitFor();

    // --- A question left open while another tab redraws the order. ---
    await t.getByTestId('toggle-list').click();
    const listed = (await t.getByTestId('student-list').locator('li .font-semibold').allInnerTexts()).map((name) => name.trim());
    assert.deepEqual(listed, ['Ivy Pretend', 'Kit Fictional (1)', 'Kit Fictional (2)', 'Lee Imaginary'], 'the list on the Run view must tell the twins apart by number, not by email');
    await t.getByRole('button', { name: 'Skip Ivy Pretend' }).click();
    await t.getByTestId('skip-dialog').waitFor();
    await openPresent(`?draw=${twinDraw}&view=setup`, t2);
    await t2.getByTestId('redraw').click();
    await saved(t2.getByTestId('confirm-yes'), t2);
    // Back in the first tab: it re-reads, says so, and the question is gone. It was about the order as it was.
    await t.evaluate(() => window.dispatchEvent(new Event('focus')));
    await t.getByTestId('skip-dialog').waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(await statusText(), STALE);
    assert.equal(await t.getByTestId('confirm-yes').count(), 0);
    assert.ok((await drawOf(TWINS, twinDraw)).entries.every((entry) => entry.status === 'waiting'), 'a stale question skipped someone');
    await t.getByTestId('toggle-list').click();

    // --- No email on the Run view, whoever is presenting, list closed or open. ---
    for (let i = 0; i < 4; i++) {
      await saved(t.getByTestId('reveal'));
      const html = await everythingShown();
      // Anywhere in the document: text, attributes, the tab title or the address.
      assert.ok(!/school\.invalid|kit\.one|kit\.two|lee@/.test(html), 'an email address is on the Run view');
      assert.ok(!(await t.getByTestId('present-page').innerText()).includes('@'), 'an email address is in the text of the Run view');
      assert.ok(['Kit Fictional', 'Lee Imaginary', 'Ivy Pretend'].includes(await presentingName()), `unexpected name on the Run view: ${await presentingName()}`);
      assert.match((await t.getByTestId('undo').innerText()).trim(), /^Undo: Reveal \((Kit Fictional|Lee Imaginary|Ivy Pretend)\)$/);
      if (i === 1) {
        await t.getByTestId('toggle-list').click();
        assert.ok(!/@/.test(await t.getByTestId('student-list').innerText()), 'an email address is in the list on the Run view');
        await shot(t, 'p35-twins-run-view');
        await t.getByTestId('toggle-list').click();
      }
      if (i < 3) await saved(t.getByTestId('done'));
    }

    // --- A real double-click, the two clicks 150 ms apart, on a button that re-arms with a different action. ---
    // Undo is showing "Undo: Reveal (...)". After it, the button would say "Undo: Done (...)".
    const before = await drawOf(TWINS, twinDraw);
    const undo = t.getByTestId('undo');
    await undo.click();
    await t.waitForTimeout(150);
    await undo.click({ force: true });
    await t.waitForTimeout(900);
    const after = await drawOf(TWINS, twinDraw);
    assert.equal(after.events.length, before.events.length + 1, 'a double-click on Undo undid two actions');
    assert.equal(after.events.at(-1).t, 'undo');
    assert.match((await undo.innerText()).trim(), /^Undo: Done \(/);
    // The same on Home: Archive becomes "Restore from archive" under the pointer.
    await t.getByTestId('tab-home').click();
    const row = t.getByTestId('draw-list').locator('li').filter({ hasText: 'Twin talks' });
    const archive = row.getByRole('button', { name: /Archive Twin talks|Restore Twin talks from the archive/ });
    await archive.click();
    await t.waitForTimeout(150);
    await archive.click({ force: true });
    await t.waitForTimeout(900);
    assert.equal((await drawOf(TWINS, twinDraw)).status, 'archived', 'a double-click archived the draw and restored it again');
    assert.equal(await statusText(), 'Saved. The draw is archived. It can be restored from the archive at any time.');
    await saved(row.getByRole('button', { name: 'Restore Twin talks from the archive' }));

    // --- Focus after a confirmed dialog whose button is then switched off: it goes to the save line, not nowhere. ---
    await row.getByTestId('open-draw').click();
    await t.getByTestId('run-view').waitFor();
    await saved(t.getByTestId('reveal'));
    await t.locator('[data-testid="skip"]:enabled').waitFor();
    await t.getByTestId('skip').focus();
    await t.keyboard.press('Enter');
    await t.getByTestId('skip-dialog').waitFor();
    await confirm();
    await t.getByTestId('skip-dialog').waitFor({ state: 'detached' });
    assert.equal(await t.evaluate(() => document.activeElement?.dataset.testid), 'save-status', 'keyboard focus was dropped after the dialog closed');

    // --- The recovery panel looks again when the teacher comes back to the tab. ---
    await chooseClass('Injection class');
    await t.locator('[data-testid="continuation-panel"][data-state="continued"]').waitFor({ timeout: 15000 });
    const destination = (await t.evaluate(ALL_CLASSES)).find((item) => item.name === 'Injection class (continued)').id;
    await t.evaluate(LOSE_CLASS, destination);
    await t.evaluate(() => window.dispatchEvent(new Event('focus')));
    await t.locator('[data-testid="continuation-panel"][data-state="missing_unchanged"]').waitFor({ timeout: 15000 });
    // Another tab creates the class again. This tab has not been looked at since, so its panel is behind.
    await t2.evaluate(async () => {
      const { IndexedDbStore } = await import('/src/data/local/idb-store.ts');
      const { finishMoving } = await import('/src/data/local/presentations.ts');
      const store = await IndexedDbStore.open(indexedDB);
      await finishMoving(store, 'inject');
      store.close();
    });
    const stored = await t.evaluate(SNAPSHOT);
    await t.getByTestId('choice-create_again').click();
    const nothing = await press(t.getByTestId('confirm-yes'));
    // The service found the class already there. The page must not say it created it.
    assert.equal(nothing.text, 'Nothing needed to be created: the class these presentations continue in is already in this browser. Nothing was changed.');
    assert.equal(await t.evaluate(SNAPSHOT), stored);
    await t.locator('[data-testid="continuation-panel"][data-state="continued"]').waitFor({ timeout: 15000 });
    // And without pressing anything: lose it again elsewhere, come back, and the panel has caught up.
    await t.evaluate(LOSE_CLASS, destination);
    await t.evaluate(() => window.dispatchEvent(new Event('focus')));
    await t.locator('[data-testid="continuation-panel"][data-state="missing_unchanged"]').waitFor({ timeout: 15000 });
    await t.getByTestId('choice-create_again').click();
    assert.equal((await confirm()).text, 'Saved. The class these presentations continue in was created.');

    // --- A damaged class-level field: the page explains, it does not go blank. ---
    const healthy = await classOf('inject');
    const broken = JSON.parse(JSON.stringify(healthy));
    delete broken.presentation.movedTo.on;
    await t.evaluate(RAW_PUT, broken);
    const brokenStored = JSON.stringify(await classOf('inject'));
    await openPresent();
    await t.getByTestId('damaged-banner').waitFor();
    assert.match(await t.getByTestId('damaged-banner').innerText(), /Presentations in this class are read-only/);
    assert.ok(await t.getByTestId('present-class').isVisible(), 'the page went blank');
    assert.ok(await t.getByTestId('new-draw').isDisabled());
    assert.equal(JSON.stringify(await classOf('inject')), brokenStored);
    await shot(t, 'p36-damaged-class-level');
    await t.evaluate(RAW_PUT, healthy);
    await openPresent();
    assert.equal(await t.getByTestId('damaged-banner').count(), 0);
  });

  // =========================================================================
  await step('A28: the wheel is unchanged by presentations: its queue is the roster\'s "In queue" students, whatever was drawn, skipped or left out', async () => {
    await openPresent();
    await chooseClass('Period 5 Biology');
    const cls = await classOf(P5);
    const inQueue = cls.students.filter((s) => s.active).map((s) => s.name).sort();
    const before = JSON.stringify(cls.presentation);
    await t.goto(`${app.url}/spin`);
    await t.locator('[data-testid="storage-badge"][data-mode="local"]').waitFor();
    assert.match(await t.getByTestId('storage-badge').innerText(), /Class "Period 5 Biology"/);
    assert.equal(await t.getByRole('link', { name: 'Presentations' }).count(), 1);
    await t.getByRole('button', { name: 'Load Roster' }).click();
    await t.getByTestId('queue').waitFor();
    const names = (await t.getByTestId('queue').locator('li > span:first-child').allInnerTexts()).map((name) => name.trim());
    assert.match(await t.getByTestId('queue-status').innerText(), new RegExp(`Loaded ${inQueue.length} students for "Period 5 Biology"\\. 1 inactive student left out\\.`));
    // Ada is "not presenting" and Ben was left out of a draw: both are still in the wheel's queue.
    // The one student whose "In queue" was unticked is not, although they presented.
    assert.deepEqual([...names].sort(), inQueue);
    assert.ok(names.includes('Ada Sample') && names.includes('Ben Placeholder'));
    assert.ok(!names.includes(roles.queueOff.name));
    await spinOnce(t);
    await waitForLogStatus(t, 'logged');
    assert.equal(JSON.stringify((await classOf(P5)).presentation), before, 'spinning changed the presentation record');
  });

  await step('the console made no request off the site, wrote no name into an address, and raised no page error', async () => {
    const foreign = requests.filter((url) => !url.startsWith(app.url) && !/^(data|blob):/.test(url));
    assert.deepEqual(foreign, []);
    const shown = addresses.filter((url) => new URL(url).pathname === '/present').map((url) => decodeURIComponent(url));
    assert.ok(shown.length > 40, `only ${shown.length} Presentations addresses were seen`);
    for (const url of shown) {
      // A draw id and a view name, and nothing else. (Ids are random; the planted test classes use short fixed ones.)
      assert.match(new URL(url).search, /^(|\?draw=[A-Za-z0-9-]{1,36}(&view=(setup|schedule|people|record))?|\?view=students)$/, `unexpected address: ${url}`);
      for (const name of [...STUDENTS, 'Kit Fictional', 'Lee Imaginary', 'Biome', 'Period']) assert.ok(!url.includes(name), `a name is in an address: ${url}`);
    }
    assert.deepEqual(errors, []);
  });

  await context.close();
  return { warn, nearly, full, continuedId };
}
