/**
 * The student display, Peek and the record export, checked without a browser.
 * Every name is invented.
 */
import { describe, expect, it } from 'vitest';
import { displayScreen } from '../../src/components/present/displayView';
import { displayAddress } from '../../src/components/present/sync';
import { RECORD_CSV_HEADER, peekRows, recordRows, runView } from '../../src/components/present/view';
import { toCsv } from '../../src/data/local/csv';
import { createWorkspace, type Workspace } from '../../src/data/local/schema';
import { act } from '../../src/presentation/actions';
import { DISPLAY_TEXT, RECORD_CSV_NOTE, displayProgress } from '../../src/presentation/describe';
import { drawOrder, newDraft } from '../../src/presentation/draw';
import { emptyPresentation } from '../../src/presentation/eligibility';
import { nextDay, type PresentationDraw } from '../../src/presentation/types';
import { createRng } from '../../src/utils/spin-engine';
import { drawnDraw, richDraw, runActions } from './faults';
import { DAY, NAMES, SEED, T0, pickAction, rosterOf, ticker } from './random-actions';

const roster = rosterOf(8);
const students = roster.map((s) => ({ id: s.id, name: s.name, email: `${s.id}@school.invalid`, active: true, createdAt: T0 }));
const classWith = (...draws: PresentationDraw[]): Workspace => ({
  ...createWorkspace('Period 3 Ecology', new Date(T0)),
  id: 'c1',
  schemaVersion: 2,
  rev: 2,
  students,
  presentation: { ...emptyPresentation(), epoch: 'e1', rev: 1, updatedAt: T0, draws },
});
const ctx = (today = DAY) => ({ roster, inactive: [], today });
const shown = (draw: PresentationDraw) => new Set(draw.entries.filter((entry) => entry.revealedAt !== null).map((entry) => entry.studentId));

