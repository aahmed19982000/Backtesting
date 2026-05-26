# backtest/credits.py
"""
Credit Management Service
=========================
Rules
-----
- Free tier  : 10 credits on signup, 1 credit per backtest run,
               data limited to the last 365 days.
- Premium tier: 50 credits on signup (auto-renewed externally),
                1 credit per backtest run, full historical data.

Tier comparison
---------------
| Feature             | free       | premium     |
|---------------------|------------|-------------|
| Credits on signup   | 10         | 50          |
| Cost per run        | 1          | 1           |
| Max historical days | 365        | unlimited   |
| Access to 500+ days | ✗          | ✓           |
"""

import datetime
from django.db import transaction as db_transaction
from django.contrib.auth.models import User
from backtest.models import UserCredit, CreditTransaction, BacktestRun

# ── Constants ──────────────────────────────────────────────────────────────
FREE_INITIAL_CREDITS   = 10
PREMIUM_INITIAL_CREDITS = 50
COST_PER_RUN            = 1
FREE_DATA_DAYS          = 365       # free tier max lookback


# ── Public helpers ─────────────────────────────────────────────────────────

def get_or_create_credit_account(user: User) -> 'UserCredit':
    """
    Return existing credit account or create a fresh one with the
    correct starting balance for the user's tier.
    """
    account, created = UserCredit.objects.get_or_create(
        user=user,
        defaults={
            'tier': 'free',
            'credits_balance': FREE_INITIAL_CREDITS,
        }
    )
    return account


def get_credit_summary(user: User) -> dict:
    """Return current balance, tier, and free-data cutoff date."""
    account = get_or_create_credit_account(user)
    cutoff = _data_cutoff(account.tier)
    return {
        'user_id': user.id,
        'username': user.username,
        'tier': account.tier,
        'credits_balance': account.credits_balance,
        'cost_per_run': COST_PER_RUN,
        'free_data_days': FREE_DATA_DAYS if account.tier == 'free' else None,
        'data_cutoff_date': cutoff.strftime('%Y-%m-%d') if cutoff else None,
    }


def data_start_date(user: User) -> datetime.datetime | None:
    """
    Return the earliest allowed candle timestamp for this user.
    Free  → now - 365 days (UTC)
    Premium → None (no restriction)
    """
    account = get_or_create_credit_account(user)
    return _data_cutoff(account.tier)


def check_credits(user: User) -> None:
    """
    Raise InsufficientCreditsError if the user cannot afford a run.
    """
    account = get_or_create_credit_account(user)
    if account.credits_balance < COST_PER_RUN:
        raise InsufficientCreditsError(
            f"Insufficient credits. Balance: {account.credits_balance}, "
            f"required: {COST_PER_RUN}. Please top up your account."
        )


@db_transaction.atomic
def deduct_credits(user: User, run: BacktestRun, description: str = '') -> int:
    """
    Atomically deduct COST_PER_RUN credits and write an audit record.
    Returns the new balance.
    Raises InsufficientCreditsError if balance is too low.
    """
    # Lock the row for update to prevent race conditions
    account = UserCredit.objects.select_for_update().get(user=user)

    if account.credits_balance < COST_PER_RUN:
        raise InsufficientCreditsError(
            f"Insufficient credits. Balance: {account.credits_balance}."
        )

    account.credits_balance -= COST_PER_RUN
    account.save(update_fields=['credits_balance', 'updated_at'])

    CreditTransaction.objects.create(
        user=user,
        run=run,
        amount=-COST_PER_RUN,
        balance_after=account.credits_balance,
        description=description or f"Backtest run #{run.id} on {run.asset.symbol}",
    )

    return account.credits_balance


@db_transaction.atomic
def top_up_credits(user: User, amount: int, description: str = 'Manual top-up') -> int:
    """
    Add credits to the user's account (admin / payment webhook use).
    Returns the new balance.
    """
    if amount <= 0:
        raise ValueError("Top-up amount must be positive.")

    account = UserCredit.objects.select_for_update().get_or_create(
        user=user,
        defaults={'tier': 'free', 'credits_balance': FREE_INITIAL_CREDITS}
    )[0]

    account.credits_balance += amount
    account.save(update_fields=['credits_balance', 'updated_at'])

    CreditTransaction.objects.create(
        user=user,
        run=None,
        amount=+amount,
        balance_after=account.credits_balance,
        description=description,
    )

    return account.credits_balance


@db_transaction.atomic
def upgrade_to_premium(user: User) -> 'UserCredit':
    """
    Upgrade a free-tier user to premium and grant the extra credits.
    """
    account = UserCredit.objects.select_for_update().get_or_create(
        user=user,
        defaults={'tier': 'free', 'credits_balance': FREE_INITIAL_CREDITS}
    )[0]

    if account.tier == 'premium':
        return account  # already premium

    bonus = PREMIUM_INITIAL_CREDITS - FREE_INITIAL_CREDITS
    account.tier = 'premium'
    account.credits_balance += bonus
    account.save(update_fields=['tier', 'credits_balance', 'updated_at'])

    CreditTransaction.objects.create(
        user=user,
        run=None,
        amount=+bonus,
        balance_after=account.credits_balance,
        description="Upgraded to premium tier",
    )

    return account


# ── Internal ───────────────────────────────────────────────────────────────

def _data_cutoff(tier: str) -> datetime.datetime | None:
    if tier == 'free':
        cutoff = datetime.datetime.now(tz=datetime.timezone.utc) \
                 - datetime.timedelta(days=FREE_DATA_DAYS)
        return cutoff
    return None   # premium: no restriction


# ── Custom exceptions ──────────────────────────────────────────────────────

class InsufficientCreditsError(Exception):
    """Raised when a user has not enough credits to run a backtest."""
