# 贡献指南

感谢你关注 LivePilot（直播智控台）。本项目坚持**零第三方运行时依赖、单机可用、数据不出本机**，所有贡献都应保持这三个前提。

## 开发环境

- Node.js ≥ 18（推荐 22 LTS），无需 `npm install`
- 浏览器：Chrome / Edge 最新版（用于界面与 E2E 验证）
- 可选：本机 Chromium + `playwright-core`（用于 `npm run test:e2e`）

## 本地运行

```bash
git clone https://gitee.com/huazesec/live-streaming-console.git
cd live-streaming-console
npm start
# 打开 http://127.0.0.1:8686
```

以指定端口启动：

```bash
PORT=11219 node server.js
# Windows CMD: set PORT=11219 && node server.js
```

首次运行会在 `data/` 下生成演示数据与本机加密主密钥；该目录已加入 `.gitignore`，**请勿提交**。

## 修改前必读

1. **不要引入运行时依赖**：后端只用 Node 内置模块，前端为原生 HTML/CSS/JS，无构建步骤。
2. **保持安全边界**：仅智能体可跨模块调用接口；高风险操作必须二次确认；授权凭证只能加密落盘；接口与日志不得回显明文 Token。
3. **保持单机语义**：实时看板与渠道推送为本地模拟，不要擅自接入真实第三方接口或外部模型。
4. **本地生成引擎**：文案生成基于 `server/engine/text.js` 的模板与规则，修改后需验证违禁词护栏仍然生效。

## 测试

提交前必须通过：

```bash
npm test          # 接口 / 安全 / 智能体 / 性能断言（使用独立 data-test 目录）
npm run test:e2e  # 浏览器交互 E2E（需先 npm start，且本机具备 playwright-core）
```

新增功能时请同步补充测试：业务接口在 `tests/run-all.js`，浏览器交互在 `tests/browser-e2e.js`。

## 提交规范

使用语义化提交信息（Conventional Commits）：

- `feat: 新增模块或能力`
- `fix: 修复缺陷`
- `docs: 文档与 SEO/GEO 优化`
- `test: 测试补充与修复`
- `refactor: 重构且行为不变`
- `perf: 性能优化`
- `chore: 工程配置、忽略规则、发布脚本`
- `build: 启动器、图标与打包相关`

提交流程：

```bash
git status --short
git add <明确的文件>
git commit -m "feat: 说明本次改动"
git push origin main
```

**不要**使用 `git add -A` 盲目提交，避免把 `data/`、`.workbuddy/` 或本机截图带入库。

## 问题与建议

通过 Gitee Issues 描述复现步骤、期望行为与实际行为；涉及安全问题时请勿公开披露 Token 或密钥。
