# Playlines 实战战术库接入交付

本次在本地 `dev` 完成导入、编辑兼容和案例验收。隔离构建包含 24 套、271 帧，其中进攻 14 套、防守 10 套。库存按联赛为 NBA 9、WNBA 5、CBA 5、FIBA 5。分发名单以 [本次导入清单](../content/competition/import-manifest.json) 与 [逐课验收记录](../content/competition/case-review.json) 为准。

## 实际接入

| 顺序 | 进入默认分发构建的课程 | 新增 |
| --- | --- | --- |
| A 首批 | 21 广东低位夹击、22 北控二三联防弱侧补位 | 2 套／22 帧 |
| B 优先 | 01 马刺牛角后门、05 马刺二次突分、13 塞尔维亚破一盯四联、14 比利时底角突分 | 4 套／45 帧 |
| B 后续 | 02、03、04、06、07、08、09、10、11、12、15、16、17、19 | 14 套／158 帧 |
| C 事件课 | 18 自由人抢断、20 新疆全场紧逼、23 法国回追封盖 | 3 套／34 帧 |
| **合计** | **23 套，含 07／11 手递手走位与球权顺序示意、10 长传接球落点示意** | **259 帧** |

默认清单 `competition-v1-reviewed-23` 包含进攻 14 套、防守 9 套。分发构建版本为 `82aa163876aa3d8741`，数据版本为 `7aa74ea1fe13a99a4e4f441153897ea8867deafe47aa17c045d30d9194c37e66`，分发指纹为 `5c661fd4d18e3478c5d3524395f531e72fde1b23a805e695ccdc787324e00d05`，隔离指纹为 `bfdc8b5f2e2761ff0e74a151428a6047adc5dd806f4c379e54c2273d852d58e2`。

**阻塞 24（12 帧）**　`fiba-spain-italy-blitz-rotate` 的 03–04 短墙、06–07 短顺下、09／11 先后补位均进入隔离构建。ADB Hoops 出版存档可核对原文，浏览器直接访问原刊返回 404，旧镜像缺第 29 页。FIBA 全场录像及西班牙篮协战报可查比赛，当前尚缺可直接打开的策略出处或精确定位并复核的夹击片段。补齐后按 03／04、06／07、09／11 的墙位、短顺下、外扑顺序和 PNG 复验，再更新该课指纹并加入清单。[ADB Hoops 策略原刊](https://alqueriadelbasket.com/revista/adbhoops-05-eng.pdf#page=29) · [FIBA 官方录像](https://www.youtube.com/watch?v=PmzAplAJK_Q) · [西班牙篮协战报](https://www.feb.es/2019/9/6/baloncesto/defensa-solidaridad-llevan-espana-cuartos/79936.aspx)

素材校订保留原帧 ID 和顺序。已核对比赛证据、可用备用及逐字段校订方式，详细说明见 [校订与来源核验](<../content/competition/校订与来源核验.md>)。默认清单在本地构建启用，现有公开部署和 GitHub 提交按项目授权流程处理。

## 导入与回退

从项目根目录运行，使用 Node.js 22 或更新版本。

| 模式 | 构建或启动命令 | 用途 |
| --- | --- | --- |
| 可分发 | `node scripts/build.mjs` | 输出 `dist/`。基础与原 NBA 示范随工作台保留，新增案例取自当前通过验收的清单。 |
| 全量隔离 | `PLAYLINES_COMPETITION_MODE=acceptance node scripts/build.mjs` | 输出 `test-results/competition-acceptance/`，包含全部 24 套、271 帧。 |
| 全量浏览器预览 | `PLAYLINES_COMPETITION_MODE=acceptance HOST=127.0.0.1 PORT=4367 node server.mjs` | 在本机打开 `http://127.0.0.1:4367/#teaching`。 |
| 回退数据 | `PLAYLINES_COMPETITION_MODE=rollback node scripts/build.mjs` | 输出 `test-results/competition-rollback/`。回到接入实战案例前的清单，继续使用新版编辑器和播放器。 |
| 公共 Worker | `node scripts/build-worker.mjs` | 由分发清单构建 Worker。全量隔离模式被拒绝。 |

也可将 `PLAYLINES_COMPETITION_MANIFEST` 指向通过审核的本地 JSON 清单。未知、重复、未放行或内容指纹已变化的课程会给出 ID 和复核线索。校验发生在写入构建目录之前。修改案例时先更新校订和审核证据，复跑相关用例并更新该课内容指纹，随后把稳定 ID 加入分发清单。

单独复验首批时使用 `PLAYLINES_COMPETITION_MANIFEST=content/competition/import-manifest.first-batch.json node scripts/build.mjs`。复验后再次执行默认构建可恢复本次 23 套清单。

回退演练在同一浏览器来源切换到基线清单，重载工作台并等待 Service Worker 接管新资源。找不到当期导入案例时可返回教学库。旧示范仍可开，之前复制的画板草稿、正式回放和赛事出处能够复读。另验证了法国封盖副本在移除教学目录后的个人回放仍保留接触点和无持球状态。客户端重新联网并安装新缓存后生效。

原库存 SHA-256 为 `3ba95852b572693a1ba27a42395366f8eeddb9f5fc1cbff262ffb27dd3eddff4`。[原始 JSON](../content/competition/playlines-competition-cases.json) · [校订规则](../content/competition/competition-calibration.mjs)

## 验收命令

```sh
node --test tests/competition-data.test.mjs tests/competition-render.test.mjs tests/generation.test.mjs
PLAYLINES_COMPETITION_EVIDENCE=test-results/competition-evidence node tests/competition-ui.mjs
node tests/competition-ui.mjs --first-batch
node tests/competition-ui.mjs --editor
node tests/prd.mjs
node tests/generation-ui.mjs
```

运行 `tests/prd.mjs` 前启动本机 `node server.mjs`，或用 `PLAYLINES_URL` 指定已有本机地址。实战浏览器套件自行启动三种构建，检查逐课、编辑和同来源回退。设置取证路径后，截图、PNG 和组图 ZIP 会写入该目录。

## 取证文件

| 场景 | 截图或实际导出 |
| --- | --- |
| A 批低位夹击、联防轮转 | [21 桌面](verification/competition/21-low-post.png) · [22 手机](verification/competition/22-zone-phone.png) · [21 组图 ZIP](../test-results/competition-evidence/21-low-post.zip) |
| 390 px 短墙与界外锚点 | [06 无球短墙](verification/competition/06-screen-mobile.png) · [17 持续短墙](verification/competition/17-screen-continuation-mobile.png) · [08 界外首传](verification/competition/08-inbound-mobile.png) · [实际界外 PNG](../test-results/competition-evidence/08-inbound.png) |
| 抢断与封盖 | [18 抢断](verification/competition/wnba-inbound-lane-jump.screen.png) · [23 封盖](verification/competition/fiba-france-hedge-recover-block.screen.png) · [23 实际 PNG](../test-results/competition-evidence/fiba-france-hedge-recover-block.png) · [23 十二帧 ZIP](../test-results/competition-evidence/fiba-france-hedge-recover-block.zip) |

PNG 与 ZIP 导出件保存在本机的 `test-results/competition-evidence/`，可用上面的取证命令重新生成。[完整测试结果](testing.md)
