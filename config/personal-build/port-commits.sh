#!/bin/bash
# Personal build only: puts each given commit on a release, letting Claude resolve what git or the type checker rejects.
# Usage: port-commits.sh <tag> <report-file> <commit>...   Run it in a clean checkout; HEAD ends at <tag> plus one commit each.
# The report says what Claude did, or why it gave up. Claude only edits files here: committing, building and publishing stay in scripts.
set -uo pipefail
TAG="$1"
REPORT="$2"
shift 2
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
: >"$REPORT"

run_checks() {
  if git diff "$TAG" | grep -nE '^\+(<{7}|>{7}|\|{7}) '; then
    echo "Conflict markers are left"
    return 1
  fi
  pnpm install --frozen-lockfile && pnpm tc:node && pnpm tc:web && pnpm tc:cli &&
    pnpm -C mobile install --frozen-lockfile && pnpm -C mobile typecheck
}

# Claude reads upstream's text here with nobody watching, and its summary goes public. So it may edit only our kind of files
# (src, mobile/src: nothing that the checks run), and the system's sandbox keeps its commands off the network and out of the home folder.
jq -n --arg here "$PWD" --arg home "$HOME" '{sandbox: {enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false,
  filesystem: {denyRead: [$home], allowRead: ([$here] + (["/.nvm", "/Library/pnpm", "/.cache/node", "/.config/git/ignore"] | map($home + .)))},
  network: {allowedDomains: [], strictAllowlist: true}}}' >"$WORK/settings.json" || exit 1

# Everything git sees outside the folders Claude may edit.
other_files() {
  git diff --binary HEAD -- ':!src' ':!mobile/src'
  git ls-files --others --exclude-standard -- ':!src' ':!mobile/src'
}

# macOS has no `timeout`; the alarm survives exec.
ask_claude() {
  other_files >"$WORK/others"
  # The sandbox hides ~/.gitconfig, which git would otherwise stop at.
  GIT_CONFIG_GLOBAL=/dev/null perl -e 'alarm shift; exec @ARGV' 2700 claude -p --safe-mode --strict-mcp-config --model opus --settings "$WORK/settings.json" \
    --permission-mode default --output-format json --json-schema "$SCHEMA" "$@" \
    --allowedTools "Edit(src/**),Edit(mobile/src/**),Bash(rm src/*),Bash(rm mobile/src/*),Bash(git status *),Bash(git diff *),Bash(git log *),Bash(git show *),Bash(git blame *),Bash(git grep *),Bash(git merge-base *),Bash(pnpm tc:node),Bash(pnpm tc:web),Bash(pnpm tc:cli),Bash(pnpm -C mobile typecheck),Bash(pnpm exec oxfmt *),Bash(pnpm exec oxlint *)" \
    --disallowedTools "Bash(git *--out*),Bash(git *--open*),Bash(git * -O*)" \
    <"$WORK/prompt" >"$WORK/answer" 2>"$WORK/errors"
  local code=$?
  if [ "$code" != 0 ] || ! jq -e '.structured_output | has("resolved")' "$WORK/answer" >/dev/null 2>&1; then
    echo "Claude did not run to the end (exit $code): $(jq -r '.result // empty' "$WORK/answer" 2>/dev/null | head -c 300)$(tail -c 300 "$WORK/errors")" >>"$REPORT"
    return 1
  fi
  if ! other_files | cmp -s - "$WORK/others"; then
    echo "Claude changed files outside src and mobile/src, so the script stopped" >>"$REPORT"
    return 1
  fi
  jq -r '"Claude: \(.num_turns) turns, resolved=\(.structured_output.resolved)"' "$WORK/answer"
  jq -r '.structured_output.summary' "$WORK/answer" >>"$REPORT"
  jq -e '.structured_output.resolved' "$WORK/answer" >/dev/null
}

SCHEMA='{"type":"object","properties":{"resolved":{"type":"boolean"},"summary":{"type":"string"}},"required":["resolved","summary"]}'

