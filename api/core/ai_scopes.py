"""AI request classification: fold a singleflight_scope into a business module.

`AIGenerationLog.scope` stores the `singleflight_scope` each view passes to `AIClient.generate()`, which is very
fine-grained (`reading_generate:matching_headings:a0`, `speaking_part2_evaluate:<hash>`, and so on). The admin
side groups by 'speaking / listening / reading...' and needs them folded into a handful of modules, so the mapping
rules are centralised here rather than scattered through the views.

When adding a business module: add its prefix to `MODULE_PREFIXES`; the order there is the frontend's display order.
"""

# module key -> every scope prefix belonging to that module (matched longest-prefix-first)
MODULE_PREFIXES: dict[str, tuple[str, ...]] = {
    'reading': (
        'reading_generate', 'reading_full_text', 'reading_full_qs',
    ),
    'listening': (
        'listening_generate', 'listening_full',
    ),
    'speaking': (
        'speaking_chat', 'scenario_chat', 'check_scenario',
        'speaking_part1_generate', 'speaking_part1_evaluate', 'speaking_part1_summary',
        'speaking_part2_generate', 'speaking_part2_evaluate', 'speaking_part2_summary',
        'speaking_part3_generate', 'speaking_part3_evaluate', 'speaking_part3_summary',
    ),
    'writing': (
        'writing_correction_generate', 'writing_chat',
        'writing_task2_generate',
        'writing_task2_opinion_drill_generate', 'writing_task2_opinion_drill_evaluate',
        'writing_chart_generate', 'writing_map_raster_prompt',
        # Writing AI teacher (two sets, Task 2 and Task 1)
        'ai_teacher_validate', 'ai_teacher_p1', 'ai_teacher_p2_err',
        'ai_teacher_p2_grammar', 'ai_teacher_p3',
        'task1_validate', 'task1_p1', 'task1_p2', 'task1_p3',
    ),
    'vocab': (
        'article_copy', 'story_mode',
    ),
    'extra': (
        'creative_workshop_generate', 'creative_workshop_edit',
    ),
    'image': ('image',),
    'stream': ('stream',),
}

# display order; the 'other' catch-all goes last
MODULE_ORDER: tuple[str, ...] = tuple(MODULE_PREFIXES.keys()) + ('other',)

# prefix -> module, sorted by descending prefix length so 'speaking_part1_generate' is not stolen by a shorter one
_PREFIX_INDEX: tuple[tuple[str, str], ...] = tuple(
    sorted(
        ((p, mod) for mod, prefixes in MODULE_PREFIXES.items() for p in prefixes),
        key=lambda kv: len(kv[0]),
        reverse=True,
    )
)


def scope_to_module(scope: str | None) -> str:
    """Fold a fine-grained scope into a module key; anything unrecognised becomes 'other'."""
    s = (scope or '').strip()
    if not s:
        return 'other'
    for prefix, module in _PREFIX_INDEX:
        if s == prefix or s.startswith(prefix):
            return module
    return 'other'
