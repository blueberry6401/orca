# Personal build

A private build of Orca with the Compact tree sidebar and a fix for the phone's Back button. It updates itself from the `blueberry6401/orca` fork.
None of this belongs in an upstream pull request: that one comes from `compact-tree-sidebar` alone.

- Every day at 05:00 `daily-update.sh` looks for a new upstream **release** (not `main`). If there is one, it puts
  three commits on that release's commit, typechecks, builds, and publishes to the fork. No new release: nothing happens.
- `personal/daily` is always the last built release plus those three commits: the sidebar, the Back
  button fix, then the personal files. The script counts them, so adding or dropping one means editing it.
- `compact-tree-sidebar` (the sidebar) and `personal/on-main` (the other two on top) hold the same commits for upstream's
  `main`; they are tried when the first set conflicts.
- A conflict or failed build publishes nothing and shows a macOS notification.
- It runs in `~/orca-personal-build`, because macOS blocks scheduled jobs from `~/Documents`.
- Signing key, state and the scheduled copy of the script: `~/Library/Application Support/orca-personal-build`.
  Losing the key means installing by hand once more.
- Log: `~/Library/Logs/orca-personal-build.log`. Run `install-schedule.sh` after editing the script, `--remove` to stop.
- Temporary: touches on the phone's pages are logged to `~/Library/Logs/orca-back-button.log` on the paired Mac
  (coordinates and event names only). Remove `use-back-press-log.ts` with its call in `mobile/app/_layout.web.tsx`, `back-press-log.ts` and `back-press-log-contract.ts` once the cause is known.
