# Playlines 部署与上线验收

## 公开评审版

飞书妙搭已完成公开发布，评审可免登录打开。战术演示响应式改版对应发布 `7717883664919940120`，部署提交为妙搭 `sprint/default` 的 `7e06e19`，静态构建版本为 `b84921f22290bd18c8`。包内 22 个应用文件与本地 `dev` 提交 `46fae4d` 对应源码一致，平台入口负责子路径、静态资源和服务端接入。[Playlines 公开评审版](https://wflfzl4c8m.feishuapp.com/app/app_17krb27drq0/)

线上配置只使用服务端环境变量 `PLAYLINES_AI_API_KEY`。更新时通过妙搭的线上环境变量功能设置，再从 `sprint/default` 发布并核对发布提交。代理会改写内部请求的主机，平台入口为此显式传入公开应用的 HTTPS 来源。两个应用层正文日志开关均关闭。

Playlines 已在 Sites 设置公开访问，发布了 `dev` 的实现并配置服务端模型密钥。本机匿名网络请求返回 Cloudflare 403，线上访问和模型调用有待验证。Vercel 的手机号注册和 GitHub 登录均无法完成。[Sites 部署地址](https://playlines-tactics.silverspice21.chatgpt.site)

Sites 使用 `node scripts/build-worker.mjs` 生成自包含的 `dist/server/index.js`，并从部署工作区的 `.openai/hosting.json` 读取项目 ID。绑定 `PLAYLINES_AI_API_KEY` 后，Worker 和 Node.js 使用同一个模型请求及结果校验模块。

Vercel 按仓库的 `vercel.json` 从 `dist/` 提供工作台，并从 `api/generate.mjs` 提供服务端函数。本机 HTTP 服务共用构建及生成代码。

## Vercel 部署

1. 导入 `Xiongychao/Project-Playlines`，根目录取仓库根目录。框架选择 Other，沿用仓库内的构建命令和输出目录。
2. 审阅版本位于 `dev`。要使用生产域名评审，可在项目 Git 设置中将 Production Branch 指向 `dev`，或从当前 `dev` 发起生产部署。部署后核对构建对应的提交。
3. 在 Vercel 的目标环境配置 `PLAYLINES_AI_API_KEY`。默认与 DeepSeek 官方地址通信，模型固定为 `deepseek-flash`。变量更新后重新部署。
4. 用无痕 Chrome 打开生产域名，记录 HTTPS 地址和构建提交。确认首页、教学库和生成入口可访问。[Vercel 项目配置](https://vercel.com/docs/project-configuration)

模型服务使用 Responses API 的结构化输出。部署异常先查看构建记录，再检查函数。浏览器会显示模型未配置、服务不可用、请求过频或结果校验失败等可复查的状态。[DeepSeek Responses API](https://api-docs.deepseek.com/api/create-response/)

## 评审用例

| 项目 | 操作与验收依据 |
| --- | --- |
| 匿名访问 | 无痕 Chrome 分别打开生产域名和 GitHub 的 `dev`，确认页面及源码树可读。可用另一条网络复查。 |
| 真实生成 | 在「AI 生成」输入一条新战术，例如「全场向左进攻，2 号提前跑到弱侧角落，4 号给 1 号掩护后外弹，最后 1 号转移给 2 号」。核对在线生成标记、场型、方向、动作与十名球员。 |
| 真交互 | 切换关键帧并按 0.1 秒步进，观察站位和球权。下载 HTML，在断网浏览器中打开，重复一次操作。 |
| 恢复 | 在同一个无痕会话中刷新或关闭页面再重开，验证需求与结果恢复。再在画板修改战术，分别验证草稿与正式输出。 |
| 离线示例 | 打开「查看离线示例」，核对预览和下载文件里的示例标记。 |

公开工作台可通过 `PLAYLINES_URL` 指定带尾斜杠的应用地址，执行 `node tests/prd.mjs A06 A16 A24 A39 A42 A46` 复查响应式播放、全场兼容、文件导出和离线。

## 运行维护

战术和需求保存在当前浏览器。需要在另一台设备使用，可分发 HTML 或图片。服务端通过进程内的频率和并发限制控制模型请求。多实例公开部署可在托管平台或模型账号设置项目级速率与消费上限。实际密钥放入服务端环境变量或本地 `.env`。

## 实战战术库增量

实战战术库在本地 `dev` 交付。常规构建从当前清单导入已放行课程，隔离构建用于完整验收。按 [实战战术库交付记录](competition-delivery.md) 执行导入、回退和重新导入。
