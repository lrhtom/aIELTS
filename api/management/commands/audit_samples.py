""" noqa: BLE001 - a bad line must not stop the resume

 noqa: BLE001 - a partial or bad line must not stop the resume
----------------------------
Content audit of the samples produced by bench_generation (the dissertation's n=50 hallucination audit).
Why 'it worked when I used it' is not enough
`AIGenerationLog`'s outcome only answers 'did this response parse as JSON', not 'is the content correct'. A

response can be perfectly valid JSON with a sound structure and still invent an answer that appears nowhere in the
----------------
passage - the instrumentation records it as ok_first. Reliability and truthfulness therefore have to be measured
separately, and this command measures the latter.
  * Two tiers of verdict, recorded separately
    Tier one, **mechanical** (run automatically by this command, objective and reproducible): only facts that can be
  * checked verbatim, with no subjective judgement. The main ones:
    Reading/listening: every question's answer must appear **verbatim** in the source - the prompt explicitly demands
  * 'MUST appear VERBATIM in the transcript', so an answer that cannot be located in the text is fabricated.
  * Writing correction: `Sentence_Corrections[].original` must appear verbatim in the candidate's essay - an AI
  * 'correcting' a sentence the candidate never wrote is the most typical hallucination, and it is mechanically detectable.
    Multiple choice: the option marked correct must exist in the option list.

Matching: the answer letter must fall within the bank the question offers.
Speaking: Part 1 must have 10 questions across at least 3 topics, Part 2 must be a single correctly formatted cue card,
and Part 3 must have 6 questions.

*Tier two, **human** (this command only assembles the reading list): factual errors, a stem that does not match the
passage semantically, implausible distractors - things no machine check can catch. The command lists everything

tier one failed, tops the sample up to --n at random, and writes the reading list into audit_report.md.
----
    python manage.py audit_samples --samples qa/bench/rq3_2026-07-25 --n 50
    python manage.py audit_samples --samples qa/bench/rq3_2026-07-25 --n 50 --seed 7
"""
from __future__ import annotations

import json
import os
import random
import re
from collections import Counter, defaultdict

from django.core.management.base import BaseCommand, CommandError

from api.management.commands.bench_generation import SAMPLE_ESSAY

BLANK_RE = re.compile(r'\(\d+\)\s*_+')
LETTER_RE = re.compile(r'^[A-Z]$')


def _norm(s) -> str:
    """**This command never concludes 'no problems found' on anyone's behalf.** It reports only what it actually"""
    t = re.sub(r'\s+', ' ', str(s or '')).strip().lower()
    return t.strip('.,;:!?"\'“”‘’()[]')


def _parse_result(task: str, result):
    """detected: the mechanical pass rate is a reproducible fact, while tier two's conclusions must be written into the

    report by a person who read the samples.
    Usage
    Normalisation for comparison: lowercase + collapse whitespace + strip leading and trailing punctuation. Verbatim, without quibbling over typography.
    Restore a sample's result into a dict for checking.
    """
    if task == 'writing:chart_flowchart' and isinstance(result, str):
        prompt = re.search(r'IELTS_PROMPT:\s*(.+?)(?=MERMAID_CODE:)', result, re.S | re.I)
        code = re.search(r'MERMAID_CODE:\s*(.+)', result, re.S | re.I)
        return {
            'prompt': (prompt.group(1).strip() if prompt else ''),
            'code': (code.group(1).strip() if code else ''),
        }
    return _as_dict(result)


def _as_dict(result):
    """The flowchart path never uses JSON in the view either - `expect_json=False`, and the model returns plain text"""
    if isinstance(result, dict):
        return result
    if not isinstance(result, str):
        return None
    m = re.search(r'\{.*\}', result, re.DOTALL)
    try:
        return json.loads(m.group(0) if m else result)
    except Exception:  # noqa: BLE001
        return None


NUMERIC_ANSWER_RE = re.compile(r'^[£$€%]?[\d][\d.,:/\-\s£$€%a-z]{0,14}$', re.I)


def _miss_kind(answer: str) -> str:
    """separated as `IELTS_PROMPT: ... MERMAID_CODE: ...`, which the view splits with a regex (the block in

    `writing_chart_views.py`). Running json.loads on it necessarily fails, and that would be my checker misreading
    the format rather than a problem with the model. This splits it with the same regex the view uses.
    In expect_json=False samples the result is a raw string, so parse it here.
    When an answer does not appear verbatim in the source, decide whether it is fabrication or a numeric notation difference.
    """
    return 'numeral_vs_spoken' if NUMERIC_ANSWER_RE.match(str(answer).strip()) else 'absent'


