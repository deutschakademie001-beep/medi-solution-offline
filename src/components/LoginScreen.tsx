import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Moon,
  ShieldCheck,
  Sun,
  WifiOff,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { isEmailIdentifier, validatePassword, validateUsername } from '../utils/credentialValidation';
import type { AppTheme } from '../utils/theme';
import type { RememberedAccount } from '../utils/offlineSupport';
import { getLegalPath, type LegalDocumentType } from '../utils/legalRoutes';
import loginHeroImg from '../assets/login-hero.png';

export type LoginViewMode = 'login' | 'register' | 'forgot';

interface LoginScreenProps {
  isOnline: boolean;
  hasPriorAccount?: boolean;
  rememberedAccount?: RememberedAccount | null;
  offlineLabel?: string | null;
  hasOfflineCache?: boolean;
  onCreateAccountWithCredentials?: (params: {
    username: string;
    password: string;
    storeName?: string;
    phone?: string;
    recoveryEmail?: string;
  }) => Promise<void>;
  onLoginWithCredentials: (identifier: string, password: string) => Promise<void>;
  onResetLocalPassword: (params: {
    username: string;
    recoveryEmail: string;
    newPassword: string;
  }) => Promise<void>;
  onSwitchAccount?: () => Promise<void>;
  onResumeOffline?: () => void;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  onOpenLegalDoc?: (doc: LegalDocumentType) => void;
}

const DropBrandMark: React.FC = () => (
  <div className="inline-flex flex-col select-none">
    <div className="relative inline-flex items-end">
      <svg
        viewBox="0 0 156 78"
        className="w-[126px] h-[63px] overflow-visible"
        role="img"
        aria-label="Drop Business Solution"
      >
        <defs>
          <linearGradient id="dropTeardropStroke" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#4BC3FA" />
            <stop offset="55%" stopColor="#26A9E0" />
            <stop offset="100%" stopColor="#3BC1F7" />
          </linearGradient>
        </defs>
        {/* Sky-blue teardrop outline arching cleanly over the 'd' stem and sweeping underneath */}
        <path
          d="M 41 5 C 24 21 7 37 7 52 C 7 66 20 73 35 72 C 47 71 57 67 65 61"
          fill="none"
          stroke="url(#dropTeardropStroke)"
          strokeWidth="6.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 41 5 C 43 12 45 18 46 25"
          fill="none"
          stroke="url(#dropTeardropStroke)"
          strokeWidth="5.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Bold geometric "drop." wordmark */}
        <text
          x="24"
          y="61"
          className="fill-[#103667] dark:fill-slate-100"
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: '43px',
            fontWeight: 800,
            letterSpacing: '-0.04em',
          }}
        >
          drop
        </text>
        <circle cx="117" cy="57.5" r="3.6" className="fill-[#103667] dark:fill-sky-400" />
      </svg>
    </div>
    <span className="-mt-1 pl-1 text-[13.5px] font-semibold tracking-tight text-[#103667] dark:text-slate-300">
      Business Solution
    </span>
  </div>
);

