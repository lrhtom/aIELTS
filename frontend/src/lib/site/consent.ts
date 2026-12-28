// Keep consent local to this browser tab and this signed-in account.
let consentFor: string | undefined;

export function allowModelRequest(account: string | undefined): boolean {
  if (!account || consentFor === account) return true;
  const zh = document.documentElement.lang.startsWith('zh');
  if (!window.confirm(zh
    ? '生成和批改会将本次所需的题目、作答或附图发给已配置的模型服务。请勿提交隐私信息。允许此账号在本标签页继续吗？'
    : 'Generation and assessment send relevant questions, answers or images to the configured model provider. Avoid sensitive content. Allow for this account in this tab?')) return false;
  consentFor = account;
  return true;
}
