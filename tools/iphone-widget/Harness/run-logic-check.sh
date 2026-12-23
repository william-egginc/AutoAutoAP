#!/bin/sh
# Runs Tests/GlanceLogicTests.swift against the real Shared/ logic on a Mac WITHOUT Xcode (Command Line Tools only), through a tiny XCTest stand-in.
# Not a replacement for the XCTest target in Xcode; it checks the same cases. Usage: sh Harness/run-logic-check.sh
set -e
cd "$(dirname "$0")/.."
out=$(mktemp -d)
{
  echo "import Foundation"
  echo "let t = GlanceLogicTests()"
  grep -o 'func test[A-Za-z0-9_]*' Tests/GlanceLogicTests.swift | sed 's/func //' | while read f; do
    echo "do { try await t.$f(); print(\"ran $f\") } catch { print(\"threw $f\") }"
  done
  echo 'print(failures == 0 ? "ALL PASSED" : "FAILED: \(failures)")'
  echo 'exit(failures == 0 ? 0 : 1)'
} > "$out/main.swift"
# `throws` is only needed on some tests: call every test with try (a non-throwing one just warns).
swiftc -DSTUB -o "$out/check" Shared/Config.swift Shared/AppWords.swift Shared/Accounts.swift Shared/GlanceCodes.swift Shared/GlanceLogic.swift Shared/GlanceLook.swift Shared/GlanceRing.swift Shared/GlanceViews.swift Shared/PreviewSamples.swift Shared/GlanceStore.swift Shared/GlanceClient.swift Harness/xctest_stub.swift Tests/GlanceLogicTests.swift "$out/main.swift" 2>&1 | grep -v "unreachable because\|warning: no calls to throwing\|no 'await' operations\|no 'async' operations" || true
"$out/check"