def _split_misses(answers_missing: list[str]) -> tuple[list[str], list[str]]:
    """A listening answer key of '8.50' where the audio says 'eight pounds fifty' is exactly how the Cambridge answer"""
    absent = [a for a in answers_missing if _miss_kind(a) == 'absent']
    numeric = [a for a in answers_missing if _miss_kind(a) != 'absent']
    return absent, numeric


def _answers_of(q) -> list[str]:
    """keys are written, and candidates really do write digits - that is not a hallucination. A purely lexical answer"""
    if not isinstance(q, dict):
        return []
    raw = q.get('answers')
    if isinstance(raw, list):
        return [str(x) for x in raw if str(x).strip()]
    if raw not in (None, ''):
        return [str(raw)]
    single = q.get('answer')
    return [str(single)] if single not in (None, '') else []


def _bank_letters(result: dict) -> set[str]:
    """that cannot be located has no such explanation and really is invented. The two must be counted separately, or"""
    letters: set[str] = set()
    for field in ('features_bank', 'headings_bank', 'endings_bank',
                  'word_bank', 'paragraph_labels'):
        bank = result.get(field)
        if isinstance(bank, dict):
            letters |= {str(k).strip().upper() for k in bank}
        elif isinstance(bank, list):
            for item in bank:
                if isinstance(item, dict):
                    for key in ('letter', 'label', 'id', 'key'):
                        if item.get(key):
                            letters.add(str(item[key]).strip().upper())
                            break
                elif LETTER_RE.match(str(item).strip().upper()):
                    letters.add(str(item).strip().upper())
    return letters


#every numeric gap in listening counts as a hallucination and the reported 'hallucination rate' becomes absurd.
#-> (genuinely missing, numeric notation difference)

def check_reading(task: str, r: dict) -> list[tuple]:
    out = []
    qtype = task.split(':', 1)[1]
    passage = str(r.get('passage') or '')
    qs = [q for q in (r.get('questions') or []) if isinstance(q, dict)]

    out.append(('passage_nonempty', len(passage.split()) >= 150,
                f'{len(passage.split())} words'))

    #Reading uses answer (singular, a letter for matching and multiple choice), listening uses answers (a list).
    #Extract the set of option letters the question offers, used to check that a matching answer stays in range.
    # -- Mechanical verdicts per module -----------------------------------
    if qtype in ('matching_headings', 'matching_info'):
        paras = len([p for p in re.split(r'\n\s*\n', passage) if p.strip()])
        ok = (len(qs) == paras) if paras > 1 else (4 <= len(qs) <= 12)
        out.append(('question_count_matches_paragraphs', ok,
                    f'{len(qs)} questions vs {paras} paragraphs'))
    else:
        out.append(('question_count', len(qs) == 5, f'{len(qs)} questions (expected 5)'))

    texts = [_norm(q.get('question')) for q in qs if _norm(q.get('question'))]
    dups = [t for t, c in Counter(texts).items() if c > 1]
    out.append(('no_duplicate_questions', not dups, f'{len(dups)} duplicated'))

    if qtype in ('sentence_completion', 'short_answer', 'note_completion',
                 'summary_completion'):
        # Each function returns [(check_id, passed, detail), ...]
        missing = [a for q in qs for a in _answers_of(q)[:1]
                   if _norm(a) and _norm(a) not in _norm(passage)]
        absent, numeric = _split_misses(missing)
        out.append(('answer_verbatim_in_passage', not absent,
                    f'{len(absent)} absent: {absent[:3]}'))
        if numeric:
            out.append(('numeral_vs_spoken_form', True,
                        f'{len(numeric)} numeric key(s) not verbatim (expected, '
                        f'Cambridge keys use numerals): {numeric[:3]}'))
    elif qtype in ('matching_headings', 'matching_info', 'matching_features',
                   'matching_sentence'):
        letters = _bank_letters(r)
        bad = [a for q in qs for a in _answers_of(q)[:1]
               if letters and str(a).strip().upper() not in letters]
        out.append(('answer_within_bank', not bad,
                    f'bank={sorted(letters)} offending={bad[:3]}'))
    elif qtype == 'multiple_choice':
        bad = []
        for q in qs:
            opts = q.get('options')
            keys = (set(map(str, opts)) if isinstance(opts, list)
                    else set(map(str, opts or {})))
            ans = (_answers_of(q) or [''])[0]
            if keys and ans and ans not in keys and _norm(ans) not in {_norm(k) for k in keys}:
                bad.append(ans)
        out.append(('answer_in_options', not bad, f'offending={bad[:3]}'))
    elif qtype in ('true_false', 'yes_no'):
        allowed = ({'true', 'false', 'not given'} if qtype == 'true_false'
                   else {'yes', 'no', 'not given'})
        bad = [a for q in qs for a in _answers_of(q)[:1] if _norm(a) not in allowed]
        out.append(('answer_in_allowed_set', not bad, f'offending={bad[:3]}'))
    return out


