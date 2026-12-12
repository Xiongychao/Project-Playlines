#!/bin/sh
set -eu
sources=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repository=$(CDPATH= cd -- "$sources/../../.." && pwd)
cd "$repository"
output=${PLAYLINES_QA_OUT:-test-results/navigation/local}
mkdir -p "$output/ios"
output=$(CDPATH= cd -- "$output" && pwd)
ios="$output/ios"
candidate=${PLAYLINES_URL:-http://127.0.0.1:4392/}
if [ -e "$ios/state.jsonl" ]; then
  printf 'Choose a new PLAYLINES_QA_OUT directory. iOS evidence already exists at %s\n' "$ios" >&2
  exit 2
fi
suite=$(mktemp -d /tmp/playlines-nav-ios.XXXXXX)
cp -R tests/court-ios/. "$suite/"
cp "$sources/DeviceUITests.swift" "$suite/DeviceUITests/DeviceUITests.swift"
printf '%s\n' "$suite" > "$ios/xctest-path.txt"
xcrun xcodebuild -version > "$ios/xcode.txt"
xcrun simctl list devices booted > "$ios/device.txt"
xcrun simctl bootstatus booted -b > "$ios/bootstatus.txt" 2>&1
PLAYLINES_URL="$candidate" PLAYLINES_IOS_OUT="$ios" node "$sources/fixture-server.mjs" > "$ios/proxy.log" 2>&1 &
proxy_pid=$!
trap 'kill "$proxy_pid" 2>/dev/null || true' EXIT
curl -fSs --retry 4 --retry-connrefused http://127.0.0.1:45629/sw.js > "$ios/proxy-sw.js"
curl -fSs "${candidate%/}/sw.js" > "$ios/candidate-sw.js"
cmp "$ios/proxy-sw.js" "$ios/candidate-sw.js"
shasum -a 256 "$ios/candidate-sw.js" > "$ios/candidate-sw-sha.txt"
rg 'cacheName' -m1 "$ios/candidate-sw.js"
failure=0
modes=${PLAYLINES_IOS_MODES:-portrait landscape}
for mode in $modes; do
  case "$mode" in
    portrait) method=testColdPortrait ;;
    landscape) method=testColdLandscape ;;
    *) printf 'Invalid iOS mode %s\n' "$mode" >&2; exit 2 ;;
  esac
  xcrun simctl terminate booted com.apple.mobilesafari 2>/dev/null || true
  xcrun simctl openurl booted "http://127.0.0.1:45629/nav-ios-launch?session=$mode"
  status=0
  xcrun xcodebuild -project "$suite/PlaylinesDeviceQA.xcodeproj" -scheme DeviceUI \
    -destination 'platform=iOS Simulator,name=iPhone 18 Pro,OS=27.2' -derivedDataPath "$suite/build" \
    -resultBundlePath "$suite/$mode.xcresult" -parallel-testing-enabled NO \
    -test-timeouts-enabled YES -maximum-test-execution-time-allowance 270 \
    "-only-testing:DeviceUITests/DeviceUITests/$method" test > "$ios/$mode.log" 2>&1 || status=$?
  printf '%s XCTest exit %s\n' "$mode" "$status"
  if [ -d "$suite/$mode.xcresult" ]; then
    mkdir -p "$ios/$mode"
    xcrun xcresulttool export attachments --path "$suite/$mode.xcresult" --output-path "$ios/$mode" > "$ios/$mode-attachments.log" 2>&1 || failure=1
  fi
  [ "$status" -eq 0 ] || failure=1
done
curl -fSs "${candidate%/}/sw.js" > "$ios/candidate-final-sw.js"
cmp "$ios/candidate-final-sw.js" "$ios/candidate-sw.js"
if [ "$modes" = "portrait landscape" ]; then
  node "$sources/score.mjs" "$output" || failure=1
fi
exit "$failure"
