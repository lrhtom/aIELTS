import * as View from '../react/view';
import Page from '../components/ui/Page';
import { onMount, tick } from '../react/view';
import { t } from '../i18n';
import { fieldText, htmlToText } from '../format';
import { apiClient, ApiClientError } from '../api';
import type {
  ApiClient,
  AVTag,
  CardFace,
  DueCard,
  ExtraNewStatus,
  GradedAnswer,
  GradedFeedback,
  ReviewQueueResponse,
  ReviewRenderResponse,
} from '../api';
import { toast } from '../components/ui/toast';
import { typeset } from '../mathjax';
import { enhanceShortcodes, stopShortcodePlayback } from '../shortcodes';
import { htmlMayHaveMath } from '../mathjax/face-math';
import { reviewShortcut, reviewSwipe, type ReviewShortcut } from '../review-shortcuts';
import CardFrame, { type CardFrameKey } from '../components/CardFrame';
import { REVIEW_FRONT_CSS, REVIEW_BACK_CSS, REVIEW_ANSWER_CSS, faceStyle } from '../card-frame';
import { answerScrollTop, setAnswerScroll, storedAnswerScroll } from '../review-scroll';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Checkbox from '../components/ui/Checkbox';
import HelpTip from '../components/ui/HelpTip';
import {
  ArrowLeft,
  Check,
  CircleAlert,
  CircleCheckBig,
  CircleX,
  Eye,
  EyeOff,
  PartyPopper,
  Pause,
  Pencil,
  Plus,
  RefreshCw,
  Undo2,
  X,
} from 'lucide-react';
import { withReturn } from '../return-to';
import { navigate } from '../router';

