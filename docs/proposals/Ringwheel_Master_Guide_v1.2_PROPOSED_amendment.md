# Ringwheel Master Guide: proposed v1.2 amendment

> **Applied on 2026-11-30. Historical record only, not guidance.** The owner approved sections A to J with corrections: Section 3.3 also records PR #17 (the CSV formula guard); the Section 5.6 CSV note uses the owner's wording, which does not claim to prevent every spreadsheet formula; the redraw rule (Section 2 item 15, 6.5 and 7.6) states the code's actual rule; the Section 5.7 action list is marked as examples; and the Section 3.3 change list is complete. The canonical text is `KB/Ringwheel_Master_Guide_v1.md`, version 1.2. Everything below this note is the proposal as it stood before approval, kept unchanged.

**Status: PROPOSAL for owner review. Not applied.** `KB/Ringwheel_Master_Guide_v1.md` in the repository is still v1.1 and has not been edited. Nothing here takes effect until the owner approves it, in whole or in part.

Prepared: Sunday 2026-11-29 (Central), with PR 10b-3 (ricktron/ringwheel#16).
Kept in the repository from Monday 2026-11-30 so it outlives the working session that drafted it. This file is a proposal, not guidance: agents follow `KB/` and the code, not this file. Section E's CSV note was updated on 2026-11-30 to match the CSV formula guard correction; the earlier wording is kept beside it.
Based on: Master Guide v1.1 (2026-11-25) and `main` at `31b2368` plus PR 10b-3 as reviewed (projector wording and CSV findings of 2026-11-30 included).
Authority: owner decision B8 (2026-11-28) allows the third PR to *propose* this text. It is not approved in advance.

## How to read this proposal

- It follows the v1.1 method: nothing in the 1.0 or 1.1 text is removed or reworded. New sections are marked "added in v1.2". The only existing lines that change are the version header.
- **Ecology rules and decisions D1 to D11 are not changed.** Section 7.5 stays word for word. Presentation Draw has its own fairness section (7.6) and does not touch the wheel.
- Each block below says where it goes. Text inside the block is the proposed wording, ready to paste.
- Optional parts are marked **[optional]** so the owner can approve the rest without them.

---

## A. Header (replace the three header lines)

```
_Last updated: <date of approval>_
_Version: 1.2 (adds Presentation Draw, the student display, and backup refusal)_
_Baseline: 1.0, 2025-11-28. Earlier text is kept as written. Additions are marked "added in v1.1", "added in v1.2", or "v1.1 note" / "v1.2 note"._
```

Add one line to the "Supporting references" list:

```
- `docs/LOCAL_MODE.md`, sections "Presentation Draw storage", "The teacher console" and "The student display": how presentations are stored, run and shown.
```

---

## B. Section 2, canonical truths: add items 13 to 16 after item 12

```
Items 13 to 16 were added in v1.2. They carry the same weight as items 1 to 12.

13. **The room sees only what the teacher has revealed**
    - In Presentation Draw, a projected screen shows only presenters the teacher has revealed. No status line, button label, notice or error on a projected screen names anyone else.
    - The student display is the projector view. Of the teacher screens, only the console's default Run view may be mirrored, and only while Peek is not held: Peek shows the hidden order inside the Run view. Nothing describes the Run view as safe to mirror without that condition.
    - Every other Presentations screen is a teacher screen. The record and Peek show the hidden order and carry a teacher-only warning.

14. **Hidden is not locked**
    - The drawn order is kept off the projector. It is not secret from anyone who can use the teacher's browser, or who holds a backup file. Ringwheel says so wherever an order is created or backed up.

15. **A presentation order, once drawn, is fixed and kept**
    - It is drawn once from a stored seed. It can be redrawn only before the first presenter is revealed, at most five times, and every earlier order is kept.
    - History only grows. Nothing deletes a drawn order or a recorded action to make room. A class that fills up continues in a new class.

16. **A backup that cannot be restored is never handed over as a backup**
    - If a backup file would be too large to restore, no file is made, and the page says whether a complete, restorable backup is still available another way.
    - A CSV export is never called a backup, a partial backup, or an alternative to one.
```

---

## C. Section 3, change history: add 3.3 after 3.2

```
### 3.3 v1.2: Presentation Draw and backup refusal (added in v1.2)

What happened in the product since 1.1:

- **PR 10a (PR #10).** Presentation Draw logic and storage: a random speaking order per assignment, kept in the class record, with a replayable history, a 2 MiB per-class capacity, and "continue in a new class" as one storage step. Rollback to the previous site was tested against a frozen copy of its code.
- **PR #12.** Test-only time limit for a long capacity test.
- **PR 10b-1 (PR #13).** Classes-page safety: backups are size-checked and refused when they could not be restored; the restore preview counts presentation draws; a read-only continuation status.
- **PR #14.** Capacity integrity: a full class cannot be reopened into the space reserved for the "continued" marker.
- **PR 10b-2 (PR #15).** The teacher console at `/present`. "Saved." only after storage accepts; stale presses refused and never retried; nothing can be pressed against a class that has not been read from storage.
- **PR 10b-3 (PR #16).** The read-only student display at `/present/display`, "Show next on deck", Peek, keyboard shortcuts (off by default and on every page load), and the record export.

Owner decisions recorded for the screens (2026-11-28): B1 to B8, in `docs/LOCAL_MODE.md`. On 2026-11-30 the owner set keyboard shortcuts to be off on every page load and never remembered.

What changed in this guide:

- Added: Section 2 items 13 to 16, and Sections 4.5, 5.7, 6.5, 7.6, and notes in 5.6 and 9.1.

What did not change:

- The spin engine, the Ecology selection rules, and decisions D1 to D11 (Section 7.5).
- Connected Mode. Presentations are kept in the browser only, in either mode.
```

---

## D. Section 4: add 4.5 after 4.4

```
### 4.5 Presentation Draw (added in v1.2)

- Lives entirely in the browser, in the class record, in both modes. Nothing about presentations is sent to the Google Sheet or anywhere else.
- **Logic** (`src/presentation/`) is pure: no storage, clock, network or randomness of its own. It reuses the wheel's seeded shuffle and nothing else from the wheel.
- **Storage** changes presentation data only through one checked step that replays the whole history and refuses anything inconsistent, stale, or over capacity.
- **Teacher console** (`/present`): the only screen that changes presentation data.
- **Student display** (`/present/display`): reads only. It cannot create, change or write anything, and it does not even create browser storage when there is none.
- The display learns that something changed from a same-origin notice, from its window gaining focus, or from a timer. A notice carries no data: the display always reads storage again.
```

---

## E. Section 5.6, backup: add this note at the end of the section

```
> **v1.2 note: when a backup is refused.** Ringwheel measures the real backup file before handing it over. If it would be over the 25 MB restore limit, no file is made, and the page says which of two things is true: either each class can still be backed up on its own, or one class is too large by itself, in which case "No complete, restorable backup is available for that class." CSV exports still work in that case, but they are not a backup.
>
> A backup of a class with an unfinished presentation draw contains the order. The page says so before the teacher confirms they have the file.
>
> **The presentation record export** (a CSV on the Record screen) is a classroom record for reading or printing. It is not a backup, and Ringwheel cannot restore anything from it.
>
> **CSV and spreadsheets.** CSV exports prefix any cell a spreadsheet might run as a formula, so the spreadsheet shows it as text. That includes a cell that hides a formula sign behind leading spaces, control or invisible characters, and the full-width forms of the signs. This is a safeguard, not a guarantee: it was tested in LibreOffice Calc and, for plain-text values, in Google Sheets, not in Microsoft Excel or Apple Numbers. Open exports from people you trust, and do not describe any export as formula-proof.
```

Use the CSV note above only once the CSV formula guard correction is merged. If it is not, use this earlier wording instead:

```
> **CSV and spreadsheets.** CSV exports prefix any cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return, so a spreadsheet shows it as text. This is a safeguard, not a guarantee: a value that hides a formula behind an invisible leading character can still be run by some spreadsheet programs. Open exports from people you trust, and do not describe any export as formula-proof.
```

---

## F. Section 5: add 5.7 after 5.6

```
### 5.7 Presentation data (added in v1.2)

Exact shapes live in `docs/LOCAL_MODE.md` and `src/presentation/types.ts`. Conceptually, inside each class:

- **Draws.** One per assignment: a title, timing (minutes per presentation, between, available, break), meeting dates, and who is left out of this draw and why.
- **The order.** Drawn once from a stored seed, over the students eligible at that moment, sorted by their permanent identifiers so a name correction can never change it. Replaced orders are kept.
- **The record.** Every action (reveal, done, defer, absent, skip, restore, schedule change, undo, archive) as an event that records its outcome. The current state is always rebuilt from the order, a snapshot and the events; a stored state that does not match is refused.
- **Who presents.** Three levels, none of which touches the roster: not presenting in this class (with a reason), left out of this draw (optionally until a date), and absent today. The wheel's "In queue" flag is not one of them and has no effect on a draw.
- **Capacity.** Each class's presentation data may use 2 MiB of a backup file. A notice appears at 75%; new draws and redraws stop at 90%; when full, the class continues in a new class with the same students, settings and ring weights, keeping every unfinished presenter's place and state. The old class keeps the full record and is read-only for presentations; the wheel keeps working there.
- **Versions.** A class with no presentation data is stored exactly as before (schema 1). A class or backup with presentation data is schema 2 / format 2. The previous site can still open, use and back up such a class without changing its presentations.
```

---

## G. Section 6: add 6.5 after 6.4

```
### 6.5 Teacher: presentations flow (added in v1.2)

1. **Prepare.** Presentations, pick the class, "New presentation draw", give it a title. Check who is presenting. Enter the timing and the meeting dates. The page shows how many fit per meeting.
2. **Draw the order.** A confirmation says how many students are in it, that the order is fixed once drawn, and that it can be redrawn only until the first reveal.
3. **In class.** On the projector, show the student display (Run view: "Open the student display"). If that is not possible, the Run view may be mirrored instead, but never hold Peek while it is mirrored. Never show the Record.
4. **Run it.** "Reveal next presenter", then "Done". "Show next on deck" when you want the class to know who is next. Mark absences, defer, skip and restore as needed. Every press says "Saved." only once it is stored. Undo reverses the last action and keeps it in the record.
5. **Keyboard.** Shortcuts are off every time the Run view opens. Turn them on with the switch if wanted: N reveal, D done, O on deck, U undo. They do nothing while typing or while a question is open.
6. **Peek.** Hold to see who is coming up. Teacher only. It disappears when released, after 10 seconds, or when the window loses focus.
7. **Afterwards.** The Record shows the order as drawn beside where everyone is now, every replaced order, and every action, and can check the order against its seed. It can be downloaded as a classroom record (CSV). Back up the class as usual.
8. **If the class fills up.** "Continue in a new class" does it in one step. The display follows by itself.
```

---

## H. Section 7: add 7.6 after 7.5 (7.5 is unchanged)

```
### 7.6 Presentation order fairness (added in v1.2)

Presentation Draw is separate from the Ecology wheel. Nothing in this section changes Section 7.5 or decides any of D1 to D11.

1. The order is one seeded shuffle of the eligible students, the same shuffle the wheel's engine uses. The seed comes from the browser's secure random source and is stored, so the order can be checked at any time ("Verify the order").
2. Eligibility at the draw: everyone on the roster except students marked as not presenting in this class or left out of this draw with no return date. "In queue" is not consulted.
3. Reveal shows the first presenter in the working order who can present today. Anyone ahead of them is passed over for a stated reason (not on the roster, not presenting, left out, held to a later meeting, absent today), recorded with the reveal, and keeps their place.
4. There is no hidden override. To reveal someone who is passed over, the teacher lifts the reason first, and that is recorded.
5. Deferrals move a presenter after the next available presenter, to the next meeting (keeping their place), or to the end, and are recorded.
6. A student who joins after the draw is offered "Add to the end" or "Leave out". Nobody else's place changes.
7. A redraw is possible only before the first reveal, at most five times, and every earlier order is kept and can be checked.
```

---

## I. Section 9.1: add a v1.2 note at the end

```
> **v1.2 note: before a class with presentations.** Open Presentations and check the class and today's date. Open the draw on the Run view, open the student display from it, put the display on the projector, and check that it changes when you reveal. If you must mirror the Run view instead, do not hold Peek. Keyboard shortcuts start off.
```

---

## J. [optional] Section 1.3 non-goals: add one bullet

```
- (v1.2) Presentation Draw is not a grading, attendance or scheduling system. Absences recorded for a presentation day do not leave the browser and are not attendance records.
```

---

## What this proposal deliberately does not do

- It does not change Section 7.5 or decide any of D1 to D11.
- It does not describe Issue #11 (Custom Ring Builder, species celebration) or the Theme Engine as existing.
- It does not change any 1.0 or 1.1 sentence.
- It does not change the Working Agreements or the README for the KB. If the owner wants the new canonical truths 13 to 16 reflected there, that is a separate edit.

## Owner decision needed

Approve all, approve with edits, or approve some sections (A to J). Once approved, the text can be applied to `KB/Ringwheel_Master_Guide_v1.md` in a small documentation-only PR.
