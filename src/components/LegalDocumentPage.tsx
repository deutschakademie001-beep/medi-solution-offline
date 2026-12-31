import React, { useEffect } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  FileText,
  Lock,
  Moon,
  Phone,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { APP_BRANDING } from '../utils/googleAuth';
import {
  LEGAL_EFFECTIVE_DATE,
  getLegalPath,
  type LegalDocumentType,
} from '../utils/legalRoutes';
import type { AppTheme } from '../utils/theme';

interface LegalDocumentPageProps {
  activeDoc: LegalDocumentType;
  isAuthenticated: boolean;
  storeEmail?: string;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  onSwitchDoc: (doc: LegalDocumentType) => void;
  onBackToApp: () => void;
}

export const LegalDocumentPage: React.FC<LegalDocumentPageProps> = ({
  activeDoc,
  isAuthenticated,
  storeEmail,
  theme = 'light',
  onToggleTheme,
  onSwitchDoc,
  onBackToApp,
}) => {
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeDoc]);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, doc: LegalDocumentType) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onSwitchDoc(doc);
  };

  const handleBackClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onBackToApp();
  };

  const isPrivacy = activeDoc === 'privacy';
  const contactEmail = storeEmail?.trim();

  return (
    <div
      data-testid="legal-document-page"
      data-legal-doc={activeDoc}
      className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors"
    >
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
            <a
              href="/"
              onClick={handleBackClick}
              className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Back</span>
              <span className="hidden sm:inline">
                {isAuthenticated ? 'Back to App' : 'Back to Sign In'}
              </span>
            </a>
            <div className="hidden md:flex items-center gap-2 min-w-0">
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {APP_BRANDING.appName}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <nav aria-label="Legal documents" className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              <a
                href={getLegalPath('privacy')}
                onClick={(e) => handleLinkClick(e, 'privacy')}
                aria-current={isPrivacy ? 'page' : undefined}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                  isPrivacy
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Privacy Policy
              </a>
              <a
                href={getLegalPath('terms')}
                onClick={(e) => handleLinkClick(e, 'terms')}
                aria-current={!isPrivacy ? 'page' : undefined}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                  !isPrivacy
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Terms of Service
              </a>
            </nav>

            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          {/* Document Header */}
          <div className="px-6 sm:px-10 py-8 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-3">
              {isPrivacy ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>{APP_BRANDING.companyName} Legal Documentation</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {isPrivacy
                ? `How ${APP_BRANDING.appName} collects, uses, stores, and protects your account and business information, including Google Drive cloud backup data.`
                : `Terms governing your access to and use of ${APP_BRANDING.appName} (Drop Business Solution) for point-of-sale billing, inventory, and accounting.`}
            </p>
            <div className="mt-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                <strong className="text-slate-700 dark:text-slate-300">Effective Date:</strong>{' '}
                {LEGAL_EFFECTIVE_DATE}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">&bull;</span>
              <span>
                <strong className="text-slate-700 dark:text-slate-300">Provider:</strong>{' '}
                {APP_BRANDING.companyName}
              </span>
            </div>
          </div>

          {/* Document Body */}
          <div className="px-6 sm:px-10 py-8 space-y-8 text-[14.5px] leading-7 text-slate-700 dark:text-slate-300">
            {isPrivacy ? (
              <>
                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    1. Overview
                  </h2>
                  <p>
                    {APP_BRANDING.appName} (&ldquo;Drop Business Solution&rdquo;, &ldquo;we&rdquo;,
                    &ldquo;our&rdquo;, or &ldquo;the Application&rdquo;) is a business management,
                    point-of-sale (POS), inventory, and digital Udhaar/Khata ledger web application
                    developed by {APP_BRANDING.companyName}. We respect your privacy and are
                    committed to keeping your business and personal information transparent,
                    secure, and strictly under your control.
                  </p>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    2. Information We Collect
                  </h2>
                  <ul className="list-disc pl-5 space-y-2">
                    <li>
                      <strong className="text-slate-900 dark:text-slate-100">
                        Account &amp; Profile Information:
                      </strong>{' '}
                      When you sign in with Google, we receive your basic Google profile details
                      (name, email address, and profile photo) to identify your store account and
                      keep your store synced across your devices. If you create a local account,
                      we store your chosen username, store name, optional recovery email, and a
                      securely hashed password.
                    </li>
                    <li>
                      <strong className="text-slate-900 dark:text-slate-100">
                        Business &amp; Store Data You Enter:
                      </strong>{' '}
                      Products, batches, stock levels, sales invoices, purchase bills, customer
                      and supplier Udhaar/Khata records, cashbook entries, store branding details,
                      and invoice settings that you actively create inside the Application.
                    </li>
                    <li>
                      <strong className="text-slate-900 dark:text-slate-100">
                        Device &amp; Local Storage Data:
                      </strong>{' '}
                      To support offline billing and fast startup, your store data and UI
                      preferences (such as dark/light theme and active tab) are cached locally in
                      your browser.
                    </li>
                  </ul>
                </section>

                <section className="space-y-3 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-5">
                  <div className="flex items-center gap-2">
                    <Lock className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                      3. Google API Services &amp; Limited Use Compliance
                    </h2>
                  </div>
                  <p>
                    When you choose <strong>Continue with Google</strong> or connect Google Drive
                    backup, the Application requests only the minimum non-sensitive Google OAuth
                    permissions required for sign-in and personal backup storage:
                  </p>
                  <ul className="list-disc pl-5 space-y-1.5 text-sm">
                    <li>
                      <code className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono">
                        https://www.googleapis.com/auth/drive.file
                      </code>{' '}
                      — Used exclusively to create, update, list, and restore backup JSON files
                      created by this Application inside your own Google Drive folder. The
                      Application <strong>cannot</strong> read, modify, or delete any other files
                      in your Google Drive.
                    </li>
                    <li>
                      <code className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono">
                        https://www.googleapis.com/auth/userinfo.email
                      </code>{' '}
                      &amp;{' '}
                      <code className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono">
                        https://www.googleapis.com/auth/userinfo.profile
                      </code>{' '}
                      — Used solely to authenticate your store account and display your name and
                      email inside the Application.
                    </li>
                  </ul>
                  <p className="text-sm font-medium text-emerald-950 dark:text-emerald-100 pt-1">
                    {APP_BRANDING.appName}&apos;s use and transfer to any other app of information
                    received from Google APIs strictly adhere to the{' '}
                    <a
                      href="https://developers.google.com/terms/api-services-user-data-policy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-semibold text-emerald-800 dark:text-emerald-300"
                    >
                      Google API Services User Data Policy
                    </a>
                    , including the Limited Use requirements. We never sell Google user data,
                    never use it for advertising or marketing, and never use Google Workspace API
                    data to develop, improve, or train generalized AI or machine learning models.
                  </p>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    4. How We Use Your Information
                  </h2>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>To provide POS billing, inventory tracking, Khata accounting, and PDF/thermal invoice generation.</li>
                    <li>To synchronize your store data across your signed-in devices and back up your store to your own Google Drive when enabled.</li>
                    <li>To authenticate your account and prevent unauthorized access to your store records.</li>
                    <li>We do not sell, rent, or trade your personal or business records to third parties.</li>
                  </ul>
                </section>

                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                      5. Data Storage &amp; Security
                    </h2>
                  </div>
                  <p>
                    All communications between your browser and our server or Google APIs are
                    encrypted in transit via HTTPS/TLS. Passwords for local accounts are salted
                    and hashed before storage. Google Drive OAuth access tokens are used solely to
                    sync and restore your store backup files and are never shared with third-party
                    advertisers or analytics networks.
                  </p>
                </section>

                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Trash2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                      6. Your Controls, Data Export &amp; Deletion
                    </h2>
                  </div>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      <strong className="text-slate-900 dark:text-slate-100">Export anytime:</strong>{' '}
                      Use the in-app <strong>Backup / Export JSON</strong> feature to download a
                      complete copy of your store records at any time.
                    </li>
                    <li>
                      <strong className="text-slate-900 dark:text-slate-100">
                        Revoke Google access:
                      </strong>{' '}
                      You can disconnect Google Drive inside the app or revoke permissions at any
                      time via{' '}
                      <a
                        href="https://myaccount.google.com/permissions"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline text-[#1565C0] dark:text-sky-400"
                      >
                        Google Account Third-Party Access Settings
                      </a>
                      .
                    </li>
                    <li>
                      <strong className="text-slate-900 dark:text-slate-100">Delete data:</strong>{' '}
                      You can delete app-created backup files directly in your Google Drive, clear
                      local browser storage, or contact us using the details below to request full
                      deletion of your synced store record.
                    </li>
                  </ul>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    7. Changes to This Policy &amp; Contact Us
                  </h2>
                  <p>
                    We may update this Privacy Policy periodically to reflect improvements to the
                    Application or legal requirements. Any updates will be posted on this page
                    with an updated effective date.
                  </p>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-sm space-y-1">
                    <p className="font-bold text-slate-900 dark:text-slate-100">
                      {APP_BRANDING.companyName} ({APP_BRANDING.appName})
                    </p>
                    <p>Developer / Data Controller: {APP_BRANDING.developerName}</p>
                    <p className="inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-500" />
                      <span>Support Phone / WhatsApp:</span>
                      <a
                        href={`tel:${APP_BRANDING.contactNumber}`}
                        className="font-semibold text-[#1565C0] dark:text-sky-400 hover:underline"
                      >
                        {APP_BRANDING.contactNumber}
                      </a>
                    </p>
                    {contactEmail && (
                      <p>
                        Store Contact Email:{' '}
                        <a
                          href={`mailto:${contactEmail}`}
                          className="font-semibold text-[#1565C0] dark:text-sky-400 hover:underline"
                        >
                          {contactEmail}
                        </a>
                      </p>
                    )}
                  </div>
                </section>
              </>
            ) : (
              <>
                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    1. Acceptance of Terms
                  </h2>
                  <p>
                    By accessing or using {APP_BRANDING.appName} (&ldquo;Drop Business
                    Solution&rdquo;, &ldquo;the Service&rdquo;), operated by{' '}
                    {APP_BRANDING.companyName}, you agree to be bound by these Terms of Service
                    and our{' '}
                    <a
                      href={getLegalPath('privacy')}
                      onClick={(e) => handleLinkClick(e, 'privacy')}
                      className="underline font-semibold text-[#1565C0] dark:text-sky-400"
                    >
                      Privacy Policy
                    </a>
                    . If you do not agree to these terms, please discontinue use of the Service.
                  </p>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    2. Description of Service
                  </h2>
                  <p>
                    {APP_BRANDING.appName} provides point-of-sale billing, inventory and expiry
                    management, customer and supplier Udhaar/Khata ledger tracking, cashbook and
                    bank accounting, PDF/thermal receipt printing, and optional cloud backup via
                    your own Google Drive account.
                  </p>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    3. Account Security &amp; Responsibilities
                  </h2>
                  <ul className="list-disc pl-5 space-y-1.5">
                    <li>
                      You are responsible for maintaining the confidentiality of your login
                      credentials, Google account access, and any staff roles configured inside
                      your store.
                    </li>
                    <li>
                      You agree to provide accurate business details on invoices and comply with
                      all applicable local retail, pharmacy, distribution, tax, and GST/NTN
                      regulations.
                    </li>
                  </ul>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    4. Data Ownership &amp; Backups
                  </h2>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 flex items-start gap-2.5 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-1" />
                    <p>
                      You retain 100% ownership of all store records, inventory catalogs, customer
                      ledgers, and financial reports you create in the Service. We strongly
                      recommend enabling Google Drive Auto-Backup or regularly downloading JSON
                      backups to protect against accidental device loss or browser resets.
                    </p>
                  </div>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    5. Third-Party Services (Google Drive &amp; OAuth)
                  </h2>
                  <p>
                    Optional Google Sign-In and Google Drive backup features rely on Google APIs
                    and are also subject to Google&apos;s Terms of Service. You may disconnect
                    Google Drive or revoke permissions at any time without losing the ability to
                    export local JSON backups of your store data.
                  </p>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    6. Acceptable Use
                  </h2>
                  <p>
                    You agree not to misuse the Service, attempt unauthorized access to other
                    stores or accounts, interfere with server infrastructure, or use the Service
                    for any unlawful commercial activity.
                  </p>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    7. Disclaimer &amp; Limitation of Liability
                  </h2>
                  <p>
                    The Service is provided on an &ldquo;as is&rdquo; and &ldquo;as
                    available&rdquo; basis. While we strive for high reliability and accurate
                    calculations, you remain responsible for reviewing generated invoices, tax
                    totals, stock quantities, and accounting statements before filing official
                    returns or finalizing financial settlements. To the fullest extent permitted
                    by law, {APP_BRANDING.companyName} shall not be liable for indirect,
                    incidental, or consequential damages resulting from data loss, device failure,
                    or service interruptions.
                  </p>
                </section>

                <section className="space-y-3">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                    8. Updates &amp; Contact Information
                  </h2>
                  <p>
                    We may revise these Terms of Service as the Service evolves. Continued use of
                    the Service after updated terms are posted constitutes acceptance of the
                    revised terms.
                  </p>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 text-sm space-y-1">
                    <p className="font-bold text-slate-900 dark:text-slate-100">
                      {APP_BRANDING.companyName} ({APP_BRANDING.appName})
                    </p>
                    <p>Developer: {APP_BRANDING.developerName}</p>
                    <p className="inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-500" />
                      <span>Support Phone / WhatsApp:</span>
                      <a
                        href={`tel:${APP_BRANDING.contactNumber}`}
                        className="font-semibold text-[#1565C0] dark:text-sky-400 hover:underline"
                      >
                        {APP_BRANDING.contactNumber}
                      </a>
                    </p>
                  </div>
                </section>
              </>
            )}
          </div>
        </article>
      </main>

      {/* Footer */}
      <footer className="py-6 border-t border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-4xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            &copy; {new Date().getFullYear()} {APP_BRANDING.companyName} &bull;{' '}
            {APP_BRANDING.appName}
          </span>
          <div className="inline-flex items-center gap-4">
            <a
              href={getLegalPath('privacy')}
              onClick={(e) => handleLinkClick(e, 'privacy')}
              className="hover:text-slate-900 dark:hover:text-slate-200 underline-offset-2 hover:underline"
            >
              Privacy Policy
            </a>
            <a
              href={getLegalPath('terms')}
              onClick={(e) => handleLinkClick(e, 'terms')}
              className="hover:text-slate-900 dark:hover:text-slate-200 underline-offset-2 hover:underline"
            >
              Terms of Service
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
