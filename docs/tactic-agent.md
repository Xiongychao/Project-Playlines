# 教练战术 Agent

从首页进入「战术 Agent」。教练可以描述一套五对五战术，回答会改变战术结果的问题，在回放中选中关键帧后续编。选好版本后，点「保存到我的战术」直接创建正式作品，页面会跳转到个人库并定位到这套战术。作品保存在当前浏览器，刷新后可以重开、回放和编辑。

直接保存只存所选版本，成功后结束整个会话。已经在画板里改过的草稿单独保留。如需保存草稿里的手工改动，请使用「在画板中编辑」并从画板保存。生成中暂时不能直接保存。校验或写入失败时会话仍在当前页，重试保存不会再次调用模型。

选择当前、上一版或历史版本，点「下载 HTML」直接保存所选战术，无需先保存到个人库。下载前重新检查动作和球权。离线文件保留十人战术、讲解、关键帧和回放交互。

当前会话和「历史会话」都可删除。确认后移除该会话及其全部版本，刷新后也不会恢复。正式保存的作品和已创建的草稿单独管理。生成中返回时可选择「继续等待」或「停止生成并离开」。

## 实现

- `web/agent.js` 将对话、问题、两版回放和续编锚点保存到当前浏览器。未完成请求会恢复输入，等待教练主动发送。回放使用共用球场和时间线，可切换版本及按 0.1 秒步进。画板使用当前选中版本的独立草稿。
- `api/tactic-agent.mjs` 和 `lib/tactic-agent-http.mjs` 提供同源 `POST /api/tactic-agent`。请求绑定会话、状态版本和请求 ID。签名快照带有已校验版本，可在刷新后提交所选版本和帧。同一服务实例合并重复请求，并校验过期问题、输入长度、来源、并发和频率。
- `lib/tactic-agent.mjs` 用 `deepseek-flash` Responses 接口。Node 和 Worker 默认启用 v3。每轮不设模型调用次数上限，整轮截止时间为 28 秒。首次送检的战术可自动修稿一次，工具格式更正与实质修稿分别记录。相同指令、问题和锚点重试时，上一稿的关键差异会进入模型上下文。
- 模型按当前会话可用的工具推进。记录意图、澄清、查知识、查开场和读取续编点分别使用 `record_intent`、`ask_coach`、`search_knowledge`、`search_openings` 和 `read_revision`。编排可选用 `inspect_court`、`create_action`、`update_action`、`simulate`、`preview`。已有完整动作计划可直接送 `check_tactic`。只有服务端校验通过才生成可播放版本。
- `lib/agent-claims.mjs` 将球员、动作和先后关系绑定到原话，关键歧义主动询问并继承答案。`lib/agent-events.mjs` 约束动作之间的依赖和并行关系，`lib/agent-solver.mjs` 在实际球场上求解站位与轨迹。续编锁定原前缀，后段用与编辑保存相同的时间轴生成时间戳。
- `lib/agent-opening.mjs` 在展开前及生成后复核开场。普通半场默认外线发起，弱侧接应距篮心不超过 8.5 米、距最近队友不超过 5.5 米。按防守职责量测篮侧、间距及横移。教练明示的特殊位置和历史作品分别处理。
- `lib/tactic-agent-rules.mjs` 校验五对五阵容、坐标、时序、连续动作、球权和已确认的战术约束。电梯门的检验包括无球穿过开门段、两人合门站稳、延阻追防人、接球和出手顺序。指定三分还核对实际三分线外的出手点。校验阶段集中返回能定位到帧和球员的差异。
- `scripts/build.mjs` 给 Node 和 Worker 提供相同的已审核开场投影。原教学库继续加载既有正式清单。构建标识同时覆盖前端资产、教学数据和 Agent 服务端代码。

| 要求 | 主要实现 | 验收覆盖 |
| --- | --- | --- |
| TA-R01 | `web/portable.js`、`web/agent.js`、`web/agent.css` | TA-T01–T02、TA-T25、TA-T38 |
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

在服务启动后运行 `PLAYLINES_URL=http://127.0.0.1:4317/ npm run test:agent-save`，用受控响应验证版本选择、独立草稿、写入失败、跨标签页及刷新后回放。运行 `PLAYLINES_URL=http://127.0.0.1:4317/ node tests/tactic-agent/save-live.mjs` 会发起真实模型请求，检查直接保存前后全部帧和元数据、步进及再次编辑。两个脚本都支持 `PLAYLINES_QA_OUT` 指定独立的证据目录。

用 `PLAYLINES_URL=http://127.0.0.1:4469/ PLAYLINES_QA_VIEWS=desktop,portrait,landscape node tests/tactic-agent/five-live.mjs` 在全新浏览器会话中跑电梯门、挡拆顺下、左攻挡拆外弹、传切回传和突破分球。选择已配置真实模型的服务地址。用 `PLAYLINES_QA_OUT` 指定新的证据目录。脚本按实际 SVG 的场线坐标复验五组对位、球权、动作、出手、步进和刷新。手机使用触控视口模拟。

`node --test tests/tactic-agent-{engine,rules,http}.test.mjs` 运行工具、模型调用与校验回归。启动本机带在线模型的服务后，`PLAYLINES_URL=http://127.0.0.1:4469/ node tests/tactic-agent/natural-language-live.mjs` 复跑真实模型的桌面、手机视口原话、改写和追问答复。

```sh
npm run dev
npm run test:tactic-agent
npm run build
npm run build:worker
npm test
npm run test:generate
npm run test:agent-download
npm run test:teaching-links
npm run test:browser
npm run test:competition
npm run test:court
npm run test:navigation
```

使用已配置模型的测试地址执行 `PLAYLINES_URL=http://127.0.0.1:4317/ node tests/tactic-agent/entry-live.mjs`。该脚本在独立的手机触控视口真实生成一套战术，核验旧入口、跨标签页删除、个人草稿另存、正式作品删除及删除后的离线回放。只操作新建的浏览器测试上下文。

在线生成由服务端环境变量 `PLAYLINES_AI_API_KEY` 配置。可选的 `PLAYLINES_AGENT_STATE_SECRET` 用于单独管理会话签名密钥。相关测试使用受控模型时，在证据中明确标记。

本机真实模型浏览器复验使用 `PLAYLINES_TA_MODE=live`、`PLAYLINES_TA_ENV=D`、`PLAYLINES_URL` 和 `PLAYLINES_QA_OUT` 运行 `node tests/tactic-agent-ui.mjs`。公开无痕复验将环境设为 `P`，并通过 `PLAYLINES_TA_F6`、`PLAYLINES_TA_F6_ANSWER`、`PLAYLINES_TA_F6_REVISION` 传入本次新编的公开验收指令。两种运行使用新 Chrome 浏览器上下文。

验收记录保存在 `test-results/tactic-agent/`。报告生成器使用本项目本地的产品需求、研发 Spec 及技术设计文档核对构建和证据。原始需求文档由项目工作区提供。
