"""Project a private migration batch into account-scoped records for verified rebinding."""
from datetime import datetime, timezone
from decimal import Decimal
import json
import os
from pathlib import Path
import subprocess
import sys

from import_batch import database


def epoch(date):
    if not date:
        return None
    return int(datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp() * 1000)


def schedule(row, card_id):
    return dict(cardId=card_id, reps=row['reps'], lapses=row['lapses'],
                stability=float(row['stability']), difficulty=float(row['difficulty']),
                state=row['state'], dueAt=epoch(row['due']), lastReviewAt=epoch(row['last_review']),
                version=1, legacyVersion='4.5')


def load_account(db, report, uid):
    def rows(table):
        if table not in report['tables']:
            raise ValueError('Unknown table')
        return db.execute('SELECT * FROM ' + table + ' WHERE user_id=? ORDER BY id', (uid,))

    plans = []
    for plan in rows('vocab_learning_plans'):
        pid = plan['id']
        cards = {c['word'].casefold(): c for c in db.execute(
            'SELECT * FROM vocab_fsrs_cards WHERE plan_id=? AND user_id=?', (pid, uid))}
        words = []
        for item in db.execute('SELECT * FROM vocab_learning_plan_entries WHERE plan_id=? ORDER BY id', (pid,)):
            card = cards.pop(item['word'].casefold())
            key = 'legacy-fsrs-' + str(card['id'])
            words.append(dict(id=key, word=item['word'], meaning=item['zh'], phonetic='', example='',
                              fsrs=schedule(card, key)))
        if cards:
            raise ValueError('Unmatched plan cards')
        plans.append(dict(id='legacy-plan-' + str(pid), name=plan['name'], dailyCount=plan['daily_count'],
                          lockedDay=None, studiedTodayIds=[], favorite=bool(plan['favorited_at']),
                          createdAt=epoch(plan['created_at']), words=words))
    notebooks = []
    for book in rows('vocabulary_notebooks'):
        entries = []
        for item in db.execute('''SELECT n.*, w.word, w.phonetic, w.definitions
                    FROM vocabulary_notebook_words n JOIN vocabulary_words w ON w.id=n.word_id
                    WHERE n.notebook_id=? ORDER BY n.id''', (book['id'],)):
            tags = [t[0] for t in db.execute(
                'SELECT name FROM vocab_notebook_word_tags WHERE notebook_word_id=? ORDER BY id', (item['id'],))]
            meaning = item['custom_zh'] or '；'.join(d['meaning'] for d in json.loads(item['definitions']))
            entries.append(dict(id='legacy-entry-' + str(item['id']), word=item['word'],
                                phonetic=item['phonetic'] or '', customMeaning=meaning, tags=tags,
                                masteryLevel=item['mastery_level'], notes=item['notes'] or '',
                                addedAt=epoch(item['added_at']), lastReviewed=epoch(item['last_reviewed'])))
        notebooks.append(dict(id='legacy-book-' + str(book['id']), title=book['title'],
                              description=book['description'], color=book['cover_color'],
                              isPublic=bool(book['is_public']), createdAt=epoch(book['created_at']), entries=entries))
    decks = []
    for deck in rows('custom_memory_decks'):
        cards = []
        for card in db.execute('SELECT * FROM custom_memory_cards WHERE deck_id=? AND user_id=? ORDER BY "order"',
                               (deck['id'], uid)):
            key = 'legacy-card-' + str(card['id'])
            cards.append(dict(id=key, front=card['front_text'], back=card['back_text'], hint='',
                              fsrs=schedule(card, key)))
        decks.append(dict(id='legacy-deck-' + str(deck['id']), title=deck['title'], description=deck['source_text'],
                          createdAt=epoch(deck['created_at']), dailyCount=deck['daily_count'], favorite=bool(deck['favorited_at']), cards=cards))
    notes = [dict(id='legacy-note-' + str(note['id']), title=note['title'], content=note['content'],
                  tags=json.loads(note['tags'] or '[]'), updatedAt=epoch(note['updated_at']))
             for note in rows('markdown_notes')]
    account = db.execute('SELECT * FROM user_profiles WHERE id=?', (uid,)).fetchone()
    learning = dict(plans=plans, notebooks=notebooks, customDecks=decks, markdownNotes=notes,
                    dailyStudySeconds={r['study_date']: r['total_seconds'] for r in rows('user_daily_learning_time')})
    goals = dict(displayName=account['nickname'] or '', examDate=account['exam_date'] or '')
    for key in ('listening', 'speaking', 'reading', 'writing', 'score'):
        score = account['target_' + key]
        if score is not None:
            prop = 'targetOverall' if key == 'score' else 'target' + key.title()
            goals[prop] = float(score)
    learning['goals'] = goals
    movements = []
    archived_cash = 0
    for row in rows('finance_transaction_records'):
        if row['currency'] == 'CNY':
            # Only the encrypted, owner-bound source contains cash movements.
            archived_cash += 1
            continue
        amount = Decimal(str(row['amount']))
        if row['currency'] != 'AT_COIN' or amount != amount.to_integral_value():
            raise ValueError('Unsupported transaction currency or amount')
        key = 'legacy-' + str(row['id'])
        movements.append(dict(id=key, createdAt=epoch(row['created_at']), delta=int(amount),
                              currency='AT_COIN', reason=row['description'] or '',
                              idempotencyKey=key, source='legacy'))
    wallet = dict(atBalance=account['at_balance'], transactions=movements[::-1],
                  checkins=[dict(date=r['date'], makeup=bool(r['is_makeup']), bonus=r['checkin_bonus'])
                            for r in rows('user_daily_stats') if r['is_checked_in']],
                  backpack=[dict(itemType=r['item_type'].upper(), count=r['quantity']) for r in rows('user_items')])
    result = dict(owner=uid, learning=learning, wallet=wallet)
    if archived_cash:
        result["archivedCash"] = archived_cash
    return result


def project(manifest):
    report = json.loads(manifest.read_text(encoding='utf8'))
    if report['balance_mismatches'] or report['cross_account_errors']:
        raise ValueError('Unreconciled snapshot')
    db = database(manifest, report['database'])
    result = [load_account(db, report, uid) for uid, in db.execute('SELECT id FROM user_profiles ORDER BY id')]
    if len(result) != report['tables']['user_profiles']:
        raise ValueError('Source account count mismatch')
    payload = json.dumps(result, ensure_ascii=False, allow_nan=False, sort_keys=True).encode()
    subprocess.run(['go', 'run', './cmd/aielts-migrate', 'project'], input=payload,
                   cwd=Path(__file__).resolve().parents[2], check=True)


if __name__ == '__main__':
    if len(sys.argv) != 2 or os.getenv('DB_DRIVER') != 'mysql':
        raise SystemExit('Set DB_DRIVER=mysql and pass a batch manifest path')
    project(Path(sys.argv[1]).resolve())
