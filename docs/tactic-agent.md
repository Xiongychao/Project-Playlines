# 教练战术 Agent

在首页进入「AI 生成」，再选择「战术 Agent」。教练可以描述一套五对五战术，回答会改变战术结果的问题，在回放中选中关键帧后续编。使用「在画板中编辑」打开当前选中版本，沿用画板的正式保存流程。已保存的作品从「我的战术」重开。

## 实现

- `web/agent.js` 将对话、问题、两版回放和续编锚点保存到当前浏览器。未完成请求会恢复输入，等待教练主动发送。回放使用共用球场和时间线，可切换版本及按 0.1 秒步进。画板使用当前选中版本的独立草稿。
- `api/tactic-agent.mjs` 和 `lib/tactic-agent-http.mjs` 提供同源 `POST /api/tactic-agent`。请求绑定会话、状态版本和请求 ID。签名快照带有已校验版本，可在刷新后提交所选版本和帧。同一服务实例合并重复请求，并校验过期问题、输入长度、来源、并发和频率。
- `lib/tactic-agent.mjs` 用 `deepseek-flash` Responses 接口驱动 `record_intent`、`ask_coach`、`search_openings`、`read_revision`、`check_tactic`。一轮最多请求模型五次，第一次草稿未通过时可修一次。网页展示执行过的工具、校验结果和耗时。整轮应用截止时间为 28 秒。
- `lib/tactic-agent-rules.mjs` 在归一化前校验五对五阵容、坐标、时序、动作、球权和已确认的战术约束。续编由服务端复制锚点及以前的完整帧，随后验证锚点与新后缀的衔接。跑位方向、底角三分等画面条件需要逐帧核对。
- `scripts/build.mjs` 给 Node 和 Worker 提供相同的已审核开场投影。原教学库继续加载既有正式清单。构建标识同时覆盖前端资产、教学数据和 Agent 服务端代码。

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
