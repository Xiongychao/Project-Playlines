# Playlines 篮球战术板

面向教练和队员的五对五战术工作台。教练可以手工布阵、编排关键帧和防守分支，也可以用自然语言生成可独立打开的战术回放。队员可用回放、图片、步骤和文字复盘。

## 实验版

`feature/experiment` 对应独立的妙搭实验应用。使用 `npm run dev:experiment` 启动 [本机实验版](http://127.0.0.1:4318/)，使用 `npm run build:experiment` 构建。部署时确认标题有「实验版」、页面的 `data-storage-prefix` 为 `experiment:`，且已单独配置服务端 `PLAYLINES_AI_API_KEY` 与 `PLAYLINES_AGENT_STATE_SECRET`。普通构建保留原存储行为。两种构建写入同一份 `dist/`，并行开发时应使用独立目录。

实验版隔离个人战术、草稿、Agent 会话、播放偏好、教学备注和导航记录。旧版的迁移过程也只在各自前缀内运行。同源地址仍共享浏览器存储配额，前缀只防止应用正常操作时互相读写。启动实验版后运行 `node tests/experiment-isolation.mjs`，以临时浏览器上下文检查旧数据不变。

## 本机运行

需要 Node.js 22 或更新版本。运行时只有 Node.js 标准库依赖。

```sh
cp .env.example .env
npm run dev
```

打开 [本机工作台](http://127.0.0.1:4317)。未填写密钥时，仍可手工编排、查看教学和回放已保存的战术。

| 环境变量 | 用途 |
| --- | --- |
| `PLAYLINES_AI_API_KEY` | DeepSeek 密钥，只在服务端读取。也支持 `DEEPSEEK_API_KEY`。 |
| `PLAYLINES_AI_BASE_URL` | 默认 `https://api.deepseek.com`。应用调用的模型为 `deepseek-flash`。 |
| `HOST`、`PORT` | 本机监听地址，默认 `127.0.0.1:4317`。 |

## 使用与验收

1. 在「教学库」对照挡拆攻守、2–3 联防或 NBA 官方复盘的自绘教学案例。
2. 在「新建战术」布置十人、添加关键帧并确认动作。正式保存后，查看同一版本的回放、图片、步骤和文字。
3. 从首页进入「战术 Agent」，描述一套战术，回答需要澄清的问题。生成后可步进 0.1 秒、从关键帧续编或在画板中编辑。选好版本后，点「保存到我的战术」即可结束会话，在当前浏览器的个人库中重开该版本。需要离线回放时可在保存前点「下载 HTML」。
4. 刷新可恢复当前会话。重新进入 Agent 时，在「历史会话」中继续未正式保存的战术。删除当前或历史会话会清除该会话的全部生成版本。独立草稿和已保存作品可在「我的战术」中点卡片菜单删除。

## 测试与交付

```sh
npm run build
npm run build:worker
npm test
# 保持 npm run dev 在另一个终端运行。
npm run test:browser
npm run test:generate
npm run test:agent-download
npm run test:teaching-links
npm run test:navigation
npm run test:competition
npm run test:court
```

浏览器测试需要 Playwright。可用 `npm install --no-save playwright` 和 `npx playwright install chromium` 安装测试依赖，或设置 `PLAYWRIGHT_MODULE` 和 `PLAYWRIGHT_CHROMIUM` 使用现有安装。

`npm run test:court` 自行启动隔离服务，从本地 Git 的 `bffe119` 复原旧版。逐组实测数据、截图和下载件写入 `test-results/court-v2/`，可用 `PLAYLINES_COURT_EVIDENCE` 改变路径。几项测试共用构建目录，按上面的顺序运行。iOS Safari 和人工判读按 [球场比例验收记录](docs/court-v2-acceptance.md) 复验。

- [项目架构](docs/architecture.md)
- [测试报告与 PRD 用例结果](docs/testing.md)
- [部署与上线验收](docs/deployment.md)
- [版本交付说明](docs/delivery.md)
