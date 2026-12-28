<script lang="ts">
  import { ArrowRight, Bookmark, BookOpen, Check, ChevronRight, CirclePlay, Clock3,
    Copy, Headphones, Layers, Mic, PenLine, Search, Star, Timer, Trash2 } from '@lucide/svelte';
  import { teacherText as t } from '../../i18n/teacher';
  import { localeStore } from '../../i18n';
  import { bankEntries, skills, type Entry, type Study, type Skill } from './study';
  import { currentPart } from './exams';

  let { page, study = $bindable(), open, goto }: {
    page: 'hub' | 'collection' | 'insights';
    study: Study;
    open: (entry: Entry, copy: boolean) => void;
    goto: (destination: Skill | 'mock' | 'collection') => void;
  } = $props();

  const icons = { reading: BookOpen, writing: PenLine, speaking: Mic, listening: Headphones };
  const tabs = ['all', 'favorites', 'templates', 'history'] as const;
  let active = $state<typeof tabs[number]>('all');
  let category = $state<Skill | 'all'>('all');
  let search = $state('');
  const entries = $derived(bankEntries(study));
  const finished = $derived(entries.filter(entry => !!entry.attempt.feedback));
  const objective = $derived(finished.filter(entry => entry.attempt.exercise.choices));
  const correct = $derived(objective.filter(entry => entry.attempt.feedback === 'correct').length);
  const examCount = $derived(study.exams.filter(exam => !currentPart(exam)).length);
  const writingCount = $derived(entries.filter(item => item.skill === 'writing')
    .reduce((total, item) => total + (item.attempt.response.match(/\S+/g)?.length ?? 0), 0));

  function status(entry: Entry) {
    if (entry.attempt.feedback) return $t.complete;
    return entry.attempt.response ? $t.inProgress : $t.notStarted;
  }

  const filtered = $derived(entries.filter(({ skill, attempt }) => {
    if (category !== 'all' && skill !== category) return false;
    if (active === 'favorites' && !attempt.favorite) return false;
    if (active === 'templates' && !attempt.template) return false;
    if (active === 'history' && !attempt.response && !attempt.feedback) return false;
    const text = [attempt.exercise.prompt, attempt.topic, $t[skill]].join(' ').toLowerCase();
    return text.includes(search.toLowerCase().trim());
  }));
</script>

