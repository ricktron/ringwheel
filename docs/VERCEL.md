# Hosting on Vercel: state, release and rollback

Rewritten 2026-11-30. Replaces the version dated 2026-11-24, which said no Vercel project
existed and described a Git-linked setup that was never used.

**This document authorizes nothing.** It records what was observed and describes how a release
or rollback should be done. Every deployment to production, every promotion, every rollback,
every change to a Vercel setting and every new project needs the owner's explicit approval at
the time. A protected staging preview needs approval too.

The document has two kinds of content. They are marked so they cannot be confused:

- **Rules.** How RingWheel is built and hosted. These hold until the code changes.
- **Observed on a date.** What the Vercel project looked like when someone checked, and who
  checked. Settings can change in the dashboard at any time, so re-check before relying on one.

## 1. Rules

- RingWheel is a static site: the `dist/` folder from `npm run build`. No server, no database,
  no serverless functions, no environment variables. `vercel.json` in the repository root is
  the whole hosting configuration.
- The site reads **no** build-time or runtime configuration. Never add an environment variable
  in Vercel, least of all a backend address or token (`docs/SECURITY.md`).
- `vercel.json` routes every path to `index.html` and sends these headers on every response:
  a Content Security Policy (scripts and styles only from the site; network connections only to
  Google Apps Script, for Connected Mode), `Referrer-Policy: no-referrer`,
  `X-Content-Type-Options: nosniff`, and a `Permissions-Policy` that turns off camera,
  microphone and location. Files under `/assets/` are cached as immutable.
- Class data never reaches Vercel. It lives in each teacher's browser storage (IndexedDB),
  **per site address, per browser profile, per device** (`docs/LOCAL_MODE.md`).
  - Two different addresses are two different, empty stores. That includes two Vercel
    deployment URLs, or a deployment URL and the production domain.
  - Moving the app to a new address, or promoting to a different domain, moves no classroom
    data. Teachers must back up at the old address and restore at the new one.
  - Redeploying or rolling back **at the same address** does not touch stored data. The build
    that runs next reads it.
- Production must have exactly one stable address, chosen once (section 5, decision D-A).
- The `.vercel/` folder that the Vercel CLI creates must never be committed. **It is not in
  `.gitignore` today** (owner follow-up, section 8). Never run `vercel pull` or `vercel env pull`
  in a checkout you might commit from: the pulled file can hold a short-lived Vercel token.

## 2. Observed hosting state

**Observed 2026-11-30** by the assistant's working session, through the Vercel API (the owner's
authenticated connector and CLI session) and anonymous HTTP requests. The owner has not
re-checked these independently in the dashboard. Account and project identifiers are omitted
on purpose: the repository is public.

