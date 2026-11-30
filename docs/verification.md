# Ringwheel verification checklist

Automated checks cover the rules and workflows listed in the README. This checklist is what
still needs a person and the real backend. Use a demo period, not a real class.

## Automated (run before any deploy)

```bash
npm run check
```

```bash
npm run test:e2e
```

Both must finish with no failures.

## Before class, Local Mode (about one minute)

- [ ] The page says "Local Mode" and the top right says "Browser storage: working".
- [ ] The class named in the Local Mode line is the one you mean to use.
- [ ] Load Roster lists the students you expect.
- [ ] Next Spinner, then SPIN. The result panel says "Saved in this browser".
- [ ] If the Local Mode line says "No confirmed backup" or "Not in a confirmed backup", download
      a backup from Classes when class is over, check the file is in your downloads folder, and
      answer "Yes, I have the file". The backup is only recorded once you answer.

## Before class, presentations (about one minute)

Presentations are kept in this browser, in either mode.

- [ ] Open Presentations and check the class named at the top is the one you mean to use.
- [ ] The line under the class says "Today is" with the right date.
- [ ] Open the draw. You should be on the Run view. For the projector, use the student display
      (next item). If you cannot, the Run view may be mirrored instead, but only if you do not
      hold Peek while it is mirrored. The Record and Peek are teacher only: they show the whole order.
- [ ] Mark anyone absent with "Absent today, and other students", then close the list again.
- [ ] "Reveal next presenter", then "Done". After each press the green line should say "Saved."
      If it says "NOT SAVED", nothing was changed: read the reason on the same line.
- [ ] If a banner says the presentation history is filling up, you can keep working. When it is
      full, "Continue in a new class" keeps every order and record.
- [ ] A backup made while a draw is unfinished contains the order. Keep that file private.
- [ ] Using a projector window: on the Run view press "Open the student display", drag that window
      to the projector and make it full screen. It should say "Presentations will begin shortly"
      or show the presenter. Reveal on the console and check the display changes within a few
      seconds. Show the display window on the projector, not the console.
- [ ] Keyboard shortcuts start off. Turn them on with the switch only if you want them, and only
      after any typing is done.

## Before class, Connected Mode (about two minutes)

- [ ] The page says "Connected Mode" and the top right says "Backend: connected".
- [ ] No yellow or red banner is showing.
- [ ] Load Roster for a demo period lists the students you expect.
- [ ] Next Spinner, then SPIN. The wheel stops with the result under the pointer and the
      result panel says "Saved to the log". "Saved (not confirmed complete)" means the
      deployed backend is the older version. "Saved INCOMPLETE" or "NOT SAVED" names the
      column to add to the `SpinsLog` tab.
- [ ] A new row is in the `SpinsLog` sheet with the right student, period and results.
- [ ] The text is readable from the back of the room on the projector.

## After a backend deploy

- [ ] `health` returns `{"status":"ok"}` with the token and `Forbidden` without it
      (commands in `gas/README.md`).
- [ ] Roster, rings and settings load in the app.
- [ ] One test spin is logged.
- [ ] Admin: change one setting, save, reload, confirm it stuck and that other rows and
      notes in the `Settings` sheet are unchanged. Change it back.

## After a frontend deploy

- [ ] The checks under "Before class, Local Mode" pass on the deployed site.
- [ ] `/spin`, `/classes`, `/present`, `/present/display` and `/admin` each open directly and survive a refresh.
- [ ] A first visit in a private window starts in Local Mode with nothing configured.

## If something is wrong

- "NOT SAVED to the log": the result on screen still stands. Use Retry. If it keeps failing,
  write the result down and carry on; nothing is lost on screen until the page is closed.
- "Saved INCOMPLETE": the student and result were stored. The fields named were not,
  because `SpinsLog` has no column for them. Add the column headers.
- Admin says the Sheet "was changed by someone else": nothing was saved and nothing was
  lost. Press "Reload current values" and make the change again.
- "Backend: error": read the line under it. A rejected token means the token in the app does
  not match `API_TOKEN` in the Apps Script project.
- "No spin was made": the rules left nothing legal to pick. The message says which rule.
- Presentations says "NOT SAVED": nothing was changed. If the reason is that the class changed
  in another tab, the page is already showing the current state; press again if you still want to.
- Presentations says the record "does not check out": nothing can be changed in that class's
  presentations until it is restored from Recovery on the Classes page, or from a backup file.
  The wheel is not affected.
- Prefer rolling back to the previous version over fixing things during class.