<section class="study-page hub-page">
  <h1>{$t[page]}</h1>
  {#if page === 'hub'}
    <button class="exam-link" onclick={() => goto('mock')}>
      <span class="emblem"><Timer /></span>
      <span><b>{$t.mock}</b><small>{$t.examSample} · {$t.localTimer}</small></span>
      <ArrowRight />
    </button>
    <h2>{$t.practice}</h2>
    <div class="subjects">
      {#each skills as skill}
        {@const Icon = icons[skill]}
        {@const item = study.practice[skill]}
        <button onclick={() => goto(skill)}>
          <Icon /><b>{$t[skill]}</b>
          <small>{status({ skill, attempt: item })}</small>
          <p lang="en">{item.exercise.prompt}</p>
        </button>
      {/each}
    </div>
    <div class="section-title">
      <h2>{$t.collection}</h2>
      <button onclick={() => goto('collection')}>{$t.all} ({entries.length}) <ChevronRight /></button>
    </div>
    {#each entries.slice(0, 3) as entry (entry.attempt.id)}
      <button class="compact" onclick={() => open(entry, false)}>
        <span>{$t[entry.skill]}</span><p>{entry.attempt.exercise.prompt}</p><ChevronRight />
      </button>
    {/each}
  {:else if page === 'insights'}
    <p class="muted">{$t.reviewScope}</p>
    <div class="metrics">
      <div>{$t.countDone}<b>{finished.length}</b></div>
      <div title={$t.answerScope}>{$t.countRight}<b>{objective.length ? correct + ' / ' + objective.length : '—'}</b></div>
      <div>{$t.countExams}<b>{examCount}</b></div>
    </div>
    <p class="muted">{$t.answerScope}</p>
    <h2>{$t.recentWork}</h2>
    {#each skills as skill}
      {@const Icon = icons[skill]}
      {@const total = entries.filter(entry => entry.skill === skill).length}
      {@const done = finished.filter(entry => entry.skill === skill).length}
      <button class="compact" onclick={() => goto(skill)}>
        <Icon />{$t[skill]}<progress aria-label={$t[skill]} max={total} value={done}></progress>
        <span>{done} / {total}</span><ChevronRight />
      </button>
    {/each}
    <div class="compact">{$t.wordsWritten}<b>{writingCount}</b></div>
    <div class="compact">{$t.wordList}<b>{study.words.length}</b></div>
    <button class="stroke" onclick={() => goto('collection')}><Layers />{$t.collection}</button>
  {:else}
    <div class="filters">
      <label><Search /><input type="search" placeholder={$t.filter} aria-label={$t.filter} bind:value={search}/></label>
      <select aria-label={$t.category} bind:value={category}>
        <option value="all">{$t.practiceSkills}</option>
        {#each skills as skill}<option value={skill}>{$t[skill]}</option>{/each}
      </select>
    </div>
    <div class="tabs">
      {#each tabs as tab}
        <button aria-pressed={active === tab} onclick={() => active = tab}>{$t[tab]}</button>
      {/each}
    </div>
    <div class="meta">{$t.localBank} · {filtered.length}</div>
    {#each filtered as entry (entry.attempt.id)}
      {@const item = entry.attempt}
      {@const Icon = icons[entry.skill]}
      {@const isActive = study.practice[entry.skill].id === item.id}
      <article>
        <header>
          <Icon /><strong>{$t[entry.skill]}</strong>
          <span>{item.generated ? 'Workflow' : $t.bank}</span>
          <time>{new Date(item.created).toLocaleDateString($localeStore)}</time>
          <button class="icon" class:fav={item.favorite} aria-pressed={!!item.favorite}
            aria-label={item.favorite ? $t.unstar : $t.star} title={item.favorite ? $t.unstar : $t.star}
            onclick={() => item.favorite = item.favorite ? 0 : Date.now()}>
            <Star fill={item.favorite ? 'currentColor' : 'none'} />
          </button>
          <button class="icon" class:blue={item.template} aria-pressed={item.template}
            aria-label={item.template ? $t.unpin : $t.pin} title={item.template ? $t.unpin : $t.pin}
            onclick={() => item.template = !item.template}>
            <Bookmark fill={item.template ? 'currentColor' : 'none'} />
          </button>
          {#if !isActive}
            <button class="icon" aria-label={$t.remove} title={$t.remove} onclick={() => {
              if (confirm($t.confirm)) study.archive = study.archive.filter(row => row.attempt.id !== item.id);
            }}><Trash2 /></button>
          {/if}
        </header>
        <p>{item.exercise.prompt}</p>
        <footer>
          <span class:completed={!!item.feedback}>
            {#if item.feedback}<Check />{:else}<Clock3 />{/if}{status(entry)}
          </span>
          {#if item.template || item.feedback}
            <button class="stroke" onclick={() => open(entry, true)}><Copy />{item.template ? $t.copyTemplate : $t.reset}</button>
          {/if}
          <button class="stroke" onclick={() => open(entry, false)}>
            {#if item.feedback}{$t.view}{:else if item.response}{$t.resume}{:else}{$t.launch}{/if}<CirclePlay />
          </button>
        </footer>
      </article>
    {:else}
      <div class="empty">
        <p>{$t.emptyFilters}</p>
        <button class="stroke" onclick={() => { search = ''; category = 'all'; active = 'all'; }}>{$t.clearFilters}</button>
      </div>
    {/each}
  {/if}
</section>

<style>
  h2 { margin: 30px 0 14px; font-size: 17px; font-weight: 650; }
  button { text-align: left; }
  .exam-link, .compact, .subjects button, .section-title, .section-title button, .tabs, .filters, header, footer, footer span {
    display: flex; align-items: center; gap: 10px;
  }
  .exam-link { width: 100%; gap: 16px; padding: 20px 22px; border-radius: 16px; color: #194d9e; background: #eff5ff; }
  .exam-link b { font-size: 19px; }
  .exam-link small { display: block; color: #4e6895; }
  .emblem { display: grid; place-items: center; color: white; background: #2867e6; border-radius: 14px; width: 46px; height: 46px; }
  .emblem :global(svg.lucide) { width: 26px; height: 26px; }
  .exam-link :global(svg:last-child), .compact b, .subjects small, header time, .section-title button { margin-left: auto; }
  .subjects { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .subjects button { flex-wrap: wrap; border: 1px solid var(--line); border-radius: 14px; padding: 18px; }
  .subjects :global(svg), .compact span, .section-title button, header > :global(svg) { color: var(--blue); }
  .subjects small, .subjects p, .meta, header span, header time, footer span { color: var(--sub); font-size: 13px; }
  .subjects p { flex: 0 0 100%; display: -webkit-box; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .compact { width: 100%; padding: 15px 0; border-top: 1px solid var(--line); font-size: 14px; }
  .compact p { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .compact span { flex: none; }
  .section-title { margin: 28px 0 12px; }
  .section-title h2 { margin: 0; }
  .metrics { display: grid; grid-template-columns: repeat(3,1fr); margin: 18px 0 10px; padding: 18px; background: #f5f8fd; border-radius: 14px; font-size: 13px; }
  .metrics b { display: block; font-size: 24px; font-variant-numeric: tabular-nums; }
  progress { flex: 1; min-width: 0; height: 7px; accent-color: var(--blue); margin-inline: 14px; }
  .filters label { position: relative; flex: 1; }
  .filters label :global(svg) { position: absolute; left: 13px; top: 14px; color: var(--sub); }
  .filters label input[type=search] { padding-left: 40px !important; }
  .filters select { border: 1px solid #dce0e5; border-radius: 10px; padding: 10px; background: white; }
  .tabs { gap: 22px; margin: 14px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  .tabs button { padding: 10px 0; border-bottom: 2px solid transparent; font-size: 14px; }
  .tabs [aria-pressed=true] { border-color: var(--blue); color: var(--blue); font-weight: 600; }
  article { padding: 16px 20px; margin: 12px 0; border: 1px solid var(--line); border-radius: 15px; }
  article p { line-height: 1.7; padding: 12px 0 18px; }
  header { gap: 7px; }
  .fav { color: #d49217; }
  footer { flex-wrap: wrap; gap: 7px; }
  footer span { margin-right: auto; gap: 5px; }
  footer button:last-child { color: var(--blue); }
  .completed { color: #14734f; }
  .empty { display: grid; gap: 16px; justify-items: center; padding: 48px 0; }
  button.compact:hover, .subjects button:hover, .exam-link:hover { background: #f6f8fc; }
  @media (max-width: 570px) {
    .subjects { grid-template-columns: 1fr; }
    .filters { flex-wrap: wrap; }
    .tabs { gap: 14px; }
    article { padding: 12px; }
    header { gap: 3px; }
    header span { display: none; }
    footer span { width: 100%; }
    .metrics { padding: 12px; gap: 8px; }
    .metrics b { font-size: 20px; }
  }
</style>
