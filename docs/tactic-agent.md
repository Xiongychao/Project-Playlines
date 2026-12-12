# 教练战术 Agent

在首页进入「AI 生成」，再选择「战术 Agent」。教练可以描述一套五对五战术，回答会改变战术结果的问题，在回放中选中关键帧后续编。使用「在画板中编辑」打开当前选中版本，沿用画板的正式保存流程。已保存的作品从「我的战术」重开。

## 实现

- `web/agent.js` 将对话、问题、两版回放和续编锚点保存到当前浏览器。未完成请求会恢复输入，等待教练主动发送。回放使用共用球场和时间线，可切换版本及按 0.1 秒步进。画板使用当前选中版本的独立草稿。
- `api/tactic-agent.mjs` 和 `lib/tactic-agent-http.mjs` 提供同源 `POST /api/tactic-agent`。请求绑定会话、状态版本和请求 ID。签名快照带有已校验版本，可在刷新后提交所选版本和帧。同一服务实例合并重复请求，并校验过期问题、输入长度、来源、并发和频率。
- `lib/tactic-agent.mjs` 用 `deepseek-flash` Responses 接口驱动 `record_intent`、`ask_coach`、`search_openings`、`read_revision`、`check_tactic`。一轮最多请求模型五次，第一次草稿未通过时可修一次。网页展示执行过的工具、校验结果和耗时。整轮应用截止时间为 28 秒。
- `lib/tactic-agent-rules.mjs` 在归一化前校验五对五阵容、坐标、时序、动作、球权和已确认的战术约束。续编由服务端复制锚点及以前的完整帧，随后验证锚点与新后缀的衔接。跑位方向、底角三分等画面条件需要逐帧核对。
- 电梯门指令指定开场持球人和接球投篮人时，Agent 锁定两项角色。校验要求接球当帧或之前有两名不同的无球队友同帧为终结者掩护，接球和出手分帧。
- `scripts/build.mjs` 给 Node 和 Worker 提供相同的已审核开场投影。原教学库继续加载既有正式清单。构建标识同时覆盖前端资产、教学数据和 Agent 服务端代码。

| 要求 | 主要实现 | 验收覆盖 |
| --- | --- | --- |
| TA-R01 | `web/generator.js`、`web/agent.js`、`web/agent.css` | TA-T01–T02、TA-T25、TA-T38 |
| TA-R02 | `lib/tactic-agent.mjs` 的意图、澄清和继承 | TA-T03–T10、TA-T22、TA-T26 |
| TA-R03 | `lib/tactic-agent.mjs` 与 `lib/tactic-agent-rules.mjs` 的服务端工具 | TA-T10–T13、TA-T18、TA-T31、TA-T33 |
| TA-R04 | `lib/tactic-agent-rules.mjs` 的帧、动作、球权和出手校验 | TA-T03、TA-T09、TA-T13–T20、TA-T23 |
| TA-R05 | 版本锚点、共用回放与现有个人保存入口 | TA-T08、TA-T12、TA-T20–T25、TA-T27 |
| TA-R06 | `lib/tactic-agent-http.mjs` 签名状态与 `web/agent.js` 本机存档 | TA-T07、TA-T19、TA-T26–T30 |
| TA-R07 | `lib/tactic-agent-http.mjs` 与引擎的调用预算、许可和限制 | TA-T10、TA-T12、TA-T31–T34 |
| TA-R08 | 真实调用轨迹、生成依据及公开浏览器流程 | TA-T35–T37 |
| TA-R09 | 原生成、教学、个人战术、导出与返回流程 | TA-T24、TA-T36、TA-T39–T42 |
| TA-R10 | 构建追溯、公开发布和逐项证据 | TA-T34、TA-T37–T38、TA-T43–T44 |

## 运行与复验

```sh
npm run dev
npm run test:tactic-agent
npm run build
npm run build:worker
npm test
npm run test:generate
npm run test:browser
npm run test:competition
npm run test:court
npm run test:navigation
```

在线生成由服务端环境变量 `PLAYLINES_AI_API_KEY` 配置。可选的 `PLAYLINES_AGENT_STATE_SECRET` 用于单独管理会话签名密钥。相关测试使用受控模型时，在证据中明确标记。

本机真实模型浏览器复验使用 `PLAYLINES_TA_MODE=live`、`PLAYLINES_TA_ENV=D`、`PLAYLINES_URL` 和 `PLAYLINES_QA_OUT` 运行 `node tests/tactic-agent-ui.mjs`。公开无痕复验将环境设为 `P`，并通过 `PLAYLINES_TA_F6`、`PLAYLINES_TA_F6_ANSWER`、`PLAYLINES_TA_F6_REVISION` 传入本次新编的公开验收指令。两种运行使用新 Chrome 浏览器上下文。

验收记录保存在 `test-results/tactic-agent/`。报告生成器使用本项目本地的产品需求、研发 Spec 及技术设计文档核对构建和证据。原始需求文档由项目工作区提供。
