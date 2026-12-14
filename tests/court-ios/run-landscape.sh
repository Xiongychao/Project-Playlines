#!/bin/sh
set -u
suite=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
version=landscape
port=4358
curl -fsS "http://127.0.0.1:$port/sw.js" | rg 'cacheName' -m1 > "$suite/$version-revision.txt"
failure=0
for fixture in half-right full-left portrait-only; do
  case "$fixture" in
    full-left) method=testLandscapeFullLeft; id=full-left ;;
    half-right) method=testLandscapeHalfRight; id=half-right ;;
    portrait-only) method=testPortraitOnly; id=half-right ;;
  esac
  xcrun simctl terminate booted com.apple.mobilesafari 2>/dev/null || :
  xcrun simctl openurl booted "http://127.0.0.1:$port/launch?id=court-f1-$id" || exit 1
  xcrun xcodebuild -project "$suite/PlaylinesDeviceQA.xcodeproj" -scheme DeviceUI \
    -destination 'platform=iOS Simulator,name=iPhone 18 Pro,OS=27.2' -derivedDataPath "$suite/build" \
    -resultBundlePath "$suite/$version-$fixture.xcresult" -parallel-testing-enabled NO \
    -test-timeouts-enabled YES -maximum-test-execution-time-allowance 90 \
    "-only-testing:DeviceUITests/DeviceUITests/$method" test > "$suite/$version-$fixture.log" 2>&1
  result=$?
  printf '%s %s XCTest exit %s\n' "$version" "$fixture" "$result"
  [ "$result" -eq 0 ] || failure=1
done
exit "$failure"
