#!/usr/bin/env bash
# Builds the App exactly as a commit has it; only the server address differs. Signed with the template's public debug
# key, for an emulator only. usage: build-android.sh <checkout of that commit> <api address> <output.apk>
set -euo pipefail
app="$1/mobile" output="$3"
export EXPO_PUBLIC_API_URL="$2" EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 NODE_ENV=production CI=1 TZ=Asia/Taipei
export WISHLIST_KEYSTORE_FILE=debug.keystore WISHLIST_KEYSTORE_PASSWORD=android WISHLIST_KEY_ALIAS=androiddebugkey WISHLIST_KEY_PASSWORD=android
cd "$app"
npm ci --include=dev --no-audit --no-fund
npx expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease -x lintVitalRelease -PreactNativeArchitectures=x86_64 --console=plain --no-daemon \
  -Dorg.gradle.jvmargs="-Xmx6g -XX:MaxMetaspaceSize=1g"
mkdir -p "$(dirname "$output")"
cp app/build/outputs/apk/release/app-release.apk "$output"
sha256sum "$output"
