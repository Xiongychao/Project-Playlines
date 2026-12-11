# Playlines 篮球战术板

面向教练和队员的五对五战术工作台。教练可以手工布阵、编排关键帧和防守分支，也可以用自然语言生成可独立打开的战术回放。队员可用回放、图片、步骤和文字复盘。

## 本机运行

需要 Node.js 22 或更新版本。运行时只有 Node.js 标准库依赖。

```sh
cp .env.example .env
npm run dev
```

打开 [本机工作台](http://127.0.0.1:4317)。未填写密钥时，仍可手工编排战术、查看教学，或在「AI 生成」打开明确标注的离线示例。

| 环境变量 | 用途 |
| --- | --- |
| `PLAYLINES_AI_API_KEY` | DeepSeek 密钥，只在服务端读取。也支持 `DEEPSEEK_API_KEY`。 |
| `PLAYLINES_AI_BASE_URL` | 默认 `https://api.deepseek.com`。应用调用的模型为 `deepseek-flash`。 |
| `HOST`、`PORT` | 本机监听地址，默认 `127.0.0.1:4317`。 |

## 使用与验收

1. 在「教学库」对照挡拆攻守、2–3 联防或 NBA 官方复盘的自绘教学案例。
2. 在「新建战术」布置十人、添加关键帧并确认动作。正式保存后，查看同一版本的回放、图片、步骤和文字。
3. 在「AI 生成」描述一套新战术。生成后在页面内切换关键帧或使用 0.1 秒步进，下载可离线操作的 HTML，或在画板中继续编辑。
4. 刷新或重开同一站点，验证草稿、生成需求和最近结果恢复。首次在线加载完成后可离线使用工作台。

## 测试与交付

```sh
npm run build
npm run build:worker
npm test
# 保持 npm run dev 在另一个终端运行。
npm run test:browser
npm run test:generate
npm run test:competition
npm run test:court
```

浏览器测试需要 Playwright。可用 `npm install --no-save playwright` 和 `npx playwright install chromium` 安装测试依赖，或设置 `PLAYWRIGHT_MODULE` 和 `PLAYWRIGHT_CHROMIUM` 使用现有安装。

`npm run test:court` 自行启动隔离服务，从本地 Git 的 `bffe119` 复原旧版。逐组实测数据、截图和下载件写入 `test-results/court-v2/`，可用 `PLAYLINES_COURT_EVIDENCE` 改变路径。几项测试共用构建目录，按上面的顺序运行。iOS Safari 和人工判读按 [球场比例验收记录](docs/court-v2-acceptance.md) 复验。

- [项目架构](docs/architecture.md)
- [测试报告与 PRD 用例结果](docs/testing.md)
- [部署与上线验收](docs/deployment.md)
- [版本交付说明](docs/delivery.md)
