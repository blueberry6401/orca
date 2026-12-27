#!/bin/bash
# Personal build only: builds a signed arm64 app into dist/. Usage: build-mac.sh <version>
set -euo pipefail
cd "$(dirname "$0")/../.."
VERSION="$1"
# shellcheck source=/dev/null
source "$HOME/Library/Application Support/orca-personal-build/env"

# Every build must use one certificate, or macOS refuses to update from the last one.
export CSC_NAME="$ORCA_PERSONAL_SIGN_IDENTITY"
export ORCA_COMPUTER_MACOS_SIGN_IDENTITY="$CSC_NAME"
export ORCA_LOCAL_BUILD_VERSION="$VERSION"
export ORCA_BACKGROUND_LAUNCH=1
ORCA_BUILD_COMMIT="$(git rev-parse --short=12 HEAD)"
export ORCA_BUILD_COMMIT
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"

# codesign only finds keys in listed keychains; take ours off the list again afterwards.
KEYCHAINS=()
while IFS= read -r line; do KEYCHAINS+=("$line"); done < <(security list-keychains -d user | sed -E 's/^ *"(.*)"$/\1/' | grep -vF "$ORCA_PERSONAL_KEYCHAIN")
trap 'security list-keychains -d user -s "${KEYCHAINS[@]}"' EXIT
security unlock-keychain -p "$ORCA_PERSONAL_KEYCHAIN_PASSWORD" "$ORCA_PERSONAL_KEYCHAIN"
security list-keychains -d user -s "${KEYCHAINS[@]}" "$ORCA_PERSONAL_KEYCHAIN"
unset ORCA_PERSONAL_KEYCHAIN_PASSWORD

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
codesign -d -r- "$APP" 2>&1 | grep -qi "certificate leaf = H\"$ORCA_PERSONAL_SIGN_IDENTITY\""
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$APP/Contents/Info.plist")" = "$VERSION"
grep -q "^version: $VERSION$" dist/latest-mac.yml
echo "Built $APP $VERSION"
