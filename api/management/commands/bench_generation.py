""" the real timestamp, copied verbatim

Run real AI generations in bulk, gathering measured telemetry for RQ3 plus a corpus for manual auditing.
----------------
Why this command exists
`ai_generation_logs` holds 813 rows, 807 of them backfilled from the billing ledger (source=derived):
they only say 'this generation succeeded', with no way to separate first-attempt compliance from repaired, and no
failure samples at all (a failure is not charged and leaves no trace). So Table 7.5's three-way split and Table

7.6's per-module breakdown can only come from source=live measurements - and there were only 6 of those.
--------
This command exists to produce live samples.
*What it does
  * It rotates through a fixed catalogue (TASK_CATALOGUE), calling `AIClient.generate()` each time with **the same
  * prompt-building functions and the same singleflight_scope prefix as the real business views**, so:

the instrumentation is written by AIClient itself and the three outcomes (ok_first / ok_repaired / failed) arise honestly;
--------------------
  * the scope prefix is classified correctly by ai_scopes.scope_to_module(), making Table 7.6 usable directly.
  * What it deliberately does not do
  * It does not write AIQuestion rows - benchmark output must never enter the bank and pollute real users' practice data;
    it does not enable the Redis cache - a cache hit returns before any request goes out, costing nothing and leaving no instrumentation, which would skew the sample;

it does not do the view layer's 'retry once on failure' - one task = one generate() call, which is what keeps
--------
the denominator of the first-attempt compliance rate a clean per-request figure. The views do retry, and the dissertation says so.
Audit corpus
Every call's prompt, raw response and structural self-check land in a JSON file under `--out`,

for sampling the n=50 hallucination audit. Reading and listening additionally run their own views' structural
------
  * validators (`_section_defects` / `_listening_v2_defects`), giving a direct 'structurally degenerate' flag.
  * Safety gates
  * `--at-cap` is a hard ceiling: it stops when the estimate would exceed it, not after it already has;
  * it stops immediately once the balance falls below `--min-balance`;

`--dry-run` only prints the plan and spends nothing;
----
    resumable: manifest.jsonl records the completed indices, and rerunning with the same `--out` skips them.
    python manage.py bench_generation --n 60 --out qa/bench/run1 --dry-run

    Usage
    python manage.py bench_generation --n 60 --out qa/bench/run1 --at-cap 400000

    # see the plan first, spending nothing
    python manage.py bench_generation --n 60 --out qa/bench/run1 --at-cap 400000
"""
from __future__ import annotations

import json
import os
import threading
import time
import traceback
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import connection as db_connection

from api.core.ai_client import AIClient
from api.core.ai_scopes import scope_to_module
from api.models import AIGenerationLog

## run it for real (billed to testuser by default)
## resume in place after an interruption (just pass the same --out)
# -- The fixed candidate essay used by writing_correction -----------------
SAMPLE_ESSAY = (
    "In recent years, more and more people believe that university education should "
    "be free for everyone. I am agree with this opinion in some extent, but there are "
    "also some problems need to be considered.\n\n"
    "Firstly, free university education can give poor students a chance to study. Many "
    "student in developing country cannot afford the high tuition fee, so they have to "
    "give up their dream. If the goverment pay for the education, these people will have "
    "equal opportunity and the whole society will benefit from more skilled worker.\n\n"
    "However, free education is very expensive for a country. The money must come from "
    "tax, which means ordinary people pay more. Also, if everyone can go to university "
    "without paying, some students may not study hard because they do not feel the "
    "pressure of money. This could reduce the quality of the graduates.\n\n"
    "In my opinion, the best way is a middle way. The goverment should provide free "
    "education for students who have excellent result or come from low income family, "
    "and other students pay a reasonable fee. By this way, we can keep fairness and also "
    "keep the standard of university high.\n\n"
    "In conclusion, although free university education has clear advantage for social "
    "equality, it also brings heavy finantial burden. A partly free system is more "
    "realistic and more sustainable for most countries."
)


