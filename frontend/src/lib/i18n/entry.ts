import { derived } from '../react/store';
import { localeStore } from './index';

const zh = {
  student: '学生', teacher: '教师', admin: '管理员', chooseRole: '选择账号身份',
  wrongRole: '账号与所选身份不符，请切换身份后登录。', invites: '注册与邀请',
  inviteCode: '邀请码', inviteHint: '请填写管理员签发的对应身份邀请码或邀请链接。',
  invalidInvite: '请检查邀请是否有效、身份是否匹配，以及是否需要填写指定邮箱。',
  title: '登录 aIELTS', forgot: '忘记密码？', identifier: '用户名或邮箱',
  reset: '输入用户名或邮箱。若账号绑定了邮箱，我们会向该邮箱发送一次性重置链接。',
  optional: '选填', hint: '不填邮箱也能注册。绑定邮箱后才能通过邮件找回密码。',
  noMail: '邮件服务尚未配置。', skip: '可先留空，注册后再绑定。',
  code: '邮箱验证码', send: '发送验证码', sending: '发送中…', sent: '验证码已发送，10 分钟内有效。',
  invalid: '验证码有误或已过期，请检查用户名和邮箱，或重新获取。',
  failed: '邮件未能送达，请稍后重试。', setup: '创建首个管理员',
  show: '显示密码', hide: '隐藏密码', minimum: '至少 8 位，请避免使用常见密码。',
  signOut: '退出登录', signIn: '登录', signUp: '注册', home: '返回主页',
};
const en: typeof zh = {
  student: 'Student', teacher: 'Teacher', admin: 'Admin', chooseRole: 'Account type',
  wrongRole: 'Choose the role assigned to your account.', invites: 'Registration and invites',
  inviteCode: 'Invitation code', inviteHint: 'Enter the matching invitation code or link from your administrator.',
  invalidInvite: 'Check the invitation, selected role and required email address.',
  title: 'Sign in to aIELTS', forgot: 'Forgot password?', identifier: 'Username or email',
  reset: 'Enter your username or email. If a mailbox is linked, we’ll send it a one-time reset link.',
  optional: 'Optional', hint: 'Email is optional. Link one to recover your password by email.',
  noMail: 'Email delivery is not configured.', skip: 'Leave this field blank and link an email later.',
  code: 'Email verification code', send: 'Send code', sending: 'Sending…', sent: 'Code sent. It expires in 10 minutes.',
  invalid: 'Invalid or expired code. Check your username and email or request another code.',
  failed: 'Delivery failed. Please try again later.', setup: 'Create the first administrator',
  show: 'Show password', hide: 'Hide password', minimum: 'Use at least 8 characters. Avoid common passwords.',
  signOut: 'Sign out', signIn: 'Sign in', signUp: 'Register', home: 'Back to home',
};
export const entry = derived(localeStore, locale => locale.startsWith('zh') ? zh : en);
