"""IELTS raw score -> 9-band conversion (backend side).

Uses the same official table as the frontend's `frontend/src/utils/ielts_band.ts` (Cambridge Academic).
Only used for server-side aggregation of complete 40-question papers (the admin learning statistics need to
average by band on the backend, which per-question conversion on the client cannot do site-wide). Keep the two in sync.
"""

# (min_raw, band) - highest first; the first entry satisfying correct >= min_raw is the band.
LISTENING_BANDS = [
    (39, 9.0), (37, 8.5), (35, 8.0), (32, 7.5), (30, 7.0),
    (26, 6.5), (23, 6.0), (18, 5.5), (16, 5.0), (13, 4.5),
    (10, 4.0), (8, 3.5), (6, 3.0), (4, 2.5), (2, 2.0), (1, 1.0),
]

READING_BANDS = [
    (39, 9.0), (37, 8.5), (35, 8.0), (33, 7.5), (30, 7.0),
    (27, 6.5), (23, 6.0), (19, 5.5), (15, 5.0), (13, 4.5),
    (10, 4.0), (8, 3.5), (6, 3.0), (4, 2.5), (2, 2.0), (1, 1.0),
]


def raw_to_band(skill, correct, total):
    """Convert the number of correct answers on a full paper to the 9-band scale; total < 38 is not a full paper -> return None (not counted)."""
    if total is None or total < 38:
        return None
    table = READING_BANDS if skill == 'reading' else LISTENING_BANDS
    for min_raw, band in table:
        if correct >= min_raw:
            return band
    return 1.0 if correct > 0 else 0.0


def round_ielts_overall(mean):
    """Average of the four skills -> official IELTS rounding: < .25 rounds down, [.25,.75) becomes .5, >= .75 rounds up."""
    clamped = max(0.0, min(9.0, mean))
    floor = int(clamped)
    frac = clamped - floor
    if frac < 0.25:
        return float(floor)
    if frac < 0.75:
        return floor + 0.5
    return float(floor + 1)
