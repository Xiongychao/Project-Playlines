# N04 修复复验

本轮规格及四条原失败见 [N04 研发执行 Spec](<../../docs/Playlines N04 缺陷确认与修复研发执行 Spec v1.0.md>)。个人战术文字版和复制文字共用画面回放的进攻钟计算，在关键帧自己的演示时刻取值。F03 在正式存档中的时钟仍为 `null`，编辑输入留空。PLAY-05 V01 按 [测试用例 v1.1](<../../docs/Playlines 战术播放与演示测试用例 v1.1.json>) 分别核对 3.000 秒的精确节点与 3.100 秒的帧间过渡。

## 复跑

在项目根目录用 Node.js 22 或更高版本启动本地候选。

```sh
HOST=127.0.0.1 PORT=4391 node server.mjs
```

另开终端，使用一个新的结果目录。Playwright 可使用系统 Chrome 或由 `PLAYWRIGHT_CHROMIUM` 指定的浏览器。

```sh
export PLAYLINES_URL=http://127.0.0.1:4391/
export PLAYLINES_QA_OUT="$PWD/test-results/tactics-qa/n04-retest-$(date +%Y%m%d-%H%M%S)"
node tests/tactics-qa/run-new.mjs
node tests/tactics-qa/check-n04-clock.mjs
node tests/tactics-qa/run-play.mjs
node tests/prd.mjs
node --test tests/generation.test.mjs tests/competition-data.test.mjs tests/competition-render.test.mjs
```

`run-new.mjs NEW-04` 可只新建 N04。完整 `run-play.mjs` 使用本轮新建的 N01–N06。`run-play.mjs PLAY-05` 还需要 N03，以验证两件作品分别保存设置。`check-n04-clock.mjs` 默认读取原轮正式存档，也可用 `PLAYLINES_N04_ORIGINAL` 指定同一份存档的副本。

同一构建的桌面、触控和原生 iOS 模拟器证据放在 [本轮验收归档](../../test-results/tactics-qa/2026-12-11-n04-retest/report.md)。UI 与 SHOW 复跑入口随 [演示与布局证据](../../test-results/tactics-qa/2026-12-11-n04-retest/show/README.md) 归档。完成全矩阵后，将原轮归档的校验清单 `baseline-integrity.json` 从本轮目录复制到新结果目录，再生成同构建总表。

```sh
cp test-results/tactics-qa/2026-12-11-n04-retest/baseline-integrity.json "$PLAYLINES_QA_OUT/"
python3 tests/tactics-qa/assemble-n04.py
```
