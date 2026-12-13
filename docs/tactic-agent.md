# 教练战术 Agent

在首页进入「AI 生成」，再选择「战术 Agent」。教练可以描述一套五对五战术，回答会改变战术结果的问题，在回放中选中关键帧后续编。使用「在画板中编辑」打开当前选中版本，沿用画板的正式保存流程。已保存的作品从「我的战术」重开。

## 实现

- `web/agent.js` 将对话、问题、两版回放和续编锚点保存到当前浏览器。未完成请求会恢复输入，等待教练主动发送。回放使用共用球场和时间线，可切换版本及按 0.1 秒步进。画板使用当前选中版本的独立草稿。
- `api/tactic-agent.mjs` 和 `lib/tactic-agent-http.mjs` 提供同源 `POST /api/tactic-agent`。请求绑定会话、状态版本和请求 ID。签名快照带有已校验版本，可在刷新后提交所选版本和帧。同一服务实例合并重复请求，并校验过期问题、输入长度、来源、并发和频率。
- `lib/tactic-agent.mjs` 用 `deepseek-flash` Responses 接口驱动 `record_intent`、`ask_coach`、`search_openings`、`read_revision`、`check_tactic`。模型按意图和工具结果推进，每轮调用次数不限，整轮截止时间为 28 秒。首次送检的战术可自动修稿一次，工具格式更正与实质修稿分别记录。相同指令、问题和锚点重试时，上一稿的关键差异会进入模型上下文。
- Agent 先从自然语言提取有原文依据的角色、动作及先后。关键选择缺失时逐项询问，保留已经确认的要求；普通站位和节奏由模型补足。编排开始时向模型提供经过服务端确认的约束和授权来源。战术共用关键帧草稿工具，模型提交站位、动作、路径和球权。草稿可以用面向进攻篮筐的米制坐标、延续上一帧的站位和相对于两人连线的定位，程序按实际球场映射左右两向。续编仍由服务端锁定原始前缀。
- `lib/tactic-agent-rules.mjs` 校验五对五阵容、坐标、时序、连续动作、球权和已确认的战术约束。电梯门的检验包括无球穿过开门段、两人合门站稳、延阻追防人、接球和出手顺序。指定三分还核对实际三分线外的出手点。校验阶段集中返回能定位到帧和球员的差异。
- `scripts/build.mjs` 给 Node 和 Worker 提供相同的已审核开场投影。原教学库继续加载既有正式清单。构建标识同时覆盖前端资产、教学数据和 Agent 服务端代码。

| 要求 | 主要实现 | 验收覆盖 |
| --- | --- | --- |
| TA-R01 | `web/generator.js`、`web/agent.js`、`web/agent.css` | TA-T01–T02、TA-T25、TA-T38 |
| TA-R02 | `lib/tactic-agent.mjs` 的意图、澄清和继承 | TA-T03–T10、TA-T22、TA-T26 |
| TA-R03 | `lib/tactic-agent.mjs` 与 `lib/tactic-agent-rules.mjs` 的服务端工具 | TA-T10–T13、TA-T18、TA-T31、TA-T33 |
| TA-R04 | `lib/tactic-agent-rules.mjs` 的帧、动作、球权和出手校验 | TA-T03、TA-T09、TA-T13–T20、TA-T23 |
| TA-R05 | 版本锚点、共用回放与现有个人保存入口 | TA-T08、TA-T12、TA-T20–T25、TA-T27 |
| TA-R06 | `lib/tactic-agent-http.mjs` 签名状态与 `web/agent.js` 本机存档 | TA-T07、TA-T19、TA-T26–T30 |
| TA-R07 | `lib/tactic-agent-http.mjs` 与引擎的整轮截止、会话授权与请求保护 | TA-T10、TA-T12、TA-T31–T34 |
| TA-R08 | 真实调用轨迹、生成依据及公开浏览器流程 | TA-T35–T37 |
| TA-R09 | 原生成、教学、个人战术、导出与返回流程 | TA-T24、TA-T36、TA-T39–T42 |
| TA-R10 | 构建追溯、公开发布和逐项证据 | TA-T34、TA-T37–T38、TA-T43–T44 |

## 运行与复验

`node --test tests/tactic-agent-{engine,rules,http}.test.mjs` 运行工具、模型调用与校验回归。启动本机带在线模型的服务后，`PLAYLINES_URL=http://127.0.0.1:4469/ node tests/tactic-agent/natural-language-live.mjs` 复跑真实模型的桌面、手机视口原话、改写和追问答复。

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
