# 小 A 老师的上下文管理 / Tutor context

## 用量与窗口 / Token budget

上下文窗口共 256,000 tokens。每次生成预留最多 100,000 tokens，输入最多 156,000 tokens，包含系统指令、工具描述、当前问题和历史记录。进度条显示最近一轮的用量，优先采用服务商返回的数字。服务商没有返回用量时使用本地估算。模型本身可能有更低的限制。

The 256,000-token window reserves up to 100,000 tokens for generation. The remaining 156,000 cover instructions, tool definitions, the current question and history. The meter uses the latest turn's reported usage when available and a local estimate otherwise. Individual models may impose lower limits.

## 模考额度 / Mock exam allowance

小 A 的账号额度按最近 24 小时滚动计算。并行出题时，服务端为缺失部分一次性预留输入用量，将剩余额度均分给各段输出。单次输出上限仍为 100,000 tokens。为避免生成残缺试题，每段需要至少 4,096 tokens 的输出空间。整批预留未通过时不发送请求，也不增加请求次数。收到用量后按实际数值结算，结果不明时保留该段预留。账号额度与模型服务商余额分开提示。

The tutor uses a rolling 24-hour account allowance. The server reserves the inputs for all missing parts in one operation and divides the remaining output budget between them. Each request is capped at 100,000 output tokens. Each exam unit needs room for at least 4,096 output tokens to reduce the risk of truncated material. If admission fails, no request is sent or counted. Reported usage replaces the reservation. Uncertain calls retain their reservation. The task view distinguishes account limits from provider credit.

## 历史记录 / History

服务端按账号和会话隔离上下文，优先保留当前问题和最近的完整问答。输入或工具结果占用更多空间时，系统自动摘录移出窗口的旧问答，优先保留最早的目标和近期结论。摘要最多保留 16 组摘录，预算为 3,200 tokens，计入输入上限。空间不足时本轮省略摘要。摘录在本地完成，无需额外调用模型。

History is scoped to the account and conversation. The current question and recent complete turns take priority. When messages or tool results need space, the server extracts the initial goal and recent outcomes from older turns. Up to 16 excerpts share a 3,200-token budget within the input limit. A request can omit the summary if space runs out. Extraction requires no extra model call.

摘要仅来自用户提问和最终答复，不包含原始工具结果或授权凭证。历史内容不能授权新的操作。

Only user questions and final answers enter the summary. It excludes raw tool results and approval credentials. Historical text cannot authorize new actions.

## 任务与重试 / Actions and retries

同一轮可包含查询、修改学习数据和付费任务。服务端逐项检查权限和额度，查询结果交给模型整理。前端展示各步进度。学习数据写入校验版本并记录操作回执，生成和批改走 Workflow。

A turn can combine queries, study edits and paid tasks. The server checks each action's permissions and budget. The model interprets query results and the browser shows progress. Study edits use revision checks and receipts. Generation and grading use workflows.

出题工具 `practice.generate_paper` 支持单段、单科、听读两科和四科模考。听读同时生成时，4 段听力和 3 篇阅读并行请求，全部返回后按考试顺序解析。可安全重试时只补缺失部分。可恢复的失败最多重试 10 次。若网关中断，页面查询原任务的状态。结果不明时暂停重复提交，避免重复扣费。

The `practice.generate_paper` tool supports one section, one subject, both listening and reading, or a full mock exam. Four listening and three reading requests can run concurrently. Parsing starts once all requests settle and follows exam order. Safe retries request only missing parts. Recoverable failures allow up to ten retries. After a gateway interruption the browser checks the original job. An unknown outcome blocks automatic resubmission to prevent duplicate charges.

[摘要 / Summary](../internal/ielts/tutor_summary.go) · [分段出题 / Paper generation](../internal/ielts/paper_batch.go) · [窗口管理 / Window](../internal/ielts/tutor_context.go) · [生成限制 / Generation](../internal/ielts/model.go) · [重试 / Retries](../internal/web/tutor_retry.go)
