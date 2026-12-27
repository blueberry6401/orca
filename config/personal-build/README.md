# Personal build

A private build of Orca with the Compact tree sidebar, for workspaces and threads, and a fix for the phone's Back button. It updates itself from the `blueberry6401/orca` fork.
None of this belongs in an upstream pull request: that one comes from `compact-tree-sidebar` alone.

- Every day at 05:00 `daily-update.sh` looks for a new upstream **release** (not `main`). If there is one, it puts
  our commits on that release's commit, typechecks, builds, opens the app to check it, and publishes to the fork. No new release: nothing happens.
- `personal/daily` is always the last built release plus our commits, today five: the sidebar, the same tree for the
  thread list, the Back button fix, worker threads in the thread list, then the personal files. The script takes whatever is there; keep the personal files last.
- The thread list's commit is not in the public pull request (the owner's choice). `personal/threads-tree` is the release
  it was written on plus the first two commits; the daily run does not move it.
- The worker threads commit answers upstream issue 94833. Once upstream lists workers itself, drop the commit.
- **Conflicts:** `port-commits.sh` puts the commits on the release one by one. When one conflicts, or no longer typechecks,
  it runs Claude Code without a person to merge both sides, then checks the result itself and hands errors back, three
  tries in all. Claude may only edit `src` and `mobile/src` and
  check them, in a sandbox without network or the home folder; the scripts commit, build and publish.
  `claude-config-dir` in the state folder names the Claude account.
- **Before publishing,** `smoke-test.mjs` opens the built app hidden on a throwaway profile: Compact tree must draw, and
  the updater must read this fork. The release notes say what Claude changed, with emails, the
  home folder and the user name taken out, since they are public.
- **Only what Claude cannot resolve,** or a failed build or check, publishes nothing and sends a macOS notification and a
  Telegram message with the reason. The log has the session id: `claude --resume <id>` in `~/orca-personal-build`.
  The bot and chat come from `telegram.env` in the state folder, a link to the file another project already uses.
- `compact-tree-sidebar` (the public pull request) and `personal/on-main` (the Back button fix and the personal files on top) hold the same commits for
  upstream's `main`. The daily run does not change them; Claude may read the first for an answer.
- It runs in `~/orca-personal-build`, because macOS blocks scheduled jobs from `~/Documents`.
- State, settings and the scheduled copy of the script: `~/Library/Application Support/orca-personal-build`.
- **Signing:** `notarize-mac.sh` signs with the personal Developer ID and has Apple notarize the app, so a Mac that downloads
  it opens it. Apple keeps that certificate; only `xcodebuild` can use it, through the Apple account signed in to Xcode. If
  that account is signed out, the build stops there: sign in again in Xcode, Settings, Apple Accounts.
- `fix-simulator-helper.cjs` makes up for an entitlement that this way of signing loses.
- Before that, everything is signed with the personal Apple Development certificate in the login keychain; `env` in the state
  folder names it (SHA-1) and the team. It expires on 2027-10-20: put the renewed one's SHA-1 in `env`. Both belong to one
  team, which updates, permissions and the keychain go by. Changing team means installing by hand once more.
- Log: `~/Library/Logs/orca-personal-build.log`. Run `install-schedule.sh` after editing a script, `--remove` to stop.
