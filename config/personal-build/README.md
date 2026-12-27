# Personal build

A private build of Orca with the Compact tree sidebar and a fix for the phone's Back button. It updates itself from the `blueberry6401/orca` fork.
None of this belongs in an upstream pull request: that one comes from `compact-tree-sidebar` alone.

- Every day at 05:00 `daily-update.sh` looks for a new upstream **release** (not `main`). If there is one, it puts
  three commits on that release's commit, typechecks, builds, and publishes to the fork. No new release: nothing happens.
- `personal/daily` is always the last built release plus those three commits: the sidebar, the Back
  button fix, then the personal files. The script counts them, so adding or dropping one means editing it.
- `compact-tree-sidebar` (the sidebar) and `personal/on-main` (the other two on top) hold the same commits for upstream's
  `main`; they are tried when the first set conflicts.
- A conflict or failed build publishes nothing, shows a macOS notification and sends a Telegram message.
  The bot and chat come from `telegram.env` in the state folder, a link to the file another project already uses.
- It runs in `~/orca-personal-build`, because macOS blocks scheduled jobs from `~/Documents`.
- State, settings and the scheduled copy of the script: `~/Library/Application Support/orca-personal-build`.
- Signed with the personal Apple Development certificate in the login keychain; `env` there names it (SHA-1) and its team.
  It expires on 2027-10-20: put the renewed one's SHA-1 in `env`. Changing team means installing by hand once more.
- Log: `~/Library/Logs/orca-personal-build.log`. Run `install-schedule.sh` after editing the script, `--remove` to stop.
