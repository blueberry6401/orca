# Personal build

A private build of Orca with the Compact tree sidebar. It updates itself from the `blueberry6401/orca` fork.
None of this belongs in an upstream pull request: that one comes from `compact-tree-sidebar` alone.

- Every day at 05:00 `daily-update.sh` looks for a new upstream **release** (not `main`). If there is one, it puts
  two commits on that release's commit, typechecks, builds, and publishes to the fork. No new release: nothing happens.
- `personal/daily` is always the last built release plus those two commits: the sidebar, then the personal files.
- `compact-tree-sidebar` and `personal/on-main` hold the same two commits for upstream's `main`; they are tried when the
  first pair conflicts.
- A conflict or failed build publishes nothing and shows a macOS notification.
- It runs in `~/orca-personal-build`, because macOS blocks scheduled jobs from `~/Documents`.
- Signing key, state and the scheduled copy of the script: `~/Library/Application Support/orca-personal-build`.
  Losing the key means installing by hand once more.
- Log: `~/Library/Logs/orca-personal-build.log`. Run `install-schedule.sh` after editing the script, `--remove` to stop.