export const LoginScreen: React.FC<LoginScreenProps> = ({
  isOnline,
  rememberedAccount = null,
  offlineLabel = null,
  hasOfflineCache = false,
  onCreateAccountWithCredentials,
  onLoginWithCredentials,
  onResetLocalPassword,
  onSwitchAccount,
  onResumeOffline,
  theme = 'light',
  onToggleTheme,
  onOpenLegalDoc,
}) => {
  const [viewMode, setViewMode] = useState<LoginViewMode>('login');

  // Sign In state
  const [loginIdentifier, setLoginIdentifier] = useState<string>(
    () => rememberedAccount?.username || rememberedAccount?.email || rememberedAccount?.phone || offlineLabel || ''
  );
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Create Account state
  const [registerStoreName, setRegisterStoreName] = useState('');
  const [registerPhone, setRegisterPhone] = useState('');
  const [registerUsername, setRegisterUsername] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [showRegisterPw, setShowRegisterPw] = useState(false);

  // Forgot Password state
  const [resetUsername, setResetUsername] = useState(
    () => rememberedAccount?.username || ''
  );
  const [resetRecoveryEmail, setResetRecoveryEmail] = useState(
    () => rememberedAccount?.email || ''
  );
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  useEffect(() => {
    if (rememberedAccount) {
      setLoginIdentifier((prev) =>
        prev.trim()
          ? prev
          : rememberedAccount.username || rememberedAccount.email || rememberedAccount.phone || ''
      );
      setResetUsername((prev) => (prev.trim() ? prev : rememberedAccount.username || ''));
      setResetRecoveryEmail((prev) => (prev.trim() ? prev : rememberedAccount.email || ''));
    }
  }, [rememberedAccount]);

  const switchView = (next: LoginViewMode) => {
    setViewMode(next);
    setError('');
    setInfoMessage('');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    if (!loginIdentifier.trim() || !loginPassword) {
      setError('Please enter your email, username or phone and password.');
      return;
    }

    setSubmitting(true);
    try {
      await onLoginWithCredentials(loginIdentifier.trim(), loginPassword);
    } catch (err) {
      if ((!navigator.onLine || !isOnline) && hasOfflineCache && onResumeOffline) {
        onResumeOffline();
        return;
      }
      setError(err instanceof Error ? err.message : 'Invalid credentials. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    const cleanUsername = registerUsername.trim().replace(/^@+/, '');
    const usernameErr = validateUsername(cleanUsername);
    if (usernameErr) {
      setError(usernameErr);
      return;
    }
    const cleanEmail = registerEmail.trim();
    if (cleanEmail && !isEmailIdentifier(cleanEmail)) {
      setError('Please enter a valid recovery email (e.g. name@example.com), or leave it blank.');
      return;
    }
    if (!registerPassword || registerPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (!onCreateAccountWithCredentials) {
      setError('Account registration is currently unavailable.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateAccountWithCredentials({
        storeName: registerStoreName.trim() || undefined,
        phone: registerPhone.trim() || undefined,
        username: cleanUsername,
        password: registerPassword,
        recoveryEmail: registerEmail.trim() || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    if (!resetUsername.trim()) {
      setError('Please enter your registered username.');
      return;
    }
    if (!resetRecoveryEmail.trim() || !resetRecoveryEmail.includes('@')) {
      setError('Please enter the recovery email you registered with this account.');
      return;
    }
    const pwErr = validatePassword(resetNewPassword, resetConfirmPassword);
    if (pwErr) {
      setError(pwErr);
      return;
    }

    setSubmitting(true);
    try {
      await onResetLocalPassword({
        username: resetUsername.trim(),
        recoveryEmail: resetRecoveryEmail.trim(),
        newPassword: resetNewPassword,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputBaseClass =
    'w-full h-[46px] px-3.5 rounded-[10px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[14px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#1565C0] dark:focus:border-sky-400 focus:ring-2 focus:ring-[#1565C0]/15 dark:focus:ring-sky-400/20 transition-colors';

  const compactInputClass =
    'w-full h-[40px] px-3.5 rounded-[10px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[13.5px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-[#1565C0] dark:focus:border-sky-400 focus:ring-2 focus:ring-[#1565C0]/15 dark:focus:ring-sky-400/20 transition-colors';

  const headingTitle =
    viewMode === 'register'
      ? 'Create Account'
      : viewMode === 'forgot'
        ? 'Reset Password'
        : 'Sign In';

  const headingSubtitle =
    viewMode === 'register'
      ? 'Create an offline local store account on this device.'
      : viewMode === 'forgot'
        ? 'Enter your registered username and recovery email.'
        : 'Welcome back! Sign in to access your store.';

  return (
    <div className="min-h-screen w-full bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col relative overflow-x-hidden transition-colors">
      <div className="flex-1 w-full flex flex-col lg:flex-row relative">
      {/* ==================== LEFT COLUMN: AUTH FORM ==================== */}
      <main
        className={`relative w-full lg:w-[44%] xl:w-[43%] flex flex-col justify-between px-6 sm:px-10 lg:px-12 xl:px-16 ${
          viewMode === 'register' ? 'py-5 sm:py-6' : 'py-8 sm:py-10'
        } bg-white dark:bg-slate-950 z-10`}
      >
        {onToggleTheme && (
          <button
            type="button"
            data-testid="theme-toggle-login"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="absolute top-5 right-5 z-20 h-9 px-3 rounded-lg bg-white/90 dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        )}
        <div className="my-auto w-full max-w-[390px] mx-auto">
          {/* Brand Logo */}
          <div className={viewMode === 'register' ? 'mb-2.5' : 'mb-5'}>
            <DropBrandMark />
          </div>

          {/* Heading */}
          <div className={viewMode === 'register' ? 'mb-3' : 'mb-5'}>
            <h1 className="text-[28px] leading-[1.2] font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {headingTitle}
            </h1>
            <p className="text-[13.5px] text-slate-500 dark:text-slate-400 mt-1">
              {headingSubtitle}
            </p>
          </div>

          {/* Alerts & Status */}
          {!isOnline && (
            <div className="mb-4 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 font-medium flex items-start gap-2">
              <WifiOff className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Offline Mode Active.
                {hasOfflineCache && offlineLabel
                  ? ` Cached store available for ${offlineLabel}. Sign in with your saved password below.`
                  : ' Sign in with your local account or create a new store account below.'}
              </span>
            </div>
          )}

          {infoMessage && (
            <div className="mb-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 font-medium flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 font-medium"
            >
              {error}
            </div>
          )}

          {/* ==================== VIEW: SIGN IN ==================== */}
          {viewMode === 'login' && (
            <div>
              {rememberedAccount && (
                <div className="mb-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Saved Store: {rememberedAccount.storeName || 'Drop Business Store'}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {rememberedAccount.username
                        ? `@${rememberedAccount.username}`
                        : rememberedAccount.email}
                      {rememberedAccount.username && rememberedAccount.email
                        ? ` (${rememberedAccount.email})`
                        : ''}
                    </div>
                  </div>
                  {onSwitchAccount && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={async () => {
                        setError('');
                        setInfoMessage('');
                        setLoginIdentifier('');
                        setLoginPassword('');
                        setResetUsername('');
                        setResetRecoveryEmail('');
                        setSubmitting(true);
                        try {
                          await onSwitchAccount();
                          setInfoMessage('Saved login cleared. You can sign in with another account.');
                        } finally {
                          setSubmitting(false);
                        }
                      }}
                      className="text-xs font-semibold text-[#1565C0] dark:text-sky-400 hover:underline shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Switch
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="block text-[13.5px] font-medium text-slate-800 dark:text-slate-200 mb-1.5"
                  >
                    Name, Username, Email or Phone
                  </label>
                  <input
                    id="login-identifier"
                    type="text"
                    autoComplete="username"
                    placeholder="Enter your name, username, email or phone"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    disabled={submitting}
                    className={inputBaseClass}
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-[13.5px] font-medium text-slate-800 dark:text-slate-200 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showLoginPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      autoFocus={Boolean(rememberedAccount)}
                      placeholder="••••••••••"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      disabled={submitting}
                      className={`${inputBaseClass} pr-11`}
                    />
                    <button
                      type="button"
                      aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                      onClick={() => setShowLoginPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {showLoginPw ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                    </button>
                  </div>
                  <div className="flex justify-end mt-2">
                    <button
                      type="button"
                      onClick={() => switchView('forgot')}
                      className="text-[13px] font-medium text-[#1565C0] dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-[48px] px-4 rounded-[10px] bg-[#FFC20E] hover:bg-[#F3B500] active:bg-[#E5A900] disabled:opacity-60 text-[#111827] font-semibold text-[15px] flex items-center justify-center transition-colors shadow-xs cursor-pointer"
                >
                  {submitting ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              <p className="text-center text-[13.5px] text-slate-600 dark:text-slate-400 mt-5">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchView('register')}
                  className="font-semibold text-[#1565C0] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Create Account
                </button>
              </p>
            </div>
          )}

          {/* ==================== VIEW: CREATE ACCOUNT ==================== */}
          {viewMode === 'register' && (
            <div>
              <div
                role="note"
                className="mb-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 px-3 py-2 text-[11.5px] leading-[1.4] text-amber-950 dark:text-amber-100 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Offline Local Storage:</span> Your store data is
                  saved on this device. Use <span className="font-semibold">Export JSON</span> in
                  Backup &amp; Restore regularly to keep a backup copy.
                </div>
              </div>

              <form onSubmit={handleRegisterSubmit} className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="reg-store-name"
                      className="block text-[12.5px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                    >
                      Store / Business Name
                    </label>
                    <input
                      id="reg-store-name"
                      type="text"
                      placeholder="e.g. Al Madina Pharmacy"
                      value={registerStoreName}
                      onChange={(e) => setRegisterStoreName(e.target.value)}
                      disabled={submitting}
                      className={compactInputClass}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-phone"
                      className="block text-[12.5px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                    >
                      Phone / WhatsApp
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      placeholder="e.g. 0300-1234567"
                      value={registerPhone}
                      onChange={(e) => setRegisterPhone(e.target.value)}
                      disabled={submitting}
                      className={compactInputClass}
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-username"
                    className="block text-[12.5px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                  >
                    Admin Username *
                  </label>
                  <input
                    id="reg-username"
                    type="text"
                    autoComplete="username"
                    placeholder="e.g. admin or danish (3-32 chars)"
                    value={registerUsername}
                    onChange={(e) => setRegisterUsername(e.target.value)}
                    disabled={submitting}
                    className={compactInputClass}
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-password"
                    className="block text-[12.5px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                  >
                    Password * (min 6 characters)
                  </label>
                  <div className="relative">
                    <input
                      id="reg-password"
                      type={showRegisterPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Create a strong password"
                      value={registerPassword}
                      onChange={(e) => setRegisterPassword(e.target.value)}
                      disabled={submitting}
                      className={`${compactInputClass} pr-11`}
                    />
                    <button
                      type="button"
                      aria-label={showRegisterPw ? 'Hide password' : 'Show password'}
                      onClick={() => setShowRegisterPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {showRegisterPw ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-email"
                    className="block text-[12.5px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                  >
                    Recovery Email (needed for password reset)
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    placeholder="name@example.com"
                    value={registerEmail}
                    onChange={(e) => setRegisterEmail(e.target.value)}
                    disabled={submitting}
                    className={compactInputClass}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-[42px] px-4 mt-1 rounded-[10px] bg-slate-100 hover:bg-slate-200 active:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 disabled:opacity-60 text-slate-900 dark:text-slate-100 font-semibold text-[14px] flex items-center justify-center transition-colors cursor-pointer"
                >
                  {submitting ? 'Creating Account...' : 'Create Store Account'}
                </button>
                <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
                  Free &amp; open access — sign into the same account on multiple devices anytime.
                </p>
              </form>

              <p className="text-center text-[13px] text-slate-600 dark:text-slate-400 mt-3">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="font-semibold text-[#1565C0] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Sign In
                </button>
              </p>
            </div>
          )}

          {/* ==================== VIEW: FORGOT PASSWORD ==================== */}
          {viewMode === 'forgot' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => switchView('login')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1565C0] dark:text-sky-400 hover:underline cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>

              <form onSubmit={handleResetPasswordSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="reset-username"
                    className="block text-[13px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                  >
                    Registered Username *
                  </label>
                  <input
                    id="reset-username"
                    type="text"
                    autoComplete="username"
                    placeholder="Enter your username"
                    value={resetUsername}
                    onChange={(e) => setResetUsername(e.target.value)}
                    disabled={submitting}
                    className={inputBaseClass}
                  />
                </div>

                <div>
                  <label
                    htmlFor="reset-recovery-email"
                    className="block text-[13px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                  >
                    Recovery Email *
                  </label>
                  <input
                    id="reset-recovery-email"
                    type="email"
                    autoComplete="email"
                    placeholder="owner@pharmacy.com"
                    value={resetRecoveryEmail}
                    onChange={(e) => setResetRecoveryEmail(e.target.value)}
                    disabled={submitting}
                    className={inputBaseClass}
                  />
                </div>

                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="block text-[13px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                  >
                    New Password *
                  </label>
                  <div className="relative">
                    <input
                      id="reset-new-password"
                      type={showResetPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Minimum 6 characters"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      disabled={submitting}
                      className={`${inputBaseClass} pr-11`}
                    />
                    <button
                      type="button"
                      aria-label={showResetPw ? 'Hide password' : 'Show password'}
                      onClick={() => setShowResetPw((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      {showResetPw ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reset-confirm-password"
                    className="block text-[13px] font-medium text-slate-800 dark:text-slate-200 mb-1"
                  >
                    Confirm New Password *
                  </label>
                  <input
                    id="reset-confirm-password"
                    type={showResetPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                    value={resetConfirmPassword}
                    onChange={(e) => setResetConfirmPassword(e.target.value)}
                    disabled={submitting}
                    className={inputBaseClass}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-[48px] px-4 rounded-[10px] bg-[#FFC20E] hover:bg-[#F3B500] active:bg-[#E5A900] disabled:opacity-60 text-[#111827] font-semibold text-[15px] transition-colors shadow-xs cursor-pointer"
                >
                  {submitting ? 'Updating Password...' : 'Reset Password & Sign In'}
                </button>
              </form>
            </div>
          )}

          {/* Offline Resume & PWA Install */}
          {!isOnline && hasOfflineCache && offlineLabel && onResumeOffline && (
            <button
              type="button"
              onClick={onResumeOffline}
              className="mt-4 w-full h-[44px] px-4 rounded-[10px] bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <span>Continue Offline ({offlineLabel})</span>
            </button>
          )}

          <div className="mt-3">
            <PWAInstallButton variant="login" />
          </div>
        </div>

        {/* Bottom Attribution & Legal Links */}
        <footer
          className={`${
            viewMode === 'register' ? 'pt-3' : 'pt-6'
          } text-center text-[13px] text-slate-600 dark:text-slate-400 space-y-1.5`}
        >
          <div>
            Powered by{' '}
            <strong className="font-bold text-slate-900 dark:text-slate-100">Drop Solutions</strong>
          </div>
          <nav aria-label="Legal" className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px]">
            <a
              href={getLegalPath('privacy')}
              onClick={(e) => {
                if (!onOpenLegalDoc || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onOpenLegalDoc('privacy');
              }}
              className="text-slate-500 dark:text-slate-400 hover:text-[#1565C0] dark:hover:text-sky-400 underline-offset-2 hover:underline transition-colors"
            >
              Privacy Policy
            </a>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              &bull;
            </span>
            <a
              href={getLegalPath('terms')}
              onClick={(e) => {
                if (!onOpenLegalDoc || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onOpenLegalDoc('terms');
              }}
              className="text-slate-500 dark:text-slate-400 hover:text-[#1565C0] dark:hover:text-sky-400 underline-offset-2 hover:underline transition-colors"
            >
              Terms of Service
            </a>
          </nav>
        </footer>
      </main>

      {/* ==================== RIGHT COLUMN: HERO ILLUSTRATION ==================== */}
      <aside
        aria-label="Drop Business Solution platform overview"
        className="hidden lg:flex lg:w-[56%] xl:w-[57%] relative overflow-hidden items-center justify-end bg-white dark:bg-slate-950 dark:p-6"
      >
        <div className="relative w-full h-full flex items-center justify-end dark:bg-white dark:rounded-3xl dark:overflow-hidden dark:shadow-2xl dark:ring-1 dark:ring-slate-700/60">
          {/* Width-locked wrapper matching the exact right 50% crop (1483x1376) of the attached artwork */}
          <div className="relative w-full max-w-[calc(100vh*1.07776)] h-full ml-auto flex items-center">
            {/* Seamless bottom cream extension matching exact x=29.6% vertical split of the artwork */}
            <div
              aria-hidden="true"
              className="absolute left-[29.6%] right-0 bottom-0 h-[36%] bg-[#fdf8e1] pointer-events-none"
            />
            <div className="relative w-full aspect-[1483/1376] overflow-hidden">
              <img
                src={loginHeroImg}
                alt="Drop Business Solution — Smart Business Management Software"
                className="absolute top-0 right-0 h-full w-[200%] max-w-none select-none pointer-events-none"
              />
            </div>
          </div>
        </div>
      </aside>
      </div>
    </div>
  );
};
