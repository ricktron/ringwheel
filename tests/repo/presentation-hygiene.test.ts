/**
 * Guards for Presentation Draw (logic, storage, Classes-page safety and the teacher console).
 *
 * - The presentation logic is pure: no network, no storage, no clock, no randomness of its own.
 * - The teacher console is the only screen that can change presentation data, and only through
 *   the services. The Classes page uses this code only for the restore preview and backup wording.
 * - There is no student display yet.
 * - The frozen baseline used by the rollback tests is test-only and has not been edited.
 * - The database version and the Ecology wheel are untouched.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DB_NAME, DB_VERSION } from '../../src/data/local/idb-store';
import { BACKUP_FORMAT_VERSION, WORKSPACE_SCHEMA_VERSION } from '../../src/data/local/schema';
import * as baselineIdb from '../compat/baseline-a785855/idb-store';
import * as baselineSchema from '../compat/baseline-a785855/schema';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);
const read = (file: string) => readFileSync(`${ROOT}/${file}`, 'utf8');
const source = tracked.filter((file) => /^src\/.*\.(ts|tsx)$/.test(file));
const app = source.filter((file) => !/\.test\.tsx?$/.test(file));
const logic = app.filter((file) => file.startsWith('src/presentation/'));
/** Comments are prose. The rules below are about code. */
const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const importsOf = (file: string) => [...code(file).matchAll(/\bfrom\s+'([^']+)'|\bimport\s+'([^']+)'|\bimport\s*\(\s*'([^']+)'/g)].map((m) => m[1] ?? m[2] ?? m[3]);

describe('the presentation logic is pure', () => {
  it('has source files to check', () => {
    expect(logic.map((file) => file.replace('src/presentation/', '')).sort()).toEqual([
      'actions.ts',
      'capacity.ts',
      'carry-over.ts',
      'describe.ts',
      'draw.ts',
      'eligibility.ts',
      'public-view.ts',
      'replay.ts',
      'schedule.ts',
      'types.ts',
      'validate.ts',
    ]);
  });

  it('nothing under src/presentation/ can make a network request', () => {
    for (const file of logic) {
      for (const forbidden of [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /\bimport\s*\(/, /\bnavigator\b/, /\bImage\s*\(/]) {
        expect(code(file), `${file} must not use ${forbidden}`).not.toMatch(forbidden);
      }
    }
  });

  it('it touches no storage, page, clock or random source: every input is passed in', () => {
    for (const file of logic) {
      for (const forbidden of [/\bindexedDB\b/, /\blocalStorage\b/, /\bsessionStorage\b/, /\bdocument\./, /\bwindow\./, /\bnew Date\s*\(/, /\bDate\.now\b/, /Math\.random/, /\bcrypto\b/]) {
        expect(code(file), `${file} must not use ${forbidden}`).not.toMatch(forbidden);
      }
    }
  });

  it('it imports only its own modules and the existing seeded shuffle', () => {
    for (const file of logic) {
      for (const from of importsOf(file)) {
        expect(from === '../utils/spin-engine' || /^\.\/[a-z-]+$/.test(from), `${file} imports ${from}`).toBe(true);
      }
    }
  });
});

describe('the Presentation Draw screens', () => {
  const reaches = (file: string) => importsOf(file).some((from) => /(^|\/)presentation\//.test(from) || /(^|\/)presentations$/.test(from));
  const screens = app.filter((file) => /^src\/(pages|components|data\/[^/]+\.tsx?$)/.test(file) || file === 'src/App.tsx' || file === 'src/main.tsx');
  /** The teacher console: one page and the components it is made of. */
  /** The student display: its page and its pure view model. It is kept apart from the console and may only read. */
  const displayFiles = ['src/pages/PresentDisplayPage.tsx', 'src/components/present/displayView.ts'];
  const consoleFiles = app.filter((file) => (file === 'src/pages/PresentPage.tsx' || file.startsWith('src/components/present/')) && !displayFiles.includes(file));
  const otherScreens = screens.filter((file) => !consoleFiles.includes(file));
  /** Every name a file imports from a module, types included. */
  const namesFrom = (file: string, module: RegExp) =>
    [...code(file).matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)]
      .filter(([, , from]) => module.test(from))
      .flatMap(([, names]) => names.split(',').map((name) => name.trim().replace(/^type\s+/, '')).filter(Boolean))
      .sort();
  /** The services that change presentation data. Each one is a single stale-safe storage step. */
  const WRITE_SERVICES =
    /\b(performAction|createDraw|drawTheOrder|changeDraft|renameDraw|discardDraft|setStudentPresenting|continueInNewClass|finishMoving|reopenPresentations)\b/;

  it('has screens to check', () => {
    expect(screens.length).toBeGreaterThan(5);
    expect(consoleFiles).toContain('src/pages/PresentPage.tsx');
    expect(consoleFiles.length).toBeGreaterThan(8);
  });

  it('only the teacher console, the Classes page and the local storage layer use presentation code', () => {
    // Replaces "besides the local storage layer, only the Classes page uses presentation code".
    const users = app.filter((file) => !file.startsWith('src/presentation/') && reaches(file));
    expect(users.filter((file) => !consoleFiles.includes(file) && !displayFiles.includes(file)).sort()).toEqual([
      'src/data/local/idb-store.ts',
      'src/data/local/presentations.ts',
      'src/data/local/schema.ts',
      'src/data/local/store.ts',
      'src/pages/ClassesPage.tsx',
    ]);
    // The wheel, the admin page, the shared components, the data provider and the engine never see it.
    for (const file of app) {
      if (/^src\/(utils|services)\//.test(file) || ['src/pages/SpinPage.tsx', 'src/pages/AdminPage.tsx', 'src/data/provider.ts', 'src/api.ts', 'src/App.tsx', 'src/main.tsx'].includes(file) || /^src\/components\/[^/]+$/.test(file)) {
        expect(reaches(file), `${file} must not import presentation code`).toBe(false);
      }
    }
  });

  it('the Classes page takes exactly two things from it: the restore preview, and wording about backups', () => {
    const file = 'src/pages/ClassesPage.tsx';
    expect(importsOf(file).filter((from) => /(^|\/)presentation\//.test(from) || /(^|\/)presentations$/.test(from)).sort()).toEqual([
      '../data/local/presentations',
      '../presentation/describe',
    ]);
    // Reads only. Nothing here can create, draw, run or continue a presentation.
    expect(namesFrom(file, /(^|\/)presentations$/)).toEqual(['restoreImpact']);
    expect(namesFrom(file, /(^|\/)presentation\/describe$/)).toEqual(['BACKUP_CONTAINS_ORDER', 'holdsUnrevealedOrder']);
  });

  it('only the teacher console can change presentation data, and only through the services', () => {
    // Replaces "no screen can change presentation data".
    for (const file of otherScreens) expect(code(file), `${file} must not change presentation data`).not.toMatch(WRITE_SERVICES);
    // No screen reaches around the services to the store. The services are where the token,
    // the expected state and the single storage step are enforced.
    for (const file of screens) {
      expect(code(file), `${file} must not call the store's presentation writes directly`).not.toMatch(/\b(updatePresentation|continuePresentation|applyPresentationChange|planContinuation|commitPresentation)\b/);
    }
    // The console changes presentation data and nothing else: no roster, settings, spin, class or recovery write.
    for (const file of consoleFiles) {
      expect(code(file), `${file} must not write anything but presentation data`).not.toMatch(
        /\.(updateWorkspace|createWorkspace|appendSpin|putBundles|replaceClasses|clearAll|markBackedUp|addRecoveryPoint|deleteRecoveryPoint)\s*\(/
      );
      expect(code(file), file).not.toMatch(/\b(addStudents|updateStudent|removeStudent|renameWorkspace|addWorkspace|deleteWorkspace|restoreBackup|applyRecoveryPoint|clearAllData|confirmBackup)\b/);
    }
    // Every write service the console uses is imported from the one service module.
    for (const file of consoleFiles) {
      const used = [...new Set(code(file).match(new RegExp(WRITE_SERVICES.source, 'g')) ?? [])].sort();
      const imported = namesFrom(file, /(^|\/)data\/local\/presentations$/).filter((name) => WRITE_SERVICES.test(name));
      expect(imported, `${file} uses a write service it did not import from data/local/presentations`).toEqual(used);
    }
  });

  it('"continue in a new class" stays one storage step: no screen builds or repairs a class itself', () => {
    for (const file of consoleFiles) {
      expect(code(file), file).not.toMatch(/\b(buildContinuation|markMoved|markReopened|withFreshEpoch)\b/);
    }
    // The recovery panel asks storage where things stand before offering anything.
    expect(code('src/components/present/Continuation.tsx')).toMatch(/\bcontinuationStatus\(/);
    expect(code('src/components/present/Continuation.tsx')).toMatch(/\bdescribeContinuation\(/);
  });

  it('the console and the display are local only: no network, no backend client, no storage of their own, nothing written to the tab title or the log', () => {
    // Rule changed in PR 10b-3: the one cross-window notice lives in sync.ts, and only there.
    for (const file of [...consoleFiles, ...displayFiles]) {
      for (const forbidden of [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /\bimport\s*\(/, /\blocalStorage\b/, /\bsessionStorage\b/, /document\.title/, /\bconsole\./, /document\.cookie/]) {
        expect(code(file), `${file} must not use ${forbidden}`).not.toMatch(forbidden);
      }
      if (file !== 'src/components/present/sync.ts') expect(code(file), `${file} must not use BroadcastChannel`).not.toMatch(/\bBroadcastChannel\b/);
      // Only the display page touches the browser database, and only to hand it to the read-only reader.
      if (file !== 'src/pages/PresentDisplayPage.tsx') expect(code(file), `${file} must not use indexedDB`).not.toMatch(/\bindexedDB\b/);
      for (const from of importsOf(file)) {
        expect(/(^|\/)api$/.test(from) || /(^|\/)data\/provider$/.test(from) || /(^|\/)data\/mode$/.test(from), `${file} imports ${from}`).toBe(false);
      }
    }
  });

  it('the address holds ids only: the console builds it in one place, from a draw id and a view name', () => {
    const builders = consoleFiles.filter((file) => /\b(setParams|useSearchParams|useNavigate|navigate)\b/.test(code(file)));
    expect(builders).toEqual(['src/pages/PresentPage.tsx']);
    const page = code('src/pages/PresentPage.tsx');
    // Nothing but these two keys is ever set, and never from a name or a title.
    expect([...page.matchAll(/next\.set\('([^']+)'/g)].map((match) => match[1]).sort()).toEqual(['draw', 'draw', 'view']);
    expect(page).not.toMatch(/next\.set\([^)]*(name|title)/i);
  });

  it('only the Run view is fit for mirroring, and the record carries the teacher-only warning before anything else', () => {
    for (const file of consoleFiles) {
      // No screen is ever called projector-safe.
      expect(code(file), file).not.toMatch(/projector[- ]safe|safe (for|to) (the )?(projector|mirror)|safe to (project|show)/i);
    }
    const page = code('src/pages/PresentPage.tsx');
    // Every view takes its projector wording from the one list in describe.ts.
    expect(page).toMatch(/screenNotice\(SCREEN_OF\[view\]\)/);
    expect(page).toMatch(/run: 'run'/);
    expect(page).toMatch(/record: 'record'/);
    const record = code('src/components/present/Record.tsx');
    expect(record).toMatch(/screenNotice\('record'\)/);
    // The record renders its warning and a button first; the contents come only after the teacher asks.
    expect(record.indexOf('if (!shown)')).toBeGreaterThan(0);
    expect(record.indexOf('if (!shown)')).toBeLessThan(record.indexOf('allNames('));
    // The Run view never asks for every name.
    const runFiles = ['src/components/present/RunConsole.tsx'];
    for (const file of runFiles) expect(code(file), file).not.toMatch(/\ballNames\b/);
    // Only the record may name everyone in the order.
    expect(consoleFiles.filter((file) => /\ballNames\(/.test(code(file))).sort()).toEqual(['src/components/present/Record.tsx', 'src/components/present/view.ts']);
  });

  it('only the Classes page makes backups, and it uses the size-checked one', () => {
    const makers = screens.filter((file) => /\bexportBackup(Checked)?\b/.test(code(file)));
    expect(makers).toEqual(['src/pages/ClassesPage.tsx']);
    expect(code('src/pages/ClassesPage.tsx')).toMatch(/\bexportBackupChecked\(/);
    // The unchecked export could hand over a file too large to restore.
    expect(code('src/pages/ClassesPage.tsx')).not.toMatch(/\bexportBackup\(/);
  });

  it('there are exactly two routes for it: the teacher console, and the student display outside the data root', () => {
    // Replaces "there is exactly one route for it, and no student display yet" (PR 10b-3).
    const routes = [...read('src/App.tsx').matchAll(/<Route\s+path="([^"]+)"/g)].map((match) => match[1]);
    expect(routes.filter((path) => /present/i.test(path)).sort()).toEqual(['/present', '/present/display']);
    expect(routes.sort()).toEqual(['*', '*', '/', '/admin', '/classes', '/present', '/present/display', '/spin']);
    expect(app.filter((file) => /^src\/pages\/Present/.test(file)).sort()).toEqual(['src/pages/PresentDisplayPage.tsx', 'src/pages/PresentPage.tsx']);
    // DataRoot makes a starter class in an empty browser. The display route is declared where DataRoot is not.
    const appCode = code('src/App.tsx');
    const pages = appCode.slice(appCode.indexOf('function AppPages'), appCode.indexOf('function App()'));
    const top = appCode.slice(appCode.indexOf('function App()'));
    expect(pages).toMatch(/<DataRoot>/);
    expect(pages).not.toMatch(/present\/display/);
    expect(top).toMatch(/<Route path="\/present\/display" element=\{<PresentDisplayPage \/>\} \/>/);
    expect(top).not.toMatch(/DataRoot/);
  });

  it('the student display can only read: no data root, no write, no write service, and storage opened read-only', () => {
    for (const file of displayFiles) {
      const text = code(file);
      for (const from of importsOf(file)) {
        expect(/(^|\/)data\/(context|DataRoot|provider|mode)$/.test(from) || /(^|\/)(idb-store|workspaces|store)$/.test(from), `${file} imports ${from}`).toBe(false);
      }
      expect(text, file).not.toMatch(/\buseData\b|\bDataRoot\b|\bensureWorkspace\b|\bIndexedDbStore\b/);
      expect(text, file).not.toMatch(/\b(updatePresentation|continuePresentation|updateWorkspace|createWorkspace|putBundles|replaceClasses|appendSpin|clearAll|markBackedUp|addRecoveryPoint|deleteRecoveryPoint)\b/);
      expect(text, file).not.toMatch(/\b(performAction|createDraw|drawTheOrder|changeDraft|renameDraw|discardDraft|setStudentPresenting|continueInNewClass|finishMoving|reopenPresentations|noticeChanged)\b/);
    }
    const page = 'src/pages/PresentDisplayPage.tsx';
    expect(namesFrom(page, /(^|\/)presentations$/)).toEqual(['continuationStatus']);
    expect(namesFrom(page, /(^|\/)display-reader$/)).toEqual(['NoClassesHereError', 'ReadOnlyStore', 'openReadOnly']);
    // What it names on screen comes only from the checked view model.
    expect(namesFrom('src/components/present/displayView.ts', /(^|\/)presentation\/public-view$/)).toEqual(['publicView']);
    expect(namesFrom('src/components/present/displayView.ts', /(^|\/)presentation\/validate$/)).toEqual(['validatePresentation']);
    // The address: a class id and a draw id, nothing else, set in exactly one place.
    expect([...code(page).matchAll(/\bsetParams\(/g)].length).toBe(1);
    expect([...code(page).matchAll(/setParams\(\{([^}]*)\}/g)].map((match) => match[1].replace(/\s/g, ''))).toEqual(['class:id,draw:drawId']);
    expect(code(page)).not.toMatch(/URLSearchParams|history\.|location\.(href|search|assign|replace)/);

    const reader = code('src/data/local/display-reader.ts');
    expect(reader).not.toMatch(/readwrite|versionchange'|\.put\(|\.add\(|\.delete\(|\.clear\(|createObjectStore|deleteDatabase|createIndex/);
    // Opened without a version, so it is never upgraded; a database that is not there is never created.
    expect([...reader.matchAll(/factory\.open\(([^)]*)\)/g)].map((match) => match[1])).toEqual(['name']);
    expect(reader).toMatch(/req\.transaction\?\.abort\(\)/);
    expect(reader).toMatch(/db\.transaction\(\['workspaces'\], 'readonly'\)/);
    expect([...reader.matchAll(/db\.transaction\(/g)].length).toBe(1);
  });

  it('a cross-window notice carries nothing: it only tells the display to read storage again', () => {
    const sync = code('src/components/present/sync.ts');
    expect([...sync.matchAll(/postMessage\(([^)]*)\)/g)].map((match) => match[1])).toEqual(['SYNC_NOTICE']);
    expect(sync).toMatch(/export const SYNC_NOTICE = 'changed';/);
    // The display never looks inside a notice.
    expect(sync).toMatch(/channel\.onmessage = \(\) => lookAgain\(\);/);
    // Only the save hook sends one, after storage accepted a write.
    expect(consoleFiles.filter((file) => /\bnoticeChanged\(/.test(code(file))).sort()).toEqual(['src/components/present/sync.ts', 'src/components/present/useConsole.ts']);
    // The display's address is built in one place, from ids.
    expect(sync).toMatch(/new URLSearchParams\(\{ class: classId, draw: drawId \}\)/);
  });

  it('keyboard shortcuts are off on every page load and are never remembered', () => {
    const run = code('src/components/present/RunConsole.tsx');
    expect(run).toMatch(/const \[keys, setKeys\] = useState\(false\);/);
    expect(run).not.toMatch(/setKeys\(true\)/);
    // Held keys, modifier keys, fields and dialogs all return "no shortcut" before any key is looked at.
    const keys = code('src/components/present/shortcuts.ts');
    expect(keys).toMatch(/if \(event\.repeat \|\| event\.ctrlKey \|\| event\.metaKey \|\| event\.altKey\) return null;\s*if \(busyElsewhere\(event\.target, doc\)\) return null;/);
  });

  it('on the Run view, only Peek can name a presenter who has not been revealed, and only while it is held', () => {
    // The Run view itself never asks for every name; its children are checked too.
    const children = importsOf('src/components/present/RunConsole.tsx').filter((from) => /^\.\/[A-Z]/.test(from)).map((from) => `src/components/present/${from.slice(2)}.tsx`);
    const naming = children.filter((file) => /\b(allNames|peekRows|recordRows)\b/.test(code(file)));
    expect(naming).toEqual(['src/components/present/Peek.tsx']);
    const peek = code('src/components/present/Peek.tsx');
    // The names are computed only inside the branch that renders while held.
    expect(peek.match(/\bpeekRows\(/g)?.length).toBe(1);
    expect(peek.indexOf('{shown && (')).toBeGreaterThan(0);
    expect(peek.indexOf('peekRows(')).toBeGreaterThan(peek.indexOf('{shown && ('));
  });

  it('the wheel and the Classes page gain one link each and nothing else from this feature', () => {
    for (const file of ['src/pages/SpinPage.tsx', 'src/pages/ClassesPage.tsx']) {
      expect((read(file).match(/to="\/present"/g) ?? []).length, file).toBe(1);
    }
    // On the wheel's page the word appears twice: the link's address and its label.
    expect(read('src/pages/SpinPage.tsx').match(/present/gi) ?? []).toEqual(['present', 'Present']);
  });
});

describe('the frozen baseline', () => {
  const FROZEN: Record<string, string> = {
    'csv.ts': '33503ed0656999d50faec9e088aa44c4c0cb78601ab4715aa1f556b4e093f1a9',
    'idb-store.ts': 'ac9b51db6431ffbe4332064c739f24ec281393a84e521113602c79dc808fbc01',
    'schema.ts': '760f1aaba17475d12572c7e46dbad846163056aee48dea3e5a5ce45b3e6ba844',
    'store.ts': 'bcd1b8bf8eeed83cb558b1a6f50378e8266804fbed3a6db4950258eaa8533833',
    'types.ts': '2715a42bc9b756595685b298e3c60909ec91dc41c914b0b41f1c13bdb69c8830',
    'workspaces.ts': '20984476bf76d52655f951feee6084e4c7d05533707b4967132e102203c0a824',
  };

  it('has not been edited since it was copied from the baseline commit', () => {
    const files = tracked.filter((file) => /^tests\/compat\/baseline-a785855\/.*\.ts$/.test(file));
    expect(files.map((file) => file.split('/').pop()).sort()).toEqual(Object.keys(FROZEN));
    for (const file of files) {
      const name = file.split('/').pop() as string;
      expect(createHash('sha256').update(readFileSync(`${ROOT}/${file}`)).digest('hex'), `${file} was changed`).toBe(FROZEN[name]);
    }
  });

  it('is never imported by the app, and the app never imports anything from tests/', () => {
    for (const file of source) {
      const text = read(file);
      expect(text, file).not.toMatch(/baseline-a785855|tests\/compat/);
      expect(importsOf(file).filter((from) => /(^|\/)tests\//.test(from)), file).toEqual([]);
    }
  });

  it('imports nothing outside its own folder', () => {
    for (const name of Object.keys(FROZEN)) {
      for (const from of importsOf(`tests/compat/baseline-a785855/${name}`)) expect(from, name).toMatch(/^\.\/[a-z-]+$/);
    }
  });
});

describe('what this change must not move', () => {
  it('the database name and version are the baseline build\'s, so the older site can open the same database', () => {
    expect(DB_VERSION).toBe(1);
    expect(DB_VERSION).toBe(baselineIdb.DB_VERSION);
    expect(DB_NAME).toBe(baselineIdb.DB_NAME);
  });

  it('a class or backup without presentation data keeps the baseline version numbers', () => {
    expect(WORKSPACE_SCHEMA_VERSION).toBe(baselineSchema.WORKSPACE_SCHEMA_VERSION);
    expect(BACKUP_FORMAT_VERSION).toBe(baselineSchema.BACKUP_FORMAT_VERSION);
  });
});
