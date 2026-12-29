# aIELTS

**这里是 aIELTS 新版的正式完整仓库。** 前端、后端和后台任务统一在这里维护。全部应用逻辑已从旧版分仓结构迁入本仓库。[旧前端仓库](https://github.com/lrhtom/aIELTS_frontend)保留历史源码供对照。

**This is the official repository for the complete new version of aIELTS.** All application logic now lives here, including the frontend, backend, and background jobs. The [legacy frontend repository](https://github.com/lrhtom/aIELTS_frontend) preserves the earlier code for reference.

## 功能与架构 / Features and architecture

| 中文 | English |
| --- | --- |
| 学生端支持听、说、读、写练习，教师端负责班级教学，管理端负责系统管理。 | Students practise the four IELTS skills. Teachers manage classes, and administrators manage the system. |
| 小 A 老师通过 Agent 流式回复并实时渲染 Markdown。模型选择与 Workflow 出题和批改按账号同步。 | Little A streams Markdown replies through the Agent. Tutoring, question generation, and grading share the model selected for each account. |
| [前端](frontend)使用 React 19，[后端](cmd/engram)使用 Go。MySQL 保存业务数据，Redis 执行限流，RabbitMQ 处理班级交卷回执。 | The [React 19 frontend](frontend) and [Go server](cmd/engram) use MySQL for storage, Redis for rate limiting, and RabbitMQ for classroom submission receipts. |

## 本地启动 / Local startup

在已完成本地初始化的 Windows 环境中，从仓库根目录执行以下命令。

On a provisioned Windows development machine, run this command from the repository root.

```sh
npm run start
```

打开 [登录页](http://127.0.0.1:18188/login)。脚本按需构建前端，启动或复用本地依赖，并由 Go 提供页面、API 和回执处理。需要 Node.js、npm、Go、Python、pywin32、Docker Desktop 和已初始化的本地 MySQL。新克隆的仓库不含用户数据、模型密钥或 Windows DPAPI 凭据。

Open the [login page](http://127.0.0.1:18188/login). The launcher builds the UI when needed, starts or reuses local services, and runs the web UI, API, and receipt worker together. It requires Node.js, npm, Go, Python, pywin32, Docker Desktop, and a provisioned local MySQL instance. A fresh clone contains no user records, model secrets, or Windows DPAPI credentials.

[环境配置 / Environment](.env.example) · [容器部署 / Docker Compose](compose.aielts.yaml) · [小 A 上下文 / Tutor context](docs/aielts-tutor-context.md)

## 小 A 和口语练习 / Tutor and speaking practice

小 A 使用 [OpenAI Go SDK](https://github.com/openai/openai-go) 调用当前选定的模型。ReAct 循环把查询所需的学习记录或明确请求的 AT 余额、交易摘要发送给该模型。每轮查询与重试合计最多 10 次。生成和批改仍由单独授权的 Workflow 执行。

Little A uses the [OpenAI Go SDK](https://github.com/openai/openai-go) with the selected provider. The ReAct loop sends relevant study results or explicitly requested AT balance and transaction summaries to that provider. A turn allows up to ten tool attempts including retries. Generation and grading use separately approved workflows.

浏览器负责语音识别，部分浏览器会使用在线服务。运行 `npm run speech:install` 安装 [HuBERT INT8](https://huggingface.co/ron-jo/hubert-base-phoneme-en-onnx) 和 [CMUdict](https://github.com/cmusphinx/cmudict)，即可在浏览器中估算英语发音。结果仅供练习参考。

Browser speech recognition may use an online service. Run `npm run speech:install` to install HuBERT INT8 and CMUdict for in-browser pronunciation estimates. These estimates are for practice only.

## 开源基础 / Upstream project

aIELTS 基于 [Engram](https://github.com/bestnite/engram) 开发，保留上游版权和 [AGPL-3.0 许可证](LICENSE)。

aIELTS builds on [Engram](https://github.com/bestnite/engram) and retains the upstream copyright notices and [AGPL-3.0 license](LICENSE).
