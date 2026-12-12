# Pull requests

This repository has no CI. The checks below are the only thing standing between a change and `main`, so run
them yourself, and do not merge a PR whose checks you have not seen pass.

Before opening a PR, and again before merging it, on the PR's latest commit:

1. Bring the branch up to date with `main` (merge or rebase) and resolve any conflicts first. Checks on a stale branch
   don't count.
2. Run:
   - `npm ci`, when `package.json` or `package-lock.json` changed;
   - `npm run typecheck`;
   - `npm run build:site`;
   - `npm test`, which drives a headless Chromium. Every test must pass. A test may be skipped only if it was
     skipped before your change.
   - `git diff --check origin/main...HEAD`.
3. Write the results in the PR's "Verification" section:
   - the commands you ran, and the test counts (passed, failed, skipped);
   - the operating system you ran them on;
   - anything you could not check, such as a real ChatGPT or Claude host, or another operating system for a change
     to paths, shell commands or file handling.
4. If a check fails, fix it or say why in the PR. Never merge over a failing check.

When you resolve conflicts in someone else's PR, run all of the checks again after the merge, and leave a comment on
the PR that says what you changed.

This repository is not published to npm, so a PR needs no changeset or version bump. When a PR changes
the homepage, update `home.html` and `zh.html` together, as `CONTRIBUTING.md` describes.
