# backtest/urls.py
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from backtest.views import (
    AssetViewSet, StrategyViewSet, BacktestRunViewSet,
    RunBacktestView, MyCreditView, MyTransactionsView,
    TopUpView, UpgradeToPremiumView,
)

router = DefaultRouter()
router.register(r'assets',     AssetViewSet,       basename='asset')
router.register(r'strategies', StrategyViewSet,    basename='strategy')
router.register(r'runs',       BacktestRunViewSet, basename='run')

urlpatterns = [
    # Backtest execution
    path('backtest/run/',               RunBacktestView.as_view(),        name='run-backtest'),

    # Credit management
    path('credits/me/',                 MyCreditView.as_view(),           name='credit-me'),
    path('credits/transactions/',       MyTransactionsView.as_view(),     name='credit-transactions'),
    path('credits/topup/',              TopUpView.as_view(),              name='credit-topup'),
    path('credits/upgrade/',            UpgradeToPremiumView.as_view(),   name='credit-upgrade'),

    # DRF router (assets / strategies / runs)
    path('', include(router.urls)),
]
