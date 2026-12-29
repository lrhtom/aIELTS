import WebsiteView from '../views/WebsiteView';
import PracticeView from '../views/PracticeView';
import type { RouteDefinition } from './types';
import TeacherView from '../views/TeacherView';
import TeacherPortalView from '../views/TeacherPortalView';
import AdminPortalView from '../views/AdminPortalView';
import { links, EXTRA_SITE_ALIASES, isPracticePage } from '../site/navigation';
import SettingsView from '../views/SettingsView';
import LoginView from '../views/LoginView';
import TOTPLoginView from '../views/TOTPLoginView';
import RegisterView from '../views/RegisterView';
import SetupView from '../views/SetupView';
import SecurityView from '../views/SecurityView';
import AdminIndexView from '../views/admin/AdminIndexView';
import AdminHealthView from '../views/admin/AdminHealthView';
import AdminAuditView from '../views/admin/AdminAuditView';
import AdminUsersView from '../views/admin/AdminUsersView';
import AdminRegistrationView from '../views/admin/AdminRegistrationView';
import AdminSettingsView from '../views/admin/AdminSettingsView';
import AdminSMTPView from '../views/admin/AdminSMTPView';
import AdminOIDCView from '../views/admin/AdminOIDCView';
import AdminJobsView from '../views/admin/AdminJobsView';
import AdminI18nView from '../views/admin/AdminI18nView';
// Mail templates were merged into AdminSMTPView (the same page); only the legacy-path redirect view is left here.
import AdminMailMovedView from '../views/admin/AdminMailMovedView';
import ForgotPasswordView from '../views/ForgotPasswordView';
import ResetPasswordView from '../views/ResetPasswordView';
import EmailSettingsView from '../views/EmailSettingsView';
import VerifyEmailView from '../views/VerifyEmailView';
import ConfirmEmailChangeView from '../views/ConfirmEmailChangeView';
import UnsubscribeView from '../views/UnsubscribeView';

/**
 * Frontend skeleton route definition list
 */