| Item | Observed |
| --- | --- |
| Vercel project | `ringwheel-preview`, in the owner's existing Vercel team. Created 2026-11-24 for staging. No plan change was needed. |
| Git connection | **None.** The project is not linked to any repository, and Git-triggered deployments are disabled in its settings. Pushing to `main` deploys nothing. |
| How deployments are made | Vercel CLI, prebuilt: the site is built and tested locally, then uploaded with `vercel deploy --prebuilt`. Vercel runs no build. |
| Protection | Vercel Authentication on **all** deployments, including the production domain. No password protection, no trusted-IP rule, no protection-bypass secret. Anonymous requests are redirected to Vercel sign-in (checked 2026-11-30: HTTP 302 on the production domain and on each preview). |
| Environment variables | None (0) on the project. |
| Domains | `ringwheel-preview.vercel.app` (the project's production domain) and Vercel's automatic team alias. No custom domain. |

Deployments that existed on 2026-11-30:

| Deployment | Target | What it serves | How that was established |
| --- | --- | --- | --- |
| `dpl_CA8hEYfWmKmD1T63K3eUGizQ5mRH` (2026-11-24) | **Production**: serves `ringwheel-preview.vercel.app` | A one-line **placeholder page**. No RingWheel code, no data. | Owner-approved on 2026-11-24, because Vercel makes a new project's first deployment production whatever the command asks for. File list: one `index.html`. |
| `dpl_GhJYBNhj86W7xw3TdbjKWmLaNxKu` (2026-11-24) | Preview | RingWheel at `a7858559` (Merge PR #9), **before** Presentation Draw | Every file's hash matched a local build of `a785855`. |
| `dpl_7hNvPhDAt4LfCWTKJe1dgtd9Xz5z` (2026-11-30) | Preview | RingWheel at **`1ce3e26b`** (Master Guide v1.2 merge), the current staging build | Every uploaded file's hash matched the tested local build (section 6, record S1). 18 hosted checks passed with synthetic data. |

**What this means today:**

- RingWheel has **never** been publicly reachable from Vercel. Production serves a placeholder,
  and every deployment requires Vercel sign-in.
- Nothing deploys automatically. A deployment happens only when someone with access to the
  team runs the CLI or uses the dashboard. That includes promoting an existing preview, which
  would create a new, Vercel-built production deployment and replace the placeholder.
- If someone later connects the project to GitHub, Vercel would by default build `main` as
  production on every push. Do not connect it without deciding that first.
- Data entered on a preview URL stays at that URL. Do not use a preview for real classes.

## 3. Access and the classroom

With protection on all deployments, anyone opening the site, the teacher included, must be
signed in to Vercel as a member of the team in that browser profile. For a teacher using their
own laptop that is workable. On a shared or school-managed computer it means a Vercel sign-in
before class. An expired sign-in shows the Vercel sign-in page instead of RingWheel on the next
page load or refresh.

The alternative, making production public, exposes only the static app: there is no data on the
server to leak. Which one to use is decision D-B (section 5). Previews should stay protected
either way.

The student display runs on the teacher's computer (a second window on the projector), so
students' own devices never need access.

## 4. What has and has not been verified

| Verified | How |
| --- | --- |
| Build `1ce3e26b`: lint, build, 690 unit tests, 104 browser checks | GitHub CI run 46487221416, and a clean checkout on 2026-11-30 |
| The uploaded staging files are exactly the tested build | Hash comparison, record S1 |
| On the real staging URL, with synthetic students | Phase 1, 2026-11-30, 18 checks passed: <br>- every route loads directly and after a refresh <br>- the security headers equal `vercel.json` <br>- Local Mode persists after a reload <br>- a presentation draw is drawn and verified against its seed <br>- reveal, done and undo <br>- on deck and Peek <br>- shortcuts off by default <br>- the student display shows only revealed names and keeps up in a second window <br>- backup, delete and "Put it back", and restore in a second, isolated browser profile <br>- "Continue in a new class" <br>- every request the RingWheel pages made went to the preview's own address. The Vercel sign-in exchange (with `vercel.com`) was done before the pages opened and is not counted: it is Vercel's, not the app's. |

| **Not** verified | Who can close it |
| --- | --- |
| A physical two-screen rehearsal (projector) | Owner, on real hardware (`docs/verification.md`) |
| A real school computer, browser and network, with Vercel sign-in | Owner |
| Safari, Firefox | Owner, if they will be used |
| What promoting the prebuilt staging preview would produce | Not tried. Vercel documents that promoting a Preview deployment creates a **new** production deployment and builds it (section 5, "Not the preferred way"). The release procedure avoids this. |
| The production upload (`vercel build --prod`, then `vercel deploy --prebuilt --prod`) on this project | Not yet done. Section 5, steps 11 to 13 verify it by hashes. |
| Behavior after a production rollback | Has never been done |

## 5. Release procedure (proposed; needs approval each time)

### Decisions the owner makes before the first release

| ID | Decision | Notes |
| --- | --- | --- |
| D-A | The production address. | Choose once. Changing it later strands every teacher's Local Mode data at the old address until they back up and restore. Options: <br>- keep this project and its domain `ringwheel-preview.vercel.app`; the name says "preview", but it works and its only production deployment so far is the placeholder; <br>- create a dedicated production project. Its first deployment would then be production, which can be the tested RingWheel build itself. |
| D-B | Production behind Vercel sign-in, or public. | Section 3. |
| D-C | Whether Connected Mode may be used on the hosted site at launch. | Recommended: **no** until the Apps Script token rotation gate is closed (`docs/SECURITY.md`; still open on 2026-11-30). Local Mode does not depend on it. |

### Steps

1. **Fix the commit.** The release is one exact commit on `main` whose GitHub CI run succeeded.
   Record its full SHA.
2. **Clean checkout of that SHA** in a fresh folder. Not a working copy with local changes.
3. **Run the checks.** All must pass. Record the counts.

```bash
npm ci
```

```bash
npm run check
```

```bash
npm run test:e2e
```

4. **Hash the tested build.** Keep both lists in the release record (section 6).

```bash
(cd dist && find . -type f | sort | xargs sha256sum)
```

```bash
(cd dist && find . -type f | sort | xargs sha1sum)
```

5. **Build the upload without changing the tested files.** Link the checkout to the project
   without connecting Git and without pulling environment files, then run `vercel build`.
   - Before uploading, confirm the static output equals the hashed `dist/`, file by file:
     the `.vercel/output/static/` folder must give the same SHA-256 list.
   - For a staging upload, `.vercel/output/builds.json` must say `"target": "preview"`.
   - Make sure `.vercel/` holds no `.env*` file.
6. **Upload to staging.** Run this from the checkout. Never add `--prod` for a staging upload.

```bash
vercel deploy --prebuilt
```

7. **Verify what Vercel holds.** List the deployment's files with Vercel's "List Deployment
   Files" API (`GET /v6/deployments/<deployment-id>/files`).
   - On 2026-11-30 each file's `uid` equalled the SHA-1 of the file. Compare every static file
     with the SHA-1 list from step 4. A single mismatch stops the release.
   - Then confirm that an anonymous request to the new URL is redirected to Vercel sign-in.

```bash
vercel api /v6/deployments/<deployment-id>/files
```

8. **Automated staging checks.** Synthetic students only. Run `docs/verification.md`, "On a
   protected staging preview". A failed check stops the release. Data typed here stays at the
   staging URL.
9. **Owner checks before production approval, on the staging URL.** Run `docs/verification.md`,
   "Owner checks before production approval". These are owner-performed and not automated:
   - the physical two-screen rehearsal;
   - the school computer, browser and network, with Vercel sign-in;
   - backup and restore, both on the protected **staging** URL.

   The production address may not exist yet, so nothing here depends on it. Record the date and
   the result of each check. A check not done is recorded as not done, never as passed.
10. **Owner approval for production.** The owner approves, in writing:
    - the exact SHA;
    - the staging deployment id whose checks passed;
    - the SHA-256 list from step 4;
    - decisions D-A, D-B and D-C.

    Nothing after this step may run without that approval.
11. **Build the production output locally, from the same tested files.** In the same clean
    checkout, at the same SHA, linked to the production project chosen in D-A, without pulling
    environment files:

    ```bash
    vercel build --prod
    ```

    - `.vercel/output/builds.json` must say `"target": "production"`.
    - The `.vercel/output/static/` files must give exactly the SHA-256 list from step 4.
    - `.vercel/` must hold no `.env*` file.
    - Any difference stops the release.
12. **Upload to production**, only with the approval from step 10:

    ```bash
    vercel deploy --prebuilt --prod
    ```

    Record the new deployment id. On a new project this is also its first deployment, which
    Vercel always makes production.
13. **Verify, independently, what the production address serves.** Two checks, both required:
    - The deployment now assigned to the production domain is the one from step 12. Its file
      list (step 7's method) must match the SHA-1 list from step 4.
    - Independently of Vercel's records, fetch `index.html` and every file under `/assets/` from
      the **production address**, with a signed-in client if D-B keeps sign-in, and compare their
      SHA-256 with step 4.

    Any mismatch: follow section 7 (rollback or roll forward, with the owner) and stop.
14. **Release acceptance on the production address. This is a gate.** Run `docs/verification.md`,
    "Release acceptance on the production address", with synthetic data. It repeats the staging
    and owner checks on the final address:
    - the two-screen rehearsal;
    - the school computer, network and sign-in as decided in D-B;
    - backup and restore on the production address;
    - access protection and response headers.

    The release is **not accepted**, and teachers are not told to use it, until every check
    passes. A failure means a rollback-or-roll-forward decision with the owner (section 7).
15. **Record the release** (section 6) in a documentation PR, after step 14. Record the
    deployment, the hashes, the approval and step 14's results, whether they passed or failed.
    This is administrative closeout. It is not a condition of acceptance, which step 14 alone
    decides.

### Not the preferred way: promoting the staging preview

Checked against Vercel's documentation on 2026-12-01 ("vercel promote", "Promote a preview
deployment to production"):
- Promoting a deployment built for the **Preview** environment does not just point the
  production domain at it. It creates a **new** production deployment, which Vercel builds.
- The CLI prints a link and does not wait for that build.

The result is a different deployment, with a different id, built by Vercel rather than locally.
That is why the procedure above uploads a locally built, hash-checked production output instead.

If promotion is ever used anyway:
- the owner approves that method separately;
- the new deployment it creates goes through steps 13 and 14 in full, as if it were an untested
  build;
- a hash mismatch means it is not the tested build.

Also documented by Vercel, and **not** part of this procedure without separate approval:
- a staged production deployment, `vercel --prod --skip-domain`, creates a production
  deployment without giving it the production domain, so it could be checked before any traffic
  reaches it;
- `vercel promote` then assigns the domain.

Things this procedure never does:

- connect Git;
- add environment variables;
- create a share link or a protection-bypass secret;
- touch real classroom data;
- build on Vercel (promoting a preview would; see above);
- skip a hash check;
- treat an owner hardware check that was not done as passed.

## 6. Release records

Each staging upload and each production release gets one row. Do not edit old rows.

| Record | Date | Kind | Commit | Deployment | Static files (SHA-256) | Checks | Approved by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| S1 | 2026-11-30 | Staging preview | `1ce3e26ba621a90a8ffd45160a2268da39c617ed` | `dpl_7hNvPhDAt4LfCWTKJe1dgtd9Xz5z` | See below | CI 46487221416; clean checkout 690 unit, 104 browser; 18 hosted checks (synthetic) | Owner, "Phase 1" authorization |

S1 static files. SHA-256 of the tested build; the SHA-1 in brackets is the value Vercel reported
as each file's `uid`, matched on 2026-11-30:

```
d2419e1ce268db798d99250e1307857ccf3e460790d43b2e3ae060752cc81155  assets/index-CaoLxZ5F.css  (90bc6aadff7c7bfb2b130797763f35ae53ae9a69)
413c306f36d75fe432c0f46f2d680432c7fd9b080ae6301476f41f62152768e3  assets/index-Ch8sHgYA.js   (75d685ca0a96d09d432e52039d2d5a59c23a0e30)
6db13942f7c5a6a34f8cb8864b469a6de543cfa4ae71abe3904f2011d1be0f19  index.html                 (57ea306fa84caabf023ce81b7c364c44f52156e8)
4a748afd443918bb16591c834c401dae33e87861ab5dbad0811c3a3b4a9214fb  vite.svg                   (f7f39d7237b791a945d52a5cd7a8fb365f313366)
```

No production release has been made. As of 2026-11-30, production serves the placeholder.

## 7. Rollback (proposed; needs approval each time)

### Know these before rolling back

1. **The first rollback can take the app offline.** Until there is a second RingWheel production
   deployment, the only earlier production deployment is the placeholder. Vercel's "instant
   rollback" or promoting the previous production deployment would put the placeholder back.
   Teachers would see no app, but their browser data stays untouched. For the first release,
   prefer rolling **forward** (a fixed build through the release procedure) unless the app is
   doing harm.
2. **A build from before Presentation Draw hides presentations.** On `a785855` or any earlier
   build, the data stays in the browser but there is no Presentations page. Teachers may think
   draws were lost. (Verified by the frozen-baseline tests: `docs/LOCAL_MODE.md`, "Rollback: what
   the older site does with this data".)
3. **An older build can make backups it cannot restore.** A backup of a class with presentation
   data, made on the older build, is labelled format 1 but holds a schema 2 class. The older
   build refuses to restore it; the newer build accepts it.
4. **Recovery copies are limited to five.** On an older build, "Replace" from an older file moves
   that class's draws into a recovery copy. Only the newest five recovery copies are kept, so
   later deletes or replaces can push the draws out for good. "Delete everything" removes them
   at once.
5. **Data belongs to an address and a browser profile.** A rollback at the **same** address keeps
   it. Rolling back by sending teachers to a **different** address (another deployment URL,
   another project, another domain) shows them an empty app. That is not a rollback; it is a move.

### Procedure

1. Decide, with the owner, whether to roll back or roll forward. Write down why.
2. Pick the target: the most recent earlier **RingWheel** production deployment that shows
   Presentations. Never pick a build from before Presentation Draw while any class has draws,
   except as an emergency (below). Never pick the placeholder unless taking the app offline is
   the intent.
3. Roll back on the same production address (Vercel dashboard: Deployments, then
   instant-rollback to the target or promote it).
   - The target must be a deployment that was built for **production**. Vercel's documentation
     says pointing production at such a deployment does not rebuild it.
   - Promoting a **preview** creates a new, Vercel-built deployment (section 5) and is not a
     rollback.
4. Repeat release step 7 on the deployment now serving production. Its file hashes must equal
   the target's recorded hashes.
5. Run "After a rollback" in `docs/verification.md`.
6. Record the rollback in section 6: date, from, to, reason, approved by.

### Emergency: the app is harmful or unusable in class

The goal is to keep every teacher's browser data intact.

- Tell teachers **not** to:
  - clear site data or browsing data;
  - use "Delete everything";
  - delete classes;
  - restore or "Replace" from a file;
  - open RingWheel in a private window expecting their classes there.
- If the current build still opens, back up each class on it **before** anything else changes.
  Those backups are restorable by that build and any later one.
- Put the last known-good RingWheel build back at the **same** address. If none exists (first
  release), either roll forward or roll back to the placeholder (app offline, data safe), and
  say plainly which one was done.
- If a pre-Presentation build must be used: no backups, no "Replace", no deleting classes on it.
  Roll forward as soon as possible.
- Afterwards, check one synthetic class end to end before telling teachers the app is back.

## 8. Open items

Owner decisions and checks:

- D-A, D-B, D-C (section 5).
- The physical two-screen rehearsal and the school computer and network check
  (`docs/verification.md`).
- **Connected Mode credential gate (still open).** Rotate the Apps Script API token and record
  the date, never the value (`docs/SECURITY.md`). Until then, do not use Connected Mode on any
  hosted address.
- Review who in the Vercel team can deploy or promote. On 2026-11-30 the team had two members.

Follow-ups, each needing its own approval:

- Add `.vercel` to `.gitignore`. That is a repository configuration change, so it is not in this
  documentation update.
- If promoting a preview, or a staged production deployment with `--skip-domain`, is ever
  wanted, approve and test it separately (section 5, "Not the preferred way").
- Consider removing the outdated `a785855` preview once it is no longer needed for comparison.