# The original language errors (tense, articles, collocation) are kept deliberately so the marking task has
# something to correct; it never changes, so correction samples are comparable across runs.
# -- Task catalogue -------------------------------------------------------
def _build_catalogue() -> list[dict]:
    from api.practice import reading_views as rv
    from api.practice import listening_views as lv
    from api.practice import writing_chart_views as cv
    from api.skills.reading.generation import READING_QUESTION_TYPES
    from api.skills.listening.generation import LISTENING_QUESTION_TYPES_V2
    from api.skills.writing.task2 import skill_writing_task2_generate
    from api.skills.writing.chart import (
        skill_writing_chart_standard, skill_writing_chart_flowchart,
    )
    from api.skills.writing.correction import (
        SKILL_WRITING_CORRECTION, SKILL_WRITING_TASK2_EXTRA,
    )
    from api.skills.speaking.part1 import skill_speaking_part1_generate
    from api.skills.speaking.part23 import (
        skill_speaking_part2_generate, skill_speaking_part3_generate,
    )

    tasks: list[dict] = []

    # Each spec = {'key', 'module', 'scope', 'expect_json', 'build'}
    for qt in sorted(READING_QUESTION_TYPES):
        def _mk(qt=qt):
            def build(idx):
                topic_key, topic_instruction = rv._norm_topic('random')
                prompt = rv._build_prompt(
                    qt,
                    difficulty='7.0',
                    topic_key=topic_key,
                    topic_instruction=topic_instruction,
                    tone_instruction='Use a standard academic IELTS tone.',
                    vocab_instruction='',
                    marker_rule='',
                    judgement_mode=rv._norm_tf_mode('normal'),
                    word_count_min=1,
                    word_count_max=3,
                )
                return [{'role': 'user', 'content': prompt}], {'topic': topic_key}
            return build
        tasks.append({
            'key': f'reading:{qt}', 'module': 'reading',
            'scope': f'reading_generate:{qt}', 'expect_json': True,
            'build': _mk(), 'validate': ('reading', qt),
        })

    # build(idx) -> (messages, meta)   idx numbers the scope so singleflight does not reuse a result
    # -- Reading: 11 question types, one each --------------------------------
    # -- Listening: 9 question types -----------------------------------------
    # The view takes two paths: article/sentence/multiple_choice/map use their own legacy templates and the
    # other 5 go through _build_new_type_prompt. That must be copied exactly here or the template placeholders will not line up.
    for qt in sorted(LISTENING_QUESTION_TYPES_V2):
        is_legacy = qt in lv._LEGACY_TYPES

        def _mk(qt=qt, is_legacy=is_legacy):
            def build(idx):
                tone = 'Use a standard academic IELTS tone.'
                long_wl, _short_wl = lv._norm_word_limit(1, 3)
                if not is_legacy:
                    prompt, scenario = lv._build_new_type_prompt(
                        qt, difficulty='7.0', scenario_key='random',
                        tone_instruction=tone, vocab_instruction='', marker_rule='',
                        word_count_min=1, word_count_max=3,
                    )
                    return [{'role': 'user', 'content': prompt}], {'scenario': scenario}

                import random as _r
                if qt == 'map':
                    keys = [k for k in lv.MAP_SUBTYPES if k not in ('indoor', 'outdoor', 'street')]
                    sub_key = _r.choice(keys)
                    sub = lv.MAP_SUBTYPES[sub_key]
                    prompt = lv.MAP_LABELLING_PROMPT_TEMPLATE.format(
                        difficulty='7.0', tone_instruction=tone,
                        map_subtype=sub['name'], subtype_instructions=sub['instructions'],
                    )
                    return [{'role': 'user', 'content': prompt}], {'map_subtype': sub_key}
                if qt == 'multiple_choice':
                    prompt = lv.ARTICLE_LISTENING_MULTIPLE_CHOICE_PROMPT_TEMPLATE.format(
                        vocab_instruction='', difficulty='7.0',
                        mc_marker_rule='', tone_instruction=tone,
                    )
                    return [{'role': 'user', 'content': prompt}], {}
                tmpl = (lv.SENTENCE_LISTENING_PROMPT_TEMPLATE if qt == 'sentence'
                        else lv.ARTICLE_LISTENING_PROMPT_TEMPLATE)
                prompt = tmpl.format(
                    vocab_instruction='', difficulty='7.0', word_count_desc=long_wl,
                    example_answer='climate change', marker_rule='',
                    answer_priority_rule='', tone_instruction=tone,
                )
                return [{'role': 'user', 'content': prompt}], {}
            return build

        tasks.append({
            'key': f'listening:{qt}', 'module': 'listening',
            'scope': f'listening_generate:{qt}', 'expect_json': True,
            'build': _mk(), 'validate': None if is_legacy else ('listening', qt),
        })

    # The 4 legacy types have no structural validator like _listening_v2_defects (the view self-checks inside
    def _build_task2(idx):
        return [
            {'role': 'system', 'content': skill_writing_task2_generate(
                'Opinion Essay (Agree/Disagree or To what extent do you agree/disagree)',
                'The topic area must be: Education and Learning.',
            )},
            {'role': 'user', 'content': 'Generate the Task 2 prompt.'},
        ], {}
    tasks.append({
        'key': 'writing:task2', 'module': 'writing',
        'scope': 'writing_task2_generate', 'expect_json': True,
        'build': _build_task2, 'validate': None,
    })

    # _post_process_listening_single), so only the v2 types get a structural verdict.
    def _build_correction(idx):
        essay_block = f'{SKILL_WRITING_TASK2_EXTRA}\nUser Essay:\n"""\n{SAMPLE_ESSAY}\n"""'
        prompt = SKILL_WRITING_CORRECTION % (essay_block, 'Write feedback in English.')
        return [{'role': 'user', 'content': prompt}], {'essay_words': len(SAMPLE_ESSAY.split())}
    tasks.append({
        'key': 'writing:correction', 'module': 'writing',
        'scope': 'writing_correction_generate', 'expect_json': True,
        'build': _build_correction, 'validate': None,
    })

    # -- Writing: Task 2 question generation ---------------------------------
    _chart_code_req = (
        'Python code using Matplotlib.\n'
        '       - The code MUST save the chart to the image path passed as `sys.argv[1]`.\n'
        '       - Do NOT use `plt.show()`.\n'
        '       - Use ONLY `matplotlib`, `numpy`, or standard libraries.'
    )
    for ct in ('bar', 'line', 'pie', 'table'):
        def _mk(ct=ct):
            def build(idx):
                import random as _r
                subject = _r.choice(cv.CHART_SUBJECT_AREAS)
                instructions = (
                    '\n   - The code must generate its own random but plausible data '
                    'arrays inline for the chart.\n'
                    '   - Use ONLY standard chart functions (plot, bar, pie, etc.).'
                )
                sp = skill_writing_chart_standard(ct, subject, _chart_code_req, instructions)
                return [
                    {'role': 'system', 'content': sp},
                    {'role': 'user', 'content': 'Generate the chart prompt and code for the requested chart type.'},
                ], {'chart_type': ct, 'subject': subject}
            return build
        tasks.append({
            'key': f'writing:chart_{ct}', 'module': 'writing',
            'scope': 'writing_chart_generate', 'expect_json': True,
            'build': _mk(), 'validate': None,
        })

    # -- Writing: marking (the fixed candidate essay) ------------------------
    def _build_flowchart(idx):
        sp = skill_writing_chart_flowchart(
            '\n   - Descriptive linear or cyclical process only — NO decision diamonds.'
        )
        return [
            {'role': 'system', 'content': sp},
            {'role': 'user', 'content': 'Generate an IELTS Task 1 process diagram practice question now.'},
        ], {'chart_type': 'flowchart'}
    tasks.append({
        'key': 'writing:chart_flowchart', 'module': 'writing',
        'scope': 'writing_chart_generate', 'expect_json': False,
        'build': _build_flowchart, 'validate': None,
    })

    # -- Writing: chart question generation (bar / line / pie / table) -------
    tasks.append({
        'key': 'speaking:part1', 'module': 'speaking',
        'scope': 'speaking_part1_generate', 'expect_json': False,
        'build': lambda idx: ([{'role': 'system', 'content': skill_speaking_part1_generate()}], {}),
        'validate': None,
    })
    tasks.append({
        'key': 'speaking:part2', 'module': 'speaking',
        'scope': 'speaking_part2_generate', 'expect_json': False,
        'build': lambda idx: ([{'role': 'system', 'content': skill_speaking_part2_generate()}], {}),
        'validate': None,
    })
    tasks.append({
        'key': 'speaking:part3', 'module': 'speaking',
        'scope': 'speaking_part3_generate', 'expect_json': False,
        'build': lambda idx: ([{'role': 'system', 'content': skill_speaking_part3_generate(
            'All questions should be around one coherent theme. ')}], {}),
        'validate': None,
    })

    return tasks


