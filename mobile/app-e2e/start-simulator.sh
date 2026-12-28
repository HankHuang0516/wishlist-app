#!/usr/bin/env bash
# A fresh iPhone of the newest iOS on a GitHub runner. phone.mjs has it trust the test certificate.
set -euo pipefail
defaults write com.apple.iphonesimulator ConnectHardwareKeyboard -bool false
runtime="$(xcrun simctl list runtimes ios -j | jq -r '[.runtimes[] | select(.isAvailable)] | last | .identifier')"
phone="$(xcrun simctl create e2e 'iPhone 17' "$runtime")"
xcrun simctl bootstatus "$phone" -b