export const routes: RouteDefinition[] = [
  ...Object.entries(links).map(([key, path]) => ({
    path, name: key === 'dashboard' ? 'home' : 'site-' + key, component: (isPracticePage(path) ? PracticeView : WebsiteView) as RouteDefinition['component']
  })),
  ...EXTRA_SITE_ALIASES.map((path, index) => ({
    path, name: 'site-alias-' + index, component: (isPracticePage(path) ? PracticeView : WebsiteView) as RouteDefinition['component']
  })),
  {
    path: '/teacher',
    name: 'teacher',
    component: TeacherView as unknown as RouteDefinition['component'],
  },
  ...['/teacher-portal', '/teacher-portal/classes', '/teacher-portal/resources', '/teacher-portal/assignments', '/teacher-portal/grading', '/teacher-portal/analytics'].map((path, idx) => ({
    path,
    name: idx === 0 ? 'teacher-portal' : 'teacher-portal-' + idx,
    component: TeacherPortalView as unknown as RouteDefinition['component'],
  })),
  ...['/admin-portal', '/admin-portal/users', '/admin-portal/ips', '/admin-portal/feedback', '/admin-portal/usage', '/admin-portal/routes', '/admin-portal/health', '/console'].map((path, idx) => ({
    path,
    name: idx === 0 ? 'admin-portal' : 'admin-portal-' + idx,
    component: AdminPortalView as unknown as RouteDefinition['component'],
  })),
  {
    path: '/settings',
    name: 'settings',
    component: SettingsView as unknown as RouteDefinition['component'],
  },
  {
    // Security: password change and two-factor auth. The server's GET /settings/security returns the app shell,
    // reads and writes go through /api/v1/settings/password and /api/v1/settings/totp*.
    path: '/settings/security',
    name: 'security-settings',
    component: SecurityView as unknown as RouteDefinition['component'],
  },
  {
    path: '/login',
    name: 'login',
    component: LoginView as unknown as RouteDefinition['component'],
  },
  {
    // Login step two (TOTP). The server has no GET route for /login/totp; the canonical path comes from NoRoute
    // falling back to the app shell (page-type GETs always fall back to the shell).
    // The protocol is GET /api/v1/auth/totp (query credential status) and POST /api/v1/auth/totp (submit the code).
    path: '/login/totp',
    name: 'totp-login',
    component: TOTPLoginView as unknown as RouteDefinition['component'],
  },
  {
    // Canonical paths for registration and first-admin setup. The server's GET /register and /setup are answered by the app shell,
    // and the write protocol is POST /api/v1/auth/register and POST /api/v1/auth/setup.
    path: '/register',
    name: 'register',
    component: RegisterView as unknown as RouteDefinition['component'],
  },
  {
    path: '/setup',
    name: 'setup',
    component: SetupView as unknown as RouteDefinition['component'],
  },
  {
    // Admin panel entry. The server's GET /admin has switched to the app shell (requireAdmin runs before the shell);
    // there is no overview page, so the frontend switches straight to user management.
    path: '/admin',
    name: 'admin-index',
    component: AdminIndexView as unknown as RouteDefinition['component'],
  },
  {
    // Admin panel health page. The server's GET /admin/health has switched to the app shell; readings come from /api/v1/admin/health.
    path: '/admin/health',
    name: 'admin-health',
    component: AdminHealthView as unknown as RouteDefinition['component'],
  },
  {
    // Admin panel audit search. The server's GET /admin/audit has switched to the app shell; searching goes through /api/v1/admin/audit.
    path: '/admin/audit',
    name: 'admin-audit',
    component: AdminAuditView as unknown as RouteDefinition['component'],
  },
  {
    // User management. The server's GET /admin/users has switched to the app shell; reads and writes go through /api/v1/admin/users*.
    path: '/admin/users',
    name: 'admin-users',
    component: AdminUsersView as unknown as RouteDefinition['component'],
  },
  {
    // Registration and invites. The server's GET /admin/registration has switched to the app shell; reads and writes go through /api/v1/admin/(registration|invites).
    path: '/admin/registration',
    name: 'admin-registration',
    component: AdminRegistrationView as unknown as RouteDefinition['component'],
  },
  {
    // System settings. The server's GET /admin/settings has switched to the app shell; reads and writes go through /api/v1/admin/settings.
    path: '/admin/settings',
    name: 'admin-settings',
    component: AdminSettingsView as unknown as RouteDefinition['component'],
  },
  {
    // Mail (SMTP). The server's GET /admin/smtp has switched to the app shell; reads, writes and tests go through /api/v1/admin/smtp*.
    path: '/admin/smtp',
    name: 'admin-smtp',
    component: AdminSMTPView as unknown as RouteDefinition['component'],
  },
  {
    // Identity and OIDC. The server's GET /admin/oidc has switched to the app shell; reads, writes, tests and unlinking go through /api/v1/admin/oidc*.
    path: '/admin/oidc',
    name: 'admin-oidc',
    component: AdminOIDCView as unknown as RouteDefinition['component'],
  },
  {
    // Jobs. The server's GET /admin/jobs has switched to the app shell; listing and cancellation go through /api/v1/admin/jobs*.
    path: '/admin/jobs',
    name: 'admin-jobs',
    component: AdminJobsView as unknown as RouteDefinition['component'],
  },
  {
    // Language pack completeness. The server's GET /admin/i18n has switched to the app shell; the report comes from /api/v1/admin/i18n.
    path: '/admin/i18n',
    name: 'admin-i18n',
    component: AdminI18nView as unknown as RouteDefinition['component'],
  },
{
    // Mail templates were merged into the "mail" page (the entry above); this one only exists so old links and bookmarks keep working:
    // it renders no content, it only swaps the address over (reads and writes still go through /api/v1/admin/mail-templates*).
    path: '/admin/mail-templates',
    name: 'admin-mail-templates-moved',
    component: AdminMailMovedView as unknown as RouteDefinition['component'],
  },
  {
    // Password reset request. The server's GET /forgot-password is answered by the app shell.
    // The protocol is POST /api/v1/auth/forgot-password; the response only contains the site-level mail_ready and does not reveal whether the account exists.
    path: '/forgot-password',
    name: 'forgot-password',
    component: ForgotPasswordView as unknown as RouteDefinition['component'],
  },
  {
    // Set a new password. The server's GET /reset-password is answered by the app shell; the token arrives in the email link's query string,
    // and the submission goes through POST /api/v1/auth/reset-password (one-time token, spent once used).
    path: '/reset-password',
    name: 'reset-password',
    component: ResetPasswordView as unknown as RouteDefinition['component'],
  },
  {
    // Account and email settings. The server's GET /settings/email has switched to the app shell; unauthenticated requests are redirected to the login page on the server.
    // Reading the email, changing it and resending verification go through /api/v1/settings/email and /api/v1/settings/verify-email.
    path: '/settings/email',
    name: 'email-settings',
    component: EmailSettingsView as unknown as RouteDefinition['component'],
  },
  {
    // Canonical path for the email verification result. The server's GET /verify-email returns the app shell,
    // the one-click link in the email points here; the view reads ?token= and then consumes it via POST /api/v1/auth/verify-email.
    path: '/verify-email',
    name: 'verify-email',
    component: VerifyEmailView as unknown as RouteDefinition['component'],
  },
  {
    // Canonical path for the email change confirmation result. The server's GET /confirm-email-change returns the app shell,
    // and the token is consumed via POST /api/v1/auth/confirm-email-change.
    path: '/confirm-email-change',
    name: 'confirm-email-change',
    component: ConfirmEmailChangeView as unknown as RouteDefinition['component'],
  },
  {
    // Canonical path for one-click unsubscribe. The server's GET /unsubscribe returns the app shell and issues
    // the pre-session double-submit cookie; the view reads ?token= and then reads/confirms it via GET/POST /api/v1/unsubscribe.
    path: '/unsubscribe',
    name: 'unsubscribe',
    component: UnsubscribeView as unknown as RouteDefinition['component'],
  },
];
