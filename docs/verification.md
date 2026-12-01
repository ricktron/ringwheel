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

## On a protected staging preview (before a production release)

Part of the release procedure in `docs/VERCEL.md`, section 5. Use synthetic students only:
anything typed here stays at this preview's address and is not part of any real class.

- [ ] Release steps 1 to 4 are done and written down: the exact commit, a green CI run, and the
      SHA-256 and SHA-1 lists of the tested `dist/`.
- [ ] Every file Vercel holds for this deployment matches the SHA-1 list (VERCEL.md, step 7).
- [ ] Opened without signing in (a private window), the preview shows Vercel's sign-in page, not
      RingWheel.
- [ ] Signed in: `/spin`, `/classes`, `/present`, `/present/display` and `/admin` each open
      directly and survive a refresh. The page says "Local Mode".
- [ ] The response headers of the page equal those in `vercel.json` (browser developer tools,
      Network, the document request).
- [ ] Add a class with made-up students, reload: still there.
- [ ] Presentations: create a draw, draw the order. On the Record view, "Verify the order" says
      the stored order matches its seed.
- [ ] Keyboard shortcuts start off; pressing N does nothing.
- [ ] Open the student display from the Run view. It shows no name before the first reveal.
      Reveal: the display shows that name within a few seconds, and no one else's.
- [ ] "Show next on deck": the display shows that name as on deck, still no one else's.
- [ ] Hold Peek: the coming names appear on the console only; release: they disappear. The
      display does not change.
- [ ] Done, then Undo: the presenter comes back.
- [ ] Classes: back up the class. The prompt warns that the file contains the order. Answer that
      you have the file.
- [ ] Delete the class, then "Put it back": the draw is still there, at the same presenter.
- [ ] In a second browser profile (or another browser), signed in: the class is not there.
      Restore the backup: it appears, at the same presenter.
- [ ] Browser developer tools, Network: every request **RingWheel itself** makes (the page, its
      scripts and styles) goes to the preview's own address, and none goes to any other site.
      Vercel's sign-in is separate: while signing in, the browser is sent to `vercel.com` and back,
      and Vercel may set its own cookie. Those requests are Vercel's, not the app's, and are
      expected on a protected deployment. Check RingWheel's requests after sign-in.

These were automated against the real staging preview on 2026-11-30 (VERCEL.md, record S1). In
that run the Vercel sign-in exchange happened before the pages were opened, so it is not counted
among the pages' requests. Repeat these checks for any new release candidate. The automated run
does not replace the owner checks below.

## Owner checks before production approval (on the protected staging URL; not automated)

Release step 9 in `docs/VERCEL.md`. Nobody but the owner can do these: they need real
equipment, the real school network and a real classroom. Run them on the **protected staging
URL**: the production address may not exist yet. Synthetic students only. Record the date and
the result of each. A check that was not done is recorded as not done, never as passed.

Status on 2026-11-30: **none of these has been done.** The physical projector rehearsal is
unverified.

- [ ] **Two screens.** On the teacher computer, open the Run view. Press "Open the student
      display", move that window to the projector and make it full screen. Reveal on the
      console: the projector changes within a few seconds and shows only the revealed name.
      Show the next on deck: the projector shows it.
- [ ] **Readability.** The display is readable from the back of the room, including a long name.
- [ ] **Projector privacy.** With the projector showing the student display, hold Peek on the
      console screen: the projector does not change. If only mirroring is possible, mirror the
      Run view and confirm you never need to hold Peek during class.
- [ ] **School computer and browser.** Use the browser and the computer you will teach with.
      Sign in to Vercel on that browser profile, close the browser, reopen it, and confirm
      RingWheel still opens without signing in again. Note how long the sign-in lasts. This
      tells you what decision D-B (production behind sign-in or public) would mean in class.
- [ ] **School network.** On the school network (not a phone hotspot), the staging site loads,
      and Vercel's sign-in page loads. A school filter that blocks `vercel.com` or `vercel.app`
      would stop the app.
- [ ] **Backup and restore on the staging URL.** Back up a synthetic class, then restore it in a
      second browser profile on the same staging URL.
- [ ] **Sleep and wake.** Leave the console and display open, let the computer sleep, wake it:
      both still show the same state, and the next press says "Saved."

## After a frontend deploy

- [ ] The checks under "Before class, Local Mode" pass on the deployed site.
- [ ] `/spin`, `/classes`, `/present`, `/present/display` and `/admin` each open directly and survive a refresh.
- [ ] A first visit in a private window starts in Local Mode with nothing configured.

## Release acceptance on the production address (a release gate)

Release steps 13 and 14 in `docs/VERCEL.md`. The release is **not accepted**, and teachers are not
told to use it, until every item passes. Synthetic students only; do not open real classes
before acceptance. Items marked "owner" are owner-performed, not automated.

- [ ] The deployment serving the production address is the one uploaded with
      `vercel deploy --prebuilt --prod` for this release. Its file list matches the release's
      SHA-1 list.
- [ ] Fetched from the production address itself, `index.html` and every file under `/assets/`
      match the release's SHA-256 list. A promoted preview would be a new deployment built by
      Vercel; it must pass this check too, as if untested (VERCEL.md, section 5).
- [ ] Access matches decision D-B. In a private window, either Vercel's sign-in page appears
      (protected) or RingWheel appears (public).
- [ ] The response headers of the page equal those in `vercel.json`.
- [ ] "After a frontend deploy" (above) passes on the production address.
- [ ] "Before class, presentations" passes on the production address with a synthetic class,
      including the student display in a second window.
- [ ] Every request RingWheel itself makes goes to the production address (Vercel's sign-in
      requests excepted, if D-B keeps sign-in).
- [ ] **Owner:** the two-screen rehearsal, repeated on the production address.
- [ ] **Owner:** the school computer, browser and network on the production address, with
      sign-in as decided in D-B.
- [ ] **Owner:** backup and restore of a synthetic class on the production address, into a
      second browser profile.

Acceptance is decided by the items above alone. Afterwards, whether they passed or not, record
the deployment, evidence, approval and these results in VERCEL.md, section 6 (release step 15).
That record is administrative closeout, not part of acceptance.

## After a rollback

- [ ] The deployment now serving production is the intended target, and its files match that
      target's recorded hashes. It is not the placeholder, unless taking the app offline was
      the intent.
- [ ] On a computer that already had classes at this address: the classes are still there. If
      the target is from before Presentation Draw, there is no Presentations page; the draws are
      kept but hidden. Tell teachers not to back up, replace or delete classes until the next
      roll forward (VERCEL.md, section 7).
- [ ] "Before class, Local Mode" passes.

Afterwards, record the rollback and these results in VERCEL.md, section 6 (rollback step 6).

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