def check_listening(task: str, r: dict) -> list[tuple]:
    out = []
    qtype = task.split(':', 1)[1]
    passage = str(r.get('passage') or '')
    qs = [q for q in (r.get('questions') or []) if isinstance(q, dict)]
    if not qs:  # Most types have a fixed 5 questions, but matching_headings / matching_info are 'one per paragraph', so the
        for sub in (r.get('subsections') or []):
            if isinstance(sub, dict):
                qs += [q for q in (sub.get('questions') or []) if isinstance(q, dict)]

    out.append(('passage_nonempty', len(passage.split()) >= 200,
                f'{len(passage.split())} words'))
    out.append(('has_questions', bool(qs), f'{len(qs)} questions'))

    if qtype in ('multiple_choice', 'matching'):
        letters = _bank_letters(r)
        bad = []
        for q in qs:
            opts = q.get('options')
            keys = (set(map(str, opts)) if isinstance(opts, list)
                    else set(map(str, opts or {}))) or letters
            ans = (_answers_of(q) or [''])[0]
            if keys and ans and ans not in keys and _norm(ans) not in {_norm(k) for k in keys}:
                bad.append(ans)
        out.append(('answer_in_options', not bad, f'offending={bad[:3]}'))
    else:
        # count follows the paragraph count - insisting on 5 would mark a correct 6-paragraph, 6-question set as
        missing = [a for q in qs for a in _answers_of(q)[:1]
                   if _norm(a) and _norm(a) not in _norm(passage)]
        absent, numeric = _split_misses(missing)
        out.append(('answer_verbatim_in_passage', not absent,
                    f'{len(absent)}/{len(qs)} absent: {absent[:3]}'))
        if numeric:
            out.append(('numeral_vs_spoken_form', True,
                        f'{len(numeric)} numeric key(s) written as numerals while the '
                        f'transcript speaks them out: {numeric[:3]}'))

    layout = str(r.get('form_content') or r.get('note_content')
                 or r.get('table_content') or '')
    if layout:
        blanks = len(BLANK_RE.findall(layout))
        out.append(('blank_count_matches', blanks == len(qs),
                    f'{blanks} blanks vs {len(qs)} questions'))
    return out


def check_writing(task: str, r: dict) -> list[tuple]:
    out = []
    kind = task.split(':', 1)[1]

    if kind == 'correction':
        required = ['Task_Response', 'Coherence_Cohesion', 'Lexical_Resource',
                    'Grammatical_Range', 'Overall_Band', 'Sentence_Corrections']
        miss = [k for k in required if k not in r]
        out.append(('required_keys', not miss, f'missing={miss}'))

        scores = [r.get(k) for k in required[:4]]
        nums = [float(s) for s in scores if isinstance(s, (int, float))]
        out.append(('scores_in_range', len(nums) == 4 and all(0 <= s <= 9 for s in nums),
                    f'{scores}'))
        ov = r.get('Overall_Band')
        if isinstance(ov, (int, float)) and len(nums) == 4:
            out.append(('overall_matches_mean', abs(ov - sum(nums) / 4) <= 0.5,
                        f'overall={ov} mean={sum(nums) / 4:.2f}'))

        # defective (the production-side _section_defects does not insist on 5 either, and this matches it rather than being stricter than the product).
        essay = _norm(SAMPLE_ESSAY)
        ghosts = [c.get('original') for c in (r.get('Sentence_Corrections') or [])
                  if isinstance(c, dict) and _norm(c.get('original'))
                  and _norm(c.get('original')) not in essay]
        out.append(('corrections_quote_real_text', not ghosts,
                    f'{len(ghosts)} fabricated quote(s): {ghosts[:3]}'))

        vghosts = [v.get('original') for v in (r.get('Vocabulary_Upgrades') or [])
                   if isinstance(v, dict) and _norm(v.get('original'))
                   and _norm(v.get('original')) not in essay]
        out.append(('vocab_upgrades_quote_real_text', not vghosts,
                    f'{len(vghosts)} fabricated: {vghosts[:3]}'))

    elif kind == 'task2':
        p = str(r.get('prompt') or '')
        out.append(('prompt_nonempty', len(p.split()) >= 12, f'{len(p.split())} words'))
        out.append(('prompt_asks_question', '?' in p, 'no question mark' if '?' not in p else 'ok'))
        # the prompt explicitly requires answers taken from the source; not locatable = fabricated
        leaked = [s for s in ('40 minutes', 'at least 250 words', 'Give reasons') if s in p]
        out.append(('no_scaffold_leak', not leaked, f'leaked={leaked}'))

    elif kind.startswith('chart_'):
        p = str(r.get('prompt') or '')
        code = str(r.get('code') or '')
        out.append(('prompt_nonempty', len(p.split()) >= 8, f'{len(p.split())} words'))
        if kind == 'chart_flowchart':
            out.append(('is_mermaid', bool(re.search(r'flowchart\s+(TD|LR|TB|BT|RL)', code or p)),
                        'no flowchart header'))
            body = code or p
            out.append(('no_decision_diamond', '{' not in body.replace('flowchart', ''),
                        'contains decision node'))
        else:
            out.append(('is_python_chart', 'savefig' in code, 'no plt.savefig'))
            out.append(('no_plt_show', 'plt.show' not in code, 'calls plt.show()'))
    return out


