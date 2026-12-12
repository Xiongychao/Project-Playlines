# Playlines 返回与首页导航

导航行为以 [产品需求规格](<Playlines 返回与首页导航产品需求规格 v1.0.md>) 和 [测试用例](<Playlines 返回与首页导航测试用例 v1.0.md>) 为准。首页沿用「我的战术」。首页入口打开列表顶部并保留最近筛选，详情返回读取该次访问的实际来源。直接打开详情时，返回采用对应工作区的固定去向。

## 实现位置

| 路径 | 行为 |
| --- | --- |
| [应用导航与列表](../web/app.js) | 每次站内访问有独立历史记录。进入其他页面前记录列表、滚动、焦点和当前视图状态。原生前进、后退按历史记录恢复。浏览器已移到目标而草稿或生成需要处理时，先恢复历史光标，处理完成后执行原目标。 |
| [关键帧画板](../web/editor.js) | 来源返回、首页、顶部栏目和原生历史共用草稿保存检查。失败可保留原目标重试或继续编辑。预览与对应访问绑定，返回恢复选帧、工具、未确认动作与撤销记录。正式保存后显示刚保存的条目。 |
| [播放器](../web/player.js) | 同一战术的不同访问各自恢复版本标签、情景、时间、显示与步进设置。离开期间暂停，退出同一页的演示时延续其播放状态。 |
| [AI 生成](../web/generator.js) | 关联同一编辑稿。生成中离开可继续等待或停止，已取消请求的响应无权改写当前结果。整页刷新读取持久化结果，工作区导航由外层页面提供。 |
| [图例](../web/court.js) · [移动布局](../web/base.css) · [离线缓存](../web/sw.js) | 图例恢复分类及发起控件。移动详情的返回和首页独立占位，滚动内容在其下操作。候选 Service Worker 安装时按版本取新资源，再启用新缓存。 |

## 复跑命令

在项目根目录使用 Node.js 22 或更新版本。预先安装 Chrome 或 Chromium，原生触控另需可用的 iOS Safari 真机或模拟器。所有证据写入一个新的目录。

```sh
export PLAYLINES_URL=http://127.0.0.1:4317/
export PLAYLINES_QA_OUT="$PWD/test-results/navigation/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$PLAYLINES_QA_OUT"
mkdir -p "$PLAYLINES_QA_OUT/regressions-final"
export PLAYLINES_COURT_EVIDENCE="$PLAYLINES_QA_OUT/regressions-final/court"
export PLAYLINES_COMPETITION_EVIDENCE="$PLAYLINES_QA_OUT/regressions-final/competition"
export PLAYLINES_SCREENSHOTS="$PLAYLINES_QA_OUT/regressions-final/generation"
for task in build build:worker test test:generate test:competition test:court; do
  npm run "$task" > "$PLAYLINES_QA_OUT/regressions-final/$task.log" 2>&1
  rc=$?
  printf '%s\t%s\n' "$task" "$rc" >> "$PLAYLINES_QA_OUT/regressions-final/status.tsv"
done
```

单独开启候选服务。随后在保留上述环境变量的终端运行浏览器验收、旧 PRD 和近期战术组。导航执行器默认从 `b0a2077` 启动隔离基线，也可用 `PLAYLINES_NAV_BASELINE` 指定已运行的同版基线。

```sh
# 一个终端
npm run dev

# 另一个终端，使用同一 PLAYLINES_URL 和 PLAYLINES_QA_OUT
npm run test:navigation
npm run test:browser > "$PLAYLINES_QA_OUT/prd-final.log"
PLAYLINES_QA_OUT="$PLAYLINES_QA_OUT/tactics-regression" node tests/tactics-qa/run-new.mjs
PLAYLINES_QA_OUT="$PLAYLINES_QA_OUT/tactics-regression" node tests/tactics-qa/check-n04-clock.mjs
PLAYLINES_QA_OUT="$PLAYLINES_QA_OUT/tactics-regression" node tests/tactics-qa/run-play.mjs
```

按 [原生 Safari 复跑入口](../tests/navigation/ios/README.md) 执行实际触控、系统旋转和浏览器栏后退。按 [A48 人工复核记录](../test-results/navigation/2026-12-12-nav/prd-a48/report.md) 重取三画面判读、边注和纯图证据。完成后核查组合、构建 ID 及证据路径。

```sh
node tests/navigation/verify.mjs
```

[本轮报告与逐项证据](../test-results/navigation/2026-12-12-nav/report.md)
