#!/bin/bash
# Personal build only: replaces a signed Orca.app with a copy that Apple has notarized, so a Mac that downloads it opens it.
# Usage: notarize-mac.sh <Orca.app>
# The Developer ID certificate is kept by Apple ("cloud managed"); only xcodebuild can sign with it, through the Apple
# account signed in to Xcode. So the app goes in wrapped as an Xcode archive.
set -euo pipefail
APP="$1"
TEAM="$ORCA_PERSONAL_TEAM_ID"
WORK="$(dirname "$APP")/../notarize"
rm -rf "$WORK"
mkdir -p "$WORK/Orca.xcarchive/Products/Applications"
WORK="$(cd "$WORK" && pwd)"
ARCHIVE="$WORK/Orca.xcarchive"

stop() {
  echo "$1" | tee -a "${ORCA_PERSONAL_REPORT:-/dev/null}" >&2
  exit 1
}

cp -Rc "$APP" "$ARCHIVE/Products/Applications/Orca.app"
INFO="$APP/Contents/Info.plist"
plutil -create xml1 "$ARCHIVE/Info.plist"
plutil -insert ArchiveVersion -integer 2 "$ARCHIVE/Info.plist"
plutil -insert CreationDate -date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ARCHIVE/Info.plist"
plutil -insert Name -string Orca "$ARCHIVE/Info.plist"
plutil -insert SchemeName -string Orca "$ARCHIVE/Info.plist"
plutil -insert ApplicationProperties -dictionary "$ARCHIVE/Info.plist"
plutil -insert ApplicationProperties.ApplicationPath -string Applications/Orca.app "$ARCHIVE/Info.plist"
plutil -insert ApplicationProperties.SigningIdentity -string "Apple Development" "$ARCHIVE/Info.plist"
plutil -insert ApplicationProperties.Team -string "$TEAM" "$ARCHIVE/Info.plist"
plutil -insert ApplicationProperties.Architectures -json '["arm64"]' "$ARCHIVE/Info.plist"
for key in CFBundleIdentifier CFBundleShortVersionString CFBundleVersion; do
  plutil -insert "ApplicationProperties.$key" -string "$(plutil -extract "$key" raw "$INFO")" "$ARCHIVE/Info.plist"
done

plutil -create xml1 "$WORK/upload.plist"
plutil -insert destination -string upload "$WORK/upload.plist"
plutil -insert method -string developer-id "$WORK/upload.plist"
plutil -insert signingStyle -string automatic "$WORK/upload.plist"
plutil -insert teamID -string "$TEAM" "$WORK/upload.plist"

echo "Signing with Developer ID and sending to Apple…"
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportPath "$WORK/upload" -exportOptionsPlist "$WORK/upload.plist" \
  -allowProvisioningUpdates >"$WORK/upload.log" 2>&1 ||
  stop "Could not sign or send the app to Apple; is the Apple account still signed in to Xcode?
$(grep -iE 'error' "$WORK/upload.log" | sort -u | tail -5)"

echo "Waiting for Apple. Usually minutes, sometimes more than an hour…"
DEADLINE=$((SECONDS + 7200))
REFUSED=0
until xcodebuild -exportNotarizedApp -archivePath "$ARCHIVE" -exportPath "$WORK/done" >"$WORK/wait.log" 2>&1; do
  rm -rf "$WORK/done"
  # Any other answer can be a network hiccup, so it has to come five times in a row.
  if grep -q "is processing and not ready" "$WORK/wait.log"; then REFUSED=0; else REFUSED=$((REFUSED + 1)); fi
  if [ "$REFUSED" -ge 5 ] || [ "$SECONDS" -ge "$DEADLINE" ]; then
    stop "Apple did not notarize the app.
$(grep -iE 'error' "$WORK/wait.log" | sort -u | tail -5)"
  fi
  sleep 20
done

xcrun stapler validate -q "$WORK/done/Orca.app" || stop "Apple's notarization ticket is missing from the app"
spctl --assess --type execute "$WORK/done/Orca.app" || stop "macOS would still block the notarized app"
rm -rf "$APP"
mv "$WORK/done/Orca.app" "$APP"
rm -rf "$WORK"
echo "Notarized"
