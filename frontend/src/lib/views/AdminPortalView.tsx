import * as View from '../react/view';
import { entry } from '../i18n/entry';
import PlatformConsole from '../components/site/PlatformConsole';
import {
  Activity,
  BarChart3,
  ChevronRight,
  ExternalLink,
  Languages,
  MessageSquareWarning,
  Network,
  PanelLeft,
  Shield,
  ShieldBan,
  Users,
} from 'lucide-react';
import { authStore } from '../auth';
import { ensureCatalog, localeStore, setLocale } from '../i18n';
import { setLanguageInURL } from '../i18n/url';
import { siteText as s } from '../i18n/site';
import { navigate, routeStore } from '../router';
import PortalSwitcher from '../components/shell/PortalSwitcher';
import SidebarAccountBar from '../components/shell/SidebarAccountBar';
import Mark from './teacher/Mark';
import '../components/site/site.css';
import './teacher/teacher.css';

type AdminSection = 'users' | 'ips' | 'feedback' | 'routes' | 'usage' | 'health';
type ViewProps = {};
const AdminPortalView = View.component<ViewProps>(function AdminPortalView(__input) {
  const sections: { id: AdminSection; zh: string; en: string; href: string; icon: typeof Users }[] = [
    { id: 'users', zh: '用户与角色', en: 'Users & Roles', href: '/admin-portal/users', icon: Users },
    { id: 'ips', zh: 'IP 封禁', en: 'IP Bans', href: '/admin-portal/ips', icon: ShieldBan },
    {
      id: 'feedback',
      zh: '反馈与问卷',
      en: 'Feedback & Surveys',
      href: '/admin-portal/feedback',
      icon: MessageSquareWarning,
    },
    { id: 'usage', zh: '运营与用量', en: 'Usage & Analytics', href: '/admin-portal/usage', icon: BarChart3 },
    { id: 'routes', zh: '路由清单', en: 'Routes', href: '/admin-portal/routes', icon: Network },
    { id: 'health', zh: '服务健康', en: 'Service Health', href: '/admin-portal/health', icon: Activity },
  ];

  const collapsed = View.state(false);
  const drawer = View.state(false);
  const feedEl = View.state<HTMLDivElement | null>(null);

  View.watch(() => {
    void routeStore.value.path;
    feedEl.value?.scrollTo({ top: 0 });
  });
  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const activeSection = View.computed<AdminSection>(() => {
    const p = routeStore.value.path;
    if (p.includes('/ips')) return 'ips';
    if (p.includes('/feedback')) return 'feedback';
    if (p.includes('/usage')) return 'usage';
    if (p.includes('/routes')) return 'routes';
    if (p.includes('/health')) return 'health';
    return 'users';
  });
  const sectionLabel = View.computed(() => sections.find((x) => x.id === activeSection.value)!);

  async function changeLanguage() {
    const lang = localeStore.value.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!authStore.value.authenticated) setLanguageInURL(lang);
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer.value = !drawer.value;
    else collapsed.value = !collapsed.value;
  }
  return () => (
    <>
      {
        <title>
          {View.text(
            <>
              {isZh.value ? '平台管理端' : 'Admin Portal'}
              {' · aIELTS'}
            </>,
          )}
        </title>
      }
      <div className={View.classes('teacher-app', collapsed.value && 'collapsed', drawer.value && 'drawer')}>
        {drawer.value ? <button aria-label="Close" onClick={() => (drawer.value = false)} className="shade" /> : null}
        <aside className="rail">
          <div className="rail-top">
            <a href="/admin-portal">
              <Mark />
              <b>{isZh.value ? '管理端' : 'Admin'}</b>
            </a>
            <button aria-label="Menu" onClick={toggleMenu} className="icon">
              <PanelLeft />
            </button>
          </div>
          <nav aria-label={isZh.value ? '管理端导航' : 'Admin portal navigation'} className="rail-scroll">
            <h3>{isZh.value ? '平台运维' : 'Platform'}</h3>
            {View.items(sections).map((sec, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {(() => {
                  const Icon = sec.icon;
                  return (
                    <a
                      href={sec.href}
                      aria-current={activeSection.value === sec.id ? 'page' : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        drawer.value = false;
                        navigate(sec.href);
                      }}
                      className={View.classes('rail-item', activeSection.value === sec.id && 'active')}
                    >
                      <Icon />
                      <span>{isZh.value ? sec.zh : sec.en}</span>
                    </a>
                  );
                })()}
              </View.Fragment>
            ))}
            {authStore.value.user?.role === 'admin' ? (
              <>
                <a href="/admin/registration" className="rail-item">
                  <Shield />
                  <span>{entry.value.invites}</span>
                </a>
                <a href="/admin/users" className="rail-item">
                  <Shield />
                  <span>{'/admin/users'}</span>
                  <ExternalLink size={13} />
                </a>
                <a href="/admin/health" className="rail-item">
                  <Activity />
                  <span>{'/admin/health'}</span>
                  <ExternalLink size={13} />
                </a>
              </>
            ) : null}
          </nav>
          <SidebarAccountBar
            role="admin"
            displayName={authStore.value.user?.username ?? entry.value.admin}
            balance={0}
            showBalance={false}
            profileHref="/admin-portal/users"
          />
          <div style={View.style('padding:4px 6px 12px;font-size:11.5px;color:#667085;')}>
            {s.value.consoleSubtitle}
          </div>
        </aside>
        <main className="desk">
          <header className="desk-top">
            <button aria-label="Menu" onClick={toggleMenu} className="icon open-menu">
              <PanelLeft />
            </button>
            <span className="teacher-name">{isZh.value ? '管理端' : 'Admin Portal'}</span>
            <ChevronRight className="divider" />
            <span className="topic">{isZh.value ? sectionLabel.value.zh : sectionLabel.value.en}</span>
            <div className="top-actions">
              <PortalSwitcher current="admin" />
              <button aria-label="Language" onClick={changeLanguage} className="icon">
                <Languages />
              </button>
            </div>
          </header>
          <div
            className="feed"
            ref={View.refFor(__input, 'feedEl', (__node) => {
              feedEl.value = __node;
            })}
          >
            <section className="site-page">
              {!authStore.value.initialized || authStore.value.loading ? (
                <div role="status" className="site-empty">
                  {s.value.loading}
                </div>
              ) : (
                <>
                  {authStore.value.authenticated && authStore.value.user?.role === 'admin' ? (
                    <View.Fragment key={View.keyFor(authStore.value.user.id + activeSection.value)}>
                      {<PlatformConsole section={activeSection.value} owner={authStore.value.user.id} />}
                    </View.Fragment>
                  ) : (
                    <>
                      {!authStore.value.authenticated && !authStore.value.user && !authStore.value.error ? (
                        <View.Fragment key={View.keyFor(activeSection.value)}>
                          {<PlatformConsole section={activeSection.value} owner={null} />}
                        </View.Fragment>
                      ) : (
                        <div role="alert" className="site-alert error">
                          <strong>{s.value.accessDenied}</strong>
                          {' · '}
                          {s.value.accessDeniedDesc}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          </div>
        </main>
      </div>
    </>
  );
});
export default AdminPortalView;
