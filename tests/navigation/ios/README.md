# NAV-T17 原生 Safari 验收

需要 Xcode 27.2、已启动的 iPhone 18 Pro／iOS 27.2 Simulator 和同一分发候选。若本机使用同一模拟器执行其它 UI 测试，按顺序运行。测试代理在独立本机端口 45629 提供夹具并转发候选资产。从仓库根目录执行。

```sh
export PLAYLINES_URL=http://127.0.0.1:4396/
export PLAYLINES_QA_OUT="$PWD/test-results/navigation/ios-$(date +%Y%m%d-%H%M%S)"
sh tests/navigation/ios/run.sh
```

分别在竖屏和横屏用 Safari 触控打开候选首页，经教学库进入后用 Safari 浏览器后退验证主页恢复。重新打开教学库，触控筛选及回放，步进并退出演示。同一页面反向转屏，再用页级返回恢复教学筛选。继续触控进入个人回放和画板，验证空白拖动滚动页面、球衣拖动后保存草稿、预览后返回画板及首页筛选。验收脚本准备 F2 隔离数据并读取页面状态，实际导航和手势由 XCTest 发送。

XCTest 有时持续等待 Safari 窗口进入动画空闲。驱动在发出原生触控或系统转屏的短窗口内跳过该运行器等待，之后检查可信触控标记、渲染状态和方向。若滚动惯性接收了第一次手势，驱动根据观测到的操作结果再次点按，原始轨迹保留每次尝试。

`ios-results.json` 聚合 3 条具名验证。目录 `ios/` 记录候选 Service Worker、系统版本、真实触控及滚动轨迹、两方向日志和截图附件。可从 `ios/xctest-path.txt` 定位完整 XCTest 结果包。重新执行用独立结果目录，将开发候选和验收证据一同归档。