describe('the student display names only presenters the class has been shown', () => {
  it('holds no unrevealed name, and no email, through 6,000 random actions', () => {
    let steps = 0;
    let named = 0;
    let deck = 0;
    for (const seed of ['display-a', 'display-b', 'display-c', 'display-d', 'display-e', 'display-f']) {
      const rng = createRng(seed);
      const tick = ticker();
      let draw = drawnDraw(6);
      let today = DAY;
      for (let i = 0; i < 1000; i++) {
        if (i % 120 === 119) today = nextDay(today);
        const action = pickAction(draw, ctx(today), rng);
        if (!action) break;
        draw = act(draw, action, { ...ctx(today), at: tick() });
        const screen = displayScreen(classWith(draw), 'd1');
        const text = JSON.stringify(screen);
        const seen = shown(draw);
        for (const student of roster) if (!seen.has(student.id)) expect(text, `${seed} step ${i} after ${action.type}`).not.toContain(student.name);
        expect(text).not.toMatch(/@|school\.invalid/);
        if (screen.kind === 'show' && screen.presenting) named++;
        if (screen.kind === 'show' && screen.onDeck) deck++;
        steps++;
      }
    }
    expect(steps).toBeGreaterThan(5000);
    // The states that show names were reached.
    expect(named).toBeGreaterThan(500);
    expect(deck).toBeGreaterThan(100);
  }, 60000);

  it('shows the presenting name, on deck and progress, and words for every other state', () => {
    let draw = drawnDraw(4);
    const [a, b] = draw.sequence;
    expect(displayScreen(classWith(draw), 'd1')).toMatchObject({ kind: 'show', state: 'not_started', presenting: null, waiting: DISPLAY_TEXT.begin, progress: '0 of 4 done' });
    draw = runActions(draw, [{ type: 'reveal', entry: a }, { type: 'on_deck', entry: b }]);
    expect(displayScreen(classWith(draw), 'd1')).toMatchObject({
      state: 'presenting',
      presenting: draw.entries[a].nameAtDraw,
      onDeck: draw.entries[b].nameAtDraw,
      waiting: null,
      progress: 'Presentation 1 of 4',
      title: 'Biome talks',
    });
    draw = runActions(draw, [{ type: 'done', entry: a }]);
    expect(displayScreen(classWith(draw), 'd1')).toMatchObject({ state: 'between', presenting: null, waiting: DISPLAY_TEXT.between, progress: '1 of 4 done' });
    expect(displayScreen(classWith(runActions(draw, [{ type: 'archive' }])), 'd1')).toMatchObject({ state: 'paused', waiting: DISPLAY_TEXT.paused, presenting: null, onDeck: null });
    const draft = newDraft('d2', 'Not drawn yet', T0);
    expect(displayScreen(classWith(draw, draft), 'd2')).toMatchObject({ state: 'not_started', waiting: DISPLAY_TEXT.begin, presenting: null });
  });

  it('uses the roster name as written, never an email, even for two students with one name', () => {
    const twins = [
      { id: 's01', name: 'Kit Fictional', email: 'kit.one@school.invalid', active: true, createdAt: T0 },
      { id: 's02', name: 'Kit Fictional', email: 'kit.two@school.invalid', active: true, createdAt: T0 },
    ];
    let draw = drawOrder(newDraft('d1', 'Twin talks', T0), { roster: twins, inactive: [], seed: SEED, at: T0 });
    draw = act(draw, { type: 'reveal', entry: draw.sequence[0] }, { roster: twins, inactive: [], today: DAY, at: T0 });
    const screen = displayScreen({ ...classWith(draw), students: twins }, 'd1');
    expect(screen).toMatchObject({ presenting: 'Kit Fictional' });
    expect(JSON.stringify(screen)).not.toContain('@');
  });

  it('shows nothing from a record that does not check out, even one that claims someone is presenting', () => {
    const draw = drawnDraw(4);
    // Hand-edited: an entry marked presenting that was never revealed.
    const forged = JSON.parse(JSON.stringify(draw)) as PresentationDraw;
    forged.entries[draw.sequence[2]].status = 'presenting';
    const screen = displayScreen(classWith(forged), 'd1');
    expect(screen).toEqual({ kind: 'message', reason: 'damaged', text: DISPLAY_TEXT.damaged });
    for (const name of NAMES) expect(JSON.stringify(screen)).not.toContain(name);
    // A seed that no longer matches the order: the whole record is refused, not just the draw.
    const reseeded = JSON.parse(JSON.stringify(richDraw())) as PresentationDraw;
    reseeded.order!.seed = 'f'.repeat(16);
    expect(displayScreen(classWith(reseeded), 'd1')).toMatchObject({ kind: 'message', reason: 'damaged' });
  });

  it('shows nothing, and does not fail, when the class around a valid presentation record is damaged', () => {
    let draw = drawnDraw(4);
    draw = runActions(draw, [{ type: 'reveal', entry: draw.sequence[0] }]);
    for (const students of [null, undefined, {}, 'x', [null], [{ id: 7 }], 42]) {
      const broken = { ...classWith(draw), students } as unknown as Workspace;
      const screen = displayScreen(broken, 'd1');
      expect(screen, JSON.stringify(students)).toEqual({ kind: 'message', reason: 'damaged', text: DISPLAY_TEXT.damaged });
    }
    // A roster entry with no usable name never puts anything but the name at the draw on screen.
    const odd = { ...classWith(draw), students: [{ id: draw.entries[draw.sequence[0]].studentId, name: 5 }] } as unknown as Workspace;
    expect(displayScreen(odd, 'd1')).toEqual({ kind: 'message', reason: 'damaged', text: DISPLAY_TEXT.damaged });
  });

  it('says it is not connected for a missing class, a class with no presentations, or a draw that is not there', () => {
    expect(displayScreen(null, 'd1')).toEqual({ kind: 'message', reason: 'not_connected', text: DISPLAY_TEXT.notConnected });
    expect(displayScreen({ ...classWith(), presentation: undefined }, 'd1')).toMatchObject({ reason: 'not_connected' });
    expect(displayScreen(classWith(drawnDraw(3)), 'nope')).toMatchObject({ reason: 'not_connected' });
  });

  it('counts progress without overrunning the total', () => {
    expect(displayProgress(0, 0, false)).toBe('');
    expect(displayProgress(3, 5, true)).toBe('Presentation 4 of 5');
    expect(displayProgress(5, 5, false)).toBe('5 of 5 done');
    expect(displayProgress(5, 5, true)).toBe('Presentation 5 of 5');
  });

  it('builds its address from ids only', () => {
    expect(displayAddress('c 1', 'd/1')).toBe('/present/display?class=c+1&draw=d%2F1');
  });
});

describe('Reveal on deck and Peek', () => {
  it('the Run view offers "on deck" for the next available presenter by place, never by name', () => {
    let draw = drawnDraw(5);
    const [a, b] = draw.sequence;
    expect(runView(draw, roster, ctx()).deckEntry).toBe(a);
    draw = runActions(draw, [{ type: 'absent', entry: a }]);
    expect(runView(draw, roster, ctx()).deckEntry).toBe(b);
    draw = runActions(draw, [{ type: 'on_deck', entry: b }]);
    const view = runView(draw, roster, ctx());
    // One on deck at a time; the name is shown now, because it was revealed as on deck.
    expect(view.deckEntry).toBeNull();
    expect(view.onDeckName).toBe(draw.entries[b].nameAtDraw);
    expect(runView(runActions(draw, [{ type: 'archive' }]), roster, ctx()).deckEntry).toBeNull();
  });

  it('Peek lists the next presenters in the working order, with the reason anyone would be passed over', () => {
    let draw = drawnDraw(6);
    const [a, b, c] = draw.sequence;
    draw = runActions(draw, [{ type: 'absent', entry: a }, { type: 'on_deck', entry: b }]);
    const rows = peekRows(draw, roster, ctx(), 3);
    expect(rows).toEqual([
      { entry: a, name: draw.entries[a].nameAtDraw, passOver: 'absent', onDeck: false },
      { entry: b, name: draw.entries[b].nameAtDraw, passOver: null, onDeck: true },
      { entry: c, name: draw.entries[c].nameAtDraw, passOver: null, onDeck: false },
    ]);
    expect(JSON.stringify(peekRows(draw, students, ctx()))).not.toContain('@');
  });
});