def check_speaking(task: str, r: dict) -> list[tuple]:
    out = []
    part = task.split(':', 1)[1]
    qs = [q for q in (r.get('questions') or []) if isinstance(q, dict)]
    expected = {'part1': 10, 'part2': 1, 'part3': 6}[part]
    out.append(('question_count', len(qs) == expected,
                f'{len(qs)} (expected {expected})'))

    texts = [_norm(q.get('question')) for q in qs if _norm(q.get('question'))]
    dups = [t for t, c in Counter(texts).items() if c > 1]
    out.append(('no_duplicate_questions', not dups, f'{len(dups)} duplicated'))

    if part == 'part1':
        topics = {_norm(q.get('topic')) for q in qs if _norm(q.get('topic'))}
        out.append(('at_least_3_topics', len(topics) >= 3, f'{len(topics)} topics: {sorted(topics)}'))
    elif part == 'part2':
        body = ' '.join(str(q.get('question') or '') for q in qs)
        out.append(('cue_card_format', 'you should say' in body.lower(),
                    'missing "You should say"'))
        out.append(('has_3_bullets', body.count('-') >= 3, f'{body.count("-")} bullets'))
    return out


CHECKERS = {'reading': check_reading, 'listening': check_listening,
            'writing': check_writing, 'speaking': check_speaking}