write_prompt() {
  cat >"$WORK/prompt" <<P
You are porting one commit of a private build of Orca onto a new upstream release, $TAG. Nobody is watching: you cannot ask questions.
You are in a git checkout of that release. The commit is $1 ("$(git log -1 --format=%s "$1")"). It worked on the release it was made for, $1's parent history.

State: $2

What to do
- Keep both sides: everything upstream does in $TAG, and everything this commit adds. When upstream moved or rewrote code the commit touched, move our change to the new place instead of bringing the old code back.
- Read what the commit does (git show $1) and why upstream changed those lines (git log -p on the file) before editing. fork/compact-tree-sidebar holds the sidebar commit as ported to a newer upstream main; it may show the answer.
- Also fix places git merged without a conflict but where the commit no longer fits.
- Change nothing unrelated: no refactoring, no new features, no new tests, no changes to tests or checks to make them pass.
- If upstream now ships the same thing, take upstream's version and drop ours.
- Only edit or delete (rm src/...) files, and only in src/ and mobile/src/; anything else is refused. If another file needs a change, answer resolved: false and name it. Do not try to stage, commit, stash, push or publish; the script does that. Leave no conflict markers.
- Verify with: pnpm tc:node, pnpm tc:web, pnpm tc:cli, pnpm -C mobile typecheck. Run each command alone, not joined with && or |. Format changed files with pnpm exec oxfmt --threads=2 <files>.

Answer
- resolved: true only if both sides are kept and the checks pass. false if it needs a decision from the owner, such as two designs that exclude each other, or if you could not make it work. Do not guess.
- summary: two to four short sentences in Vietnamese for the owner, who knows software but does not read this code: what clashed, what you did, and any change they will see on screen. If resolved is false, say exactly what they must decide.
P
}

git checkout --quiet --force --detach "$TAG" || exit 1
if ! { pnpm install --frozen-lockfile && pnpm -C mobile install --frozen-lockfile; } >"$WORK/install" 2>&1; then
  echo "Installing the dependencies of $TAG failed: $(tail -c 300 "$WORK/install")" >>"$REPORT"
  exit 1
fi
for COMMIT in "$@"; do
  SUBJECT="$(git log -1 --format=%s "$COMMIT")"
  git -c merge.conflictstyle=zdiff3 cherry-pick --allow-empty --keep-redundant-commits "$COMMIT" >"$WORK/pick" 2>&1
  if git rev-parse -q --verify CHERRY_PICK_HEAD >/dev/null; then
    STATE="the cherry-pick stopped with conflicts in:
$(git diff --name-only --diff-filter=U)"
  elif [ "$(git log -1 --format=%s)" != "$SUBJECT" ]; then
    echo "git could not apply \"$SUBJECT\": $(tail -c 300 "$WORK/pick")" >>"$REPORT"
    exit 1
  elif run_checks >"$WORK/checks" 2>&1; then
    echo "Applied without help: $SUBJECT"
    continue
  else
    STATE="git applied the commit without conflicts, but the checks fail:
$(tail -c 6000 "$WORK/checks")"
  fi

  echo "Asking Claude: $SUBJECT"
  echo "$STATE" | head -c 2000
  echo "[$SUBJECT]" >>"$REPORT"
  SESSION="$(uuidgen | tr '[:upper:]' '[:lower:]')"
  echo "Claude session $SESSION"
  write_prompt "$COMMIT" "$STATE"
  DONE=
  for ATTEMPT in 1 2 3; do
    if [ "$ATTEMPT" = 1 ]; then ask_claude --session-id "$SESSION" || exit 1; else ask_claude --resume "$SESSION" || exit 1; fi
    git add -A
    if run_checks >"$WORK/checks" 2>&1; then
      DONE=1
      break
    fi
    echo "Checks failed after attempt $ATTEMPT"
    printf 'The script ran the checks and they fail. Fix the cause, then answer again.\n%s\n' "$(tail -c 8000 "$WORK/checks")" >"$WORK/prompt"
  done
  if [ -z "$DONE" ]; then
    echo "The checks still fail after three attempts: $(grep -E 'error|FAIL|Conflicts' "$WORK/checks" | head -3 | cut -c1-300)" >>"$REPORT"
    exit 1
  fi
  git add -A
  if git rev-parse -q --verify CHERRY_PICK_HEAD >/dev/null; then AMEND=; else AMEND=--amend; fi
  git -c core.hooksPath=/dev/null commit --quiet --allow-empty $AMEND -C "$COMMIT" || exit 1
done
test "$(git rev-parse "HEAD~$#")" = "$(git rev-parse "$TAG^{commit}")" && test -z "$(git status --porcelain)"
