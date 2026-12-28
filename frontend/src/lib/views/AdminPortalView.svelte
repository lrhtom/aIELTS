<script lang="ts">
  import { entry } from '../i18n/entry';
  import PlatformConsole from '../components/site/PlatformConsole.svelte';
  import {
    Activity, BarChart3, ChevronRight, ExternalLink, Languages, MessageSquareWarning,
    Network, PanelLeft, Shield, ShieldBan, Users,
  } from '@lucide/svelte';
  import { authStore } from '../auth';
  import { ensureCatalog, localeStore, setLocale } from '../i18n';
  import { setLanguageInURL } from '../i18n/url';
  import { siteText as s } from '../i18n/site';
  import { navigate, routeStore } from '../router';
  import PortalSwitcher from '../components/shell/PortalSwitcher.svelte';
  import SidebarAccountBar from '../components/shell/SidebarAccountBar.svelte';
  import Mark from './teacher/Mark.svelte';
  import '../components/site/site.css';
  import './teacher/teacher.css';

  type AdminSection = 'users' | 'ips' | 'feedback' | 'routes' | 'usage' | 'health';
  const sections: { id: AdminSection; zh: string; en: string; href: string; icon: typeof Users }[] = [
    { id: 'users', zh: '用户与角色', en: 'Users & Roles', href: '/admin-portal/users', icon: Users },
    { id: 'ips', zh: 'IP 封禁', en: 'IP Bans', href: '/admin-portal/ips', icon: ShieldBan },
    { id: 'feedback', zh: '反馈与问卷', en: 'Feedback & Surveys', href: '/admin-portal/feedback', icon: MessageSquareWarning },
    { id: 'usage', zh: '运营与用量', en: 'Usage & Analytics', href: '/admin-portal/usage', icon: BarChart3 },
    { id: 'routes', zh: '路由清单', en: 'Routes', href: '/admin-portal/routes', icon: Network },
    { id: 'health', zh: '服务健康', en: 'Service Health', href: '/admin-portal/health', icon: Activity },
  ];

  let collapsed = $state(false);
  let drawer = $state(false);
  let feedEl = $state<HTMLDivElement | null>(null);

  $effect(() => {
    void $routeStore.path;
    feedEl?.scrollTo({ top: 0 });
  });
  const isZh = $derived($localeStore.startsWith('zh'));
  const activeSection = $derived.by<AdminSection>(() => {
    const p = $routeStore.path;
    if (p.includes('/ips')) return 'ips';
    if (p.includes('/feedback')) return 'feedback';
    if (p.includes('/usage')) return 'usage';
    if (p.includes('/routes')) return 'routes';
    if (p.includes('/health')) return 'health';
    return 'users';
  });
  const sectionLabel = $derived(sections.find((x) => x.id === activeSection)!);

  async function changeLanguage() {
    const lang = $localeStore.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!$authStore.authenticated) setLanguageInURL(lang);
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer = !drawer;
    else collapsed = !collapsed;
  }
</script>

<svelte:head><title>{isZh ? '平台管理端' : 'Admin Portal'} · aIELTS</title></svelte:head>

<div class="teacher-app" class:collapsed class:drawer>
  {#if drawer}<button class="shade" aria-label="Close" onclick={() => (drawer = false)}></button>{/if}
  <aside class="rail">
    <div class="rail-top">
      <a href="/admin-portal"><Mark /><b>{isZh ? '管理端' : 'Admin'}</b></a>
      <button class="icon" aria-label="Menu" onclick={toggleMenu}><PanelLeft /></button>
    </div>
    <nav class="rail-scroll" aria-label={isZh ? '管理端导航' : 'Admin portal navigation'}>
      <h3>{isZh ? '平台运维' : 'Platform'}</h3>
      {#each sections as sec}
        {@const Icon = sec.icon}
        <a
          class="rail-item"
          class:active={activeSection === sec.id}
          href={sec.href}
          aria-current={activeSection === sec.id ? 'page' : undefined}
          onclick={(e) => { e.preventDefault(); drawer = false; navigate(sec.href); }}
        >
          <Icon /><span>{isZh ? sec.zh : sec.en}</span>
        </a>
      {/each}
      {#if $authStore.user?.role === 'admin'}
        <a href="/admin/registration" class="rail-item"><Shield /><span>{$entry.invites}</span></a>
        <a href="/admin/users" class="rail-item"><Shield /><span>/admin/users</span><ExternalLink size={13} /></a>
        <a href="/admin/health" class="rail-item"><Activity /><span>/admin/health</span><ExternalLink size={13} /></a>
      {/if}
    </nav>
    <SidebarAccountBar
      role="admin"
      displayName={$authStore.user?.username ?? $entry.admin}
      balance={0}
      showBalance={false}
      profileHref="/admin-portal/users"
    />
    <div style="padding:4px 6px 12px;font-size:11.5px;color:#667085;">
      {$s.consoleSubtitle}
    </div>
  </aside>

  <main class="desk">
    <header class="desk-top">
      <button class="icon open-menu" aria-label="Menu" onclick={toggleMenu}><PanelLeft /></button>
      <span class="teacher-name">{isZh ? '管理端' : 'Admin Portal'}</span>
      <ChevronRight class="divider" />
      <span class="topic">{isZh ? sectionLabel.zh : sectionLabel.en}</span>
      <div class="top-actions">
        <PortalSwitcher current="admin" />
        <button class="icon" aria-label="Language" onclick={changeLanguage}><Languages /></button>
      </div>
    </header>

    <div class="feed" bind:this={feedEl}>
      <section class="site-page">
        {#if !$authStore.initialized || $authStore.loading}
          <div class="site-empty" role="status">{$s.loading}</div>
        {:else if $authStore.authenticated && $authStore.user?.role === 'admin'}
          {#key $authStore.user.id + activeSection}
            <PlatformConsole section={activeSection} owner={$authStore.user.id} />
          {/key}
        {:else if !$authStore.authenticated && !$authStore.user && !$authStore.error}
          {#key activeSection}
            <PlatformConsole section={activeSection} owner={null} />
          {/key}
        {:else}
          <div class="site-alert error" role="alert"><strong>{$s.accessDenied}</strong> · {$s.accessDeniedDesc}</div>
        {/if}
      </section>
    </div>
  </main>
</div>
