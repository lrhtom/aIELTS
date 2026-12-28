<script lang="ts">
  import { ArrowRight, BookOpen, ChevronRight, Headphones, LibraryBig, Mic, PenLine, Timer } from '@lucide/svelte';
  import { siteText as s } from '../../i18n/site';
  import { navigate } from '../../router';
  import { links, type SitePage } from '../../site/navigation';
  import { bankEntries, skills, type Study } from '../teacher/study';

  let {
    study,
    goto,
  }: {
    study: Study;
    goto: (page: SitePage) => void;
  } = $props();

  const icons = { reading: BookOpen, writing: PenLine, speaking: Mic, listening: Headphones };
  const entries = $derived(bankEntries(study));
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <h1>{$s.hub}</h1>
      <p>{$s.wfNote}</p>
    </div>
    <button class="site-btn" onclick={() => goto('collection')}><LibraryBig size={15} />{$s.collection} ({entries.length})</button>
  </div>

  <button class="mock-banner" onclick={() => goto('mock')}>
    <span class="emblem"><Timer size={22} /></span>
    <span class="mock-copy">
      <strong>{$s.mock}</strong>
      <small>{$s.mockSubtitle}</small>
    </span>
    <ArrowRight size={18} />
  </button>

  <div class="site-section">
    <h2>{$s.groupPractice}</h2>
    <div class="site-grid-2">
      {#each skills as skill}
        {@const Icon = icons[skill]}
        {@const item = study.practice[skill]}
        <button class="subject-card" onclick={() => goto(skill)}>
          <div class="site-row" style="justify-content: space-between; width: 100%;">
            <span class="site-row"><Icon size={18} class="blue-ic" /><strong>{$s[skill]}</strong></span>
            <span class="site-pill" class:green={Boolean(item.feedback)}>
              {item.feedback ? $s.done : item.response ? $s.resumeAttempt : $s.open}
            </span>
          </div>
          <p>{item.exercise.prompt}</p>
        </button>
      {/each}
    </div>
  </div>

  <div class="site-section">
    <div class="site-row" style="justify-content: space-between; margin-bottom: 10px;">
      <h2 style="margin: 0;">{$s.collection}</h2>
      <button class="site-btn sm" onclick={() => goto('collection')}>{$s.tabAll}<ChevronRight size={14} /></button>
    </div>
    <div class="site-list">
      {#each entries.slice(0, 5) as entry (entry.attempt.id)}
        <button class="site-list-row row-btn" onclick={() => navigate(links[entry.skill])}>
          <span class="site-row">
            <span class="site-pill blue">{$s[entry.skill]}</span>
            <span class="prompt-clip">{entry.attempt.exercise.prompt}</span>
          </span>
          <ChevronRight size={15} />
        </button>
      {/each}
    </div>
  </div>
</section>

<style>
  .mock-banner {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 18px 20px;
    border: 1px solid #d2e1fb;
    background: #f4f8ff;
    color: #1b4b9c;
    border-radius: 14px;
    text-align: left;
    margin-bottom: 12px;
  }
  .mock-banner:hover { background: #eaf2ff; }
  .emblem { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 11px; background: #2563d9; color: #fff; flex: none; }
  .mock-copy { flex: 1; min-width: 0; }
  .mock-copy strong { display: block; font-size: 16px; font-weight: 650; }
  .mock-copy small { display: block; font-size: 13px; color: #47669b; }
  .subject-card {
    display: grid;
    gap: 10px;
    text-align: left;
    padding: 16px 18px;
    border: 1px solid #e7e8eb;
    border-radius: 12px;
    background: #fff;
  }
  .subject-card:hover { background: #f8fafc; border-color: #cbd7ed; }
  .subject-card strong { font-size: 15px; }
  .subject-card p {
    font-size: 13px;
    color: #667085;
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .subject-card :global(.blue-ic) { color: #2563d9; }
  .row-btn { width: 100%; text-align: left; }
  .row-btn:hover { background: #fafbfc; }
  .prompt-clip { max-width: 60ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
</style>
