"""Data migration for the makeup card launch:
1) list the makeup card in the store (10000 AT each);
2) give every existing user 1 makeup card;
3) backfill the historical UserDailyStats.checkin_streak (consecutive check-in days).
"""
from django.db import migrations


def forwards(apps, schema_editor):
    User = apps.get_model('api', 'User')
    UserItem = apps.get_model('api', 'UserItem')
    StoreProduct = apps.get_model('api', 'StoreProduct')
    UserDailyStats = apps.get_model('api', 'UserDailyStats')

    # 1) list the makeup card in the store (idempotent by name)
    StoreProduct.objects.get_or_create(
        name='补签卡',
        defaults={
            'description': '在签到日历上补回最近 7 天内漏签的一天，接续你的连续签到记录。',
            'price_amount': 10000,
            'price_currency': 'AT_COIN',
            'reward_type': 'MAKEUP_CARD',
            'reward_amount': 1,
            'is_active': True,
        },
    )

    # 2) give every existing user 1 makeup card (skipped when a record exists, keeping it idempotent)
    for uid in User.objects.values_list('id', flat=True).iterator():
        UserItem.objects.get_or_create(
            user_id=uid, item_type='makeup_card', defaults={'quantity': 1}
        )

    # 3) backfill the historical streak (per user, accumulating in date order; one missed day resets it)
    rows = list(
        UserDailyStats.objects
        .filter(is_checked_in=True)
        .order_by('user_id', 'date')
        .only('id', 'user_id', 'date', 'checkin_streak')
    )
    last_uid = None
    last_date = None
    streak = 0
    pending = []
    for s in rows:
        if s.user_id != last_uid:
            streak = 1
        elif last_date is not None and (s.date - last_date).days == 1:
            streak += 1
        else:
            streak = 1
        if s.checkin_streak != streak:
            s.checkin_streak = streak
            pending.append(s)
        last_uid = s.user_id
        last_date = s.date

    for i in range(0, len(pending), 500):
        UserDailyStats.objects.bulk_update(pending[i:i + 500], ['checkin_streak'])


def backwards(apps, schema_editor):
    # The data backfill is irreversible; this only delists the makeup card, keeping the items users already hold and the backfilled streaks.
    StoreProduct = apps.get_model('api', 'StoreProduct')
    StoreProduct.objects.filter(name='补签卡', reward_type='MAKEUP_CARD').delete()


class Migration(migrations.Migration):

    dependencies = [
        ('api', '0050_userdailystats_checkin_streak_and_more'),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
