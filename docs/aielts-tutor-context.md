# 小 A 老师的上下文管理 / Tutor context

## 用量与窗口 / Token budget

上下文窗口共 256,000 tokens。每次生成预留最多 100,000 tokens，输入最多 156,000 tokens，包含系统指令、工具描述、当前问题和历史记录。进度条显示最近一轮的用量，优先采用服务商返回的数字。服务商没有返回用量时使用本地估算。模型本身可能有更低的限制。

The 256,000-token window reserves up to 100,000 tokens for generation. The remaining 156,000 cover instructions, tool definitions, the current question and history. The meter uses the latest turn's reported usage when available and a local estimate otherwise. Individual models may impose lower limits.

## 历史记录 / History

服务端按用户和会话隔离上下文。发送前保留当前问题，从最近的完整问答往前选取。超出预算的旧消息不会随本次请求发送。窗口只保留用户问题和最终答复。

The server scopes history to the account and conversation. It keeps the new question and selects the most recent complete question and answer pairs that fit. Older pairs are omitted from the request. Only questions and final replies enter the conversation window.

## 任务与重试 / Actions and retries

查询结果交由模型整理。前端展示读取、编辑和批改等步骤。生成练习和批改走 Workflow，服务端检查授权及额度。可恢复的失败最多重试 10 次。授权失效或结果不明确时，先核对状态，避免重复写入或扣费。

The model receives query results and composes a reply. Progress events identify the current action. Practice generation and grading use workflows with server-side authorization and budget checks. Recoverable failures allow up to ten retries. An expired authorization or uncertain outcome requires a state check before another write or charge.

[窗口管理 / Window](../internal/ielts/tutor_context.go) · [生成限制 / Generation](../internal/ielts/model.go) · [重试 / Retries](../internal/web/tutor_retry.go)