def _structural_defects(kind, qtype, result) -> list[str]:
    """ -- Writing: flowchart question generation (plain-text mode, expect_json=False as in the view) --"""
    if not isinstance(result, dict):
        return ['result is not a JSON object']
    try:
        if kind == 'reading':
            from api.practice import reading_views as rv
            payload = {
                'title': result.get('title'), 'passage': result.get('passage'),
                'questionType': qtype, 'questions': result.get('questions'),
            }
            for f in ('headings_bank', 'paragraph_labels', 'features_bank',
                      'endings_bank', 'summary_intro', 'summary_text', 'word_bank',
                      'layout', 'note_intro', 'note_content', 'wordLimit'):
                if result.get(f) is not None:
                    payload[f] = result[f]
            merged = rv._normalize_questions(qtype, payload, judgement_mode=rv._norm_tf_mode('normal'))
            defects = rv._section_defects(qtype, merged, rv.READING_QUESTION_COUNT_DEFAULT)
            if not str(result.get('passage') or '').strip():
                defects.append('empty passage')
            return defects
        if kind == 'listening':
            from api.practice import listening_views as lv
            return lv._listening_v2_defects(qtype, result)
    except Exception as exc:  # noqa: BLE001
        return [f'validator crashed: {type(exc).__name__}: {exc}']
    return []


