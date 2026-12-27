#!/bin/bash
# Personal build only: builds a signed and notarized arm64 app into dist/. Usage: build-mac.sh <version>
set -euo pipefail
cd "$(dirname "$0")/../.."
VERSION="$1"
# shellcheck source=/dev/null
source "$HOME/Library/Application Support/orca-personal-build/env"

# Every build must use one Apple team: macOS ties updates, permissions and "Always Allow" in Keychain to it.
# A self-signed certificate has no team, so Keychain would ask for the password again after every update.
export ORCA_PERSONAL_TEAM_ID
export CSC_NAME="$ORCA_PERSONAL_SIGN_IDENTITY"
export ORCA_COMPUTER_MACOS_SIGN_IDENTITY="$CSC_NAME"
export ORCA_LOCAL_BUILD_VERSION="$VERSION"
export ORCA_BACKGROUND_LAUNCH=1
ORCA_BUILD_COMMIT="$(git rev-parse --short=12 HEAD)"
export ORCA_BUILD_COMMIT
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

if [ "${ORCA_PERSONAL_PACKAGE_ONLY:-}" != 1 ]; then
  pnpm install --frozen-lockfile
  pnpm -C mobile install --frozen-lockfile
  pnpm run build:desktop
  pnpm run build:native
  pnpm run ensure:electron-runtime
fi
rm -rf dist
pnpm exec electron-builder --config config/personal-build/electron-builder.config.cjs --mac dmg zip --arm64 --publish never

APP="$(ls -d dist/mac-arm64/*.app)"
codesign --verify --deep --strict "$APP"
# Not grep -q: it quits early, and pipefail then reports the cut-off codesign as a failure.
codesign -d -r- "$APP" 2>&1 | grep -F "certificate leaf[subject.OU] = $ORCA_PERSONAL_TEAM_ID" >/dev/null
codesign -dvv "$APP" 2>&1 | grep -x "TeamIdentifier=$ORCA_PERSONAL_TEAM_ID" >/dev/null
xcrun stapler validate -q "$APP"
# What an installed copy signed before 2026-12-29 (Apple Development) asks of an update.
codesign --verify -R "=identifier \"com.stablyai.orca\" and anchor apple generic and certificate leaf[subject.OU] = \"$ORCA_PERSONAL_TEAM_ID\"" "$APP"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$APP/Contents/Info.plist")" = "$VERSION"
grep -q "^version: $VERSION$" dist/latest-mac.yml
echo "Built $APP $VERSION"
