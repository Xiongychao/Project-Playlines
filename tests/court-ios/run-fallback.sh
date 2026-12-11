#!/bin/sh
set -u
suite=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
curl -fsS http://127.0.0.1:4358/sw.js | rg 'cacheName' -m1 > "$suite/source-revision-final.txt"
failure=0
for fixture in half-right full-left; do
  case "$fixture" in
    full-left) method=testFullLeft ;;
    half-right) method=testHalfRight ;;
  esac
  xcrun simctl terminate booted com.apple.mobilesafari 2>/dev/null || :
  xcrun simctl openurl booted "http://127.0.0.1:4358/device-fixture?id=court-f1-$fixture" || exit 1
  xcrun xcodebuild -project "$suite/PlaylinesDeviceQA.xcodeproj" -scheme DeviceUI \
    -destination 'platform=iOS Simulator,name=iPhone 18 Pro,OS=27.2' -derivedDataPath "$suite/build" \
    -resultBundlePath "$suite/$fixture-accepted.xcresult" -parallel-testing-enabled NO \
    -test-timeouts-enabled YES -maximum-test-execution-time-allowance 65 \
    "-only-testing:DeviceUITests/DeviceUITests/$method" test > "$suite/$fixture-accepted.log" 2>&1
  result=$?
  printf '%s XCTest exit %s\n' "$fixture" "$result"
  [ "$result" -eq 0 ] || failure=1
done
exit "$failure"
