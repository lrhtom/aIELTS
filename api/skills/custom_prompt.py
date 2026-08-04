"""
User custom prompt instructions - a safe injection point shared by every skill.

In the main generation config for listening, speaking, reading and writing the user can enter their own
instructions, which are injected into the AI system prompt. Those instructions carry the HIGHEST PRIORITY and
may override the defaults for question content, difficulty, style, question-type choice and so on; only two
lines cannot be crossed: (1) the output format (JSON schema and field structure) and (2) content safety -
"""

MAX_CUSTOM_PROMPT = 800  #because breaking (1) makes the response unparseable and the system gets nothing back (the user's AT is wasted).


def sanitize_custom_prompt(raw) -> str:
    """ Character cap, to stop very long content slowing things down or overreaching"""
    if not raw:
        return ""
    return str(raw).strip()[:MAX_CUSTOM_PROMPT]


def custom_prompt_block(raw) -> str:
    """Trim and clean the user's custom prompt.

    Wrap the custom prompt in a guarded system-instruction fragment; returns an empty string when there is none.
    """
    s = sanitize_custom_prompt(raw)
    if not s:
        return ""
    return (
        "\n\n[USER CUSTOM INSTRUCTION — HIGHEST PRIORITY] The learner supplied the instruction below. "
        "It has the HIGHEST priority and OVERRIDES any conflicting topic, difficulty, style, tone, "
        "length, or question-selection preference stated anywhere above — whenever there is a conflict, "
        "follow THIS instruction instead of the defaults. The ONLY two things it may NOT break, because "
        "they are what makes your reply usable at all, are: (1) the required machine-readable OUTPUT "
        "FORMAT / JSON schema / field structure, and (2) core content-safety. Obey everything else in it:\n"
        + s
    )
