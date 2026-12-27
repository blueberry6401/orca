#!/bin/bash
# Personal build only: when upstream publishes a release, put our commits on it, build it and publish it to the fork.
# port-commits.sh has Claude resolve conflicts; only what it cannot resolve stops the run and messages the owner.
# Nothing is published unless every step passes. Usage: daily-update.sh [--force]   (--force rebuilds the same release)
# install-schedule.sh runs a copy from the state folder, because this file is not on the release being checked out.
set -euo pipefail
export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:/opt/homebrew/bin:$HOME/.local/bin:$HOME/.cargo/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export GIT_EDITOR=true

FORK_REPO=blueberry6401/orca
STATE_DIR="$HOME/Library/Application Support/orca-personal-build"
REPORT="$STATE_DIR/port-report.txt"
STEP="starting"
echo "=== $(date '+%F %T')"
cd "$HOME/orca-personal-build"

if ! mkdir "$STATE_DIR/lock" 2>/dev/null && kill -0 "$(cat "$STATE_DIR/lock/pid" 2>/dev/null)" 2>/dev/null; then
  echo "Another run is in progress"
  exit 0
fi
echo $$ >"$STATE_DIR/lock/pid"
: >"$REPORT"
# The Claude account that resolves conflicts.
CLAUDE_CONFIG_DIR="$(cat "$STATE_DIR/claude-config-dir")"
export CLAUDE_CONFIG_DIR

# The token goes in through stdin so it never shows in the process list.
tell_phone() (
  source "$STATE_DIR/telegram.env" &&
    ANSWER="$(curl -sS --max-time 30 --retry 3 --retry-connrefused --form-string "chat_id=$TELEGRAM_CHAT_ID" --form-string "text=$1" -K - \
      <<<"url = \"https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/sendMessage\"")" || true
  [[ "${ANSWER:-}" == *'"ok":true'* ]] || { echo "Telegram answered: ${ANSWER:-nothing}"; return 1; }
)

# Characters, not bytes: Telegram refuses a message that starts or ends inside a letter.
report_end() {
  perl -MEncode -0777 -ne '$t = decode("UTF-8", $_); $t =~ /(.{0,1500})\z/s; print encode("UTF-8", $1)' "$REPORT"
}

# The report quotes Claude, and the release notes are public.
public_report() {
  OWNER="$(basename "$HOME")" perl -pe 's/[\w.+%-]+\@([\w-]+\.)+[a-z]{2,}/[email]/gi; s/\Q$ENV{HOME}\E/~/g; s/\b\Q$ENV{OWNER}\E\b/[user]/gi' "$REPORT"
}

finish() {
  local code=$?
  rm -rf "$STATE_DIR/lock"
  if [ "$code" != 0 ]; then
    echo "FAILED at: $STEP"
    git cherry-pick --abort 2>/dev/null || true
    git checkout --quiet --force personal/daily || true
    osascript -e "display notification \"Stopped at: $STEP. Orca keeps its current version.\" with title \"Orca personal build failed\"" || true
    local news="Orca personal build failed at: $STEP. Orca keeps its current version; it tries again at 05:00."
    if tell_phone "$news
$(report_end)" || tell_phone "$news"; then
      echo "Telegram message sent"
    else
      echo "Telegram message NOT sent"
    fi
  fi
}
trap finish EXIT

STEP="checking the build folder"
test "$(git branch --show-current)" = personal/daily
# Untracked files too: port-commits.sh commits what it finds, and the fork is public.
test -z "$(git status --porcelain)"

STEP="finding the latest release"
TAG="$(gh api repos/stablyai/orca/releases/latest --jq .tag_name)"
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
BUILT_TAG="$(cat "$STATE_DIR/built-tag")"
if [ "${1:-}" != --force ] && [ "$TAG" = "$BUILT_TAG" ] && [ "$(git rev-parse HEAD)" = "$(cat "$STATE_DIR/last-released" 2>/dev/null)" ]; then
  echo "Already on the latest release, $TAG"
  exit 0
fi
git fetch --quiet --no-tags origin "refs/tags/$TAG:refs/tags/$TAG"
git fetch --quiet --no-tags fork "+refs/heads/*:refs/remotes/fork/*"

git merge-base --is-ancestor "$BUILT_TAG" personal/daily
STEP="putting our changes on $TAG (Claude could not resolve it)"
"$STATE_DIR/port-commits.sh" "$TAG" "$REPORT" \
  $(git rev-list --reverse "$BUILT_TAG..personal/daily")

# Far above upstream's patch numbers and always rising, so the updater treats it as newer.
PATCH="$(date +%y%m%d%H)"
LAST_PATCH="$(gh api "repos/$FORK_REPO/releases/latest" --jq .tag_name)"
LAST_PATCH="${LAST_PATCH##*.}"
if [ "$LAST_PATCH" -ge "$PATCH" ]; then
  PATCH=$((LAST_PATCH + 1))
fi
VERSION="1.4.$PATCH"
STEP="building $TAG as $VERSION"
# notarize-mac.sh adds the reason here when Apple refuses.
export ORCA_PERSONAL_REPORT="$REPORT"
nice -n 10 config/personal-build/build-mac.sh "$VERSION"

STEP="opening the built $VERSION to check it"
node config/personal-build/smoke-test.mjs "$(ls -d "$PWD"/dist/mac-arm64/*.app)" "1.4.$LAST_PATCH" 2>&1 | tee "$STATE_DIR/smoke-test.log" ||
  { grep -m1 "^Smoke test failed" "$STATE_DIR/smoke-test.log" >>"$REPORT"; exit 1; }

STEP="publishing $VERSION"
git push --quiet --force fork HEAD:refs/heads/personal/daily
gh release create "v$VERSION" --repo "$FORK_REPO" --target "$(git rev-parse HEAD)" --latest \
  --title "v$VERSION (Orca $TAG)" --notes "Personal build of Orca $TAG with the Compact tree sidebar, also for threads, and the phone Back button fix.

$(public_report)" \
  dist/*.zip dist/*.dmg dist/*.blockmap dist/latest-mac.yml
git checkout --quiet -B personal/daily
git rev-parse HEAD >"$STATE_DIR/last-released"
echo "$TAG" >"$STATE_DIR/built-tag"
echo "Published v$VERSION from $TAG"