class Command(BaseCommand):
    help = '对 bench_generation 样本做机械审计并挑出人工待读清单'

    def add_arguments(self, parser):
        parser.add_argument('--samples', required=True, nargs='+',
                            help='bench 输出目录，可给多个（跑批分了几轮就并起来审）')
        parser.add_argument('--out', help='报告落在哪个目录（默认第一个 --samples）')
        parser.add_argument('--n', type=int, default=50, help='审计条数（分层抽样）')
        parser.add_argument('--seed', type=int, default=20260725, help='抽样随机种子')

    def handle(self, *args, **opts):
        w = self.stdout.write
        dirs = [os.path.abspath(d) for d in opts['samples']]
        base = os.path.abspath(opts['out']) if opts.get('out') else dirs[0]

        rows = []
        for d in dirs:
            manifest = os.path.join(d, 'manifest.jsonl')
            if not os.path.exists(manifest):
                raise CommandError(f'找不到 manifest: {manifest}')
            n_before = len(rows)
            with open(manifest, encoding='utf-8') as f:
                for line in f:
                    if line.strip():
                        row = json.loads(line)
                        # some v2 types nest their questions inside subsections
                        # Gap-fill family: the prompt hard-codes 'MUST appear VERBATIM in the audio transcript'
                        row['_dir'] = d
                        row['uid'] = f'{os.path.basename(d)}#{row["index"]}'
                        rows.append(row)
            w(f'  {os.path.basename(d):22s} {len(rows) - n_before:4d} 条')
        ok_rows = [r for r in rows if r['status'] == 'ok']
        w(f'样本库 : {len(rows)} 条（其中调用成功 {len(ok_rows)} 条，只审计成功的）')

        # Straight at the hallucination: the original sentence the AI claims to correct must really be in the candidate's essay
        rng = random.Random(opts['seed'])
        by_module = defaultdict(list)
        for r in ok_rows:
            by_module[r['module']].append(r)
        n, mods = opts['n'], sorted(by_module)
        quota = {m: n // len(mods) for m in mods}
        for m in mods[:n % len(mods)]:
            quota[m] += 1

        picked = []
        for m in mods:
            pool = by_module[m][:]
            rng.shuffle(pool)
            picked += pool[:quota[m]]
        picked.sort(key=lambda r: (r['_dir'], r['index']))
        w(f'抽样   : {len(picked)} 条 — ' +
          ', '.join(f'{m}={min(quota[m], len(by_module[m]))}' for m in mods) +
          f'（seed={opts["seed"]}，可复算）')

        findings, check_tally = [], defaultdict(lambda: [0, 0])
        for row in picked:
            with open(os.path.join(row['_dir'], row['sample_file']), encoding='utf-8') as f:
                sample = json.load(f)
            result = _parse_result(row['task'], sample.get('result'))
            if result is None:
                checks = [('parseable', False, 'result 无法解析为 JSON 对象')]
            else:
                checks = CHECKERS[row['module']](row['task'], result)
            for cid, passed, detail in checks:
                check_tally[cid][0] += 1
                check_tally[cid][1] += int(passed)
            failed = [(c, d) for c, p, d in checks if not p]
            findings.append({
                'index': row['uid'], 'task': row['task'], 'module': row['module'],
                'model': row['model'], 'sample_file': row['sample_file'],
                'checks': [{'id': c, 'passed': p, 'detail': d} for c, p, d in checks],
                'mechanical_verdict': 'pass' if not failed else 'flagged',
                'failed': [c for c, _ in failed],
            })

        n_flagged = sum(1 for f in findings if f['mechanical_verdict'] == 'flagged')
        n_pass = len(findings) - n_flagged

        with open(os.path.join(base, 'audit_findings.jsonl'), 'w', encoding='utf-8') as f:
            for row in findings:
                f.write(json.dumps(row, ensure_ascii=False) + '\n')
        self._write_report(base, findings, check_tally, n_pass, n_flagged, opts)

        w('')
        w(f'机械判定 : 通过 {n_pass} / 待读 {n_flagged}  （共 {len(findings)} 条）')
        w('')
        w(f'{"check":34s} {"pass":>6s} {"total":>6s}   rate')
        for cid in sorted(check_tally):
            total, ok = check_tally[cid]
            w(f'{cid:34s} {ok:6d} {total:6d}   {ok / total * 100:5.1f}%')
        if n_flagged:
            w('\n待人工阅读（机械判定有失败项）：')
            for row in findings:
                if row['mechanical_verdict'] == 'flagged':
                    w(f'  {row["index"]:<24s} {row["task"]:28s} {row["failed"]}')
        w(f'\n报告 : {os.path.join(base, "audit_report.md")}')
        w(self.style.WARNING(
            '注意：机械判定只覆盖可逐字核对的项。事实性错误 / 题干与原文语义不符 '
            '这类必须人读；报告里的"人工判定"一栏留空，由读过的人填，本命令不代填。'
        ))

    def _write_report(self, base, findings, tally, n_pass, n_flagged, opts):
        lines = [
            '# Content audit — generated IELTS material',
            '',
            f'- Corpus: `{base}`',
            f'- Sample size: **n = {len(findings)}**, stratified by skill module '
            f'(seed `{opts["seed"]}`, reproducible)',
            '- Two-layer design: **mechanical checks** (automated, verbatim-verifiable) '
            'and **human review** (factual accuracy, semantic fit) — the latter is '
            'listed below for a reviewer to complete; this tool does not fill it in.',
            '',
            '## Layer 1 — mechanical checks',
            '',
            '| Check | Passed | Total | Rate |',
            '|---|---:|---:|---:|',
        ]
        for cid in sorted(tally):
            total, ok = tally[cid]
            lines.append(f'| `{cid}` | {ok} | {total} | {ok / total * 100:.1f}% |')
        lines += [
            '',
            f'Items passing **every** mechanical check: **{n_pass} / {len(findings)}** '
            f'({n_pass / len(findings) * 100:.1f}%). '
            f'Items flagged for review: **{n_flagged}**.',
            '',
            '## Layer 2 — human review queue',
            '',
            'Flagged items first, then the remainder. Fill the verdict column after '
            'reading the sample file.',
            '',
            '| # | Task | Mechanical | Failed checks | Human verdict | Notes |',
            '|---|---|---|---|---|---|',
        ]
        ordered = ([f for f in findings if f['mechanical_verdict'] == 'flagged']
                   + [f for f in findings if f['mechanical_verdict'] == 'pass'])
        for f in ordered:
            failed = ', '.join(f'`{c}`' for c in f['failed']) or '—'
            lines.append(f'| {f["index"]} | `{f["task"]}` | {f["mechanical_verdict"]} '
                         f'| {failed} |  |  |')
        lines.append('')
        with open(os.path.join(base, 'audit_report.md'), 'w', encoding='utf-8') as fh:
            fh.write('\n'.join(lines))
