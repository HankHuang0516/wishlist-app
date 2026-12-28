#!/usr/bin/env bash
# A fresh Android 13 phone on a GitHub runner. The test certificate, if given, is trusted by this phone only.
# usage: start-emulator.sh [ca.crt]
set -euo pipefail
image="system-images;android-33;google_apis;x86_64"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_AVD_HOME="${RUNNER_TEMP:-/tmp}/avd"; mkdir -p "$ANDROID_AVD_HOME"
sudo chmod 666 /dev/kvm
(yes 2> /dev/null || true) | sdkmanager --install platform-tools emulator "$image" > /dev/null
echo no | avdmanager create avd --force --name e2e --package "$image" --device pixel_5 > /dev/null
printf 'hw.keyboard=no\ndisk.dataPartition.size=4G\n' >> "$ANDROID_AVD_HOME/e2e.avd/config.ini"
nohup emulator -avd e2e -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 -cores 4 \
  > "${RUNNER_TEMP:-/tmp}/emulator.log" 2>&1 &
timeout 240 adb wait-for-device
timeout 240 bash -c 'until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" = 1 ]; do sleep 2; done'
adb root > /dev/null; sleep 2; timeout 60 adb wait-for-device
for name in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $name 0; done
adb shell settings put global hide_error_dialogs 1
adb shell setprop persist.sys.timezone Asia/Taipei
if [ -n "${1:-}" ]; then
  name="$(openssl x509 -noout -subject_hash_old -in "$1").0"
  adb push "$1" "/data/local/tmp/$name" > /dev/null
  adb shell "set -e; store=/system/etc/security/cacerts; copy=/data/local/tmp/ca; mkdir -p \$copy; cp \$store/* \$copy/; cp /data/local/tmp/$name \$copy/
    mount -t tmpfs tmpfs \$store; cp \$copy/* \$store/; chown root:root \$store/*; chmod 644 \$store/*; chcon u:object_r:system_file:s0 \$store \$store/*"
fi
