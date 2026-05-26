# backtest/views.py
from rest_framework import viewsets, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated, AllowAny
from django.contrib.auth.models import User
from django.shortcuts import render

from backtest.models import Asset, Strategy, BacktestRun, UserCredit, CreditTransaction
from backtest.serializers import (
    AssetSerializer, StrategySerializer, BacktestRunSerializer,
    UserCreditSerializer, CreditTransactionSerializer,
)
from backtest.engine import BacktestEngine
from backtest.credits import (
    get_credit_summary, data_start_date, check_credits,
    deduct_credits, top_up_credits, upgrade_to_premium,
    get_or_create_credit_account, InsufficientCreditsError,
    FREE_DATA_DAYS,
)


def frontend_app(request):
    """Render the Arabic no-code strategy builder and results dashboard."""
    return render(request, 'backtest/app.html')


# ── Resource ViewSets ──────────────────────────────────────────────────────

class AssetViewSet(viewsets.ReadOnlyModelViewSet):
    queryset         = Asset.objects.all().order_by('symbol')
    serializer_class = AssetSerializer
    permission_classes = [AllowAny]


class StrategyViewSet(viewsets.ModelViewSet):
    queryset         = Strategy.objects.all().order_by('name')
    serializer_class = StrategySerializer
    permission_classes = [AllowAny]


class BacktestRunViewSet(viewsets.ReadOnlyModelViewSet):
    queryset         = BacktestRun.objects.all().order_by('-created_at')
    serializer_class = BacktestRunSerializer
    permission_classes = [AllowAny]


# ── Run Backtest (core endpoint) ───────────────────────────────────────────

class RunBacktestView(APIView):
    """
    POST /api/v1/backtest/run/
    Body: { symbol, strategy_name, initial_balance? }

    Behaviour
    ---------
    - Authenticated users : credits are checked & deducted; tier determines
                            how much historical data is available.
    - Anonymous users     : treated as free-tier, no credit deduction,
                            data limited to last 365 days.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        symbol        = request.data.get('symbol')
        strategy_name = request.data.get('strategy_name')
        strategy_id   = request.data.get('strategy_id')

        try:
            initial_balance = float(request.data.get('initial_balance', 10000.0))
        except (ValueError, TypeError):
            return Response(
                {"error": "'initial_balance' must be a number."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not symbol or not (strategy_name or strategy_id):
            return Response(
                {"error": "Both 'symbol' and either 'strategy_name' or 'strategy_id' are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # ── Credit & tier logic ────────────────────────────────────────────
        user       = request.user if request.user.is_authenticated else None
        date_from  = None  # default: no restriction (will be set for free tier)
        tier_label = 'anonymous'

        if user:
            account = get_or_create_credit_account(user)
            tier_label = account.tier

            # Enforce credit balance before running
            try:
                check_credits(user)
            except InsufficientCreditsError as e:
                return Response({"error": str(e)}, status=status.HTTP_402_PAYMENT_REQUIRED)

            # Enforce data cutoff for free-tier authenticated users
            date_from = data_start_date(user)   # None for premium, datetime for free
        else:
            # Anonymous → always free-tier restriction
            import datetime
            date_from = datetime.datetime.now(tz=datetime.timezone.utc) \
                        - datetime.timedelta(days=FREE_DATA_DAYS)

        # ── Run backtest ───────────────────────────────────────────────────
        try:
            engine  = BacktestEngine(symbol)
            results = engine.run_strategy(
                strategy_id_or_name=int(strategy_id) if strategy_id else strategy_name,
                initial_balance=initial_balance,
                date_from=date_from,
            )
        except ValueError as ve:
            return Response({"error": str(ve)}, status=status.HTTP_400_BAD_REQUEST)
        except Strategy.DoesNotExist:
            return Response(
                {"error": f"Strategy '{strategy_name}' not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except Exception as e:
            return Response(
                {"error": f"Unexpected error: {str(e)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        # ── Deduct credit (authenticated users only) ───────────────────────
        credits_remaining = None
        if user:
            run_record = BacktestRun.objects.get(id=results['run_id'])
            credits_remaining = deduct_credits(
                user, run_record,
                description=f"Backtest: {strategy_name} on {symbol}",
            )

        results['tier']              = tier_label
        results['credits_remaining'] = credits_remaining
        results['data_from']         = date_from.strftime('%Y-%m-%d') if date_from else None
        return Response(results, status=status.HTTP_201_CREATED)


# ── Credit Management ──────────────────────────────────────────────────────

class MyCreditView(APIView):
    """GET /api/v1/credits/me/ — current user's balance & tier."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(get_credit_summary(request.user))


class MyTransactionsView(APIView):
    """GET /api/v1/credits/transactions/ — full debit/credit history."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        txs = CreditTransaction.objects.filter(user=request.user).order_by('-created_at')[:50]
        return Response(CreditTransactionSerializer(txs, many=True).data)


class TopUpView(APIView):
    """
    POST /api/v1/credits/topup/
    Body: { amount: <int> }
    Admin/payment-webhook endpoint — no auth guard here for demo purposes.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            amount = int(request.data.get('amount', 0))
        except (ValueError, TypeError):
            return Response({"error": "'amount' must be an integer."}, status=400)

        if amount <= 0:
            return Response({"error": "amount must be > 0."}, status=400)

        new_balance = top_up_credits(
            request.user, amount,
            description=request.data.get('description', 'Manual top-up'),
        )
        return Response({"credits_balance": new_balance, "topped_up": amount})


class UpgradeToPremiumView(APIView):
    """
    POST /api/v1/credits/upgrade/
    Upgrades the authenticated user to premium tier.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        account = upgrade_to_premium(request.user)
        return Response(UserCreditSerializer(account).data)
