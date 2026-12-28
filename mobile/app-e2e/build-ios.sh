#!/usr/bin/env bash
# Builds the App for the iPhone simulator exactly as a commit has it; only the server address differs. Signed for
# nobody (ad hoc), so no Apple account or key is involved.
# usage: build-ios.sh <checkout of that commit> <api address> <output.zip>
set -euo pipefail
app="$1/mobile" output="$3"
export EXPO_PUBLIC_API_URL="$2" EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 NODE_ENV=production CI=1 LANG=en_US.UTF-8
cd "$app"
# A second App from the same checkout must not get the first one's address.
rm -rf build "${TMPDIR:-/tmp}"/metro-*
npm ci --include=dev --no-audit --no-fund
npx expo prebuild --platform ios --no-install
(cd ios && pod install)
xcodebuild -quiet -workspace ios/Wishlistai.xcworkspace -scheme Wishlistai -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build ARCHS=arm64 ONLY_ACTIVE_ARCH=NO \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=- CODE_SIGNING_ALLOWED=YES CODE_SIGNING_REQUIRED=YES build
grep -q "$2" build/Build/Products/Release-iphonesimulator/Wishlistai.app/main.jsbundle || { echo 'The App does not hold the wanted address' >&2; exit 1; }
mkdir -p "$(dirname "$output")"
ditto -c -k --keepParent build/Build/Products/Release-iphonesimulator/Wishlistai.app "$output"
shasum -a 256 "$output"