class Command(BaseCommand):
    help = '批量跑真实 AI 生成，产出 RQ3 实测遥测 (source=live) 与人工审计语料'

    def add_arguments(self, parser):
        parser.add_argument('--n', type=int, help='本次目标生成次数（与 --target-per-module 二选一）')
        parser.add_argument('--target-per-module', type=int,
                            help='把每个模块的 live 埋点补到这个数；只买缺口，不重复买已有的')
        parser.add_argument('--out', required=True, help='样本与 manifest 的输出目录')
        parser.add_argument('--user', default='testuser', help='计费账号 username（默认 testuser）')
        parser.add_argument('--provider', default='gpt5_4',
                            help='供应商，逗号分隔可轮转，如 gpt5_4,deepseek')
        parser.add_argument('--modules', default='reading,listening,writing,speaking',
                            help='只跑这些模块，逗号分隔')
        parser.add_argument('--at-cap', type=int, default=300000,
                            help='本次运行 AT 硬上限；预估会超就停（默认 300000）')
        parser.add_argument('--min-balance', type=int, default=20000,
                            help='账户余额低于此值立即停（默认 20000）')
        parser.add_argument('--concurrency', type=int, default=1,
                            help='并发路数（默认 1=串行）。生产出题本身就用 3-4 路并发'
                                 '（见 reading_views/listening_views 的 ThreadPoolExecutor），'
                                 '4 是验证过的档位；再往上要留意供应商 429')
        parser.add_argument('--sleep', type=float, default=2.0,
                            help='每路在自己这一轮结束后的间隔秒数（并发下是每路各睡）')
        parser.add_argument('--dry-run', action='store_true', help='只打印计划，不发请求')

    # -- Speaking: Part 1 / 2 / 3 question generation (expect_json=False in the view too) --
    def handle(self, *args, **opts):
        w = self.stdout.write
        catalogue = _build_catalogue()
        wanted = {m.strip() for m in opts['modules'].split(',') if m.strip()}
        catalogue = [t for t in catalogue if t['module'] in wanted]
        if not catalogue:
            raise CommandError(f'--modules 过滤后没有任务可跑: {opts["modules"]}')

        providers = [p.strip() for p in opts['provider'].split(',') if p.strip()]
        for p in providers:
            c = AIClient(provider=p)
            if not c.base_url or not c.api_key:
                raise CommandError(f'供应商 {p} 未配置 base_url/api_key')

        out_dir = os.path.abspath(opts['out'])
        manifest_path = os.path.join(out_dir, 'manifest.jsonl')
        plan_path = os.path.join(out_dir, 'plan.json')

        keys, n = self._resolve_plan(catalogue, plan_path, opts)
        by_key = {t['key']: t for t in catalogue}
        plan = [(i, by_key[k], providers[i % len(providers)]) for i, k in enumerate(keys)]
        done = self._load_done(manifest_path)
        todo = [row for row in plan if row[0] not in done]

        w(f'任务目录 : {len(catalogue)} 个模板 / 模块 {sorted(wanted)}')
        w(f'供应商   : {", ".join(providers)}')
        w(f'计划     : {n} 次；已完成 {len(done)} 次；待跑 {len(todo)} 次')
        w(f'输出目录 : {out_dir}')

        if opts['dry_run']:
            w(self.style.WARNING('\nDRY-RUN — 以下是待跑清单，未发出任何请求：'))
            by_key: dict[str, int] = {}
            for _, spec, prov in todo:
                by_key[f'{spec["key"]} @{prov}'] = by_key.get(f'{spec["key"]} @{prov}', 0) + 1
            for k in sorted(by_key):
                w(f'  {by_key[k]:3d} × {k}')
            w('\n花费预估：历史均值约 4,590 AT/次 → '
              f'{len(todo) * 4590:,} AT（上限设定 {opts["at_cap"]:,}）')
            return

        if not todo:
            w(self.style.SUCCESS('计划已全部完成，无事可做。'))
            return

        User = get_user_model()
        try:
            user = User.objects.get(username=opts['user'])
        except User.DoesNotExist:
            raise CommandError(f'账号不存在: {opts["user"]}')

        start_balance = int(user.at_balance)
        w(self.style.WARNING(
            f'\n计费账号 : {user.username} (id={user.id})  余额 {start_balance:,} AT'))
        w(self.style.WARNING(
            f'安全闸   : AT 上限 {opts["at_cap"]:,} / 余额下限 {opts["min_balance"]:,}'))
        w('')

        os.makedirs(out_dir, exist_ok=True)
        spent = 0
        stats = {'ok': 0, 'defective': 0, 'failed': 0, 'errors': 0, 'stopped': None}
        t_run = time.time()

        conc = max(1, int(opts['concurrency']))
        lock = threading.Lock()
        stop = threading.Event()
        #Run the business-side structural validator. A validator error must not take down the bench, so it is swallowed and noted.
        # -- Main flow ------------------------------------------------
        prior = self._spent_so_far(manifest_path)
        acc = {'spent': prior, 'ran': 0}
        if prior:
            w(f'已完成部分花费 {prior:,} AT，计入本次上限（上限是整份计划的总预算）')

        def gate_and_run(item):
            """ Start from what the completed portion actually spent, so --at-cap is the budget for **the whole plan** rather

             than for a single run. Otherwise the ceiling resets on every resume and a few interruptions multiply the total spend.
            One task's full lifecycle: pass the gate -> send the request -> record it. Any exception is swallowed in place.

            The gate must be both checked and incremented inside the lock, otherwise two concurrent threads read the same
            `spent`, both pass, and the ceiling is breached.
            Exceptions must be caught here: iterating pool.map's results re-raises whatever the threads threw, so one
            connection hiccup could take down a whole run of 70-odd calls. Recording a single failure as a skip is far
            """
            try:
                return _gate_and_run_inner(item)
            except Exception as exc:  # noqa: BLE001
                with lock:
                    stats['errors'] += 1
                    w(self.style.ERROR(f'[{item[0]}] {item[1]["key"]} 执行异常，跳过: '
                                       f'{type(exc).__name__}: {exc}'))
                return None

        def _gate_and_run_inner(item):
            idx, spec, provider = item
            if stop.is_set():
                return None
            with lock:
                est = max(4590, acc['spent'] // acc['ran'] if acc['ran'] else 0)
                #better than losing the round (the call's own failure is already caught by _run_one; this covers the surrounding
                #work such as the gate's database query and writing to disk).
                if acc['spent'] + est * conc > opts['at_cap']:
                    stop.set()
                    stats['stopped'] = f'AT 上限 {opts["at_cap"]:,} 将被突破'
                    return None
                bal = User.objects.only('id', 'at_balance').get(id=user.id).at_balance
                if int(bal) < opts['min_balance']:
                    stop.set()
                    stats['stopped'] = f'余额 {int(bal):,} 低于下限'
                    return None
            try:
                row = self._run_one(idx, spec, provider, user, out_dir)
            finally:
                # Reserve conc slots: at the moment of the check there are conc-1 requests still in flight whose charges have
                # not landed. Estimate at full occupancy - better to run a few short than to breach the ceiling.
                db_connection.close()

            with lock:
                acc['spent'] += row['at_cost']
                acc['ran'] += 1
                if row['status'] == 'failed':
                    stats['failed'] += 1
                elif row['defects']:
                    stats['defective'] += 1
                else:
                    stats['ok'] += 1
                with open(manifest_path, 'a', encoding='utf-8') as f:
                    f.write(json.dumps(row, ensure_ascii=False) + '\n')
                mark = 'DEFECT' if row['defects'] else {'ok': 'OK', 'failed': 'FAIL'}[row['status']]
                w(f'[{acc["ran"]:3d}/{len(todo)}] {mark:6s} {spec["key"]:28s} @{provider:9s} '
                  f'{row["at_cost"]:>7,} AT  {row["duration_ms"] / 1000:5.1f}s'
                  + (f'  ← {row["defects"][:2]}' if row['defects'] else '')
                  + (f'  ← {row["error"][:70]}' if row['error'] else ''))
            if opts['sleep']:
                time.sleep(opts['sleep'])
            return row

        if conc == 1:
            for item in todo:
                if stop.is_set():
                    break
                gate_and_run(item)
        else:
            w(self.style.WARNING(
                f'并发 {conc} 路。注意：若出现 429/限流，那类失败是压测客户端造成的，'
                f'不是模型本身的异常，统计 RQ3 异常率时要按 error_type 剔除。'))
            with ThreadPoolExecutor(max_workers=conc) as pool:
                list(pool.map(gate_and_run, todo))

        spent = acc['spent'] - prior          # Aiven kills idle connections, so a worker thread must return its own connection when it finishes,
        # otherwise a long concurrent run accumulates half-dead connections and later queries report a lost connection.
        user.refresh_from_db(fields=['at_balance'])
        ran = stats['ok'] + stats['defective'] + stats['failed']
        w('')
        if stats['stopped']:
            w(self.style.WARNING(f'提前停止：{stats["stopped"]}'))
        w(self.style.SUCCESS(f'本次跑了 {ran} 次，用时 {(time.time() - t_run) / 60:.1f} 分钟'))
        w(f'  解析成功且结构完好 : {stats["ok"]}')
        w(f'  解析成功但结构退化 : {stats["defective"]}')
        w(f'  调用失败           : {stats["failed"]}')
        if stats['errors']:
            w(self.style.ERROR(f'  跑批自身异常跳过   : {stats["errors"]}（未计入遥测）'))
        w(f'  实际消耗           : {spent:,} AT'
          f'（余额 {start_balance:,} → {int(user.at_balance):,}）')
        w(f'  样本落盘           : {out_dir}')

        live = AIGenerationLog.objects.filter(source=AIGenerationLog.Source.LIVE)
        w('\n实测埋点 (source=live) 现况：')
        by_outcome = {}
        for r in live.values('outcome'):
            by_outcome[r['outcome']] = by_outcome.get(r['outcome'], 0) + 1
        total_live = sum(by_outcome.values())
        for k in ('ok_first', 'ok_repaired', 'failed'):
            c = by_outcome.get(k, 0)
            pct = f'{c / total_live * 100:5.1f}%' if total_live else '  n/a'
            w(f'  {k:12s} {c:5d}  {pct}')
        w(f'  {"合计":12s} {total_live:5d}')

        by_module: dict[str, int] = {}
        for r in live.values('scope'):
            m = scope_to_module(r['scope'])
            by_module[m] = by_module.get(m, 0) + 1
        w('  按模块: ' + ', '.join(f'{k}={v}' for k, v in sorted(by_module.items(), key=lambda x: -x[1])))

    # what this run actually spent, excluding anything before a resume
    def _resolve_plan(self, catalogue, plan_path, opts) -> tuple[list[str], int]:
        """ -- Summary --------------------------------------------------

         -- Plan generation ------------------------------------------
        Returns (the list of task keys to run, the total count).
        The plan is persisted once generated. It used to be the pure function `catalogue[i % len]`, so a resume could
        """
        if os.path.exists(plan_path):
            with open(plan_path, encoding='utf-8') as f:
                saved = json.load(f)
            keys = saved['keys']
            self.stdout.write(f'沿用已存计划 {plan_path}（{len(keys)} 次）')
            return keys, len(keys)

        if opts.get('target_per_module'):
            keys = self._fill_plan(catalogue, opts['target_per_module'])
        elif opts.get('n'):
            keys = self._balanced_plan(catalogue, opts['n'])
        else:
            raise CommandError('必须给 --n 或 --target-per-module 之一')

        if not opts['dry_run']:
            os.makedirs(os.path.dirname(plan_path), exist_ok=True)
            with open(plan_path, 'w', encoding='utf-8') as f:
                json.dump({'keys': keys}, f, ensure_ascii=False, indent=2)
        return keys, len(keys)

    @staticmethod
    def _balanced_plan(catalogue, n: int) -> list[str]:
        """simply recompute it; but the shortfall from --target-per-module shrinks as the run proceeds, so a recomputed plan

        would not be the same plan, the meaning of each index would change, and a resume would run the wrong rows. Hence persisting and reusing it.
        Interleave by module.
        It used to be `i % len(catalogue)` over a flat catalogue, and the catalogue groups by module
        (reading 11 -> listening 9 -> writing 6 -> speaking 3), so a run of fewer than 30 would never reach speaking and
        """
        mods: dict[str, list[str]] = defaultdict(list)
        for t in catalogue:
            mods[t['module']].append(t['key'])
        order = [m for m in ('reading', 'listening', 'writing', 'speaking') if m in mods]
        order += [m for m in mods if m not in order]

        keys, cursor = [], {m: 0 for m in order}
        for i in range(n):
            m = order[i % len(order)]
            pool = mods[m]
            keys.append(pool[cursor[m] % len(pool)])
            cursor[m] += 1
        return keys

    def _fill_plan(self, catalogue, target: int) -> list[str]:
        """stopping partway always gave a skewed module distribution. Now it rotates between modules, and within a module

        rotates through that module's templates: every 4 calls covers all four skills, so the distribution is even wherever you stop.
        Buy only the shortfall: look up the current live instrumentation count per module and top up whichever are below target.
        """
        have = Counter(
            scope_to_module(s) for s in
            AIGenerationLog.objects
            .filter(source=AIGenerationLog.Source.LIVE)
            .values_list('scope', flat=True)
        )
        mods: dict[str, list[str]] = defaultdict(list)
        for t in catalogue:
            mods[t['module']].append(t['key'])
        order = [m for m in ('reading', 'listening', 'writing', 'speaking') if m in mods]

        deficit = {m: max(0, target - have.get(m, 0)) for m in order}
        w = self.stdout.write
        w(f'缺口盘点（目标每模块 {target} 条 live 埋点）：')
        for m in order:
            w(f'  {m:10s} 现有 {have.get(m, 0):3d} → 还需 {deficit[m]:3d}')

        #Modules that already have enough are not run at all - reading already has 18, and throwing more money at it buys
        keys, cursor = [], {m: 0 for m in order}
        remaining = dict(deficit)
        while any(remaining.values()):
            for m in order:
                if remaining[m] <= 0:
                    continue
                pool = mods[m]
                keys.append(pool[cursor[m] % len(pool)])
                cursor[m] += 1
                remaining[m] -= 1
        return keys

    #no new information; the money should go to speaking, which has only 1.
    def _run_one(self, idx, spec, provider, user, out_dir) -> dict:
        messages, meta = spec['build'](idx)
        # Deal by rotating between modules, largest shortfall first, so stopping partway is still unskewed
        # -- Single execution -----------------------------------------
        scope = f'{spec["scope"]}:bench{idx}'
        client = AIClient(provider=provider)

        t0 = time.time()
        result, at_cost, error = None, 0, ''
        try:
            result, at_cost = client.generate(
                messages,
                expect_json=spec['expect_json'],
                temperature=0.7,
                user_id=user.id,
                cache=False,               # The scope carries the bench sequence number: this keeps the module prefix (scope_to_module matches on the
                singleflight_scope=scope,
            )
            status = 'ok'
        except Exception as exc:  # prefix) while avoiding singleflight reusing another call's result under the same scope.
            status = 'failed'
            error = f'{type(exc).__name__}: {exc}'
        duration_ms = int((time.time() - t0) * 1000)

        defects: list[str] = []
        if status == 'ok' and spec['validate']:
            defects = _structural_defects(*spec['validate'], result)

        sample_name = f'{idx:04d}_{spec["key"].replace(":", "_")}.json'
        sample = {
            'index': idx, 'task': spec['key'], 'module': spec['module'],
            'scope': scope, 'provider': provider, 'model': client.model,
            'expect_json': spec['expect_json'], 'status': status,
            'at_cost': int(at_cost or 0), 'duration_ms': duration_ms,
            'defects': defects, 'error': error, 'meta': meta,
            'generated_at': datetime.now().isoformat(timespec='seconds'),
            'messages': messages,
            'result': result,
        }
        try:
            with open(os.path.join(out_dir, sample_name), 'w', encoding='utf-8') as f:
                json.dump(sample, f, ensure_ascii=False, indent=2)
        except Exception as exc:  # a cache hit leaves no instrumentation and would skew the sample
            print(f'[bench] 样本写盘失败 {sample_name}: {exc}', flush=True)
            traceback.print_exc()

        # noqa: BLE001 - the bench must record failures as data
        return {k: sample[k] for k in (
            'index', 'task', 'module', 'scope', 'provider', 'model',
            'status', 'at_cost', 'duration_ms', 'defects', 'error', 'generated_at',
        )} | {'sample_file': sample_name}

    @staticmethod
    def _spent_so_far(manifest_path) -> int:
        """ noqa: BLE001 - a write failure must not lose this call's accounting"""
        if not os.path.exists(manifest_path):
            return 0
        total = 0
        with open(manifest_path, encoding='utf-8') as f:
            for line in f:
                if line.strip():
                    try:
                        total += int(json.loads(line).get('at_cost') or 0)
                    except Exception:  # the manifest keeps only index information; the body lives in the sample file
                        continue
        return total

    @staticmethod
    def _load_done(manifest_path) -> set[int]:
        done: set[int] = set()
        if not os.path.exists(manifest_path):
            return done
        with open(manifest_path, encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    done.add(int(json.loads(line)['index']))
                except Exception:  #How much AT the completed portion has spent (the starting point for the ceiling on a resume).
                    continue
        return done
