# CB-T04 iOS Safari 复跑

适用设备为已启动的 iPhone 18 Pro／iOS 27.2 Simulator。需要 Xcode 27.2、Node.js 22+ 和本仓库的 `tests/court-fixtures.mjs`。从仓库根目录打开两个终端。第一终端运行项目的隔离验收构建。

```sh
PLAYLINES_COMPETITION_MODE=acceptance PORT=4382 node server.mjs
```

第二终端运行隔离 QA 代理和原生触控测试。代理只监听本机。它给 HTML 加载本机测试观察脚本并注入 F1 半右／全左夹具，播放器资产仍由本地构建提供。

```sh
suite="$(mktemp -d /tmp/playlines-court-ios.XXXXXX)"
cp -R tests/court-ios/. "$suite/"
PLAYLINES_UPSTREAM=http://127.0.0.1:4382/ node "$suite/fallback/fixture-server.mjs" &
playlines_ios_qa_pid=$!
trap 'kill "$playlines_ios_qa_pid" 2>/dev/null || true' EXIT
curl --fail --silent --retry 5 --retry-connrefused http://127.0.0.1:4358/sw.js > /dev/null
sh "$suite/run-fallback.sh"
node "$suite/analyze.mjs" "$suite/fallback/state.jsonl" > "$suite/summary.json"
```

XCUITest 对页面的进入、步进、退出、播放和续播发出真实触控，也执行两轮实际设备旋转。为了绕开 XCTest 对持续渲染页面的空闲等待，QA 脚本在播放旋转返回后及续播验证后点击同一暂停按钮。原生触控与脚本暂停由 `isTrusted` 区分记录。每次复跑使用新的临时目录，保存版本号、状态 JSONL、测试结果包和截图。

## 横屏直接打开和纯竖屏对照

使用上面的第一终端启动方式。第二终端为这组测试新建临时目录，沿用代理的启动和等待命令，将最后两个命令换成以下内容。

```sh
sh "$suite/run-landscape.sh"
node "$suite/analyze-landscape.mjs" "$suite/fallback/state.jsonl" > "$suite/landscape-summary.json"
```

XCUITest 在 Safari 已处于横屏时打开半场右攻和全场左攻。两例均以原生触控核对普通横屏步进、演示步进与退出，再旋到竖屏核对步进与退出。独立的半场右攻在竖屏打开，验证全程无需旋转。所有步进和退出使用原生触控。分析脚本核对浏览器栏可见时的实际视区、普通横屏滚动后同屏的场线和主控，以及两种方向的等比、触控目标和保存时刻。
