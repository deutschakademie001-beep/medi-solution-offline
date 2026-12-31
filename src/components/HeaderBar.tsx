import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  Clock,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Menu,
  Moon,
  Package,
  PackageCheck,
  PauseCircle,
  Pill,
  RefreshCw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Sun,
  X,
} from 'lucide-react';
import type { CurrencyCode, MainTab, ShiftInfo, StoreSettings } from '../types/pos';
import type { AppTheme } from '../utils/theme';
import { getBusinessProfile } from '../utils/businessProfiles';
import { CURRENT_APP_VERSION, GITHUB_RELEASES_PAGE } from '../utils/appUpdate';
import { PWAInstallButton } from './PWAInstallButton';

export interface HeaderBarProps {
  store: StoreSettings;
  shift: ShiftInfo;
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  alertCount: number;
  pendingUdhaarCount: number;
  heldBillsCount: number;
  hideProfit: boolean;
  onToggleProfitPrivacy: () => void;
  currency: CurrencyCode;
  onChangeCurrency: (curr: CurrencyCode) => void;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  onOpenHeldBills: () => void;
  onOpenCalculator: () => void;
  onOpenShift: () => void;
  onOpenBackup: () => void;
  onOpenStoreSettings: () => void;
  onOpenBusinessSwitcher?: () => void;
  onLockPos: () => void;
  syncStatus: 'synced' | 'syncing' | 'pending' | 'offline';
  pendingChangesCount?: number;
  realtimeConnected?: boolean;
  syncSessionExpired?: boolean;
  onSyncNow?: () => void;
  activeCompanyName?: string;
  activeStaffLabel?: string;
  mobileMenuOpen?: boolean;
  onChangeMobileMenuOpen?: (open: boolean) => void;
  onCheckUpdate?: () => void;
  children?: React.ReactNode;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  store,
  shift,
  activeTab,
  onSelectTab,
  alertCount,
  pendingUdhaarCount,
  heldBillsCount,
  hideProfit,
  onToggleProfitPrivacy,
  currency,
  onChangeCurrency,
  theme = 'light',
  onToggleTheme,
  onOpenHeldBills,
  onOpenCalculator,
  onOpenShift,
  onOpenBackup,
  onOpenStoreSettings,
  onOpenBusinessSwitcher,
  onLockPos,
  syncStatus,
  pendingChangesCount = 0,
  realtimeConnected = false,
  syncSessionExpired = false,
  onSyncNow,
  activeCompanyName,
  activeStaffLabel,
  mobileMenuOpen,
  onChangeMobileMenuOpen,
  onCheckUpdate,
  children,
}) => {
  const [internalMobileNavOpen, setInternalMobileNavOpen] = useState(false);
  const isMobileNavOpen = mobileMenuOpen ?? internalMobileNavOpen;
  const setMobileNavOpen = (open: boolean) => {
    if (onChangeMobileMenuOpen) onChangeMobileMenuOpen(open);
    else setInternalMobileNavOpen(open);
  };

  const [clockText, setClockText] = useState('');
  useEffect(() => {
    const update = () => {
      const now = new Date();
      setClockText(
        `${now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      );
    };
    update();
    const timer = setInterval(update, 10000);
    return () => clearInterval(timer);
  }, []);

  const businessProfile = getBusinessProfile(store);
  const bType = businessProfile.id;

  const resolvedStaff =
    activeStaffLabel ||
    (shift.pharmacist && shift.pharmacist !== 'Duty Pharmacist'
      ? shift.pharmacist
      : businessProfile.labels.staffFallback);

  // Profile-specific Brand Icon and Accent Colors
  const renderBrandIcon = () => {
    switch (bType) {
      case 'pharmacy':
        return (
          <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Pill className="w-5 h-5" />
          </div>
        );
      case 'retail_shop':
        return (
          <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <ShoppingBag className="w-5 h-5" />
          </div>
        );
      case 'distributor':
        return (
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <PackageCheck className="w-5 h-5" />
          </div>
        );
      default:
        return (
          <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Store className="w-5 h-5" />
          </div>
        );
    }
  };

  // Profile-tailored navigation items matching the SaaS suite structure
  const navItems: Array<{
    id: MainTab;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: string;
  }> = [
    {
      id: 'pos',
      label:
        bType === 'pharmacy'
          ? 'POS & Dispensing'
          : bType === 'retail_shop'
          ? 'Quick Checkout POS'
          : bType === 'distributor'
          ? 'Wholesale B2B Dispatch'
          : 'POS Billing',
      shortLabel: 'POS',
      icon: <ShoppingCart className="w-4 h-4 shrink-0" />,
      badge: heldBillsCount > 0 ? heldBillsCount : undefined,
      badgeTone: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200',
    },
    {
      id: 'inventory',
      label:
        bType === 'pharmacy'
          ? 'Medicines & Inventory'
          : bType === 'retail_shop'
          ? 'Products & Stock'
          : bType === 'distributor'
          ? 'Warehouse & Lots'
          : 'Inventory & Stock',
      shortLabel: 'Stock',
      icon: <Package className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'alerts',
      label:
        bType === 'pharmacy'
          ? 'Expiry & Stock Alerts'
          : bType === 'distributor'
          ? 'Stock & Expiry Alerts'
          : 'Low Stock Alerts',
      shortLabel: 'Alerts',
      icon: <AlertTriangle className="w-4 h-4 shrink-0" />,
      badge: alertCount > 0 ? alertCount : undefined,
      badgeTone: 'bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200',
    },
    {
      id: 'udhaar',
      label:
        bType === 'pharmacy'
          ? 'Patient Khata Ledger'
          : bType === 'retail_shop'
          ? 'Customer Khata Ledger'
          : bType === 'distributor'
          ? 'Retailer Party Ledgers'
          : 'Customer Khata Ledger',
      shortLabel: 'Khata',
      icon: <BookOpen className="w-4 h-4 shrink-0" />,
      badge: pendingUdhaarCount > 0 ? pendingUdhaarCount : undefined,
      badgeTone: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200',
    },
    {
      id: 'sales',
      label:
        bType === 'pharmacy'
          ? 'Business & Sales Reports'
          : bType === 'retail_shop'
          ? 'Sales & Margin Reports'
          : bType === 'distributor'
          ? 'Wholesale & Route Reports'
          : 'Business & Reports',
      shortLabel: 'Reports',
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
    },
  ];

  const activeNavItem = navItems.find((n) => n.id === activeTab) || navItems[0];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row transition-colors">
      {/* ============================================================== */}
      {/* 1. DESKTOP LEFT SIDEBAR WORKSPACE SUITE                         */}
      {/* ============================================================== */}
      <aside className="hidden lg:flex lg:w-60 xl:w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex-col shrink-0 sticky top-0 h-screen z-20">
        {/* Brand Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            {renderBrandIcon()}
            <div className="min-w-0">
              <div className="text-sm font-black truncate text-slate-900 dark:text-slate-100">
                {activeCompanyName?.trim() || store.name || businessProfile.defaultStoreName}
              </div>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                {store.tagline || businessProfile.defaultTagline}
              </div>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          <div className="px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Workspace
          </div>
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full h-10 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-black tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : item.badgeTone || 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-3 px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Quick Tools
          </div>

          {/* Held Bills */}
          <button
            type="button"
            onClick={onOpenHeldBills}
            className="w-full h-9 px-3 rounded-xl text-xs font-bold flex items-center justify-between text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5 truncate">
              <PauseCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">Held / Parked Bills</span>
            </span>
            {heldBillsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[10px] font-black tabular-nums">
                {heldBillsCount}
              </span>
            )}
          </button>

          {/* Calculator */}
          <button
            type="button"
            onClick={onOpenCalculator}
            className="w-full h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Calculator className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="truncate">Quick Calculator [F3]</span>
          </button>

          {/* Shift Drawer */}
          <button
            type="button"
            onClick={onOpenShift}
            className="w-full h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span className="truncate">Shift & Cash Register</span>
          </button>

          {/* Store Settings */}
          <button
            type="button"
            onClick={onOpenStoreSettings}
            className="w-full h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-2.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
            <span className="truncate">Store Settings</span>
          </button>

          {/* Live Sync Status */}
          {onSyncNow && (
            <button
              type="button"
              onClick={onSyncNow}
              className={`w-full h-9 px-3 rounded-xl text-xs font-bold flex items-center justify-between border cursor-pointer transition-colors ${
                syncStatus === 'offline' || syncSessionExpired
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                  : realtimeConnected
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    syncStatus === 'offline' || syncSessionExpired
                      ? 'bg-amber-500'
                      : syncStatus === 'syncing'
                      ? 'bg-sky-500 animate-ping'
                      : realtimeConnected
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-emerald-500'
                  }`}
                />
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                />
                <span className="truncate">
                  {syncStatus === 'offline'
                    ? 'Offline Mode'
                    : syncSessionExpired
                    ? 'Reconnect Sync'
                    : realtimeConnected
                    ? 'Live Realtime'
                    : 'Auto-Sync Active'}
                </span>
              </span>
              {pendingChangesCount > 0 && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-amber-200 dark:bg-amber-900/80 text-amber-900 dark:text-amber-100">
                  {pendingChangesCount}
                </span>
              )}
            </button>
          )}
        </nav>

        {/* Pinned Bottom Actions */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 px-3 py-2 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                App Version
              </div>
              <div className="font-mono font-extrabold text-slate-800 dark:text-slate-200">
                v{CURRENT_APP_VERSION}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (onCheckUpdate) onCheckUpdate();
                else window.open(GITHUB_RELEASES_PAGE, '_blank', 'noopener,noreferrer');
              }}
              className="h-8 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span>Update</span>
            </button>
          </div>
          {onOpenBusinessSwitcher && (
            <button
              type="button"
              onClick={onOpenBusinessSwitcher}
              className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 font-bold inline-flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <Briefcase className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span className="truncate">Switch Business Model</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLockPos}
            className="w-full h-9 px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 font-bold inline-flex items-center gap-2 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Terminal</span>
          </button>
        </div>
      </aside>

      {/* ============================================================== */}
      {/* 2. MAIN CONTENT AREA & TOP WORKSPACE BAR                       */}
      {/* ============================================================== */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Top Workspace Bar */}
        <header className="min-h-[52px] sm:h-14 px-2 sm:px-4 lg:px-5 py-1.5 sm:py-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1.5 sm:gap-2 sticky top-0 z-30 transition-colors overflow-x-clip">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-xs sm:text-sm font-black truncate text-slate-900 dark:text-slate-100 leading-tight">
                {activeNavItem.label}
              </h1>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block truncate">
                {businessProfile.shortLabel} Mode · F2 Search · F4 Hold · F8 Settle · Ctrl+S Backup
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Active Staff / Shift Badge */}
            <button
              type="button"
              onClick={onOpenShift}
              title={`Active Staff & Shift (${resolvedStaff})`}
              aria-label={`Active Staff & Shift: ${resolvedStaff}`}
              className="h-8 px-2 sm:px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer text-slate-800 dark:text-slate-200 shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="hidden min-[440px]:inline truncate max-w-[72px] sm:max-w-[120px] md:max-w-[140px]">
                {resolvedStaff}
              </span>
            </button>

            {/* Profit Privacy Toggle */}
            <button
              type="button"
              onClick={onToggleProfitPrivacy}
              title="Toggle Cost & Profit Visibility"
              aria-label={hideProfit ? 'Show cost and profit' : 'Hide cost and profit'}
              className={`h-8 w-8 md:w-auto md:px-2.5 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                hideProfit
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {hideProfit ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{hideProfit ? 'Hidden' : 'Profit'}</span>
            </button>

            {/* Backup Button [Ctrl+S] */}
            <button
              type="button"
              onClick={onOpenBackup}
              title="Data Backup & Restore [Ctrl+S]"
              aria-label="Open Data Backup and Restore"
              className="hidden sm:inline-flex h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 shrink-0"
            >
              <Database className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span className="hidden md:inline">Backup</span>
            </button>

            {/* Currency Selector */}
            <select
              aria-label="Currency"
              value={currency}
              onChange={(e) => onChangeCurrency(e.target.value as CurrencyCode)}
              className="h-8 px-1.5 sm:px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] sm:text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer shrink-0"
            >
              <option value="PKR">PKR</option>
              <option value="USD">USD</option>
            </select>

            {/* Compact Top Bar Sync Button (right next to PKR/USD) */}
            {onSyncNow && (
              <button
                type="button"
                data-testid="topbar-sync-button"
                onClick={onSyncNow}
                aria-label={
                  syncStatus === 'offline'
                    ? 'Sync offline'
                    : syncSessionExpired
                    ? 'Reconnect sync session'
                    : syncStatus === 'syncing'
                    ? 'Syncing store data'
                    : 'Sync store data now'
                }
                title={
                  syncStatus === 'offline'
                    ? 'Offline Mode — changes saved locally; tap to retry sync'
                    : syncSessionExpired
                    ? 'Sync session expired — tap to reconnect'
                    : realtimeConnected
                    ? 'Live realtime sync active — tap to sync now'
                    : 'Auto-sync active — tap to sync now'
                }
                className={`relative h-8 w-8 rounded-lg border inline-flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                  syncStatus === 'offline' || syncSessionExpired
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                    : syncStatus === 'syncing'
                    ? 'border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200'
                    : realtimeConnected
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                />
                <span
                  aria-hidden="true"
                  className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ring-1 ring-white dark:ring-slate-900 ${
                    syncStatus === 'offline' || syncSessionExpired
                      ? 'bg-amber-500'
                      : syncStatus === 'syncing'
                      ? 'bg-sky-500 animate-ping'
                      : realtimeConnected
                      ? 'bg-emerald-500'
                      : 'bg-emerald-500'
                  }`}
                />
                {pendingChangesCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-500 text-white text-[9px] font-black leading-none flex items-center justify-center tabular-nums shadow-xs">
                    {pendingChangesCount > 99 ? '99+' : pendingChangesCount}
                  </span>
                )}
              </button>
            )}

            {/* Dark / Light Theme Toggle */}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                data-testid="theme-toggle-desktop"
                className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 flex items-center justify-center shrink-0 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-amber-300 transition-colors"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            )}

            {/* PWA Install Button (hidden on very narrow phones; accessible in menu drawer) */}
            <div className="hidden sm:flex shrink-0">
              <PWAInstallButton variant="header" />
            </div>
          </div>
        </header>

        {/* Children Rendered inside the Workspace */}
        {children}
      </div>

      {/* ============================================================== */}
      {/* 3. MOBILE NAVIGATION DRAWER                                    */}
      {/* ============================================================== */}
      {isMobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileNavOpen(false)}
          />

          {/* Drawer Menu */}
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col p-4 space-y-4 shadow-2xl overflow-y-auto">
            {/* Drawer Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                {renderBrandIcon()}
                <div className="min-w-0">
                  <div className="text-sm font-black truncate text-slate-900 dark:text-slate-100">
                    {activeCompanyName?.trim() || store.name || businessProfile.defaultStoreName}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                    {businessProfile.label}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="space-y-1">
              <div className="px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Navigation
              </div>
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full h-11 px-3 rounded-xl text-xs font-bold flex items-center justify-between cursor-pointer ${
                      active
                        ? 'bg-emerald-700 text-white'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                          active
                            ? 'bg-white/20 text-white'
                            : item.badgeTone || 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Quick Tools */}
            <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="px-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Tools & Settings
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenHeldBills();
                }}
                className="w-full h-10 px-3 rounded-xl text-xs font-bold flex items-center justify-between text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <PauseCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Held Bills</span>
                </span>
                {heldBillsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[10px] font-bold">
                    {heldBillsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenCalculator();
                }}
                className="w-full h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-3 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Calculator className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Calculator [F3]</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenShift();
                }}
                className="w-full h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-3 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Shift & Drawer</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenBackup();
                }}
                className="w-full h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-3 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Database className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Backup & Restore</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenStoreSettings();
                }}
                className="w-full h-10 px-3 rounded-xl text-xs font-bold flex items-center gap-3 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Settings className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                <span>Store Settings</span>
              </button>
            </div>

            {/* Pinned Bottom Drawer Actions */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 mt-auto">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 px-3 py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Installed Version
                  </div>
                  <div className="font-mono text-xs font-extrabold text-slate-800 dark:text-slate-200">
                    v{CURRENT_APP_VERSION}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    if (onCheckUpdate) onCheckUpdate();
                    else window.open(GITHUB_RELEASES_PAGE, '_blank', 'noopener,noreferrer');
                  }}
                  className="h-9 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  <span>Download Update</span>
                </button>
              </div>
              {onOpenBusinessSwitcher && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenBusinessSwitcher();
                  }}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 font-bold inline-flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <Briefcase className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Switch Business Model</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onLockPos();
                }}
                className="w-full h-10 px-3 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 font-bold inline-flex items-center gap-2.5 text-xs cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>Lock Terminal</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 4. MOBILE BOTTOM NAVIGATION BAR                                */}
      {/* ============================================================== */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-t border-slate-200 dark:border-slate-800 px-1.5 sm:px-4 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] flex items-center justify-around gap-1 transition-colors"
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onSelectTab(item.id);
              }}
              className={`relative flex-1 min-h-[44px] py-1 px-1 rounded-xl flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[10px] sm:text-xs font-bold cursor-pointer ${
                isActive
                  ? 'text-emerald-800 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <div className="relative">
                {item.icon}
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="sm:hidden">{item.shortLabel}</span>
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