describe('the record export', () => {
  it('has one row per presenter in drawn order, then anyone added later, and says what it is', () => {
    let draw = drawnDraw(4);
    const [a, b] = draw.sequence;
    draw = runActions(draw, [
      { type: 'reveal', entry: a },
      { type: 'done', entry: a },
      { type: 'skip', entry: b, reason: 'presented_another_way' },
      { type: 'defer', entry: draw.sequence[2], how: 'next_meeting' },
      { type: 'add_later', studentId: 's07' },
    ]);
    const rows = recordRows(draw, roster);
    expect(rows[0]).toEqual(RECORD_CSV_HEADER);
    expect(rows).toHaveLength(6);
    expect(rows.slice(1, 5).map((row) => row[1])).toEqual(['1', '2', '3', '4']);
    expect(rows[1]).toEqual(['Biome talks', '1', draw.entries[a].nameAtDraw, '', '1', 'Done', DAY, '', 'yes', '']);
    expect(rows[2].slice(5, 9)).toEqual(['Will not present in this draw', '', 'Presented another way', 'no']);
    expect(rows[3][9]).toBe('2026-12-08');
    expect(rows[5]).toEqual(['Biome talks', '', 'Gus Madeup', 'yes', '5', 'Waiting', '', '', 'no', '']);
    expect(recordRows(newDraft('x', 'Draft', T0), roster)).toEqual([RECORD_CSV_HEADER]);
    expect(RECORD_CSV_NOTE).toMatch(/It is not a backup\. RingWheel cannot restore anything from it\./);
  });

  it('prefixes every cell that starts with = + - @, in titles and names, and quotes as needed', () => {
    const risky = [
      { id: 's01', name: '=HYPERLINK("http://x.invalid")', email: '', active: true, createdAt: T0 },
      { id: 's02', name: '+SUM(1,2)', email: '', active: true, createdAt: T0 },
      { id: 's03', name: '@cmd', email: '', active: true, createdAt: T0 },
      { id: 's04', name: '-2+3', email: '', active: true, createdAt: T0 },
      { id: 's05', name: 'Ada "Quoted", Sample', email: '', active: true, createdAt: T0 },
    ];
    const draw = drawOrder(newDraft('d1', '=1+1', T0), { roster: risky, inactive: [], seed: SEED, at: T0 });
    const csv = toCsv(recordRows(draw, risky));
    const cells = csv.trim().split('\r\n').slice(1).flatMap((line) => (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((cell) => cell.replace(/,$/, '').replace(/^"/, '')));
    // Every cell that starts with a formula character is a plain number, or has been prefixed so it cannot run.
    for (const cell of cells) if (/^[=+@-]/.test(cell)) expect(cell, cell).toMatch(/^[+-]?\d+(\.\d+)?$/);
    expect(cells.filter((cell) => cell.startsWith("'")).length).toBeGreaterThanOrEqual(5);
    expect(csv).toContain("'=1+1");
    expect(csv).toContain(`"'=HYPERLINK(""http://x.invalid"")"`);
    expect(csv).toContain("'+SUM(1,2)".replace(/(.*)/, '"$1"'));
    expect(csv).toContain("'@cmd");
    expect(csv).toContain("'-2+3");
    expect(csv).toContain('"Ada ""Quoted"", Sample"');
  });

  it('prefixes a formula sign hidden behind a leading control, invisible or full-width character, in titles and names', () => {
    const ch = (...codes: number[]): string => String.fromCharCode(...codes);
    const hidden = [ch(0) + '=1+1', ' =1+1', ch(0xfeff) + '+SUM(1,2)', ch(0xa0) + '@SUM(1,2)', ch(0xff1d) + '1+1'];
    const roster = hidden.map((name, i) => ({ id: `s0${i}`, name, email: '', active: true, createdAt: T0 }));
    const title = ch(1) + '=1+1';
    const draw = drawOrder(newDraft('d1', title, T0), { roster, inactive: [], seed: SEED, at: T0 });
    const csv = toCsv(recordRows(draw, roster));
    expect(csv.startsWith(RECORD_CSV_HEADER.join(','))).toBe(true);
    for (const value of [...hidden, title]) {
      expect(csv, JSON.stringify(value)).toContain(`'${value}`);
      expect(csv.split(/[\r\n,]/).filter((cell) => cell === value), JSON.stringify(value)).toEqual([]);
    }
  });
});
