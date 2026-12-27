#!/bin/bash
# Personal build only: runs daily-update.sh every day at 05:00. Pass --remove to stop it.
set -euo pipefail
LABEL=com.blueberry6401.orca-personal-build
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
STATE_DIR="$HOME/Library/Application Support/orca-personal-build"
SCRIPT="$STATE_DIR/daily-update.sh"
LOG="$HOME/Library/Logs/orca-personal-build.log"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
if [ "${1:-}" = --remove ]; then
  rm -f "$PLIST"
  echo "Removed"
  exit 0
fi
cp "$(dirname "$0")/daily-update.sh" "$(dirname "$0")/port-commits.sh" "$STATE_DIR/"
cat >"$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>$SCRIPT</string></array>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>5</integer><key>Minute</key><integer>0</integer></dict>
<key>StandardOutPath</key><string>$LOG</string>
<key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
P
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Scheduled daily at 05:00. Log: $LOG"
