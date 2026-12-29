import {routeStore,navigate} from '../../router'
import {localeStore} from '../../i18n'
import {studentData} from '../../site/student'
import NoteToolbar from './pages/NoteToolbar'
import * as View from '../../react/view';
import './CommunityWorkshopPage.css';
import { Code2, Plus, Sparkles, Star, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { siteText as s } from '../../i18n/site';
import { runWorkshopGenerateWorkflow } from '../../site/workflows';
import SafeMarkdown from '../../components/site/SafeMarkdown';
import NoteStatus from './pages/NoteStatus';
import { findNotes, noteTags } from '../../site/markdownNotes';
import { noteText as notes } from '../../i18n/markdownNotes';
import SandboxPreview from '../../components/site/SandboxPreview';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, WorkflowRunMeta } from '../../site/types';
import { authStore } from '../../auth';
import CommunityPrompts from '../../components/site/CommunityPrompts';
type ViewProps = {
  initialTab?: 'prompts' | 'workshop' | 'notes';
  ext: ExtendedSiteState;
};
const CommunityWorkshopPage = View.component<ViewProps>(function CommunityWorkshopPage(__input) {
  const initialTab = View.prop(__input, 'initialTab', () => 'prompts' as const);
  const ext = View.prop(__input, 'ext');

  const tab = View.state<'prompts' | 'workshop' | 'notes'>(initialTab.value);

  View.watch(() => {
    tab.value = initialTab.value;
  });

  // Workshop state
  const wsTitle = View.state('');
  const wsDesc = View.state('');
  const selectedWsId = View.state('');
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');

  // Notes state
  const selectedNoteId = View.state('');
  const noteMode = View.state<'edit' | 'split' | 'preview'>('split');
  const newNoteTitle = View.state('');
  const newNoteTags = View.state('');
  const noteQuery = View.state('');
  const matches = View.computed(() => findNotes(ext.value.markdownNotes, noteQuery.value));

  const favorites=View.computed(()=>routeStore.value.path==='/creative-workshop/favorites')
 const projects=View.computed(()=>ext.value.workshopProjects.filter(item=>!favorites.value || item.favorite))
 const zh=View.computed(()=>localeStore.value.startsWith('zh'))
 const workspace=studentData()
 let editor:HTMLTextAreaElement|null=null
 const workshopName=()=>wsTitle.value.trim()||wsDesc.value.trim().slice(0,40)
 const activeWs = View.computed(
    () => projects.value.find((p) => p.id === selectedWsId.value) ?? projects.value[0] ?? null,
  );
  const activeNote = View.computed(
    () => ext.value.markdownNotes.find((n) => n.id === selectedNoteId.value) ?? ext.value.markdownNotes[0] ?? null,
  );

  function createWorkshop() {
    const title = workshopName();
    if (!title) return;
    const html = `<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h1>${title.replaceAll('<', '&lt;')}</h1><p>${wsDesc.value.trim().replaceAll('<', '&lt;')}</p></body></html>`;
    const item = {
      id: crypto.randomUUID(),
      title,
      description: wsDesc.value.trim(),
      html,
      favorite: favorites.value,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      source: 'local' as const,
    };
    ext.value.workshopProjects.unshift(item);
    selectedWsId.value = item.id;
    wsTitle.value = wsDesc.value = '';
  }

  async function generateWorkshop() {
    if (busy.value || !workshopName()) return;
    busy.value = true;
    errorMsg.value = '';
    const controller = new AbortController();
    const res = await runWorkshopGenerateWorkflow(
      workshopName(),
      wsDesc.value,
      apiClient.getCsrfToken(),
      controller.signal,
      (m) => (wfMeta.value = m),
    );
    busy.value = false;
    if (res.ok && res.data) {
      const item = {
        id: crypto.randomUUID(),
        title: workshopName(),
        description: wsDesc.value.trim(),
        html: res.data.html,
        favorite: favorites.value,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'workflow' as const,
      };
      ext.value.workshopProjects.unshift(item);
      selectedWsId.value = item.id;
      wsTitle.value = wsDesc.value = '';
    } else {
      errorMsg.value = s.value.wfUnavailable;
    }
  }

  function createNote() {
    const title = newNoteTitle.value.trim() || notes.value.untitled;
    const note = {
      id: crypto.randomUUID(),
      title,
      content: `# ${title}\n\n`,
      tags: noteTags(newNoteTags.value),
      updatedAt: Date.now(),
    };
    ext.value.markdownNotes.unshift(note);
    selectedNoteId.value = note.id;
    noteQuery.value = '';
    newNoteTitle.value = newNoteTags.value = '';
  }
  return () => {
    const visibleActiveWs = activeWs.value;
    const visibleActiveNote = activeNote.value;
    return (
      <section className={View.classes('site-page', 'view-communityworkshoppage')}>
        <div className={View.classes('site-head', 'view-communityworkshoppage')}>
          <div className="view-communityworkshoppage">
            <h1 className="view-communityworkshoppage">
              {tab.value === 'prompts' ? s.value.prompts : tab.value === 'workshop' ? s.value.workshop : s.value.notes}
            </h1>
            <p className="view-communityworkshoppage">
              {tab.value === 'prompts'
                ? s.value.promptsSubtitle
                : tab.value === 'workshop'
                  ? s.value.workshopSubtitle
                  : s.value.notesSubtitle}
            </p>
          </div>
        </div>
        <div className={View.classes('site-tabs', 'view-communityworkshoppage')}>
          <button
            aria-pressed={tab.value === 'prompts'}
            onClick={() => (tab.value = 'prompts')}
            className={View.classes('site-tab', 'view-communityworkshoppage')}
          >
            {s.value.prompts}
          </button>
          <button
            aria-pressed={tab.value === 'workshop'}
            onClick={() => (tab.value = 'workshop')}
            className={View.classes('site-tab', 'view-communityworkshoppage')}
          >
            {s.value.workshop}
          </button>
          <button
            aria-pressed={tab.value === 'notes'}
            onClick={() => (tab.value = 'notes')}
            className={View.classes('site-tab', 'view-communityworkshoppage')}
          >
            {s.value.notes}
          </button>
        </div>
        {tab.value === 'prompts' ? (
          <>
            {!authStore.value.initialized || authStore.value.loading ? (
              <div role="status" className={View.classes('site-empty', 'view-communityworkshoppage')}>
                {s.value.loading}
              </div>
            ) : (
              <>
                {authStore.value.authenticated && authStore.value.user ? (
                  <View.Fragment key={View.keyFor(authStore.value.user.id)}>
                    {<CommunityPrompts owner={authStore.value.user.id} />}
                  </View.Fragment>
                ) : (
                  <>
                    {!authStore.value.authenticated && !authStore.value.user && !authStore.value.error ? (
                      <CommunityPrompts
                        owner={null}
                        guestName={ext.value.goals.displayName}
                        demo={ext.value.prompts}
                        bind_demo={(__next) => {
                          ext.value.prompts = __next;
                        }}
                      />
                    ) : (
                      <div role="alert" className={View.classes('site-alert error', 'view-communityworkshoppage')}>
                        {s.value.failed}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </>
        ) : (
          <>
            {tab.value === 'workshop' ? (
              <>
                <div className={View.classes('site-alert info', 'view-communityworkshoppage')}>
                  <Sparkles size={14} style={View.style('display:inline;margin-right:6px;')} />
                  {s.value.sandboxNotice}
                </div>
                {errorMsg.value ? (
                  <div role="alert" className={View.classes('site-alert error', 'view-communityworkshoppage')}>
                    {errorMsg.value}
                  </div>
                ) : null}
                <WorkflowPipelineBar meta={wfMeta.value} />
                <div
                  className={View.classes('site-panel site-row', 'view-communityworkshoppage')}
                  style={View.style('margin-bottom:14px;')}
                >
                  <input
                    placeholder={s.value.workshopTitle}
                    className={View.classes('inp', 'view-communityworkshoppage')}
                    style={View.style('width:200px;')}
                    value={wsTitle.value ?? ''}
                    onInput={(__event) => {
                      wsTitle.value = View.inputValue(__event.currentTarget, wsTitle.value);
                    }}
                  />
                  <input
                    placeholder={s.value.workshopDesc}
                    className={View.classes('inp', 'view-communityworkshoppage')}
                    style={View.style('flex:1;')}
                    value={wsDesc.value ?? ''}
                    onInput={(__event) => {
                      wsDesc.value = View.inputValue(__event.currentTarget, wsDesc.value);
                    }}
                  />
                  <button
                    onClick={createWorkshop}
                    disabled={!workshopName()}
                    className={View.classes('site-btn sm', 'view-communityworkshoppage')}
                  >
                    <Plus size={14} />
                    {s.value.newWorkshop}
                  </button>
                  <button
                    onClick={generateWorkshop}
                    disabled={busy.value || !workshopName()}
                    className={View.classes('site-btn primary sm', 'view-communityworkshoppage')}
                  >
                    <WandSparkles size={14} />
                    {s.value.workshopGenerate}
                  </button>
                </div>
                <div
                  className={View.classes('site-grid-2', 'view-communityworkshoppage')}
                  style={View.style('align-items:start;')}
                >
                  <div className="view-communityworkshoppage" style={View.style('display:grid;gap:10px;')}>
                    <div className={View.classes('site-row', 'view-communityworkshoppage')}>
                      <button className="site-btn sm" onClick={()=>navigate(favorites.value?'/creative-workshop':'/creative-workshop/favorites')}>{favorites.value?(zh.value?'全部作品':'All projects'):(zh.value?'我的收藏':'Favorites')}</button>
 {!projects.value.length && <span className="site-note">{favorites.value?(zh.value?'暂无收藏，点击作品旁的星标添加。':'Star a project to save it here.'):(zh.value?'填写标题或描述，创建第一份作品。':'Enter a title or description to get started.')}</span>}
 {View.items(projects.value).map((proj, __index) => (
                        <View.Fragment key={View.keyFor(proj.id)}>
                          {
                            <button
                              onClick={() => (selectedWsId.value = proj.id)}
                              className={View.classes(
                                'site-btn sm',
                                visibleActiveWs?.id === proj.id && 'primary',
                                'view-communityworkshoppage',
                              )}
                            >
                              {proj.title}
                            </button>
                          }
                        </View.Fragment>
                      ))}
                    </div>
                    {visibleActiveWs ? (
                      <>
                        <div
                          className={View.classes('site-row', 'view-communityworkshoppage')}
                          style={View.style('justify-content:space-between;')}
                        >
                          <span className={View.classes('site-row', 'view-communityworkshoppage')}>
                            <Code2 size={15} />
                            <strong className="view-communityworkshoppage">{visibleActiveWs.title}</strong>
                          </span>
                          <div className={View.classes('site-row', 'view-communityworkshoppage')}>
                            <a
                              href={`/creative-workshop/pages/${visibleActiveWs.id}`}
                              className={View.classes('site-btn sm', 'view-communityworkshoppage')}
                            >
                              {s.value.preview}
                            </a>
                            <a
                              href={`/creative-workshop/edit/${visibleActiveWs.id}`}
                              className={View.classes('site-btn sm', 'view-communityworkshoppage')}
                            >
                              {s.value.edit}
                            </a>
                            <button
                              onClick={() => (visibleActiveWs.favorite = !visibleActiveWs.favorite)}
                              className={View.classes('site-btn sm', 'view-communityworkshoppage')}
                            >
                              <Star
                                size={13}
                                fill={visibleActiveWs.favorite ? '#d97706' : 'none'}
                                color={visibleActiveWs.favorite ? '#d97706' : 'currentColor'}
                              />
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={14}
                          onInput={(__event) => {
                            visibleActiveWs.html = View.inputValue(__event.currentTarget, visibleActiveWs.html);
                            (() => (visibleActiveWs.updatedAt = Date.now()))?.();
                          }}
                          className={View.classes('inp', 'view-communityworkshoppage')}
                          style={View.style('font-family:ui-monospace,monospace;font-size:12.5px;')}
                          value={visibleActiveWs.html ?? ''}
                        />
                      </>
                    ) : null}
                  </div>
                  <div className="view-communityworkshoppage">
                    {visibleActiveWs ? (
                      <SandboxPreview html={visibleActiveWs.html} title={visibleActiveWs.title} />
                    ) : null}
                  </div>
                </div>
              </>
            ) : (
              <>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    createNote();
                  }}
                  className={View.classes('site-panel site-row', 'view-communityworkshoppage')}
                  style={View.style('margin-bottom:14px;')}
                >
                  <input
                    placeholder={s.value.noteTitle}
                    className={View.classes('inp', 'view-communityworkshoppage')}
                    style={View.style('width:200px;')}
                    value={newNoteTitle.value ?? ''}
                    onInput={(__event) => {
                      newNoteTitle.value = View.inputValue(__event.currentTarget, newNoteTitle.value);
                    }}
                  />
                  <input
                    placeholder={s.value.noteTags}
                    className={View.classes('inp', 'view-communityworkshoppage')}
                    style={View.style('flex:1;')}
                    value={newNoteTags.value ?? ''}
                    onInput={(__event) => {
                      newNoteTags.value = View.inputValue(__event.currentTarget, newNoteTags.value);
                    }}
                  />
                  <button type="submit" className={View.classes('site-btn primary sm', 'view-communityworkshoppage')}>
                    <Plus size={14} />
                    {s.value.newNote}
                  </button>
                </form>
                <div
                  className={View.classes('site-row', 'view-communityworkshoppage')}
                  style={View.style('justify-content:space-between;margin-bottom:10px;')}
                >
                  <div className={View.classes('site-row', 'view-communityworkshoppage')}>
                    <input type="search" className="inp view-communityworkshoppage" placeholder={notes.value.search}
                      aria-label={notes.value.search} value={noteQuery.value}
                      onChange={(event) => noteQuery.value = event.currentTarget.value} />
                    {!matches.value.length && <span className="site-note">{s.value.noData}</span>}
                    {matches.value.map((n) => (
                      <View.Fragment key={View.keyFor(n.id)}>
                        {
                          <button
                            onClick={() => (selectedNoteId.value = n.id)}
                            className={View.classes(
                              'site-btn sm',
                              visibleActiveNote?.id === n.id && 'primary',
                              'view-communityworkshoppage',
                            )}
                          >
                            {n.title || notes.value.untitled}
                            {!!n.tags?.length && <small> · {n.tags.join(' · ')}</small>}
                          </button>
                        }
                      </View.Fragment>
                    ))}
                  </div>
                  <div className={View.classes('site-row', 'view-communityworkshoppage')}>
                    <button
                      onClick={() => (noteMode.value = 'edit')}
                      className={View.classes(
                        'site-btn sm',
                        noteMode.value === 'edit' && 'primary',
                        'view-communityworkshoppage',
                      )}
                    >
                      {s.value.editMode}
                    </button>
                    <button
                      onClick={() => (noteMode.value = 'split')}
                      className={View.classes(
                        'site-btn sm',
                        noteMode.value === 'split' && 'primary',
                        'view-communityworkshoppage',
                      )}
                    >
                      {s.value.splitMode}
                    </button>
                    <button
                      onClick={() => (noteMode.value = 'preview')}
                      className={View.classes(
                        'site-btn sm',
                        noteMode.value === 'preview' && 'primary',
                        'view-communityworkshoppage',
                      )}
                    >
                      {s.value.previewMode}
                    </button>
                  </div>
                </div>
                {visibleActiveNote ? (
                  <>
                  <div className="site-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
                    <NoteStatus note={visibleActiveNote} />
 <View.Listener target="window" event="keydown" handler={event=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'){event.preventDefault();workspace.save();void workspace.flush()}}}/>
 
                    <button className="site-btn danger sm"
                      onClick={() => {
                        const title = visibleActiveNote.title || notes.value.untitled;
                        if (!window.confirm(notes.value.remove + '\n' + title)) return;
                        const id = visibleActiveNote.id;
                        ext.value.markdownNotes = ext.value.markdownNotes.filter((entry) => entry.id !== id);
                        selectedNoteId.value = matches.value[0]?.id ?? '';
                      }}>{s.value.delete} · {visibleActiveNote.title || notes.value.untitled}</button>
                  </div>
                  <div
                    className={View.classes(
                      'md-layout',
                      noteMode.value === 'split' && 'split',
                      'view-communityworkshoppage',
                    )}
                  >
                    {noteMode.value !== 'preview' ? (
                      <div className="view-communityworkshoppage" style={View.style('display:grid;gap:8px;')}>
                        <input
                          onInput={(__event) => {
                            visibleActiveNote.title = View.inputValue(__event.currentTarget, visibleActiveNote.title);
                            (() => (visibleActiveNote.updatedAt = Date.now()))?.();
                          }}
                          className={View.classes('inp', 'view-communityworkshoppage')}
                          aria-label={s.value.noteTitle}
                          value={visibleActiveNote.title ?? ''}
                        />
                        <input key={visibleActiveNote.id} className="inp view-communityworkshoppage"
                          aria-label={s.value.noteTags} placeholder={s.value.noteTags}
                          defaultValue={(visibleActiveNote.tags ?? []).join(', ')}
                          onChange={(event) => {
                            visibleActiveNote.tags = noteTags(event.currentTarget.value);
                            visibleActiveNote.updatedAt = Date.now();
                          }}
                          onBlur={(event) => event.currentTarget.value = visibleActiveNote.tags.join(', ')} />
                        <NoteToolbar note={visibleActiveNote} zh={zh.value} editor={()=>editor} save={()=>{workspace.save();void workspace.flush()}}/>
 <textarea ref={node=>{editor=node}}
                          rows={12}
                          onInput={(__event) => {
                            visibleActiveNote.content = View.inputValue(
                              __event.currentTarget,
                              visibleActiveNote.content,
                            );
                            (() => (visibleActiveNote.updatedAt = Date.now()))?.();
                          }}
                          className={View.classes('inp', 'view-communityworkshoppage')}
                          value={visibleActiveNote.content ?? ''}
                        />
                      </div>
                    ) : null}
                    {noteMode.value !== 'edit' ? (
                      <div className={View.classes('site-panel', 'view-communityworkshoppage')}>
                        <SafeMarkdown content={visibleActiveNote.content} />
                      </div>
                    ) : null}
                  </div>
                  </>
                ) : null}
              </>
            )}
          </>
        )}
      </section>
    );
  };
});
export default CommunityWorkshopPage;