interface Props {
  client?: ApiClient;
  initialCards?: DueCard[];
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialFeedback?: GradedFeedback | null;
  initialRevealedAnswerHTML?: string;
  // The render endpoint's two faces, carrying the note type's CSS, body class and media base. In production the path is
  // fetched from the render endpoint via $effect; these initial values are kept so the DOM-less server-side rendering tests
  // can pin "the face HTML reaches the frame and never the parent DOM".
  initialFrontFace?: CardFace | null;
  initialBackFace?: CardFace | null;
  /** Test injection: whether the answer face already shows the question (the render response's answer_includes_question). */
  initialAnswerIncludesQuestion?: boolean;
  /** Test injection: whether the faces already failed to load, so the fallback notice renders without a request. */
  initialRenderFailed?: boolean;
  initialEditHref?: string;
  /** Whether the self-graded card is already flipped (flipped by reveal() in production; the initial value overrides it in tests). */
  initialRevealed?: boolean;
  /** The undo record of the most recent submission (written by submit in production; the initial value overrides it in tests). */
  initialLastUndo?: { cardId: string; version: number; rating: number; wasNew?: boolean } | null;
}
type ViewProps = Props;
const ReviewView = View.component<ViewProps>(function ReviewView(__input) {
  const client = View.prop(__input, 'client', () => apiClient);
  const initialCards = View.prop(__input, 'initialCards', () => []);
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialFeedback = View.prop(__input, 'initialFeedback', () => null);
  const initialRevealedAnswerHTML = View.prop(__input, 'initialRevealedAnswerHTML', () => '' as const);
  const initialFrontFace = View.prop(__input, 'initialFrontFace', () => null);
  const initialBackFace = View.prop(__input, 'initialBackFace', () => null);
  const initialAnswerIncludesQuestion = View.prop(__input, 'initialAnswerIncludesQuestion', () => false);
  const initialRenderFailed = View.prop(__input, 'initialRenderFailed', () => false);
  const initialEditHref = View.prop(__input, 'initialEditHref', () => '' as const);
  const initialRevealed = View.prop(__input, 'initialRevealed', () => false);
  const initialLastUndo = View.prop(__input, 'initialLastUndo', () => null);

  // The server decides how a card is answered: `machine_graded` is the rule the submit path applies, and `answer_control`
  // names the template's answer control (null when it has none). The page switches between the four self-ratings, the
  // essay flow and the machine-graded flow on those two fields only, so a note type that matches no stock kind answers
  // like any other.
  /** The short answer control records the written answer and keeps the rating self-assessed. */
  const SHORT_ANSWER_CONTROL = 'short_answer';

  /** Counts the queued cards that have never been studied; every other state (learning, review, relearning) counts as a review card. */
  function countNew(queue: DueCard[]): number {
    return queue.filter((card) => card.state === 'new').length;
  }

  /**
   * The card faces an action response already rendered, keyed by card id. An action response carries only the next
   * card (or the undone card) plus that card's faces, so applying the cached entry when the card becomes current
   * skips a render request the server has already answered. A card without an entry falls back to the render endpoint.
   */
  const inlineRenders = new Map<string, ReviewRenderResponse>();

  const cards = View.state<DueCard[]>(initialCards.value);

  const loading = View.state(initialLoading.value);

  const error = View.state<unknown>(initialError.value);

  const revealed = View.state(initialRevealed.value);
  const submitting = View.state(false);
  const newDone = View.state(0);
  const reviewDone = View.state(0);
  const done = View.computed(() => newDone.value + reviewDone.value);

  const remaining = View.state(initialCards.value.length);

  // The header splits the due count into new and review cards. An action response carries only one card, so the totals
  // come from the server: queue_size is the complete remaining queue and new_remaining the never-studied part of it.
  // The first load still receives the whole queue from GET /review/due and counts its new cards directly.
  const newRemaining = View.state(countNew(initialCards.value));
  const reviewRemaining = View.computed(() => remaining.value - newRemaining.value);
  let startedAt = Date.now();

  // Answer state of answer-type card types; the control lives in the frame and posts its value, the server grades it.
  // frameAnswer is the last value the frame posted; undefined means the learner has not answered yet.
  const frameAnswer = View.state<GradedAnswer | undefined>(undefined);

  // Short-answer cards: the answer written before self-grading. The frame posts it as the control's value; after flipping
  // it is compared against the reference answer and archived together with the self-grade when scoring.
  const essayText = View.state('');

  const feedback = View.state<GradedFeedback | null>(initialFeedback.value);
  const pendingCards = View.state<DueCard[]>([]);

  // The most recent submission in this session (card id, post-submission state version, rating): the review page uses it to offer "undo the last rating".
  // After a self-graded submission the screen flips to the next card at once with no result panel, so undo can only rely on this record; graded cards use the same record,
  // and the panel button and the header entry share it, avoiding two sets of state.
  const lastUndo = View.state<{ cardId: string; version: number; rating: number; wasNew?: boolean } | null>(
    initialLastUndo.value,
  );

  const revealedAnswerHTML = View.state(initialRevealedAnswerHTML.value);
  const revealedAVTags = View.state<AVTag[]>([]);

  const gradedRevealed = View.state(initialRevealedAnswerHTML.value !== '');
  const needAnswer = View.state(false);

  // The learner's own choice about the page jumping to the answer. It is read once at load: the toggle lives on the card
  // header, so this instance is the only writer while the page is open.
  const answerScrollEnabled = View.state(storedAnswerScroll());

  // The render endpoint's card faces, one of the review page's HTML sinks. A null face means it has not been fetched yet,
  // in which case it falls back to plain text; the raw fields are never sent into the HTML sink as Markdown.
  const frontFace = View.state<CardFace | null>(initialFrontFace.value);

  const backFace = View.state<CardFace | null>(initialBackFace.value);

  // Whether fetching the current card's faces failed. Only then does the page print the field text itself: while the
  // faces are on their way the frames stay mounted and empty, so a card change never shows the unstyled text first.
  const renderFailed = View.state(initialRenderFailed.value);

  // A frame is used for a face unless the faces failed to load or the loaded face is empty. Keeping the frame mounted
  // across cards keeps its document and runtime loaded, so the next card appears in one step.
  const frontInFrame = View.computed(() =>
    renderFailed.value ? false : frontFace.value === null || frontFace.value.html !== '',
  );
  const backInFrame = View.computed(() =>
    renderFailed.value ? false : backFace.value === null || backFace.value.html !== '',
  );

  // Whether the question frame has finished showing the current face (bound to CardFrame). Until the faces arrive and the
  // frame has run the face's scripts and typeset its math, a placeholder covers the question area and the frame stays
  // transparent, so the learner sees one transition instead of an empty box filling in piece by piece.
  const frontShown = View.state(false);
  const frontPending = View.computed(() => frontInFrame.value && (frontFace.value === null || !frontShown.value));

  // The question block keeps a floor height only while the frame has no face to measure. The frame reports the height of
  // the face it shows, so once the face is there the block takes exactly that height and reserves nothing the content
  // does not need; a floor rather than an added spacer keeps a face that reports early from making the card grow twice.
  const frontReserve = View.computed(() => frontInFrame.value && frontFace.value === null);

  // Whether this card carries math on either face. The answer frame is mounted (and warmed) before the answer is shown, so
  // the 1.3 MB MathJax script loads while the learner reads the question instead of while the answer is being revealed.
  // The test is a string check for Anki's delimiters on the server-rendered faces: a false positive only costs the preload.
  const answerMayHaveMath = View.computed(
    () => htmlMayHaveMath(frontFace.value?.html) || htmlMayHaveMath(backFace.value?.html),
  );

  // Whether the answer frame is mounted yet. It is mounted once the question face is on screen: the frame document, its runtime
  // and its MathJax then arrive while the learner reads the question, and the first paint is not competing with them for a
  // slow connection. A reveal arms it as well, so a reveal that arrives before the question finished still has its frame.
  const answerFrameArmed = View.state(false);

  // The current card's zero-based template ordinal, used for the frame body class `cardN` (N = ordinal + 1).
  const cardOrdinal = View.state(0);

  // Whether the front template is a type-in placeholder without an answer spec. Such a card is self-rated like any other,
  // but its answer face compares the typed value, which only the server can do, so the reveal fetches that face again.
  const typeIn = View.state(false);

  // Whether the answer face already shows the question. Anki's reviewer shows the answer side alone, so for such a card
  // the reveal hides the question face instead of keeping it above an answer that repeats it.
  const answerIncludesQuestion = View.state(initialAnswerIncludesQuestion.value);

  const editHref = View.state(initialEditHref.value);
  let renderToken = 0;

  // The top of the answer area of the current flow (self-graded answer, short-answer comparison, graded reveal): where the
  // page scrolls when the answer appears. The branches that bind it are exclusive, so one element holds it at a time.
  const answerStart = View.state<HTMLElement | null>(null);

  View.watch(() => {
    if (answerFrameArmed.value) return;
    // A card whose question is plain text has no frame to wait for, so the answer frame may start at once.
    if (!frontInFrame.value || frontShown.value) {
      answerFrameArmed.value = true;
      return;
    }
    // A frame that never reports `shown` must not lock the answer away.
    const timer = setTimeout(() => {
      answerFrameArmed.value = true;
    }, 1500);
    return () => clearTimeout(timer);
  });

  // The action bar of the current step, pinned to the viewport's bottom edge; the scroll rule treats the strip it covers as hidden.
  const actionBar = View.state<HTMLElement | null>(null);

  // The bar holding the current step's buttons sticks to the viewport's bottom edge while the card is taller than the screen,
  // so a long face never pushes the buttons out of reach. A sticky element stays inside its parent, so each bar sits directly
  // in the block that also holds the face it acts on. The negative margins stretch its background to the card's padding
  // edges, and the gradient above it fades out the face scrolling underneath.
  const ACTION_BAR =
    'sticky bottom-0 z-10 -mx-6 px-6 sm:-mx-10 sm:px-10 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-background ' +
    "before:pointer-events-none before:absolute before:inset-x-0 before:-top-4 before:h-4 before:bg-linear-to-t before:from-background before:to-transparent before:content-['']";

  // The `<base href>` prefix for the reveal and the graded-result answer frames. Those two responses carry the answer HTML but
  // no face object, so they bring their own base; the front and back frames read the base off the face the render sent.
  const revealedMediaBase = View.state('');
  const feedbackMediaBase = View.state('');

  const current = View.computed(() => cards.value[0] || null);

  // "One more round": when the queue is empty and the review scope happens to be a single deck, read today's new card quota; if there are still new cards beyond today's quota
  // the completion page offers an append entry. The daily new card cap is a study goal rather than a hard limit, and appending only applies to today and only to yourself.
  const extraStatus = View.state<ExtraNewStatus | null>(null);

  // The quota request is in progress: the completion page waits for it to finish before appearing as a whole, otherwise "review complete" would flash first and the append form would be inserted afterwards.
  const extraLoading = View.state(false);

  // The raw text of the input (a string): number inputs do not use bind:value, otherwise an empty string is coerced to null and there is nothing left to validate.
  const extraCount = View.state('');
  const extraBusy = View.state(false);
  const extraInvalid = View.state(false);

  // The appendable cap: the smaller of the per-request cap and "how many new cards are left beyond today's quota".
  const extraMax = View.computed(() =>
    extraStatus.value
      ? Math.min(extraStatus.value.max_count, Math.max(extraStatus.value.new_available - extraStatus.value.new_left, 0))
      : 0,
  );
  const showExtra = View.computed(
    () => extraStatus.value !== null && !extraStatus.value.new_unlimited && extraStatus.value.suggested_count > 0,
  );

  // The current card's answer flow, read off the due-card payload. The plain-text fallback takes the first field in
  // config order as the question side and the rest as the answer side, so the answer stays out of it before the reveal.
  const machineGraded = View.computed(() => current.value?.machine_graded ?? false);
  const answerControl = View.computed(() => current.value?.answer_control ?? null);
  const essay = View.computed(() => answerControl.value === SHORT_ANSWER_CONTROL);

  // The question face is hidden, not unmounted, so the next card reuses its loaded frame.
  const questionHidden = View.computed(() => revealed.value && !essay.value && answerIncludesQuestion.value);
  const frontFallback = View.computed(() => (current.value ? fieldValues(current.value).slice(0, 1) : []));
  const answerFallback = View.computed(() => (current.value ? fieldValues(current.value).slice(1) : []));

  // Edit entry: prefer the edit_href returned by the server's render; when it has not been fetched, join it per the canonical path.
  const fallbackEditHref = View.computed(() =>
    current.value ? `/decks/${current.value.deck_id}/notes/${current.value.note_id}` : '',
  );

  /**
   * The note's field values in the note type's field order, for the plain-text fallback when the face HTML is missing.
   * The stored value is a field's HTML, and the parent page is not a sandbox, so it is reduced to text here: stored
   * markup is shown only inside the card frame and never printed as literal tags outside it.
   */
  function fieldValues(card: DueCard): string[] {
    const fields = card.fields || {};
    return card.field_order.flatMap((id) => {
      const value = fields[id];
      return value === undefined ? [] : [htmlToText(fieldText(value))];
    });
  }

  /** Fetch the current card's faces again after a failed render; a success clears the notice in loadRender. */
  function retryRender(): void {
    const card = current.value;
    if (!card) return;
    void loadRender(card, ++renderToken);
  }

  function resetAnswerState(): void {
    frameAnswer.value = undefined;
    essayText.value = '';
    needAnswer.value = false;
  }

  /**
   * The last value the frame posted for the answer control. The frame posts the same shapes the SPA used to submit
   * (a string, an option index, an index array, a boolean, or one string per blank/item), so this is exactly the
   * payload internal/answer decodes.
   */
  function currentAnswer(): GradedAnswer | undefined {
    return frameAnswer.value;
  }

  /**
   * Receives one `answer {value}` message from a card frame. The short-answer card's written answer is kept for the
   * reveal and the self-grade; every other control's value is what submission sends.
   */
  function onFrameAnswer(value: GradedAnswer): void {
    if (essay.value) {
      essayText.value = typeof value === 'string' ? value : '';
      return;
    }
    frameAnswer.value = value;
    needAnswer.value = false;
  }

  function selectedDecks(): string[] | undefined {
    const search = new URLSearchParams(window.location.search);
    const values = search
      .getAll('deck')
      .flatMap((raw) => raw.split(','))
      .filter(Boolean);
    return values.length ? values : undefined;
  }

  /**
   * The tag scope in the address (`/review?deck=A&tag=x&tag=y`), carried back verbatim with the deck scope on every request.
   * Not split on commas: a tag itself may contain a comma.
   */
  function selectedTags(): string[] | undefined {
    const search = new URLSearchParams(window.location.search);
    const values = search
      .getAll('tag')
      .map((raw) => raw.trim())
      .filter(Boolean);
    return values.length ? values : undefined;
  }

  // The tag scope shown in the header; changing scope makes the router rebuild this view (the query string is part of the route key), so reading it once at initialization is enough.
  // Server-side rendering (react-dom/server in tests) has no window, so there is no address to read and it is treated as having no tags.
  const scopeTags = typeof window === 'undefined' ? [] : (selectedTags() ?? []);

  /** Show one render response's faces: the render endpoint and an action response's inline render share this shape. */
  function applyRender(response: ReviewRenderResponse): void {
    renderFailed.value = false;
    frontFace.value = response.front;
    backFace.value = response.back;
    cardOrdinal.value = response.ordinal ?? 0;
    typeIn.value = response.type_in ?? false;
    answerIncludesQuestion.value = response.answer_includes_question ?? false;
    editHref.value = response.edit_href;
  }

  /**
   * Fetch the current card's two faces. The token keeps an old request from overwriting the new card's content after a card change;
   * on failure it only discards the rich text and falls back to plain text, never interrupting the review flow.
   */
  async function loadRender(card: DueCard, token: number): Promise<void> {
    try {
      // The card face goes into the frame, so the request asks for frame-ready HTML and its media base.
      const response = await client.value.renderReviewCard(
        { card_id: card.card_id, deck: selectedDecks(), tags: selectedTags() },
        { frame: true },
      );
      if (token !== renderToken) return;
      applyRender(response);
    } catch {
      if (token !== renderToken) return;
      renderFailed.value = true;
      frontFace.value = null;
      backFace.value = null;
      cardOrdinal.value = 0;
      typeIn.value = false;
      answerIncludesQuestion.value = false;
      editHref.value = '';
    }
  }

  /**
   * Remember the faces an action response already rendered for the card it leaves on screen. The entry is looked up by
   * the current card's id, so a render cached for a different card is never applied. A response whose render failed
   * server-side carries no rendered_card, so nothing is remembered and that card falls back to the render endpoint.
   */
  function rememberInlineRender(response: { rendered_card?: ReviewRenderResponse | null }): void {
    const rendered = response.rendered_card;
    if (!rendered || !rendered.card_id || !rendered.front || !rendered.back) return;
    inlineRenders.set(rendered.card_id, rendered);
  }

  // A card change refetches the faces; the old card's content is cleared so the previous card's rich text is not shown
  // before the response arrives. A card an action response already rendered applies that render instead, so the common
  // path (the next card straight after a grade) costs no request. Every change still bumps renderToken, so a render
  // request left in flight for the previous card cannot overwrite this card's faces.
  View.watch(() => {
    const card = current.value;
    const token = ++renderToken;
    renderFailed.value = false;
    frontFace.value = null;
    backFace.value = null;
    cardOrdinal.value = 0;
    typeIn.value = false;
    answerIncludesQuestion.value = false;
    editHref.value = '';
    essayText.value = '';
    frameAnswer.value = undefined;
    if (card) {
      const rendered = inlineRenders.get(card.card_id);
      if (rendered) {
        // One-shot: the entry is consumed here, so a later visit to the card renders it again against the then-current state.
        inlineRenders.delete(card.card_id);
        applyRender(rendered);
      } else {
        void loadRender(card, token);
      }
    }
    // A new card starts at the top of the page: its question is read from the beginning, and the previous card's scroll
    // offset says nothing about where this face's content sits.
    if (card) window.scrollTo({ top: 0 });
  });

  /**
   * Brings a newly shown answer into view (see review-scroll.ts for the rule). `start` is the top of the answer area;
   * `anchorTop` is the viewport y of the face's `#answer` element, or null when the flow has no anchor to jump to.
   *
   * The learner can turn this off, in which case revealing the answer must leave the page where it is: a long question
   * scrolled away makes the answer unreadable next to the question it belongs to. Starting a new card at the page top is
   * a separate move and is never affected by this choice.
   */
  function scrollToAnswer(start: HTMLElement | null, anchorTop: number | null): void {
    if (!answerScrollEnabled.value || !start) return;
    const top = answerScrollTop({
      anchorTop,
      startTop: start.getBoundingClientRect().top,
      scrollY: window.scrollY,
      viewportHeight: window.innerHeight,
      barHeight: actionBar.value?.getBoundingClientRect().height ?? 0,
    });
    if (top !== null) window.scrollTo({ top });
  }

  /**
   * The answer frame finished showing a face. The self-graded answer frame also shows an empty face while the answer is
   * still hidden, so that report is ignored. `#answer` decides only when the frame is the first thing in the answer area;
   * a short-answer card shows the learner's own answer above the reference, and jumping past it would hide it.
   */
  function onAnswerShown(report: { frame: HTMLIFrameElement; answerTop: number | null }, useAnchor: boolean): void {
    if (!revealed.value && !gradedRevealed.value) return;
    const anchorTop =
      useAnchor && report.answerTop !== null ? report.frame.getBoundingClientRect().top + report.answerTop : null;
    scrollToAnswer(answerStart.value ?? report.frame, anchorTop);
  }

  /** Returns the deck's public id when the review scope is exactly one deck; multiple decks and all decks return null ("one more round" works per single deck only). */
  function singleDeck(): string | null {
    const decks = selectedDecks();
    return decks?.length === 1 ? (decks[0] ?? null) : null;
  }

  /** Read the current deck's new card quota for today; when the scope is not a single deck or the read fails, no append entry is shown, without interrupting the completion page. */
  async function loadExtraNew(): Promise<void> {
    const deck = singleDeck();
    if (!deck) {
      extraStatus.value = null;
      return;
    }
    extraLoading.value = true;
    try {
      const status = await client.value.getExtraNew(deck, selectedTags() ?? []);
      extraStatus.value = status;
      extraCount.value = String(status.suggested_count);
      extraInvalid.value = false;
    } catch {
      extraStatus.value = null;
    } finally {
      extraLoading.value = false;
    }
  }

  /** Append new cards for today by the entered count, then refetch the queue on success so the new cards appear. */
  async function addExtraNew(): Promise<void> {
    const deck = singleDeck();
    if (!deck || !extraStatus.value || extraBusy.value) return;
    const count = Number(extraCount.value);
    if (extraCount.value.trim() === '' || !Number.isInteger(count) || count < 1 || count > extraMax.value) {
      extraInvalid.value = true;
      return;
    }
    extraInvalid.value = false;
    extraBusy.value = true;
    try {
      await client.value.addExtraNew(deck, count);
      extraStatus.value = null;
      await loadQueue();
    } catch (cause) {
      toast.error(
        t.value(cause instanceof ApiClientError && cause.isForbidden ? 'error.forbidden' : 'review.extra_new.failed'),
      );
    } finally {
      extraBusy.value = false;
    }
  }

  async function loadQueue(): Promise<void> {
    loading.value = true;
    error.value = null;
    revealed.value = false;
    feedback.value = null;
    pendingCards.value = [];
    lastUndo.value = null;
    gradedRevealed.value = false;
    revealedAnswerHTML.value = '';
    inlineRenders.clear();
    resetAnswerState();
    try {
      const decks = selectedDecks();
      const tags = selectedTags();
      const query = decks ? { deck: decks, tag: tags, limit: 500 } : { tag: tags, limit: 500 };
      // One request opens the session: the queue plus the first card already rendered. On a slow connection that saves the
      // whole round trip the page would otherwise spend on the card it is about to show. A client without the combined entry
      // (a test double) keeps the queue-only path, and the card is rendered by the render endpoint as before.
      const start = client.value.startReview?.bind(client.value);
      const opened = start ? await start(query) : null;
      if (opened) {
        remaining.value = opened.queue_size;
        newRemaining.value = opened.new_remaining;
        // Handing the render to the effect that watches the current card is what keeps this one request.
        rememberInlineRender(opened);
        cards.value = opened.cards.slice(0, 1);
      } else {
        const response = await client.value.getDueCards(query);
        remaining.value = response.cards.length;
        newRemaining.value = countNew(response.cards);
        cards.value = response.cards.slice(0, 1);
      }
      startedAt = Date.now();
    } catch (cause) {
      error.value = cause;
    } finally {
      loading.value = false;
    }
  }

  async function rate(rating: number): Promise<void> {
    if (!current.value || submitting.value) return;
    submitting.value = true;
    error.value = null;
    try {
      const wasNew = current.value.state === 'new';
      const elapsed = Math.max(0, Date.now() - startedAt);
      const ratedCardId = current.value.card_id;
      const written = essay.value && essayText.value.trim() !== '' ? essayText.value : undefined;
      const response = await client.value.submitSelfReview({
        card_id: ratedCardId,
        rating,
        answer: written,
        expected_version: current.value.version,
        elapsed_ms: elapsed,
        deck: selectedDecks(),
        tags: selectedTags(),
      });
      rememberInlineRender(response);
      cards.value = response.cards.slice(0, 1);
      remaining.value = response.queue_size;
      newRemaining.value = response.new_remaining;
      if (wasNew) newDone.value += 1;
      else reviewDone.value += 1;
      // The screen has already flipped to the next card after self-grading: remember this submission so the header's "undo the last rating" becomes available.
      lastUndo.value = { cardId: ratedCardId, version: response.version, rating, wasNew };
      revealed.value = false;
      startedAt = Date.now();
    } catch (cause) {
      error.value = cause;
    } finally {
      submitting.value = false;
    }
  }

  /**
   * Reveal the back of a self-graded card. A type-in card compares the typed value with the expected text, and that
   * comparison is Anki's server-side rule, so its answer face is fetched again with the typed value. The rating stays
   * self-chosen: the typed value is only used to render the comparison and is never submitted as progress.
   */
  async function reveal(): Promise<void> {
    answerFrameArmed.value = true;
    if (revealed.value) return;
    revealed.value = true;
    const answer = frameAnswer.value;
    const card = current.value;
    if (!typeIn.value || !card || typeof answer !== 'string' || answer === '') return;
    const cardId = card.card_id;
    try {
      const response = await client.value.renderReviewCard(
        { card_id: cardId, deck: selectedDecks(), tags: selectedTags(), answer },
        { frame: true },
      );
      // The learner may have moved on while the request was in flight; a stale answer face must not replace the new card's.
      if (current.value?.card_id === cardId) backFace.value = response.back;
    } catch {
      // The pre-fetched answer face still shows the expected text, so a failed comparison keeps the card usable.
    }
  }

  /** Submit the raw answer and let the server grade it; the result panel keeps the answered card, and the card only changes when the user presses "continue". */
  async function submitGraded(): Promise<void> {
    if (!current.value || submitting.value) return;
    const ratedCard = current.value;
    const wasNew = ratedCard.state === 'new';
    const answerValue = currentAnswer();
    if (answerValue === undefined) {
      needAnswer.value = true;
      return;
    }
    needAnswer.value = false;
    submitting.value = true;
    error.value = null;
    try {
      const response = await client.value.submitGradedReview(
        {
          card_id: current.value.card_id,
          expected_version: current.value.version,
          elapsed_ms: Math.max(0, Date.now() - startedAt),
          deck: selectedDecks(),
          tags: selectedTags(),
          answer: answerValue,
        },
        // The graded answer face is rendered by the frame, so this response must carry frame-ready HTML.
        { frame: true },
      );
      // The response already rendered the next card; the entry stays cached until "continue" makes that card current.
      rememberInlineRender(response);
      pendingCards.value = response.cards;
      remaining.value = response.queue_size;
      newRemaining.value = response.new_remaining;
      feedback.value = response.feedback ?? null;
      feedbackMediaBase.value = response.feedback?.back?.media_base ?? backFace.value?.media_base ?? '';
      lastUndo.value = {
        cardId: ratedCard.card_id,
        version: response.version,
        rating: response.feedback?.rating ?? 0,
        wasNew,
      };
      if (wasNew) newDone.value += 1;
      else reviewDone.value += 1;
      // The answer face goes into the frame; only the per-item breakdown stays here, so it is what gets typeset and enhanced.
      await tick();
      await typeset([answerStart.value]);
      enhanceShortcodes([answerStart.value]);
      // The verdict leads the result panel, so the panel's top is the target rather than an anchor inside the answer face.
      scrollToAnswer(answerStart.value, null);
    } catch (cause) {
      error.value = cause;
    } finally {
      submitting.value = false;
    }
  }

  /** Request the answer reveal (read-only); after revealing, the input control is disabled and only "grade 0 and continue" remains. */
  async function revealGraded(): Promise<void> {
    answerFrameArmed.value = true;
    if (!current.value || submitting.value) return;
    submitting.value = true;
    error.value = null;
    try {
      const response = await client.value.revealGradedAnswer(
        {
          card_id: current.value.card_id,
          deck: selectedDecks(),
          tags: selectedTags(),
        },
        // The revealed answer is a card face, so it is rendered by the frame.
        { frame: true },
      );
      revealedAnswerHTML.value = response.answer_html;
      revealedAVTags.value = response.back?.av_tags ?? [];
      revealedMediaBase.value = response.back?.media_base ?? backFace.value?.media_base ?? '';
      gradedRevealed.value = true;
    } catch (cause) {
      error.value = cause;
    } finally {
      submitting.value = false;
    }
  }

  /** Give up answering after the answer was revealed: the server records a self-grade as Again without grading. */
  async function giveUp(): Promise<void> {
    if (!current.value || submitting.value) return;
    const ratedCard = current.value;
    const wasNew = ratedCard.state === 'new';
    submitting.value = true;
    error.value = null;
    try {
      const response = await client.value.submitGradedReview({
        card_id: current.value.card_id,
        expected_version: current.value.version,
        elapsed_ms: Math.max(0, Date.now() - startedAt),
        deck: selectedDecks(),
        tags: selectedTags(),
        action: 'give_up',
      });
      rememberInlineRender(response);
      cards.value = response.cards.slice(0, 1);
      remaining.value = response.queue_size;
      newRemaining.value = response.new_remaining;
      // Giving up records a self-grade log as Again; the undo entry is available there as well.
      lastUndo.value = { cardId: ratedCard.card_id, version: response.version, rating: 1, wasNew };
      if (wasNew) newDone.value += 1;
      else reviewDone.value += 1;
      gradedRevealed.value = false;
      revealedAnswerHTML.value = '';
      resetAnswerState();
      startedAt = Date.now();
    } catch (cause) {
      error.value = cause;
    } finally {
      submitting.value = false;
    }
  }

  /**
   * Bury the current card: only the caller's own progress is written and no reviews rows are produced; the response carries the queue rebuilt for the same scope.
   * The server decides by reader, so readers of a shared deck can review on their own.
   */
  async function bury(): Promise<void> {
    await skipCurrent((cardId) =>
      client.value.buryReview({ card_id: cardId, deck: selectedDecks(), tags: selectedTags() }),
    );
  }

  /**
   * Suspend the current card: applies only to yourself (other people on a shared deck are unaffected); it can be un-suspended in the deck's note list.
   */
  async function suspend(): Promise<void> {
    await skipCurrent((cardId) =>
      client.value.suspendReview({ card_id: cardId, deck: selectedDecks(), tags: selectedTags() }),
    );
  }

  /** Shared by bury and suspend: after a successful request it swaps in the queue rebuilt by the server and resets this card's answer state. */
  async function skipCurrent(send: (cardId: string) => Promise<ReviewQueueResponse>): Promise<void> {
    if (!current.value || submitting.value) return;
    submitting.value = true;
    error.value = null;
    try {
      const response = await send(current.value.card_id);
      rememberInlineRender(response);
      cards.value = response.cards.slice(0, 1);
      remaining.value = response.queue_size;
      newRemaining.value = response.new_remaining;
      revealed.value = false;
      feedback.value = null;
      pendingCards.value = [];
      gradedRevealed.value = false;
      revealedAnswerHTML.value = '';
      resetAnswerState();
      startedAt = Date.now();
    } catch (cause) {
      error.value = cause;
    } finally {
      submitting.value = false;
    }
  }

  /**
   * Edit entry: jump to the edit_href returned by the server (joined from the canonical path when absent).
   * The review address, scope included, rides along as the return path, so the editor's own back and
   * cancel actions lead back here instead of to the deck page.
   */
  function gotoEdit(): void {
    const href = editHref.value || fallbackEditHref.value;
    // A client-side route change: the editor is a page of this app, so a full document reload would only
    // refetch the shell.
    if (href) navigate(withReturn(href, window.location.pathname + window.location.search));
  }

  /**
   * The result panel's "continue": switch to the next card prefetched in the grading response, producing no extra write request.
   * lastUndo is deliberately not cleared: after leaving the panel the header's "undo the last rating" stays usable (undoing the card just graded).
   */
  function continueNext(): void {
    cards.value = pendingCards.value.slice(0, 1);
    pendingCards.value = [];
    feedback.value = null;
    gradedRevealed.value = false;
    revealedAnswerHTML.value = '';
    resetAnswerState();
    startedAt = Date.now();
  }

  /**
   * Copy of the header undo button: it names the rating being undone. After a self-graded submission the screen has already flipped
   * to the next card, so saying only "undo" would make people think it undoes the current card.
   */
  function undoLabel(): string {
    const rating = lastUndo.value?.rating ?? 0;
    if (rating >= 1 && rating <= 4) {
      return t.value('review.undo_last_rating', { rating: t.value(`review.rating.${rating}`) });
    }
    return t.value('review.undo_last');
  }

  /**
   * Undo the last submission's rating (self-graded and graded cards share this one entry): the server restores the progress and deletes that
   * review log. The response carries the same-scope queue counts, the undone card's faces and the undone card itself in cards, so the
   * restored card is shown even when the queue's due_at order does not put it first; undone_card_id still names it for callers that
   * need to locate the card themselves.
   *
   * The target is the card recorded in lastUndo, not the card currently on screen: after a self-graded submission the screen has already flipped to the next card.
   */
  async function undo(): Promise<void> {
    const target = lastUndo.value;
    if (!target || submitting.value) return;
    submitting.value = true;
    error.value = null;
    try {
      const response = await client.value.undoReview({
        card_id: target.cardId,
        deck: selectedDecks(),
        tags: selectedTags(),
        expected_version: target.version,
      });
      // The server puts the undone card itself in cards, so it is found even when the queue's due_at order does not put it first.
      rememberInlineRender(response);
      const restored = response.cards.find((card) => card.card_id === response.undone_card_id);
      if (restored) cards.value = [restored];
      remaining.value = response.queue_size;
      newRemaining.value = response.new_remaining;
      if (target.wasNew) newDone.value = Math.max(0, newDone.value - 1);
      else reviewDone.value = Math.max(0, reviewDone.value - 1);
      lastUndo.value = null;
      feedback.value = null;
      pendingCards.value = [];
      gradedRevealed.value = false;
      revealedAnswerHTML.value = '';
      resetAnswerState();
      startedAt = Date.now();
    } catch (cause) {
      error.value = cause;
    } finally {
      submitting.value = false;
    }
  }

  function verdictVariant(verdict: GradedFeedback['verdict']): 'success' | 'warning' | 'danger' {
    switch (verdict) {
      case 'correct':
        return 'success';
      case 'partial':
        return 'warning';
      default:
        return 'danger';
    }
  }

  function ratingClass(rating: number): string {
    switch (rating) {
      case 1:
        return 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/80';
      case 2:
        return 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/80';
      case 3:
        return 'bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-600 shadow-sm shadow-emerald-500/20 dark:bg-emerald-600 dark:hover:bg-emerald-500 font-semibold ring-2 ring-emerald-500/30';
      case 4:
        return 'bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/80';
      default:
        return 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900';
    }
  }

  function isTypingTarget(target: EventTarget | null): boolean {
    return (
      target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    );
  }

  /** Whether focus is on a graded card's options. The choice options moved into the frame with the front face, so no
   * parent element can be a choice control and the answer is always "no". */
  function isChoiceTarget(_target: EventTarget | null): boolean {
    return false;
  }

  /**
   * Whether the focused control activates itself with Space or Enter. The window handler must leave those keys to a
   * button, link or checkbox in the page, otherwise the card reveals or submits instead of the control firing.
   */
  function isActivationTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
      target.closest(
        'button, a[href], input, select, textarea, summary, [role="button"], [role="checkbox"], [role="radio"], [role="switch"]',
      ) !== null
    );
  }

  /** The action shared by space/enter and swipe: a graded card requests the answer reveal, a self-graded card flips. */
  function applyReveal(): void {
    if (machineGraded.value) {
      if (!gradedRevealed.value) void revealGraded();
      return;
    }
    if (!revealed.value) void reveal();
  }

  /**
   * Maps one key decision onto the page's side effects. The key can come from the window (focus anywhere in the parent page:
   * options, buttons, dialogs) or from the frame (focus inside the card face); only the flags describing the focus differ, the
   * decision itself stays in review-shortcuts.ts. The decision is returned so the window handler can prevent the browser
   * default of a key the page handled.
   */
  function handleShortcut(
    key: string,
    modifiers: { alt: boolean; ctrl: boolean; meta: boolean },
    focus: { typing: boolean; choosing: boolean; composing: boolean; repeat: boolean },
  ): ReviewShortcut {
    const action = reviewShortcut(key, modifiers, {
      ...focus,
      feedback: feedback.value !== null,
      machineGraded: machineGraded.value,
      gradedRevealed: gradedRevealed.value,
      revealed: revealed.value,
      canUndo: lastUndo.value !== null,
    });
    switch (action.kind) {
      case 'ignore':
        return action;
      case 'swallow':
        // On a graded card awaiting an answer, 1–4 are disabled but the key is still swallowed, so the browser does not treat the digit as a hotkey.
        return action;
      case 'continue':
        continueNext();
        return action;
      case 'reveal':
        applyReveal();
        return action;
      case 'submit':
        void submitGraded();
        return action;
      case 'give_up':
        void giveUp();
        return action;
      case 'rate':
        void rate(action.rating);
        return action;
      case 'bury':
        void bury();
        return action;
      case 'suspend':
        void suspend();
        return action;
      case 'edit':
        gotoEdit();
        return action;
      case 'undo':
        void undo();
        return action;
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    // Space and Enter belong to the focused control: a header button, link or checkbox activates itself, and the page
    // must not reveal or submit the card instead.
    if ((event.key === ' ' || event.key === 'Enter') && isActivationTarget(event.target)) return;
    const action = handleShortcut(
      event.key,
      { alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey },
      {
        typing: isTypingTarget(event.target),
        choosing: isChoiceTarget(event.target),
        // keyCode 229 is the fallback signal in some browsers that do not set isComposing during composition.
        composing: event.isComposing || event.keyCode === 229,
        repeat: event.repeat,
      },
    );
    // Every decision but `ignore` says the page took the key, so its browser default must not also run.
    if (action.kind !== 'ignore') event.preventDefault();
  }

  /**
   * A key pressed inside the card face. The frame withholds keys typed into an answer control, except Enter in a
   * single-line input, which it forwards as the graded card's submit key. Choice options now live in the frame too, so
   * no parent-side focus flag applies here.
   */
  function onFrameKey(message: CardFrameKey): void {
    handleShortcut(
      message.key,
      { alt: message.alt, ctrl: message.ctrl, meta: message.meta },
      { typing: false, choosing: false, composing: false, repeat: false },
    );
  }

  // Phone swipe: when the touch lands on an input control/button/link it is not treated as a swipe.
  let touchStartX = 0;
  let touchStartY = 0;
  let tracking = false;

  function interactiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A';
  }

  function onTouchStart(event: React.TouchEvent): void {
    const touch = event.touches[0];
    if (event.touches.length !== 1 || !touch || interactiveTarget(event.target)) {
      tracking = false;
      return;
    }
    tracking = true;
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
  }

  function onTouchEnd(event: React.TouchEvent): void {
    const touch = event.changedTouches[0];
    if (!tracking || event.changedTouches.length !== 1 || !touch) {
      tracking = false;
      return;
    }
    tracking = false;
    const action = reviewSwipe(touch.clientX - touchStartX, touch.clientY - touchStartY, {
      feedback: feedback.value !== null,
      machineGraded: machineGraded.value,
      gradedRevealed: gradedRevealed.value,
      revealed: revealed.value,
    });
    if (action.kind === 'reveal') applyReveal();
    else if (action.kind === 'rate') void rate(action.rating);
  }

  // The quota is only read when the queue is empty (loading finished, no error); it is cleared while there are cards, so the next empty queue does not flash an old number first.
  View.watch(() => {
    if (loading.value || error.value) return;
    if (current.value) {
      extraStatus.value = null;
      return;
    }
    void loadExtraNew();
  });

  onMount(() => {
    void loadQueue();
    window.addEventListener('keydown', onKeydown);
    return () => {
      window.removeEventListener('keydown', onKeydown);
      // Speech and audio started from this card must not outlive the page that shows it.
      stopShortcodePlayback();
    };
  });
  return () => {
    const visibleFeedback = feedback.value;
    return (() => {
      const facePlaceholder = () => (
        <>
          {frontPending.value ? (
            <div className="pointer-events-none absolute inset-x-0 top-0">
              <Skeleton testId="review-face-loading" label={t.value('review.loading')} lines={2} />
            </div>
          ) : null}
        </>
      );
      return (
        <>
          {
            <title>
              {View.text(
                <>
                  {t.value('review.title')}
                  {' · aIELTS'}
                </>,
              )}
            </title>
          }{' '}
          <Page
            as="section"
            children={() => (
              <>
                {' '}
                <h1 className="sr-only">{t.value('review.title')}</h1>
                <div className="mb-5 flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <div
                      aria-live="polite"
                      className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-border shadow-xs text-xs font-medium text-muted-foreground"
                    >
                      {' '}
                      <span className="w-2 h-2 shrink-0 rounded-full bg-blue-500 animate-pulse" />{' '}
                      {newRemaining.value > 0 ? (
                        <>
                          <span data-testid="review-due-new" className="inline-flex items-center gap-1.5">
                            <span>{t.value('review.due_new')}</span>
                            <strong className="font-mono text-foreground text-sm">{newRemaining.value}</strong>
                          </span>
                          <span className="w-1 h-3 border-r border-input" />
                        </>
                      ) : null}
                      <span data-testid="review-due-review" className="inline-flex items-center gap-1.5">
                        <span>{t.value('review.due_review')}</span>
                        <strong className="font-mono text-foreground text-sm">{reviewRemaining.value}</strong>
                      </span>
                      <span className="w-1 h-3 border-r border-input" />
                      <span data-testid="review-session-done" className="text-muted-foreground">
                        {t.value('review.done', { new: newDone.value, review: reviewDone.value })}
                      </span>
                    </div>{' '}
                    {lastUndo.value && !visibleFeedback ? (
                      <Button
                        variant="outline"
                        size="sm"
                        testId="review-undo-last"
                        disabled={submitting.value}
                        onclick={() => void undo()}
                        children={() => (
                          <>
                            <Undo2 aria-hidden="true" className="size-3.5" />
                            <span>{undoLabel()}</span>
                          </>
                        )}
                      />
                    ) : null}
                    {scopeTags.length ? (
                      <div data-testid="review-scope-tags" className="flex flex-wrap items-center gap-1">
                        <span className="text-xs text-muted-foreground">{t.value('review.tag_scope')}</span>
                        {View.items(scopeTags).map((tag, __index) => (
                          <View.Fragment key={View.keyFor(tag)}>
                            {
                              <span className="inline-flex h-5 max-w-full items-center truncate rounded-full border border-border px-2 text-xs text-muted-foreground">
                                {tag}
                              </span>
                            }
                          </View.Fragment>
                        ))}
                      </div>
                    ) : null}
                  </div>{' '}
                  <a
                    href="/"
                    aria-label={t.value('sidebar.exit_review')}
                    data-testid="review-exit"
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X aria-hidden="true" className="size-4" />
                    <span className="hidden sm:inline">{t.value('sidebar.exit_review')}</span>
                  </a>
                </div>
                <div
                  role="group"
                  aria-label={t.value('review.title')}
                  onTouchStart={onTouchStart}
                  onTouchEnd={onTouchEnd}
                  className="card-elevated min-h-72 p-6 sm:p-10 rounded-2xl flex flex-col justify-center touch-manipulation select-none"
                >
                  {loading.value ? (
                    <Skeleton testId="review-loading" label={t.value('review.loading')} lines={2} />
                  ) : (
                    <>
                      {error.value ? (
                        <div data-testid="review-error" className="text-center space-y-4 py-6">
                          <p className="text-rose-700 dark:text-rose-300 font-medium">
                            {error.value instanceof ApiClientError
                              ? t.value(
                                  'error.' +
                                    (error.value.isConflict
                                      ? 'conflict'
                                      : error.value.isUnauthorized
                                        ? 'unauthorized'
                                        : error.value.isForbidden
                                          ? 'forbidden'
                                          : error.value.isNetworkError
                                            ? 'network'
                                            : 'unknown'),
                                )
                              : t.value('review.failed')}
                          </p>
                          <Button
                            variant="outline"
                            size="lg"
                            testId="review-retry"
                            onclick={() => void loadQueue()}
                            children={() => (
                              <>
                                <RefreshCw aria-hidden="true" className="size-4" />
                                <span>{t.value('common.retry')}</span>
                              </>
                            )}
                          />
                        </div>
                      ) : (
                        <>
                          {!current.value && extraLoading.value ? (
                            <Skeleton testId="review-extra-loading" label={t.value('review.loading')} lines={2} />
                          ) : (
                            <>
                              {!current.value ? (
                                <div data-testid="review-empty" className="text-center py-10">
                                  {' '}
                                  <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                                    {done.value > 0 ? (
                                      <PartyPopper aria-hidden="true" className="size-6" />
                                    ) : (
                                      <CircleCheckBig aria-hidden="true" className="size-6" />
                                    )}
                                  </div>
                                  <p className="text-lg font-medium text-foreground/90">{t.value('review.empty')}</p>
                                  {showExtra.value && extraStatus.value ? (
                                    <form
                                      data-testid="review-extra-new"
                                      noValidate={true}
                                      onSubmit={(event) => {
                                        event.preventDefault();
                                        void addExtraNew();
                                      }}
                                      className="mx-auto mt-6 max-w-sm space-y-3 rounded-xl border border-border p-4 text-left"
                                    >
                                      <p className="text-sm text-foreground">
                                        {t.value('review.extra_new.goal_done', { count: extraStatus.value.new_used })}
                                      </p>
                                      <div className="flex items-end gap-2">
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-baseline justify-between gap-2">
                                            <label
                                              htmlFor="review-extra-count"
                                              className="text-sm font-medium text-foreground"
                                            >
                                              {t.value('review.extra_new.count_label')}
                                            </label>
                                            <span id="review-extra-hint" className="text-xs text-muted-foreground">
                                              {t.value('review.extra_new.hint', { count: extraMax.value })}
                                            </span>
                                          </div>
                                          <input
                                            id="review-extra-count"
                                            type="number"
                                            min="1"
                                            max={extraMax.value}
                                            step="1"
                                            inputMode="numeric"
                                            data-testid="review-extra-count"
                                            value={extraCount.value}
                                            onInput={(event) => {
                                              extraCount.value = event.currentTarget.value;
                                              extraInvalid.value = false;
                                            }}
                                            aria-invalid={extraInvalid.value}
                                            aria-describedby="review-extra-hint"
                                            className="field-input mt-1.5 block w-full text-sm"
                                          />
                                        </div>
                                        <Button
                                          type="submit"
                                          testId="review-extra-submit"
                                          loading={extraBusy.value}
                                          children={() => (
                                            <>
                                              <Plus aria-hidden="true" className="size-4" />
                                              <span>{t.value('review.extra_new.submit')}</span>
                                            </>
                                          )}
                                        />
                                      </div>
                                      {extraInvalid.value ? (
                                        <p
                                          role="alert"
                                          data-testid="review-extra-invalid"
                                          className="text-xs text-destructive-foreground"
                                        >
                                          {t.value('review.extra_new.invalid', { max: extraMax.value })}
                                        </p>
                                      ) : null}
                                    </form>
                                  ) : null}
                                  <a
                                    href="/"
                                    className="mt-4 inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 hover:underline font-medium"
                                  >
                                    <ArrowLeft aria-hidden="true" className="size-4" />
                                    <span>{t.value('review.home')}</span>
                                  </a>
                                </div>
                              ) : (
                                <>
                                  {' '}
                                  <article
                                    data-testid="review-card"
                                    data-card-id={current.value.card_id}
                                    className="space-y-4"
                                  >
                                    <div className="flex items-center justify-between gap-3 pb-3 border-b border-border">
                                      <label className="flex items-center gap-2 -my-1 py-1 cursor-pointer">
                                        <Checkbox
                                          testId="review-scroll-toggle"
                                          label={t.value('review.scroll_to_answer')}
                                          onCheckedChange={(next) => setAnswerScroll(next)}
                                          checked={answerScrollEnabled.value}
                                          bind_checked={(__next) => {
                                            answerScrollEnabled.value = __next;
                                          }}
                                        />
                                        <span className="text-xs text-muted-foreground">
                                          {t.value('review.scroll_to_answer')}
                                        </span>
                                      </label>
                                      <button
                                        type="button"
                                        onClick={gotoEdit}
                                        data-testid="review-edit"
                                        className="text-xs text-muted-foreground hover:text-foreground hover:bg-muted px-2.5 py-1 rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer border border-input"
                                      >
                                        <Pencil aria-hidden="true" className="size-3.5" />
                                        <span>{t.value('review.edit')}</span>
                                      </button>
                                    </div>
                                    {renderFailed.value ? (
                                      <div
                                        role="alert"
                                        data-testid="review-render-notice"
                                        className="flex flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
                                      >
                                        <span>{t.value('review.render_failed')}</span>
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          testId="review-render-retry"
                                          onclick={retryRender}
                                          children={() => (
                                            <>
                                              <RefreshCw aria-hidden="true" className="size-4" />
                                              <span>{t.value('review.render_retry')}</span>
                                            </>
                                          )}
                                        />
                                      </div>
                                    ) : null}
                                    {!machineGraded.value ? (
                                      <>
                                        <div
                                          data-testid="review-front"
                                          className={
                                            questionHidden.value
                                              ? 'hidden'
                                              : frontReserve.value
                                                ? 'relative min-h-24'
                                                : 'relative'
                                          }
                                        >
                                          {frontInFrame.value ? (
                                            <>
                                              {facePlaceholder()}
                                              <div
                                                className={[
                                                  'transition-opacity duration-200 ',
                                                  frontPending.value ? 'opacity-0' : 'opacity-100',
                                                ].join('')}
                                              >
                                                <CardFrame
                                                  html={frontFace.value?.html ?? ''}
                                                  css={faceStyle(REVIEW_FRONT_CSS, frontFace.value?.css)}
                                                  bodyClass={frontFace.value?.body_class ?? 'card'}
                                                  side="question"
                                                  mediaBase={frontFace.value?.media_base ?? ''}
                                                  autoplay={frontFace.value?.autoplay ?? false}
                                                  avTags={frontFace.value?.av_tags}
                                                  ordinal={cardOrdinal.value}
                                                  title={t.value('note_preview.front')}
                                                  onkey={onFrameKey}
                                                  onanswer={onFrameAnswer}
                                                  shown={frontShown.value}
                                                  bind_shown={(__next) => {
                                                    frontShown.value = __next;
                                                  }}
                                                />
                                              </div>
                                            </>
                                          ) : (
                                            <>
                                              {' '}
                                              <div className="text-[1.2rem] whitespace-pre-wrap break-words leading-relaxed">
                                                {View.items(frontFallback.value).map((value, index) => (
                                                  <View.Fragment key={View.keyFor(index)}>
                                                    {<div>{value}</div>}
                                                  </View.Fragment>
                                                ))}
                                              </div>
                                            </>
                                          )}
                                        </div>
                                        {!essay.value ? (
                                          <>
                                            {' '}
                                            <div
                                              data-testid={revealed.value ? 'review-answer' : undefined}
                                              className={
                                                !revealed.value
                                                  ? 'hidden'
                                                  : questionHidden.value
                                                    ? ''
                                                    : 'border-t border-input pt-4'
                                              }
                                              ref={View.refFor(__input, 'answerStart', (__node) => {
                                                answerStart.value = __node;
                                              })}
                                            >
                                              {backInFrame.value ? (
                                                <>
                                                  {answerFrameArmed.value ? (
                                                    <CardFrame
                                                      html={revealed.value ? (backFace.value?.html ?? '') : ''}
                                                      css={faceStyle(REVIEW_BACK_CSS, backFace.value?.css)}
                                                      bodyClass={backFace.value?.body_class ?? 'card'}
                                                      ordinal={cardOrdinal.value}
                                                      side="answer"
                                                      mediaBase={backFace.value?.media_base ?? ''}
                                                      autoplay={backFace.value?.autoplay ?? false}
                                                      avTags={revealed.value ? backFace.value?.av_tags : undefined}
                                                      prewarm={answerMayHaveMath.value}
                                                      title={t.value('note_preview.back')}
                                                      onkey={onFrameKey}
                                                      onshown={(report) => onAnswerShown(report, true)}
                                                    />
                                                  ) : null}
                                                </>
                                              ) : (
                                                <>
                                                  {revealed.value ? (
                                                    <div className="text-lg whitespace-pre-wrap break-words leading-relaxed">
                                                      {View.items(answerFallback.value).map((value, index) => (
                                                        <View.Fragment key={View.keyFor(index)}>
                                                          {<div>{value}</div>}
                                                        </View.Fragment>
                                                      ))}
                                                    </div>
                                                  ) : null}
                                                </>
                                              )}
                                            </div>
                                          </>
                                        ) : null}
                                        {revealed.value ? (
                                          <>
                                            {essay.value ? (
                                              <>
                                                {' '}
                                                <div
                                                  className="space-y-4"
                                                  ref={View.refFor(__input, 'answerStart', (__node) => {
                                                    answerStart.value = __node;
                                                  })}
                                                >
                                                  {essayText.value.trim() !== '' ? (
                                                    <div
                                                      data-testid="review-essay-given"
                                                      className="border-t border-input pt-4"
                                                    >
                                                      <div className="text-xs text-zinc-500 mb-1">
                                                        {t.value('review.graded.given')}
                                                      </div>
                                                      <div className="text-lg whitespace-pre-wrap break-words leading-relaxed">
                                                        {essayText.value}
                                                      </div>
                                                    </div>
                                                  ) : null}
                                                  <div
                                                    data-testid="review-answer"
                                                    className="border-t border-input pt-4"
                                                  >
                                                    <div className="text-xs text-zinc-500 mb-1">
                                                      {t.value('review.essay.reference')}
                                                    </div>
                                                    {backFace.value && backFace.value.html ? (
                                                      <CardFrame
                                                        html={backFace.value.html}
                                                        css={faceStyle(REVIEW_BACK_CSS, backFace.value.css)}
                                                        bodyClass={backFace.value.body_class}
                                                        ordinal={cardOrdinal.value}
                                                        side="answer"
                                                        mediaBase={backFace.value.media_base}
                                                        autoplay={backFace.value.autoplay ?? false}
                                                        avTags={backFace.value.av_tags}
                                                        title={t.value('note_preview.back')}
                                                        onkey={onFrameKey}
                                                        onshown={(report) => onAnswerShown(report, false)}
                                                      />
                                                    ) : (
                                                      <>
                                                        {answerFallback.value.length ? (
                                                          <div className="text-lg whitespace-pre-wrap break-words leading-relaxed">
                                                            {View.items(answerFallback.value).map((value, index) => (
                                                              <View.Fragment key={View.keyFor(index)}>
                                                                {<div>{value}</div>}
                                                              </View.Fragment>
                                                            ))}
                                                          </div>
                                                        ) : (
                                                          <p
                                                            data-testid="review-essay-no-reference"
                                                            className="text-sm text-muted-foreground"
                                                          >
                                                            {t.value('review.essay.no_reference')}
                                                          </p>
                                                        )}
                                                      </>
                                                    )}
                                                  </div>
                                                </div>
                                              </>
                                            ) : null}
                                            <div
                                              data-testid="review-action-bar"
                                              className={[ACTION_BAR, ' space-y-2'].join('')}
                                              ref={View.refFor(__input, 'actionBar', (__node) => {
                                                actionBar.value = __node;
                                              })}
                                            >
                                              {' '}
                                              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                                                <span>{t.value('review.ratings')}</span>
                                                <HelpTip
                                                  testId="review-ratings-help"
                                                  label={t.value('help.review.ratings_label')}
                                                  text={t.value('help.review.ratings')}
                                                />
                                              </div>{' '}
                                              <div
                                                aria-label={t.value('review.ratings')}
                                                className="grid grid-cols-4 gap-2 sm:gap-3"
                                              >
                                                {View.items([1, 2, 3, 4]).map((rating, __index) => (
                                                  <View.Fragment key={View.keyFor(__index)}>
                                                    {
                                                      <button
                                                        type="button"
                                                        disabled={submitting.value}
                                                        onClick={() => void rate(rating)}
                                                        data-rating={rating}
                                                        className={[
                                                          'min-h-12 py-2 px-1 sm:px-3 rounded-xl font-medium transition-all btn-press disabled:opacity-50 cursor-pointer text-center ',
                                                          ratingClass(rating),
                                                        ].join('')}
                                                      >
                                                        <span className="block text-sm font-semibold">
                                                          {t.value(`review.rating.${rating}`)}
                                                        </span>
                                                      </button>
                                                    }
                                                  </View.Fragment>
                                                ))}
                                              </div>
                                            </div>
                                          </>
                                        ) : (
                                          <div
                                            data-testid="review-action-bar"
                                            className={ACTION_BAR}
                                            ref={View.refFor(__input, 'actionBar', (__node) => {
                                              actionBar.value = __node;
                                            })}
                                          >
                                            <button
                                              type="button"
                                              data-testid="review-reveal"
                                              onClick={() => void reveal()}
                                              className="w-full min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 font-semibold transition-all btn-press shadow-sm cursor-pointer"
                                            >
                                              <Eye aria-hidden="true" className="size-4" />
                                              <span>{t.value('review.show_answer')}</span>
                                            </button>
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        {' '}
                                        <div className="space-y-4">
                                          <div
                                            data-testid="review-graded-prompt"
                                            className={frontReserve.value ? 'relative min-h-24' : 'relative'}
                                          >
                                            {frontInFrame.value ? (
                                              <>
                                                {facePlaceholder()}
                                                <div
                                                  className={[
                                                    'transition-opacity duration-200 ',
                                                    frontPending.value ? 'opacity-0' : 'opacity-100',
                                                  ].join('')}
                                                >
                                                  <CardFrame
                                                    html={frontFace.value?.html ?? ''}
                                                    css={faceStyle(REVIEW_FRONT_CSS, frontFace.value?.css)}
                                                    bodyClass={frontFace.value?.body_class ?? 'card'}
                                                    ordinal={cardOrdinal.value}
                                                    side="question"
                                                    mediaBase={frontFace.value?.media_base ?? ''}
                                                    autoplay={frontFace.value?.autoplay ?? false}
                                                    avTags={frontFace.value?.av_tags}
                                                    title={t.value('note_preview.front')}
                                                    onkey={onFrameKey}
                                                    onanswer={onFrameAnswer}
                                                    shown={frontShown.value}
                                                    bind_shown={(__next) => {
                                                      frontShown.value = __next;
                                                    }}
                                                  />
                                                </div>
                                              </>
                                            ) : (
                                              <>
                                                {' '}
                                                <div className="text-[1.2rem] whitespace-pre-wrap break-words leading-relaxed">
                                                  {View.items(frontFallback.value).map((value, index) => (
                                                    <View.Fragment key={View.keyFor(index)}>
                                                      {<div>{value}</div>}
                                                    </View.Fragment>
                                                  ))}
                                                </div>
                                              </>
                                            )}
                                          </div>{' '}
                                          <div
                                            data-testid={
                                              visibleFeedback
                                                ? 'review-graded-result'
                                                : gradedRevealed.value
                                                  ? 'review-graded-revealed'
                                                  : undefined
                                            }
                                            className={
                                              gradedRevealed.value || visibleFeedback
                                                ? 'space-y-4 border-t border-input pt-4'
                                                : 'hidden'
                                            }
                                            ref={View.refFor(__input, 'answerStart', (__node) => {
                                              answerStart.value = __node;
                                            })}
                                          >
                                            {visibleFeedback ? (
                                              <div className="flex items-center justify-between">
                                                <Badge
                                                  variant={verdictVariant(visibleFeedback.verdict)}
                                                  testId="review-graded-verdict"
                                                  class="gap-1.5 px-3 py-1 text-sm font-semibold"
                                                  children={() => (
                                                    <>
                                                      {visibleFeedback.verdict === 'correct' ? (
                                                        <CircleCheckBig
                                                          strokeWidth={2.5}
                                                          aria-hidden="true"
                                                          className="size-4 text-emerald-600 dark:text-emerald-400"
                                                        />
                                                      ) : (
                                                        <>
                                                          {visibleFeedback.verdict === 'partial' ? (
                                                            <CircleAlert
                                                              strokeWidth={2.5}
                                                              aria-hidden="true"
                                                              className="size-4 text-amber-600 dark:text-amber-400"
                                                            />
                                                          ) : (
                                                            <CircleX
                                                              strokeWidth={2.5}
                                                              aria-hidden="true"
                                                              className="size-4 text-rose-600 dark:text-rose-400"
                                                            />
                                                          )}
                                                        </>
                                                      )}
                                                      <span>{t.value(`review.graded.${visibleFeedback.verdict}`)}</span>
                                                    </>
                                                  )}
                                                />
                                                <Badge
                                                  testId="review-graded-score"
                                                  class="px-2.5 py-1 font-mono"
                                                  children={() => (
                                                    <>
                                                      {t.value('review.graded.score')}
                                                      {' · '}
                                                      {Math.round(visibleFeedback.score * 100)}
                                                      {'% '}
                                                    </>
                                                  )}
                                                />
                                              </div>
                                            ) : null}
                                            <div>
                                              <div className="text-xs text-zinc-500 mb-1">
                                                {t.value('review.graded.answer')}
                                              </div>
                                              {visibleFeedback?.breakdown && visibleFeedback.breakdown.length ? (
                                                <>
                                                  {' '}
                                                  <ul
                                                    data-testid="review-graded-breakdown"
                                                    className="space-y-1.5 text-lg"
                                                  >
                                                    {View.items(visibleFeedback.breakdown).map((item, index) => (
                                                      <View.Fragment key={View.keyFor(index)}>
                                                        {
                                                          <li
                                                            data-testid="review-graded-breakdown-item"
                                                            data-correct={item.correct}
                                                            className="flex items-start gap-2"
                                                          >
                                                            {item.correct ? (
                                                              <Check
                                                                strokeWidth={3}
                                                                aria-label={t.value('review.graded.correct')}
                                                                className="mt-1.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                                                              />
                                                            ) : (
                                                              <X
                                                                strokeWidth={3}
                                                                aria-label={t.value('review.graded.incorrect')}
                                                                className="mt-1.5 size-4 shrink-0 text-rose-600 dark:text-rose-400"
                                                              />
                                                            )}
                                                            <div className="min-w-0 break-words font-medium [&_p]:m-0">
                                                              {item.canonical !== undefined ? (
                                                                <>
                                                                  <span
                                                                    data-testid="review-graded-canonical-label"
                                                                    className="text-xs text-muted-foreground mr-1.5"
                                                                  >
                                                                    {t.value('review.graded.canonical_label')}
                                                                    {':'}
                                                                  </span>
                                                                  <span>{item.canonical}</span>
                                                                  {item.alternatives && item.alternatives.length > 0 ? (
                                                                    <span
                                                                      data-testid="review-graded-alternatives"
                                                                      className="ml-2 text-sm font-normal text-muted-foreground"
                                                                    >
                                                                      {' ('}
                                                                      {t.value('review.graded.also_accepted')}
                                                                      {': '}
                                                                      {item.alternatives.join(' / ')}
                                                                      {') '}
                                                                    </span>
                                                                  ) : null}
                                                                </>
                                                              ) : (
                                                                <span
                                                                  dangerouslySetInnerHTML={{ __html: item.answer_html }}
                                                                />
                                                              )}
                                                            </div>
                                                          </li>
                                                        }
                                                      </View.Fragment>
                                                    ))}
                                                  </ul>
                                                </>
                                              ) : (
                                                <>
                                                  {' '}
                                                  <div data-testid="review-graded-answer">
                                                    {answerFrameArmed.value ? (
                                                      <CardFrame
                                                        html={
                                                          !gradedRevealed.value && !visibleFeedback
                                                            ? ''
                                                            : visibleFeedback
                                                              ? (visibleFeedback.back?.html ??
                                                                visibleFeedback.answer_html)
                                                              : revealedAnswerHTML.value
                                                        }
                                                        css={faceStyle(
                                                          visibleFeedback ? REVIEW_ANSWER_CSS : REVIEW_BACK_CSS,
                                                          visibleFeedback
                                                            ? (visibleFeedback.back?.css ?? backFace.value?.css)
                                                            : backFace.value?.css,
                                                        )}
                                                        bodyClass={
                                                          visibleFeedback
                                                            ? (visibleFeedback.back?.body_class ??
                                                              backFace.value?.body_class ??
                                                              'card')
                                                            : (backFace.value?.body_class ?? 'card')
                                                        }
                                                        ordinal={cardOrdinal.value}
                                                        side="answer"
                                                        mediaBase={
                                                          visibleFeedback
                                                            ? feedbackMediaBase.value
                                                            : revealedMediaBase.value
                                                        }
                                                        autoplay={
                                                          visibleFeedback
                                                            ? (visibleFeedback.back?.autoplay ??
                                                              backFace.value?.autoplay ??
                                                              false)
                                                            : (backFace.value?.autoplay ?? false)
                                                        }
                                                        avTags={
                                                          visibleFeedback
                                                            ? (visibleFeedback.back?.av_tags ?? [])
                                                            : revealedAVTags.value
                                                        }
                                                        prewarm={answerMayHaveMath.value}
                                                        title={t.value('note_preview.back')}
                                                        onkey={onFrameKey}
                                                        onshown={(report) => onAnswerShown(report, !visibleFeedback)}
                                                      />
                                                    ) : null}
                                                  </div>
                                                </>
                                              )}
                                            </div>
                                            {visibleFeedback ? (
                                              <>
                                                {visibleFeedback.given ? (
                                                  <div className="text-sm text-muted-foreground">
                                                    <span className="text-xs text-zinc-500">
                                                      {t.value('review.graded.given')}
                                                    </span>
                                                    {' · '}
                                                    {visibleFeedback.given}
                                                  </div>
                                                ) : null}
                                                {visibleFeedback.parsed ? (
                                                  <div className="text-sm text-muted-foreground">
                                                    <span className="text-xs text-zinc-500">
                                                      {t.value('review.graded.parsed')}
                                                    </span>
                                                    {' · '}
                                                    {visibleFeedback.parsed}
                                                  </div>
                                                ) : null}
                                                <div
                                                  data-testid="review-graded-rating"
                                                  className="text-sm text-zinc-500"
                                                >
                                                  {t.value('review.graded.rating')}
                                                  {' · '}
                                                  {t.value(`review.rating.${visibleFeedback.rating}`)}
                                                </div>
                                                <div
                                                  data-testid="review-action-bar"
                                                  className={[ACTION_BAR, ' flex gap-3'].join('')}
                                                  ref={View.refFor(__input, 'actionBar', (__node) => {
                                                    actionBar.value = __node;
                                                  })}
                                                >
                                                  <button
                                                    type="button"
                                                    onClick={continueNext}
                                                    data-testid="review-graded-continue"
                                                    className="flex-1 min-h-12 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors btn-press cursor-pointer"
                                                  >
                                                    {t.value('review.graded.continue')}
                                                  </button>
                                                  <button
                                                    type="button"
                                                    disabled={submitting.value}
                                                    onClick={() => void undo()}
                                                    data-testid="review-undo"
                                                    className="flex-1 min-h-12 rounded-xl border border-input hover:bg-muted font-medium disabled:opacity-50 transition-colors btn-press cursor-pointer"
                                                  >
                                                    {t.value('review.undo')}
                                                  </button>
                                                </div>
                                              </>
                                            ) : (
                                              <>
                                                {gradedRevealed.value ? (
                                                  <div
                                                    data-testid="review-action-bar"
                                                    className={ACTION_BAR}
                                                    ref={View.refFor(__input, 'actionBar', (__node) => {
                                                      actionBar.value = __node;
                                                    })}
                                                  >
                                                    <button
                                                      type="button"
                                                      disabled={submitting.value}
                                                      onClick={() => void giveUp()}
                                                      data-testid="review-graded-give-up"
                                                      className="w-full min-h-12 rounded-xl border border-rose-300 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-medium disabled:opacity-50 transition-colors btn-press cursor-pointer"
                                                    >
                                                      {t.value('review.graded.give_up')}
                                                    </button>
                                                  </div>
                                                ) : null}
                                              </>
                                            )}
                                          </div>
                                          {!gradedRevealed.value && !visibleFeedback ? (
                                            <div
                                              data-testid="review-action-bar"
                                              className={[ACTION_BAR, ' space-y-3'].join('')}
                                              ref={View.refFor(__input, 'actionBar', (__node) => {
                                                actionBar.value = __node;
                                              })}
                                            >
                                              {' '}
                                              {needAnswer.value ? (
                                                <p
                                                  data-testid="review-graded-need-answer"
                                                  className="text-sm text-rose-700 dark:text-rose-300"
                                                >
                                                  {t.value('review.graded.need_answer')}
                                                </p>
                                              ) : null}
                                              <div className="flex gap-3">
                                                <button
                                                  type="button"
                                                  disabled={submitting.value}
                                                  onClick={() => void submitGraded()}
                                                  data-testid="review-graded-submit"
                                                  className="flex-1 min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-semibold hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-50 transition-colors btn-press cursor-pointer"
                                                >
                                                  <Check aria-hidden="true" className="size-4" />
                                                  <span>{t.value('review.graded.submit')}</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  disabled={submitting.value}
                                                  onClick={() => void revealGraded()}
                                                  data-testid="review-graded-reveal"
                                                  className="flex-1 min-h-12 inline-flex items-center justify-center gap-2 rounded-xl border border-input hover:bg-muted font-medium disabled:opacity-50 transition-colors btn-press cursor-pointer"
                                                >
                                                  <Eye aria-hidden="true" className="size-4" />
                                                  <span>{t.value('review.graded.show_answer')}</span>
                                                </button>
                                              </div>
                                            </div>
                                          ) : null}
                                        </div>
                                      </>
                                    )}
                                    {!visibleFeedback ? (
                                      <div className="pt-4 border-t border-border flex items-center text-xs text-muted-foreground">
                                        <div className="flex items-center gap-2">
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            testId="review-bury"
                                            disabled={submitting.value}
                                            onclick={() => void bury()}
                                            children={() => (
                                              <>
                                                <EyeOff aria-hidden="true" className="size-3.5" />
                                                <span>{t.value('review.bury')}</span>
                                              </>
                                            )}
                                          />
                                          <Button
                                            variant="outline"
                                            size="sm"
                                            testId="review-suspend"
                                            disabled={submitting.value}
                                            onclick={() => void suspend()}
                                            children={() => (
                                              <>
                                                <Pause aria-hidden="true" className="size-3.5" />
                                                <span>{t.value('review.suspend')}</span>
                                              </>
                                            )}
                                          />{' '}
                                          <HelpTip
                                            testId="review-bury-hint"
                                            label={t.value('help.review.bury_label')}
                                            text={t.value('review.bury_hint')}
                                          />
                                        </div>
                                      </div>
                                    ) : null}
                                  </article>
                                </>
                              )}
                            </>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
                <p className="mt-4 text-center text-xs text-muted-foreground">
                  {visibleFeedback
                    ? t.value('review.shortcuts_result')
                    : machineGraded.value
                      ? gradedRevealed.value
                        ? t.value('review.shortcuts_give_up')
                        : t.value('review.shortcuts_graded')
                      : revealed.value
                        ? t.value('review.shortcuts')
                        : t.value('review.shortcuts_reveal')}
                  {lastUndo.value ? ` · ${t.value('review.shortcuts_undo')}` : ''}
                </p>
              </>
            )}
          />
        </>
      );
    })();
  };
});
export default ReviewView;
