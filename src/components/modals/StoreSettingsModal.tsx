import React, { Suspense, useEffect, useRef, useState } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  KeyRound,
  MessageSquare,
  Percent,
  Plus,
  Printer,
  QrCode,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  B2BMode,
  BusinessType,
  CompanyBookProfile,
  InvoiceAccentColor,
  InvoiceHeaderStyle,
  InvoicePrintTheme,
  PosStateData,
  PrintPaperSetting,
  StaffMember,
  StaffRole,
  StoreSettings,
  VyaparSettings,
} from '../../types/pos';
import type {
  BusinessCardCustomFields,
  BusinessCardSampleId,
} from '../../utils/businessCardTemplates';
import { splitCompanyNameParts } from '../../utils/businessCardTemplates';
const BusinessCardStudio = lazyWithRetry(() =>
  import('../BusinessCardStudio').then((m) => ({
    default: m.BusinessCardStudio,
  }))
);
import { APP_BRANDING, isStoreDetailsUnconfigured } from '../../utils/googleAuth';
import { validatePassword, validateUsername } from '../../utils/credentialValidation';
import { getDefaultVyaparSettings, normalizeVyaparSettings } from '../../utils/vyaparLogic';
import { processUploadedQrImageFile, sanitizePaymentQrImageUrl } from '../../utils/qrImageHelper';
import {
  BUSINESS_PROFILES,
  BUSINESS_TYPE_LIST,
  getBusinessProfile,
  resolveBusinessType,
  resolvePartyGroupsForBusiness,
} from '../../utils/businessProfiles';

interface StoreSettingsModalProps {
  open: boolean;
  store: StoreSettings;
  vyaparSettings?: VyaparSettings;
  businessDatasets?: PosStateData['businessDatasets'];
  staffMembers?: StaffMember[];
  activeStaffId?: string;
  companyBooks?: CompanyBookProfile[];
  activeCompanyId?: string;
  linkedEmail?: string | null;
  linkedUsername?: string | null;
  hasPasswordCredentials?: boolean;
  isFirstTimeSetup?: boolean;
  onOpenRestoreBackup?: () => void;
  onClose: () => void;
  onSaveStore: (
    store: StoreSettings,
    options?: { mergeRecommendedCategories?: boolean }
  ) => Promise<void> | void;
  onSaveVyaparSettings?: (vyapar: VyaparSettings) => Promise<void> | void;
  onSaveStaffMembers?: (staff: StaffMember[], activeStaffId?: string) => void;
  onSwitchCompanyBook?: (bookId: string) => void;
  onCreateCompanyBook?: (name: string) => void;
  onUpdateCredentials?: (params: { username: string; password: string; email?: string }) => Promise<void>;
  onOpenBusinessCard?: (customFields?: BusinessCardCustomFields) => void;
  onNotify?: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

type SettingsTabId =
  | 'store'
  | 'print_qr'
  | 'business_card'
  | 'taxes_series'
  | 'reminders_online'
  | 'company_staff'
  | 'account';

export const StoreSettingsModal: React.FC<StoreSettingsModalProps> = ({
  open,
  store,
  vyaparSettings,
  businessDatasets,
  staffMembers = [],
  activeStaffId = '',
  companyBooks = [],
  activeCompanyId = '',
  linkedEmail = null,
  linkedUsername = null,
  hasPasswordCredentials = false,
  isFirstTimeSetup = false,
  onOpenRestoreBackup,
  onClose,
  onSaveStore,
  onSaveVyaparSettings,
  onSaveStaffMembers,
  onSwitchCompanyBook,
  onCreateCompanyBook,
  onUpdateCredentials,
  onOpenBusinessCard,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>('store');
  const [preferredCardSampleId, setPreferredCardSampleId] = useState<BusinessCardSampleId | undefined>(undefined);
  const [form, setForm] = useState<StoreSettings>(store);
  const [mergeCategoriesOnSave, setMergeCategoriesOnSave] = useState(false);
  const [saving, setSaving] = useState(false);

  // Vyapar granular settings form state
  const [vForm, setVForm] = useState<VyaparSettings>(() => {
    const bizType = resolveBusinessType(store);
    return normalizeVyaparSettings(vyaparSettings || getDefaultVyaparSettings(bizType), bizType);
  });
  const [taxSlabsStr, setTaxSlabsStr] = useState('');
  const [partyGroupsStr, setPartyGroupsStr] = useState('');
  const [expenseCatsStr, setExpenseCatsStr] = useState('');
  const [incomeCatsStr, setIncomeCatsStr] = useState('');
  const [vyaparSavedBanner, setVyaparSavedBanner] = useState('');
  const [qrUploading, setQrUploading] = useState(false);
  const [qrUploadError, setQrUploadError] = useState('');
  const qrFileInputRef = useRef<HTMLInputElement>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoUploadError, setLogoUploadError] = useState('');
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const draftByBizRef = useRef<
    Partial<
      Record<
        BusinessType,
        {
          form: StoreSettings;
          vForm: VyaparSettings;
          taxSlabsStr: string;
          partyGroupsStr: string;
          expenseCatsStr: string;
          incomeCatsStr: string;
        }
      >
    >
  >({});

  // Multi-company & Staff RBAC state
  const [newCompanyName, setNewCompanyName] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('Salesman');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPin, setStaffPin] = useState('1234');

  // Account credentials state
  const [credUsername, setCredUsername] = useState('');
  const [credEmail, setCredEmail] = useState('');
  const [credPassword, setCredPassword] = useState('');
  const [credConfirmPassword, setCredConfirmPassword] = useState('');
  const [showCredPw, setShowCredPw] = useState(false);
  const [credError, setCredError] = useState('');
  const [credSuccess, setCredSuccess] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActiveTab('store');
    const unconfiguredFirstSetup = isFirstTimeSetup && isStoreDetailsUnconfigured(store);
    const initialBizType = resolveBusinessType(store);
    setForm({
      name:
        unconfiguredFirstSetup && store.name === 'My Medical Store'
          ? ''
          : store.name || '',
      tagline: store.tagline ?? '',
      address: store.address ?? '',
      phone: store.phone ?? '',
      email: store.email ?? '',
      website: store.website ?? '',
      logoImageUrl: sanitizePaymentQrImageUrl(store.logoImageUrl) || '',
      license: store.license ?? '',
      ntn: store.ntn ?? '',
      footer: store.footer ?? '',
      businessType: initialBizType,
    });
    setMergeCategoriesOnSave(false);

    const normV = normalizeVyaparSettings(
      vyaparSettings || getDefaultVyaparSettings(initialBizType),
      initialBizType
    );
    setVForm(normV);
    setTaxSlabsStr(normV.taxSlabs.join(', '));
    setPartyGroupsStr(resolvePartyGroupsForBusiness(normV.partyGroups, initialBizType).join(', '));
    setExpenseCatsStr(normV.expenseCategories.join(', '));
    setIncomeCatsStr(normV.otherIncomeCategories.join(', '));
    draftByBizRef.current = {};
    setVyaparSavedBanner('');
    setQrUploadError('');
    setQrUploading(false);
    setLogoUploadError('');
    setLogoUploading(false);

    const fallbackFromEmail = linkedEmail
      ? linkedEmail.split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 32)
      : '';
    setCredUsername(linkedUsername || fallbackFromEmail);
    setCredEmail(linkedEmail || '');
    setCredPassword('');
    setCredConfirmPassword('');
    setCredError('');
    setCredSuccess('');
  }, [open, store, vyaparSettings, isFirstTimeSetup, linkedEmail, linkedUsername]);

  useEffect(() => {
    if (!open || isFirstTimeSetup) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, isFirstTimeSetup, onClose]);

  if (!open) return null;

  const selectedBusinessType = resolveBusinessType(form);
  const selectedProfile = getBusinessProfile(selectedBusinessType);
  const initialBusinessType = resolveBusinessType(store);

  const handleSelectBusinessType = (nextType: BusinessType) => {
    const prevType = resolveBusinessType(form);
    if (nextType === prevType) return;

    // Stash current business's unsaved form & settings strictly under its own key
    draftByBizRef.current[prevType] = {
      form: { ...form, businessType: prevType },
      vForm: { ...vForm },
      taxSlabsStr,
      partyGroupsStr,
      expenseCatsStr,
      incomeCatsStr,
    };

    const nextProfile = BUSINESS_PROFILES[nextType];
    const draftTarget = draftByBizRef.current[nextType];
    const savedTarget = businessDatasets?.[nextType];

    if (draftTarget) {
      setForm({ ...draftTarget.form, businessType: nextType });
      setVForm(normalizeVyaparSettings(draftTarget.vForm, nextType));
      setTaxSlabsStr(draftTarget.taxSlabsStr);
      setPartyGroupsStr(draftTarget.partyGroupsStr);
      setExpenseCatsStr(draftTarget.expenseCatsStr);
      setIncomeCatsStr(draftTarget.incomeCatsStr);
    } else {
      const savedStoreCfg = savedTarget?.storeConfig;
      const nextStoreForm: StoreSettings = {
        name: savedStoreCfg?.name ?? '',
        tagline: savedStoreCfg?.tagline ?? nextProfile.defaultTagline,
        address: savedStoreCfg?.address ?? '',
        phone: savedStoreCfg?.phone ?? '',
        email: savedStoreCfg?.email ?? '',
        website: savedStoreCfg?.website ?? '',
        logoImageUrl: sanitizePaymentQrImageUrl(savedStoreCfg?.logoImageUrl) || '',
        license: savedStoreCfg?.license ?? '',
        ntn: savedStoreCfg?.ntn ?? '',
        footer: savedStoreCfg?.footer ?? nextProfile.defaultFooter,
        businessType: nextType,
      };
      const nextVyaparNorm = normalizeVyaparSettings(
        savedTarget?.vyaparSettings || getDefaultVyaparSettings(nextType),
        nextType
      );
      setForm(nextStoreForm);
      setVForm(nextVyaparNorm);
      setTaxSlabsStr(nextVyaparNorm.taxSlabs.join(', '));
      setPartyGroupsStr(resolvePartyGroupsForBusiness(nextVyaparNorm.partyGroups, nextType).join(', '));
      setExpenseCatsStr(nextVyaparNorm.expenseCategories.join(', '));
      setIncomeCatsStr(nextVyaparNorm.otherIncomeCategories.join(', '));
    }

    setMergeCategoriesOnSave(true);
    if (nextType === 'retail_shop') {
      setPreferredCardSampleId('retail_hex_orange');
    } else {
      setPreferredCardSampleId(undefined);
    }
  };

  const handleApplyGroceryBrandSuiteInvoice = (jumpToPrintTab = false) => {
    setVForm((prev) => {
      const nextTheme =
        prev.invoicePrintTheme === 'thermal_80mm' || prev.invoicePrintTheme === 'thermal_58mm'
          ? ('a4_gst' as InvoicePrintTheme)
          : prev.invoicePrintTheme || ('a4_gst' as InvoicePrintTheme);
      return {
        ...prev,
        invoiceHeaderStyle: 'grocery_hex_orange',
        invoiceAccentColor: 'orange',
        invoicePrintTheme: nextTheme,
        printPaperMode: nextTheme,
      };
    });
    if (jumpToPrintTab) {
      setActiveTab('print_qr');
    }
    onNotify?.(
      'Grocery Orange Hex-Cube A4 Invoice applied! Click "Save Print & QR Settings" to persist.',
      'success'
    );
  };

  const handleApplyBookshopSaleInvoice = (jumpToPrintTab = false) => {
    setVForm((prev) => {
      const nextTheme =
        prev.invoicePrintTheme === 'thermal_80mm' || prev.invoicePrintTheme === 'thermal_58mm'
          ? ('a4_gst' as InvoicePrintTheme)
          : prev.invoicePrintTheme || ('a4_gst' as InvoicePrintTheme);
      return {
        ...prev,
        invoiceHeaderStyle: 'bookshop_sale_invoice',
        invoicePrintTheme: nextTheme,
        printPaperMode: nextTheme,
      };
    });
    if (jumpToPrintTab) {
      setActiveTab('print_qr');
    }
    onNotify?.(
      'Bookshop Classic Serif A4 Sale Invoice applied! Click "Save Print & QR Settings" to persist.',
      'success'
    );
  };

  const handleOpenGroceryHexCardStudio = () => {
    setPreferredCardSampleId('retail_hex_orange');
    setActiveTab('business_card');
  };

  const buildNormalizedVyaparFromState = (): VyaparSettings => {
    const parsedSlabs = taxSlabsStr
      .split(',')
      .map((x) => parseFloat(x.trim()))
      .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100);
    const splitList = (raw: string, fallback: string[]) => {
      const arr = raw
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      return arr.length > 0 ? arr : fallback;
    };
    return normalizeVyaparSettings(
      {
        ...vForm,
        taxSlabs: parsedSlabs.length > 0 ? parsedSlabs : vForm.taxSlabs,
        partyGroups: splitList(partyGroupsStr, vForm.partyGroups),
        expenseCategories: splitList(expenseCatsStr, vForm.expenseCategories),
        otherIncomeCategories: splitList(incomeCatsStr, vForm.otherIncomeCategories),
      },
      selectedBusinessType
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextStore: StoreSettings = {
        name: form.name.trim() || selectedProfile.defaultStoreName,
        tagline: form.tagline.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        email: form.email?.trim() || '',
        website: form.website?.trim() || '',
        logoImageUrl: sanitizePaymentQrImageUrl(form.logoImageUrl) || '',
        license: form.license.trim(),
        ntn: form.ntn.trim(),
        footer: form.footer.trim(),
        businessType: selectedBusinessType,
      };
      setForm(nextStore);
      await onSaveStore(nextStore, {
        mergeRecommendedCategories: mergeCategoriesOnSave,
      });
      if (onSaveVyaparSettings) {
        const nextVyapar = buildNormalizedVyaparFromState();
        setVForm(nextVyapar);
        await onSaveVyaparSettings(nextVyapar);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVyapar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveVyaparSettings) return;
    setSaving(true);
    try {
      const next = buildNormalizedVyaparFromState();
      setVForm(next);
      await onSaveVyaparSettings(next);
      setVyaparSavedBanner('Business configuration saved!');
    } finally {
      setSaving(false);
    }
  };

  const handleQrImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setQrUploadError('');
    setVyaparSavedBanner('');
    setQrUploading(true);
    try {
      const processedUrl = await processUploadedQrImageFile(file);
      setVForm((prev) => ({
        ...prev,
        paymentQrImageUrl: processedUrl,
        paymentQrLabel: prev.paymentQrLabel?.trim() || 'Scan & Pay (Raast / UPI / Wallet)',
      }));
    } catch (err) {
      setQrUploadError(err instanceof Error ? err.message : 'Could not load QR image.');
    } finally {
      setQrUploading(false);
    }
  };

  const handleLogoImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoUploadError('');
    setLogoUploading(true);
    try {
      const processedUrl = await processUploadedQrImageFile(file);
      setForm((prev) => ({
        ...prev,
        logoImageUrl: processedUrl,
      }));
    } catch (err) {
      setLogoUploadError(err instanceof Error ? err.message : 'Could not load logo image.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveStaffMembers || !staffName.trim()) return;
    const member: StaffMember = {
      id: `STF-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: staffName.trim(),
      role: staffRole,
      phone: staffPhone.trim(),
      pin: staffPin.trim() || '1234',
      active: true,
    };
    const nextList = [...staffMembers, member];
    onSaveStaffMembers(nextList, activeStaffId || member.id);
    setStaffName('');
    setStaffPhone('');
    setStaffPin('1234');
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateCredentials) return;
    setCredError('');
    setCredSuccess('');

    const uErr = validateUsername(credUsername);
    if (uErr) {
      setCredError(uErr);
      return;
    }
    const pwErr = validatePassword(credPassword, credConfirmPassword);
    if (pwErr) {
      setCredError(pwErr);
      return;
    }

    setSavingCreds(true);
    try {
      await onUpdateCredentials({
        username: credUsername.trim(),
        password: credPassword,
        email: credEmail.trim(),
      });
      setCredPassword('');
      setCredConfirmPassword('');
      setCredSuccess(
        `Saved! After locking POS, you can log in with "@${credUsername.trim()}" and your new password.`
      );
    } catch (err) {
      setCredError(err instanceof Error ? err.message : 'Could not update login credentials.');
    } finally {
      setSavingCreds(false);
    }
  };

  const tabItems: Array<{
    id: SettingsTabId;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'store', label: 'Store & Receipt', shortLabel: 'Store', icon: Store, visible: true },
    {
      id: 'print_qr',
      label: 'Invoices & Print',
      shortLabel: 'Invoices',
      icon: Printer,
      visible: Boolean(onSaveVyaparSettings),
    },
    {
      id: 'business_card',
      label: 'Business Card Studio',
      shortLabel: 'Card',
      icon: CreditCard,
      visible: true,
    },
    {
      id: 'taxes_series',
      label: 'Taxes & Series',
      shortLabel: 'Taxes',
      icon: Percent,
      visible: Boolean(onSaveVyaparSettings),
    },
    {
      id: 'reminders_online',
      label: 'Reminders & Store',
      shortLabel: 'Reminders',
      icon: MessageSquare,
      visible: Boolean(onSaveVyaparSettings),
    },
    {
      id: 'company_staff',
      label: 'Companies & Staff',
      shortLabel: 'Staff',
      icon: Users,
      visible: Boolean(onSaveStaffMembers || onSwitchCompanyBook),
    },
    {
      id: 'account',
      label: 'Account & Password',
      shortLabel: 'Account',
      icon: KeyRound,
      visible: Boolean(onUpdateCredentials),
    },
  ];

  const visibleTabs = tabItems.filter((t) => t.visible);

  return (
    <div
      onClick={(e) => {
        if (!isFirstTimeSetup && e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="store-settings-title"
        className={`w-full ${
          activeTab === 'business_card' ? 'sm:max-w-4xl lg:max-w-6xl' : 'sm:max-w-3xl lg:max-w-4xl'
        } bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 h-[94dvh] sm:h-auto sm:max-h-[88vh] flex flex-col overflow-hidden`}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="store-settings-title"
              className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate"
            >
              {isFirstTimeSetup ? 'Set Up Your Store Details' : 'Store, Billing & Business Settings'}
            </h2>
            {(linkedUsername || linkedEmail) && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 truncate mt-0.5">
                {linkedUsername ? `@${linkedUsername}` : ''}
                {linkedUsername && linkedEmail ? ' · ' : ''}
                {linkedEmail || ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close store settings modal"
            className="w-10 h-10 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Responsive Shell: Mobile wrapping tab grid + Desktop vertical sidebar */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Navigation Rail / Grid */}
          <nav
            role="tablist"
            aria-label="Store Settings Sections"
            className="p-2.5 sm:p-3 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0 md:w-56 lg:w-60 md:overflow-y-auto"
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-1 gap-1.5">
              {visibleTabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveTab(t.id);
                      setVyaparSavedBanner('');
                    }}
                    className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-start gap-2 transition-colors cursor-pointer text-left w-full min-w-0 ${
                      active
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-900 md:bg-transparent md:dark:bg-transparent border border-slate-200/80 dark:border-slate-800 md:border-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate md:hidden">{t.shortLabel}</span>
                    <span className="truncate hidden md:inline">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Active Tab Content Column */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            {vyaparSavedBanner && (
              <div className="mx-4 sm:mx-5 mt-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2 shrink-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>{vyaparSavedBanner}</span>
              </div>
            )}

            {/* TAB 1: STORE & RECEIPT */}
            {activeTab === 'store' && (
              <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                  {onOpenRestoreBackup && (
                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 text-emerald-950 dark:text-emerald-100 min-w-0">
                        <Store className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-extrabold">
                            {isFirstTimeSetup
                              ? `Welcome to ${APP_BRANDING.appName}`
                              : 'Have a POS .json Backup File?'}
                          </div>
                          <p className="text-[11px] text-emerald-800 dark:text-emerald-300 mt-0.5 leading-relaxed">
                            Enter your store details below for receipts &amp; reports, or upload your .json backup file to restore all store details &amp; data.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenRestoreBackup();
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-slate-700 text-emerald-900 dark:text-emerald-200 font-extrabold inline-flex items-center justify-center gap-1.5 shrink-0 w-full sm:w-auto cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        <span>Upload .json</span>
                      </button>
                    </div>
                  )}

                  {/* Business Type / Mode Selector */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-extrabold text-slate-800 dark:text-slate-200">
                        Business Type
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Adapts labels, fields &amp; billing — keeps all existing data safe
                      </span>
                    </div>
                    <div
                      role="radiogroup"
                      aria-label="Business Type"
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                    >
                      {BUSINESS_TYPE_LIST.map((bt) => {
                        const prof = BUSINESS_PROFILES[bt];
                        const isSelected = selectedBusinessType === bt;
                        return (
                          <button
                            key={bt}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => handleSelectBusinessType(bt)}
                            className={`text-left rounded-xl border px-3 py-2.5 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-600 dark:border-emerald-500 ring-1 ring-emerald-600/40'
                                : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`font-extrabold text-xs ${
                                  isSelected
                                    ? 'text-emerald-900 dark:text-emerald-200'
                                    : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {prof.label}
                              </span>
                              {isSelected && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {prof.subtitle}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {(selectedBusinessType !== initialBusinessType || mergeCategoriesOnSave) && (
                      <label className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={mergeCategoriesOnSave}
                          onChange={(e) => setMergeCategoriesOnSave(e.target.checked)}
                          className="w-4 h-4 accent-emerald-700 shrink-0"
                        />
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Also add recommended categories for{' '}
                          <strong>{selectedProfile.shortLabel}</strong> (preserves all existing items &amp; categories)
                        </span>
                      </label>
                    )}
                    {/* Active Features Preview for Selected Mode */}
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-2 space-y-1">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Active Modules for {selectedProfile.shortLabel} (other business fields hidden)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedProfile.activeFeaturesSummary.map((feat) => (
                          <span
                            key={feat}
                            className="px-2 py-0.5 rounded-md bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 text-[10px] font-bold"
                          >
                            {feat}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="store-settings-name"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        {selectedProfile.labels.storeNameField}
                      </label>
                      <input
                        id="store-settings-name"
                        type="text"
                        required
                        placeholder={
                          selectedBusinessType === 'pharmacy'
                            ? 'e.g. City Care Pharmacy'
                            : selectedBusinessType === 'distributor'
                            ? 'e.g. Al-Madina Traders & Distributors'
                            : 'e.g. Al-Rehman Super Mart'
                        }
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="store-settings-tagline"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Tagline
                      </label>
                      <input
                        id="store-settings-tagline"
                        type="text"
                        placeholder={selectedProfile.defaultTagline}
                        value={form.tagline}
                        onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="store-settings-address"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Address
                      </label>
                      <input
                        id="store-settings-address"
                        type="text"
                        placeholder="Shop address, street, city"
                        value={form.address}
                        onChange={(e) => setForm({ ...form, address: e.target.value })}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="store-settings-email"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Email (Bills &amp; Pad)
                      </label>
                      <input
                        id="store-settings-email"
                        type="email"
                        placeholder={selectedProfile.labels.emailPlaceholder}
                        value={form.email || ''}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="store-settings-website"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Website (Ledger &amp; Bills)
                      </label>
                      <input
                        id="store-settings-website"
                        type="text"
                        placeholder="e.g. www.yourcompany.com"
                        value={form.website || ''}
                        onChange={(e) => setForm({ ...form, website: e.target.value })}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
                      />
                    </div>
                  </div>

                  {/* Store / Agency Circular Stamp Logo (shown on Distributor Receipt Pad & Bills) */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                    <input
                      ref={logoFileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleLogoImageUpload}
                      aria-label="Upload store logo image"
                      className="sr-only"
                    />
                    <div className="w-16 h-16 rounded-full border-2 border-slate-900 dark:border-slate-400 bg-white p-1 shrink-0 flex items-center justify-center">
                      <div className="w-full h-full rounded-full border border-slate-900/70 flex items-center justify-center overflow-hidden">
                        {sanitizePaymentQrImageUrl(form.logoImageUrl) ? (
                          <img
                            src={sanitizePaymentQrImageUrl(form.logoImageUrl)}
                            alt="Store logo preview"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="font-extrabold text-slate-900 dark:text-slate-100">
                        Store / Agency Stamp Logo (Receipt Pad &amp; Invoices)
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          id="store-settings-logo-upload"
                          type="button"
                          disabled={logoUploading}
                          onClick={() => logoFileInputRef.current?.click()}
                          className="min-h-[34px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-800 disabled:opacity-60 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {logoUploading
                              ? 'Uploading...'
                              : sanitizePaymentQrImageUrl(form.logoImageUrl)
                              ? 'Replace Logo'
                              : 'Upload Logo'}
                          </span>
                        </button>
                        {sanitizePaymentQrImageUrl(form.logoImageUrl) && (
                          <button
                            type="button"
                            onClick={() => {
                              setForm((prev) => ({ ...prev, logoImageUrl: '' }));
                              setLogoUploadError('');
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                      {logoUploadError ? (
                        <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                          {logoUploadError}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Optional circular stamp logo for printed invoices. If left empty, store initials appear inside the circle automatically.
                        </div>
                      )}
                    </div>
                  </div>

                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      selectedProfile.showLicenseField ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2'
                    }`}
                  >
                    <div>
                      <label
                        htmlFor="store-settings-phone"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Phone
                      </label>
                      <input
                        id="store-settings-phone"
                        type="text"
                        placeholder="03XX-XXXXXXX"
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
                      />
                    </div>
                    {selectedProfile.showLicenseField && (
                      <div>
                        <label
                          htmlFor="store-settings-license"
                          className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {selectedProfile.labels.licenseField}
                        </label>
                        <input
                          id="store-settings-license"
                          type="text"
                          placeholder={selectedProfile.labels.licensePlaceholder}
                          value={form.license}
                          onChange={(e) => setForm({ ...form, license: e.target.value })}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
                        />
                      </div>
                    )}
                    <div className={selectedProfile.showLicenseField ? 'sm:col-span-2 lg:col-span-1' : ''}>
                      <label
                        htmlFor="store-settings-ntn"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        NTN / GSTIN
                      </label>
                      <input
                        id="store-settings-ntn"
                        type="text"
                        placeholder="Optional NTN/GSTIN"
                        value={form.ntn}
                        onChange={(e) => setForm({ ...form, ntn: e.target.value })}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
                      />
                    </div>
                  </div>

                  {selectedBusinessType === 'distributor' && (
                    <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/35 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-extrabold text-indigo-950 dark:text-indigo-200">
                            Distributor &amp; Wholesaler B2B / B2C, Receipt Pad &amp; Ledger Settings
                          </div>
                          <p className="text-[11px] text-indigo-800/90 dark:text-indigo-300">
                            Controls B2B wholesale vs B2C retail channels, Receipt-Book Pad invoice PDFs, and boxed Party Khata Statements.
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label
                            htmlFor="store-settings-b2b-mode"
                            className="block font-bold text-slate-700 dark:text-slate-200 mb-1"
                          >
                            B2B / B2C Sales Mode
                          </label>
                          <select
                            id="store-settings-b2b-mode"
                            value={vForm.b2bB2cMode || 'both'}
                            onChange={(e) =>
                              setVForm({
                                ...vForm,
                                b2bB2cMode: e.target.value as B2BMode,
                              })
                            }
                            className="w-full min-h-[40px] px-3 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                          >
                            <option value="both">Both B2B (Wholesale) &amp; B2C (Retail)</option>
                            <option value="b2b">B2B Wholesale Only</option>
                            <option value="b2c">B2C Retail Only</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="store-settings-dist-bill-size"
                            className="block font-bold text-slate-700 dark:text-slate-200 mb-1"
                          >
                            Invoice / Bill PDF Size
                          </label>
                          <select
                            id="store-settings-dist-bill-size"
                            value={vForm.printPaperMode || vForm.invoicePrintTheme || 'auto'}
                            onChange={(e) => {
                              const mode = e.target.value as PrintPaperSetting;
                              setVForm({
                                ...vForm,
                                printPaperMode: mode,
                                invoicePrintTheme: mode === 'auto' ? 'thermal_80mm' : mode,
                              });
                            }}
                            className="w-full min-h-[40px] px-3 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                          >
                            <option value="auto">Auto (A4 Pad / 80mm POS)</option>
                            <option value="a4_gst">A4 Portrait (Carbonless Receipt Pad)</option>
                            <option value="a4_landscape">A4 Landscape (Wide Receipt Pad)</option>
                            <option value="letter_standard">US Letter (Receipt Pad)</option>
                            <option value="a5_compact">A5 Half-Page (Receipt Pad)</option>
                            <option value="thermal_80mm">80mm Thermal POS Roll</option>
                            <option value="thermal_58mm">58mm Mini Thermal Roll</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="store-settings-dist-ledger-size"
                            className="block font-bold text-slate-700 dark:text-slate-200 mb-1"
                          >
                            Party Khata Statement PDF Size
                          </label>
                          <select
                            id="store-settings-dist-ledger-size"
                            value={vForm.khataPrintTheme || 'a4_landscape'}
                            onChange={(e) =>
                              setVForm({
                                ...vForm,
                                khataPrintTheme: e.target.value as InvoicePrintTheme,
                              })
                            }
                            className="w-full min-h-[40px] px-3 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                          >
                            <option value="a4_landscape">A4 Landscape (Boxed Distributor Ledger)</option>
                            <option value="a4_gst">A4 Portrait (Standard)</option>
                            <option value="letter_standard">US Letter (8.5 × 11 in)</option>
                            <option value="a5_compact">A5 Half-Page Compact</option>
                            <option value="thermal_80mm">80mm Thermal POS Roll</option>
                            <option value="thermal_58mm">58mm Mini Thermal Roll</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="store-settings-dist-footer"
                          className="block font-bold text-slate-700 dark:text-slate-200 mb-1"
                        >
                          Khata Statement Footer Thank-You Line
                        </label>
                        <input
                          id="store-settings-dist-footer"
                          type="text"
                          value={vForm.khataStatementFooterNote || ''}
                          onChange={(e) =>
                            setVForm({ ...vForm, khataStatementFooterNote: e.target.value })
                          }
                          placeholder={`Thank you for choosing ${form.name.trim() || selectedProfile.defaultStoreName}!`}
                          className="w-full min-h-[38px] px-3 rounded-xl border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  )}

                  {/* Grocery & Retail Mart Orange Hex-Cube Invoice & Visiting Card Suite */}
                  {selectedBusinessType === 'retail_shop' && (
                    <div className="rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/20 p-3.5 space-y-2.5">
                      <div className="space-y-2">
                        <div>
                          <div className="font-extrabold text-slate-900 dark:text-slate-100 text-xs">
                              Grocery Brand Suite — Orange Hex-Cube Invoice &amp; Visiting Card
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                              Create matching geometric Orange &amp; Charcoal A4 Invoices and Front/Back Visiting Cards tailored for your Grocery &amp; Retail Store.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleApplyGroceryBrandSuiteInvoice(true)}
                              className="min-h-[34px] px-3 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span>Configure Grocery Invoice</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleOpenGroceryHexCardStudio}
                              className="min-h-[34px] px-3 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white font-extrabold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5 shrink-0 text-orange-400" />
                              <span>Make Grocery Business Card</span>
                            </button>
                          </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="store-settings-footer"
                      className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Receipt Footer Policy
                    </label>
                    <textarea
                      id="store-settings-footer"
                      rows={3}
                      placeholder={selectedProfile.defaultFooter}
                      value={form.footer}
                      onChange={(e) => setForm({ ...form, footer: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-y"
                    />
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-3 py-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-extrabold text-slate-800 dark:text-slate-200">{APP_BRANDING.appName}</span> · Developer:{' '}
                    <strong className="text-slate-700 dark:text-slate-300">{APP_BRANDING.developerName}</strong> ·{' '}
                    <a
                      href={`tel:${APP_BRANDING.contactNumber}`}
                      className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                    >
                      {APP_BRANDING.contactNumber}
                    </a>
                  </div>
                </div>

                {/* Sticky Footer */}
                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold w-full sm:w-auto cursor-pointer"
                  >
                    {isFirstTimeSetup ? 'Skip for Now' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-extrabold w-full sm:w-auto cursor-pointer"
                  >
                    {saving ? 'Saving...' : 'Save Store Details'}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: PRINT, QR & TERMS */}
            {activeTab === 'print_qr' && (
              <form onSubmit={handleSaveVyapar} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Default POS Invoice Type
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['gst', 'non_gst'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setVForm({ ...vForm, defaultInvoiceType: t })}
                            className={`min-h-[42px] sm:min-h-[38px] rounded-xl font-bold border cursor-pointer ${
                              vForm.defaultInvoiceType === t
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {t === 'gst' ? 'GST Invoice' : 'Non-GST Bill'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="store-settings-bill-paper-size"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Default Bill / POS Paper &amp; PDF Size
                      </label>
                      <select
                        id="store-settings-bill-paper-size"
                        value={vForm.printPaperMode || vForm.invoicePrintTheme || 'auto'}
                        onChange={(e) => {
                          const mode = e.target.value as PrintPaperSetting;
                          setVForm({
                            ...vForm,
                            printPaperMode: mode,
                            invoicePrintTheme: mode === 'auto' ? 'thermal_80mm' : mode,
                          });
                        }}
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-bold"
                      >
                        <option value="auto">Auto (80mm POS / Smart A4)</option>
                        <option value="thermal_80mm">80mm POS Thermal Roll</option>
                        <option value="thermal_58mm">58mm Mini Thermal Roll</option>
                        <option value="a4_gst">A4 Portrait (Full GST Invoice)</option>
                        <option value="a4_landscape">A4 Landscape (Wide Format)</option>
                        <option value="a5_compact">A5 Half-Page Compact</option>
                        <option value="letter_standard">US Letter (8.5 × 11 in)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="store-settings-khata-paper-size"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Party Khata Statement PDF Size
                      </label>
                      <select
                        id="store-settings-khata-paper-size"
                        value={vForm.khataPrintTheme || 'a4_landscape'}
                        onChange={(e) =>
                          setVForm({
                            ...vForm,
                            khataPrintTheme: e.target.value as InvoicePrintTheme,
                          })
                        }
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-bold"
                      >
                        <option value="a4_landscape">A4 Landscape (Boxed Party Statement)</option>
                        <option value="a4_gst">A4 Portrait (Boxed Statement)</option>
                        <option value="letter_standard">US Letter (8.5 × 11 in)</option>
                        <option value="a5_compact">A5 Half-Page Compact</option>
                        <option value="thermal_80mm">80mm POS Thermal Roll</option>
                        <option value="thermal_58mm">58mm Mini Thermal Roll</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="store-settings-khata-footer-note"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Ledger Footer Thank-You Note
                      </label>
                      <input
                        id="store-settings-khata-footer-note"
                        type="text"
                        value={vForm.khataStatementFooterNote || ''}
                        onChange={(e) =>
                          setVForm({ ...vForm, khataStatementFooterNote: e.target.value })
                        }
                        placeholder={`Thank you for choosing ${form.name.trim() || selectedProfile.defaultStoreName}!`}
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  {/* GROCERY BRAND SUITE QUICK PRESET (Strictly retail_shop only) */}
                  {selectedBusinessType === 'retail_shop' && (
                    <div className="rounded-xl border border-orange-200 dark:border-orange-900/60 bg-orange-50/70 dark:bg-orange-950/20 p-3.5 space-y-2">
                      <div>
                        <div className="font-extrabold text-slate-900 dark:text-slate-100 text-xs">
                            Grocery Orange Hex-Cube Invoice &amp; Business Card Template
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                            One-click preset for A4 Geometric Orange &amp; Charcoal Grocery Invoices with Payment Info, Authorized Signature &amp; matching Visiting Cards.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleApplyGroceryBrandSuiteInvoice(false)}
                            className={`min-h-[34px] px-3 rounded-lg font-extrabold text-[11px] inline-flex items-center gap-1.5 cursor-pointer ${
                              vForm.invoiceHeaderStyle === 'grocery_hex_orange'
                                ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                                : 'bg-orange-500 hover:bg-orange-600 text-white'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {vForm.invoiceHeaderStyle === 'grocery_hex_orange'
                                ? 'Orange Hex-Cube Invoice Active'
                                : 'Apply Orange Hex-Cube Invoice'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={handleOpenGroceryHexCardStudio}
                            className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5 shrink-0 text-orange-500" />
                            <span>Design Matching Grocery Card</span>
                          </button>
                        </div>
                    </div>
                  )}

                  {/* INVOICE DESIGN & THEME PRESETS */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 p-3.5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>Invoice Header Presentation &amp; Accent Color</span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">Applies to all printed bills &amp; PDF downloads</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="store-settings-invoice-header-style"
                          className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Header Layout Style
                        </label>
                        <select
                          id="store-settings-invoice-header-style"
                          value={vForm.invoiceHeaderStyle || 'modern_clean'}
                          onChange={(e) => {
                            const nextStyle = e.target.value as InvoiceHeaderStyle;
                            setVForm((prev) => ({
                              ...prev,
                              invoiceHeaderStyle: nextStyle,
                              ...(nextStyle === 'grocery_hex_orange'
                                ? {
                                    invoiceAccentColor: 'orange' as InvoiceAccentColor,
                                    invoicePrintTheme:
                                      prev.invoicePrintTheme === 'thermal_80mm' ||
                                      prev.invoicePrintTheme === 'thermal_58mm'
                                        ? ('a4_gst' as InvoicePrintTheme)
                                        : prev.invoicePrintTheme,
                                  }
                                : nextStyle === 'bookshop_sale_invoice'
                                ? {
                                    invoicePrintTheme:
                                      prev.invoicePrintTheme === 'thermal_80mm' ||
                                      prev.invoicePrintTheme === 'thermal_58mm'
                                        ? ('a4_gst' as InvoicePrintTheme)
                                        : prev.invoicePrintTheme,
                                    printPaperMode:
                                      prev.printPaperMode === 'thermal_80mm' ||
                                      prev.printPaperMode === 'thermal_58mm'
                                        ? ('a4_gst' as PrintPaperSetting)
                                        : prev.printPaperMode,
                                  }
                                : {}),
                            }));
                          }}
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100"
                        >
                          {selectedBusinessType === 'retail_shop' && (
                            <option value="grocery_hex_orange">Grocery Orange Hex-Cube (Geometric A4 Invoice)</option>
                          )}
                          <option value="modern_clean">Modern Clean (Spacious Centered Branding)</option>
                          <option value="compact_mart">Compact Supermarket (Dense Thermal Speed)</option>
                          <option value="classic_tax">Classic Tax Boxed (Dual Registration Box)</option>
                          <option value="official_seal">Official Seal (Bordered Formal Document)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Invoice Accent Theme Color
                        </label>
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          {[
                            { key: 'orange', label: 'Orange', hex: '#F5821F' },
                            { key: 'emerald', label: 'Emerald', hex: '#047857' },
                            { key: 'navy', label: 'Navy', hex: '#1E3A8A' },
                            { key: 'slate', label: 'Charcoal', hex: '#334155' },
                            { key: 'crimson', label: 'Ruby', hex: '#BE123C' },
                            { key: 'indigo', label: 'Indigo', hex: '#4338CA' },
                          ].map((col) => {
                            const isSel = (vForm.invoiceAccentColor || 'emerald') === col.key;
                            return (
                              <button
                                key={col.key}
                                type="button"
                                onClick={() =>
                                  setVForm({
                                    ...vForm,
                                    invoiceAccentColor: col.key as InvoiceAccentColor,
                                  })
                                }
                                className={`min-h-[38px] rounded-lg text-[10px] font-extrabold flex flex-col items-center justify-center p-1 border cursor-pointer ${
                                  isSel
                                    ? 'border-slate-900 dark:border-white ring-2 ring-emerald-500/50 shadow-xs'
                                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-400 bg-slate-50 dark:bg-slate-900'
                                }`}
                                style={{ backgroundColor: isSel ? `${col.hex}18` : undefined }}
                              >
                                <span
                                  className="w-3.5 h-3.5 rounded-full mb-0.5 border border-white/40 shadow-xs"
                                  style={{ backgroundColor: col.hex }}
                                />
                                <span className="truncate max-w-full text-[9px] text-slate-800 dark:text-slate-200">{col.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Bank / Payment Info shown on A4 Invoices */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60">
                      <div className="font-bold text-slate-700 dark:text-slate-300 text-[11px] mb-2">
                        Invoice Payment Info (Printed on A4 Invoice Footer):
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label
                            htmlFor="store-settings-bank-account"
                            className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-400 mb-1"
                          >
                            Account / IBAN Number
                          </label>
                          <input
                            id="store-settings-bank-account"
                            type="text"
                            value={vForm.invoiceBankAccount || ''}
                            onChange={(e) => setVForm({ ...vForm, invoiceBankAccount: e.target.value })}
                            placeholder="e.g. 0123-4567890-01"
                            className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="store-settings-bank-acname"
                            className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-400 mb-1"
                          >
                            A/C Title / Name
                          </label>
                          <input
                            id="store-settings-bank-acname"
                            type="text"
                            value={vForm.invoiceBankAccountName || ''}
                            onChange={(e) => setVForm({ ...vForm, invoiceBankAccountName: e.target.value })}
                            placeholder={form.name.trim() || selectedProfile.defaultStoreName}
                            className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="store-settings-bank-details"
                            className="block text-[10.5px] font-bold text-slate-600 dark:text-slate-400 mb-1"
                          >
                            Bank / Wallet Details
                          </label>
                          <input
                            id="store-settings-bank-details"
                            type="text"
                            value={vForm.invoiceBankDetails || ''}
                            onChange={(e) => setVForm({ ...vForm, invoiceBankDetails: e.target.value })}
                            placeholder="e.g. Meezan Bank · Main Branch"
                            className="w-full min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Quick Bill Options & Granular Toggles */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60">
                      <div className="font-bold text-slate-700 dark:text-slate-300 text-[11px] mb-2">
                        Invoice Content &amp; Field Visibility Controls:
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {[
                          { key: 'showTaxNumberOnBill', label: 'Print NTN / Tax ID on bill' },
                          { key: 'showLicenseOnBill', label: `Print ${selectedProfile.labels.licenseField}` },
                          { key: 'showKhataBalanceOnBill', label: 'Print Customer Khata Balance' },
                          { key: 'showTermsOnBill', label: 'Print Return/Warranty Terms' },
                          { key: 'showCashierOnBill', label: 'Print Cashier / Shift Info' },
                          { key: 'showPaymentQrOnBill', label: 'Print Scan-to-Pay QR' },
                          { key: 'showCustomerDetailsOnThermal', label: 'Print Customer Info on Roll' },
                        ].map((opt) => {
                          const checked = (vForm as any)[opt.key] !== false;
                          return (
                            <label
                              key={opt.key}
                              className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 cursor-pointer text-[11px] text-slate-800 dark:text-slate-200 font-medium select-none"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setVForm({
                                    ...vForm,
                                    [opt.key]: e.target.checked,
                                  })
                                }
                                className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500"
                              />
                              <span className="truncate">{opt.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* LIVE INVOICE MINI-PREVIEW CARD */}
                    <div className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 p-3">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2 flex items-center justify-between">
                        <span>Live Invoice Design Simulation</span>
                        <span className="font-mono text-[9px] uppercase text-slate-600 dark:text-slate-400">
                          {vForm.invoiceHeaderStyle || 'modern_clean'} · {vForm.invoiceAccentColor || 'emerald'}
                        </span>
                      </div>

                      {vForm.invoiceHeaderStyle === 'grocery_hex_orange' ? (
                        (() => {
                          const previewAccent =
                            vForm.invoiceAccentColor === 'navy'
                              ? '#1E3A8A'
                              : vForm.invoiceAccentColor === 'slate'
                              ? '#334155'
                              : vForm.invoiceAccentColor === 'crimson'
                              ? '#BE123C'
                              : vForm.invoiceAccentColor === 'indigo'
                              ? '#4338CA'
                              : vForm.invoiceAccentColor === 'emerald'
                              ? '#047857'
                              : '#F5821F';
                          const charcoal = '#1F242B';
                          const { firstPart, secondPart } = splitCompanyNameParts(
                            form.name.trim() || selectedProfile.defaultStoreName
                          );
                          return (
                            <div className="relative bg-white text-slate-900 rounded-lg border border-slate-300 shadow-xs max-w-md mx-auto overflow-hidden text-[9.5px] font-sans">
                              {/* Top Geometric Header */}
                              <div className="relative pt-3 pb-2 px-4">
                                <svg
                                  viewBox="0 0 400 90"
                                  preserveAspectRatio="none"
                                  className="absolute top-0 left-0 w-full h-[76px] pointer-events-none"
                                  aria-hidden="true"
                                >
                                  <rect x="0" y="22" width="18" height="15" fill={previewAccent} />
                                  <rect x="0" y="40" width="18" height="3.5" fill={charcoal} />
                                  <polygon points="145,22 308,22 322,37 145,37" fill={previewAccent} />
                                  <polygon points="145,40 326,40 329,43.5 145,43.5" fill={charcoal} />
                                  <polygon points="300,0 312,0 400,88 400,100" fill={charcoal} />
                                  <polygon points="318,0 400,0 400,82" fill={previewAccent} />
                                </svg>
                                <div className="relative z-10 w-[108px] flex flex-col items-center text-center ml-1.5">
                                  <svg viewBox="0 0 120 120" className="w-8 h-8 mb-0.5" aria-hidden="true">
                                    <polygon
                                      points="60,8 106,34 106,86 60,112 14,86 14,34"
                                      fill="none"
                                      stroke={previewAccent}
                                      strokeWidth="8"
                                    />
                                    <polygon points="60,25 89,42 89,78 60,95 31,78 31,42" fill={charcoal} />
                                    <line x1="60" y1="60" x2="29" y2="41" stroke="#FFFFFF" strokeWidth="6" />
                                    <line x1="60" y1="60" x2="91" y2="41" stroke="#FFFFFF" strokeWidth="6" />
                                    <line x1="60" y1="60" x2="60" y2="97" stroke="#FFFFFF" strokeWidth="6" />
                                  </svg>
                                  <div
                                    className="text-[10px] font-black uppercase leading-none"
                                    style={{ color: previewAccent }}
                                  >
                                    {firstPart}
                                  </div>
                                  <div
                                    className="text-[7px] font-extrabold uppercase tracking-[0.26em] mt-0.5"
                                    style={{ color: charcoal }}
                                  >
                                    {secondPart}
                                  </div>
                                </div>
                              </div>

                              <div className="px-4 pb-3 space-y-2.5">
                                {/* INVOICE Heading + Meta Box */}
                                <div className="flex items-end justify-between gap-2">
                                  <div className="text-[8.5px] text-slate-600">
                                    <div className="font-bold uppercase text-slate-400 text-[7.5px]">Bill To</div>
                                    <div className="font-extrabold text-slate-900">Walk-in Customer</div>
                                  </div>
                                  <div className="w-[138px]">
                                    <div
                                      className="text-base font-black text-center leading-none mb-1"
                                      style={{ color: charcoal }}
                                    >
                                      INVOICE
                                    </div>
                                    <div className="border border-slate-400 divide-y divide-slate-400 text-[8px]">
                                      <div className="flex justify-between px-1.5 py-0.5">
                                        <span className="font-bold">Invoice:</span>
                                        <span className="font-mono font-bold">#{vForm.invoicePrefix || 'INV-'}001</span>
                                      </div>
                                      <div className="flex justify-between px-1.5 py-0.5">
                                        <span className="font-bold">Date:</span>
                                        <span>Today</span>
                                      </div>
                                    </div>
                                  </div>
                                </div>

                                {/* Solid Orange Table Header + Ruled Rows */}
                                <div className="text-[8.5px]">
                                  <div
                                    className="grid grid-cols-12 px-2 py-1 font-extrabold uppercase"
                                    style={{ backgroundColor: previewAccent, color: charcoal }}
                                  >
                                    <span className="col-span-6">Product Description</span>
                                    <span className="col-span-2 text-right">Price</span>
                                    <span className="col-span-2 text-center">Qty.</span>
                                    <span className="col-span-2 text-right">Total</span>
                                  </div>
                                  <div className="grid grid-cols-12 px-2 py-1 border-b border-slate-300">
                                    <span className="col-span-6 font-semibold truncate">Super Basmati Rice 5kg</span>
                                    <span className="col-span-2 text-right font-mono">1,450</span>
                                    <span className="col-span-2 text-center font-mono">2</span>
                                    <span className="col-span-2 text-right font-mono font-bold">2,900</span>
                                  </div>
                                  <div className="grid grid-cols-12 px-2 py-1 border-b border-slate-300">
                                    <span className="col-span-6 font-semibold truncate">Cooking Oil 1L Pack</span>
                                    <span className="col-span-2 text-right font-mono">540</span>
                                    <span className="col-span-2 text-center font-mono">1</span>
                                    <span className="col-span-2 text-right font-mono font-bold">540</span>
                                  </div>
                                </div>

                                {/* Payment Info + Subtotal / TOTAL Bar */}
                                <div className="grid grid-cols-12 gap-2 pt-0.5 text-[8px]">
                                  <div className="col-span-6 space-y-0.5">
                                    <div className="font-extrabold text-[9px]" style={{ color: charcoal }}>
                                      Payment Info :
                                    </div>
                                    <div className="truncate">
                                      <span className="font-bold">Account:</span>{' '}
                                      {vForm.invoiceBankAccount || '0123-4567890-01'}
                                    </div>
                                    <div className="truncate">
                                      <span className="font-bold">A/C Name:</span>{' '}
                                      {vForm.invoiceBankAccountName || form.name.trim() || selectedProfile.defaultStoreName}
                                    </div>
                                    <div className="truncate">
                                      <span className="font-bold">Bank:</span>{' '}
                                      {vForm.invoiceBankDetails || 'Cash / Bank Transfer'}
                                    </div>
                                  </div>
                                  <div className="col-span-6 space-y-0.5">
                                    <div className="flex justify-between border-b border-slate-200">
                                      <span>Subtotal :</span>
                                      <span className="font-mono font-bold">Rs. 3,440</span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-200">
                                      <span>Shipping :</span>
                                      <span className="font-mono">Rs. 0</span>
                                    </div>
                                    <div className="flex justify-between border-b border-slate-200">
                                      <span>Tax Rate :</span>
                                      <span className="font-mono">Rs. 0</span>
                                    </div>
                                    <div
                                      className="flex justify-between px-1.5 py-1 font-black text-[9px] mt-1"
                                      style={{ backgroundColor: previewAccent, color: charcoal }}
                                    >
                                      <span>TOTAL:</span>
                                      <span className="font-mono">Rs. 3,440</span>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Bottom Contact Strip + Geometric Trapezoid */}
                              <div className="relative px-4 pt-1 pb-3 flex items-end justify-between text-[7.5px] text-slate-600">
                                <div className="space-y-0.5 relative z-10 max-w-[55%]">
                                  <div className="truncate">{form.phone.trim() || '+92 300 1234567'}</div>
                                  <div className="truncate">{form.email?.trim() || 'info@grocerymart.com'}</div>
                                  <div className="truncate">{form.address.trim() || 'Main Commercial Road'}</div>
                                </div>
                                <div className="relative z-10 pb-4 text-center w-28">
                                  <div className="border-t border-slate-700 pt-0.5 text-[7px] font-extrabold uppercase text-slate-800">
                                    {vForm.signatureName || 'AUTHORIZED SIGNATURE'}
                                  </div>
                                </div>
                                <svg
                                  viewBox="0 0 400 40"
                                  preserveAspectRatio="none"
                                  className="absolute bottom-0 left-0 w-full h-[26px] pointer-events-none"
                                  aria-hidden="true"
                                >
                                  <polyline points="230,40 256,8 400,8" fill="none" stroke={charcoal} strokeWidth="4" />
                                  <polygon points="262,14 400,14 400,40 238,40" fill={previewAccent} />
                                </svg>
                              </div>
                            </div>
                          );
                        })()
                      ) : vForm.invoiceHeaderStyle === 'bookshop_sale_invoice' ? (
                        <div className="bg-white text-black rounded-lg border border-slate-300 shadow-xs max-w-md mx-auto p-3.5 font-serif text-[8.5px] leading-snug">
                          <div className="font-bold underline decoration-1 underline-offset-2 text-[12px]">
                            {form.name.trim() || selectedProfile.defaultStoreName}
                          </div>
                          <div className="text-[7.5px] truncate">
                            {[form.address.trim() || 'Urdu Bazar, Main Road', form.phone.trim() || '0300-1234567']
                              .filter(Boolean)
                              .join(', ')}
                          </div>
                          <div className="text-[7.5px]">
                            <span className="font-bold">Email</span>{' '}
                            {form.email?.trim() || 'info@bookshop.com'}
                          </div>
                          <div className="text-center font-bold text-[10px] border-b border-black pb-0.5 mt-0.5">
                            Sale Invoice
                          </div>
                          <div className="grid grid-cols-12 gap-2 py-1 border-b border-black text-[7.5px]">
                            <div className="col-span-7 space-y-0.5">
                              <div>
                                <span className="font-bold mr-2">Code</span>6
                              </div>
                              <div>
                                <span className="font-bold mr-2">M/S:</span>City School Campus
                              </div>
                            </div>
                            <div className="col-span-5 space-y-0.5">
                              <div>
                                <span className="font-bold mr-1">Invoice No:</span>
                                {vForm.invoicePrefix || 'INV-'}550
                              </div>
                              <div>
                                <span className="font-bold mr-1">Invoice Date:</span>23-Feb-26
                              </div>
                            </div>
                          </div>
                          <table className="w-full border-collapse text-[7px] mt-0.5">
                            <thead>
                              <tr className="border-b border-black font-bold">
                                <th className="py-0.5 text-left">Sr.#</th>
                                <th className="py-0.5 text-left">Items Name</th>
                                <th className="py-0.5 text-center">Pkg</th>
                                <th className="py-0.5 text-right">Rate</th>
                                <th className="py-0.5 text-right">QTY</th>
                                <th className="py-0.5 text-right">Disc%</th>
                                <th className="py-0.5 text-right">D.Val</th>
                                <th className="py-0.5 text-right">BNS</th>
                                <th className="py-0.5 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td className="py-0.5">1</td>
                                <td className="py-0.5">English Book-PG</td>
                                <td className="py-0.5 text-center">1</td>
                                <td className="py-0.5 text-right tabular-nums">800.00</td>
                                <td className="py-0.5 text-right tabular-nums">20.00</td>
                                <td className="py-0.5 text-right tabular-nums">0.00</td>
                                <td className="py-0.5 text-right tabular-nums">0.00</td>
                                <td className="py-0.5 text-right tabular-nums">0</td>
                                <td className="py-0.5 text-right tabular-nums">16000.00</td>
                              </tr>
                              <tr>
                                <td className="py-0.5">2</td>
                                <td className="py-0.5">Math Book-Nursery</td>
                                <td className="py-0.5 text-center">1</td>
                                <td className="py-0.5 text-right tabular-nums">800.00</td>
                                <td className="py-0.5 text-right tabular-nums">25.00</td>
                                <td className="py-0.5 text-right tabular-nums">0.00</td>
                                <td className="py-0.5 text-right tabular-nums">0.00</td>
                                <td className="py-0.5 text-right tabular-nums">0</td>
                                <td className="py-0.5 text-right tabular-nums">20000.00</td>
                              </tr>
                            </tbody>
                          </table>
                          <div className="border-t border-slate-400 mt-3 pt-1.5 grid grid-cols-12 text-[7.5px]">
                            <div className="col-span-6">Total Items &nbsp; 2</div>
                            <div className="col-span-6 space-y-0.5">
                              <div className="flex justify-between">
                                <span className="font-bold">Total Amount</span>
                                <span className="tabular-nums">36,000.00</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="font-bold">Disc 25.00%</span>
                                <span className="tabular-nums">9,000.00</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="font-bold">Previous Balance</span>
                                <span className="tabular-nums">0.00</span>
                              </div>
                              <div className="flex justify-between border-t border-black pt-0.5">
                                <span className="font-bold">Balance</span>
                                <span className="tabular-nums">27,000.00</span>
                              </div>
                              <div className="flex justify-between border-t border-b border-black py-0.5 font-bold">
                                <span>Net Balance</span>
                                <span className="tabular-nums">27,000.00</span>
                              </div>
                            </div>
                          </div>
                          <div className="border-t border-black mt-2 pt-0.5 flex justify-between text-[7px]">
                            <span className="truncate">{form.footer.trim() || 'Thank you for your business!'}</span>
                            <span>Page 1 of 1</span>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-white text-slate-900 p-3 rounded-lg border border-slate-300 dark:border-slate-600 shadow-xs max-w-sm mx-auto text-[10px] font-sans">
                          <div
                            className="h-1.5 w-full rounded-t-sm mb-2"
                            style={{
                              backgroundColor:
                                vForm.invoiceAccentColor === 'orange'
                                  ? '#F5821F'
                                  : vForm.invoiceAccentColor === 'navy'
                                  ? '#1E3A8A'
                                  : vForm.invoiceAccentColor === 'slate'
                                  ? '#334155'
                                  : vForm.invoiceAccentColor === 'crimson'
                                  ? '#BE123C'
                                  : vForm.invoiceAccentColor === 'indigo'
                                  ? '#4338CA'
                                  : '#047857',
                            }}
                          />
                          <div className="text-center font-black text-xs uppercase tracking-tight text-slate-950">
                            {form.name.trim() || selectedProfile.defaultStoreName}
                          </div>
                          <div className="text-center text-[9px] text-slate-600 truncate">
                            {form.tagline.trim() || selectedProfile.defaultTagline}
                          </div>
                          <div className="text-center text-[8px] text-slate-600 mt-0.5">
                            {form.phone.trim() || '+92 300 1234567'} · {form.address.trim() || 'Main Commercial Road'}
                          </div>
                          {((vForm.showLicenseOnBill !== false && form.license) ||
                            (vForm.showTaxNumberOnBill !== false && form.ntn)) && (
                            <div className="text-center text-[8px] font-mono text-slate-500 border-b border-dashed border-slate-300 pb-1 mt-1">
                              {vForm.showLicenseOnBill !== false && form.license ? `Lic: ${form.license}` : ''}
                              {vForm.showTaxNumberOnBill !== false && form.ntn ? ` · NTN: ${form.ntn}` : ''}
                            </div>
                          )}
                          <div className="flex justify-between py-1 border-b border-dashed border-slate-300 text-[8.5px] font-bold text-slate-700">
                            <span>Sample Bill #{vForm.invoicePrefix || 'INV-'}001</span>
                            <span>Today</span>
                          </div>
                          <div className="py-1 border-b border-dashed border-slate-300 space-y-0.5 text-[8.5px]">
                            <div className="flex justify-between">
                              <span>1x Essential Item</span>
                              <span className="font-mono">Rs. 450</span>
                            </div>
                            <div className="flex justify-between font-black pt-1 border-t border-slate-200">
                              <span>Total Payable:</span>
                              <span className="font-mono">Rs. 450</span>
                            </div>
                            {vForm.showKhataBalanceOnBill !== false && (
                              <div className="flex justify-between text-[7.5px] text-rose-700 font-bold">
                                <span>Customer Ledger Balance:</span>
                                <span className="font-mono">Rs. 1,200</span>
                              </div>
                            )}
                          </div>
                          {vForm.showTermsOnBill !== false && (
                            <div className="text-[7.5px] text-slate-500 text-center italic pt-1 truncate">
                              {vForm.termsAndConditions || 'Exchange with original bill within 7 days.'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Authorized Signatory Name
                      </label>
                      <input
                        type="text"
                        value={vForm.signatureName}
                        onChange={(e) => setVForm({ ...vForm, signatureName: e.target.value })}
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Signatory Title
                      </label>
                      <input
                        type="text"
                        value={vForm.signatureTitle}
                        onChange={(e) => setVForm({ ...vForm, signatureTitle: e.target.value })}
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <QrCode className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <span>Payment QR Code Image (Bank / Raast / JazzCash / Easypaisa / UPI)</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          Upload your store payment QR image so customers can scan and transfer money directly from printed bills.
                        </p>
                      </div>
                      <input
                        ref={qrFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        onChange={handleQrImageUpload}
                        aria-label="Upload payment QR image"
                        className="sr-only"
                      />
                    </div>

                    {qrUploadError && (
                      <div className="rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[11px] font-bold text-rose-800 dark:text-rose-200">
                        {qrUploadError}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3.5">
                      {sanitizePaymentQrImageUrl(vForm.paymentQrImageUrl) ? (
                        <div className="w-24 h-24 rounded-xl bg-white border border-slate-300 dark:border-slate-600 p-1.5 shrink-0 flex items-center justify-center shadow-xs">
                          <img
                            src={sanitizePaymentQrImageUrl(vForm.paymentQrImageUrl)}
                            alt="Store payment QR preview"
                            className="w-full h-full object-contain"
                          />
                        </div>
                      ) : (
                        <div className="w-24 h-24 rounded-xl bg-white dark:bg-slate-900 border-2 border-dashed border-slate-300 dark:border-slate-700 shrink-0 flex flex-col items-center justify-center text-center p-2 text-slate-400 dark:text-slate-500">
                          <QrCode className="w-7 h-7 mb-1 opacity-70" />
                          <span className="text-[10px] font-bold leading-tight">No QR Uploaded</span>
                        </div>
                      )}

                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={qrUploading}
                            onClick={() => qrFileInputRef.current?.click()}
                            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {qrUploading
                                ? 'Processing QR...'
                                : sanitizePaymentQrImageUrl(vForm.paymentQrImageUrl)
                                ? 'Replace QR Image'
                                : 'Upload QR Image'}
                            </span>
                          </button>

                          {sanitizePaymentQrImageUrl(vForm.paymentQrImageUrl) && (
                            <button
                              type="button"
                              onClick={() => {
                                setVForm((prev) => ({ ...prev, paymentQrImageUrl: '' }));
                                setQrUploadError('');
                              }}
                              className="min-h-[38px] px-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Remove QR</span>
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {sanitizePaymentQrImageUrl(vForm.paymentQrImageUrl)
                            ? 'Ready: this QR image will print on receipts, PDFs, and JPG shares. Click "Save Print & QR Settings" below to apply.'
                            : 'Supports PNG, JPG, or WebP screenshots of your bank / mobile wallet QR code.'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Payment QR Label (Shown Under QR)
                      </label>
                      <input
                        type="text"
                        value={vForm.paymentQrLabel}
                        onChange={(e) => setVForm({ ...vForm, paymentQrLabel: e.target.value })}
                        placeholder="e.g. Scan & Pay (Raast / JazzCash)"
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Account / Wallet ID Text (Optional)
                      </label>
                      <input
                        type="text"
                        value={vForm.paymentQrValue}
                        onChange={(e) => setVForm({ ...vForm, paymentQrValue: e.target.value })}
                        placeholder="e.g. 03001234567 or store@upi"
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Invoice Terms &amp; Conditions
                    </label>
                    <textarea
                      rows={3}
                      value={vForm.termsAndConditions}
                      onChange={(e) => setVForm({ ...vForm, termsAndConditions: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 resize-y"
                    />
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold w-full sm:w-auto cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold w-full sm:w-auto cursor-pointer"
                  >
                    Save Print &amp; QR Settings
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2B: BUSINESS CARD STUDIO (All Business Types) */}
            {activeTab === 'business_card' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
                <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4">
                  <Suspense
                    fallback={
                      <div className="flex items-center justify-center py-12 text-xs font-bold text-slate-500 dark:text-slate-400">
                        Loading Business Card Studio...
                      </div>
                    }
                  >
                    <BusinessCardStudio
                      store={form}
                      ownerName={linkedUsername || form.name || store.name || ''}
                      embeddedInSettings
                      preferredSampleId={preferredCardSampleId}
                      onOpenThermalBusinessCard={(fields) => {
                        onClose();
                        onOpenBusinessCard?.(fields);
                      }}
                      onEditStoreSettings={() => setActiveTab('store')}
                      onNotify={onNotify}
                    />
                  </Suspense>
                </div>
                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex justify-end shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold w-full sm:w-auto cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: TAXES & SERIES */}
            {activeTab === 'taxes_series' && (
              <form onSubmit={handleSaveVyapar} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Invoice Prefix</label>
                      <input
                        type="text"
                        value={vForm.invoicePrefix}
                        onChange={(e) => setVForm({ ...vForm, invoicePrefix: e.target.value })}
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Estimate Prefix</label>
                      <input
                        type="text"
                        value={vForm.estimatePrefix}
                        onChange={(e) => setVForm({ ...vForm, estimatePrefix: e.target.value })}
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Purchase Prefix</label>
                      <input
                        type="text"
                        value={vForm.purchasePrefix}
                        onChange={(e) => setVForm({ ...vForm, purchasePrefix: e.target.value })}
                        className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      GST / Tax Slabs % (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={taxSlabsStr}
                      onChange={(e) => setTaxSlabsStr(e.target.value)}
                      placeholder="0, 5, 12, 17, 18"
                      className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Party Groups (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={partyGroupsStr}
                      onChange={(e) => setPartyGroupsStr(e.target.value)}
                      placeholder={selectedProfile.defaultPartyGroups.join(', ')}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Expense Categories (comma-separated)
                    </label>
                    <textarea
                      rows={2}
                      value={expenseCatsStr}
                      onChange={(e) => setExpenseCatsStr(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 resize-y"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Other Income Categories (comma-separated)
                    </label>
                    <textarea
                      rows={2}
                      value={incomeCatsStr}
                      onChange={(e) => setIncomeCatsStr(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 resize-y"
                    />
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold w-full sm:w-auto cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold w-full sm:w-auto cursor-pointer"
                  >
                    Save Taxes &amp; Categories
                  </button>
                </div>
              </form>
            )}

            {/* TAB 4: REMINDERS & ONLINE STORE */}
            {activeTab === 'reminders_online' && (
              <form onSubmit={handleSaveVyapar} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                  <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3.5 cursor-pointer">
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 dark:text-slate-100">
                        Enable My Online Store Ordering
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Shows live customer storefront preview and order capture inside Business &amp; Sales.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={vForm.onlineStoreEnabled}
                      onChange={(e) => setVForm({ ...vForm, onlineStoreEnabled: e.target.checked })}
                      className="w-5 h-5 accent-emerald-700 shrink-0"
                    />
                  </label>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Online Store Tagline
                    </label>
                    <input
                      type="text"
                      value={vForm.onlineStoreTagline}
                      onChange={(e) => setVForm({ ...vForm, onlineStoreTagline: e.target.value })}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Payment Reminder Template
                    </label>
                    <textarea
                      rows={3}
                      value={vForm.reminderTemplate}
                      onChange={(e) => setVForm({ ...vForm, reminderTemplate: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 resize-y"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Placeholders: {'{partyName}'}, {'{amount}'}, {'{storeName}'}
                    </p>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Transaction SMS / WhatsApp Template
                    </label>
                    <textarea
                      rows={2}
                      value={vForm.transactionSmsTemplate}
                      onChange={(e) => setVForm({ ...vForm, transactionSmsTemplate: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 resize-y"
                    />
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold w-full sm:w-auto cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold w-full sm:w-auto cursor-pointer"
                  >
                    Save Reminders &amp; Store
                  </button>
                </div>
              </form>
            )}

            {/* TAB 5: MULTI-COMPANY & STAFF RBAC */}
            {activeTab === 'company_staff' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5">
                  {/* Multi-Company Switcher */}
                  {onSwitchCompanyBook && onCreateCompanyBook && (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 font-extrabold text-slate-900 dark:text-slate-100">
                        <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span>Multi-Company / Branch Books ({companyBooks.length})</span>
                      </div>

                      <div className="space-y-2">
                        {companyBooks.map((book) => {
                          const isCurrent = book.id === activeCompanyId;
                          return (
                            <div
                              key={book.id}
                              className={`rounded-xl border p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 ${
                                isCurrent
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700'
                                  : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                                  {book.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {book.currency} · {book.tagline || 'Company Book'}
                                </div>
                              </div>
                              {isCurrent ? (
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-extrabold shrink-0">
                                  Active Book
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onSwitchCompanyBook(book.id)}
                                  className="min-h-[36px] px-3 rounded-lg bg-slate-900 dark:bg-emerald-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                                >
                                  Switch Book
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          value={newCompanyName}
                          onChange={(e) => setNewCompanyName(e.target.value)}
                          placeholder="New branch / company name..."
                          className="flex-1 min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={!newCompanyName.trim()}
                          onClick={() => {
                            onCreateCompanyBook(newCompanyName.trim());
                            setNewCompanyName('');
                          }}
                          className="min-h-[42px] sm:min-h-[38px] px-4 rounded-xl bg-slate-900 dark:bg-emerald-700 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Company</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Staff User Management & Role Permissions */}
                  {onSaveStaffMembers && (
                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-extrabold text-slate-900 dark:text-slate-100">
                          <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <span>Staff Roles &amp; Permissions ({staffMembers.length})</span>
                        </div>
                        {activeStaffId && (
                          <button
                            type="button"
                            onClick={() => onSaveStaffMembers(staffMembers, '')}
                            className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            Reset to Owner (Admin)
                          </button>
                        )}
                      </div>

                      <div className="space-y-2">
                        {staffMembers.length === 0 ? (
                          <p className="text-slate-500 dark:text-slate-400">
                            Owner mode active (Full Admin permissions). Add staff below to enable role switching.
                          </p>
                        ) : (
                          staffMembers.map((st) => {
                            const isActiveStaff = st.id === activeStaffId;
                            return (
                              <div
                                key={st.id}
                                className={`rounded-xl border p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 ${
                                  isActiveStaff
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700'
                                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                                    {st.name} ·{' '}
                                    <span className="text-emerald-700 dark:text-emerald-400">{st.role}</span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                    PIN: {st.pin} {st.phone ? `· ${st.phone}` : ''}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onSaveStaffMembers(staffMembers, isActiveStaff ? '' : st.id)}
                                    className={`min-h-[36px] px-3 rounded-lg text-[11px] font-bold cursor-pointer ${
                                      isActiveStaff
                                        ? 'bg-emerald-700 text-white'
                                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    {isActiveStaff ? 'Active' : 'Use Role'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSaveStaffMembers(
                                        staffMembers.filter((x) => x.id !== st.id),
                                        isActiveStaff ? '' : activeStaffId
                                      )
                                    }
                                    aria-label={`Remove ${st.name}`}
                                    className="w-9 h-9 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      <form onSubmit={handleAddStaff} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
                        <input
                          type="text"
                          required
                          placeholder="Staff Name *"
                          value={staffName}
                          onChange={(e) => setStaffName(e.target.value)}
                          className="min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100"
                        />
                        <select
                          value={staffRole}
                          onChange={(e) => setStaffRole(e.target.value as StaffRole)}
                          className="min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-bold"
                        >
                          <option value="Admin">Admin (Full)</option>
                          <option value="Salesman">{selectedProfile.labels.salesmanRoleLabel}</option>
                          <option value="Stock Manager">Stock Manager</option>
                          <option value="Accountant">Accountant</option>
                        </select>
                        <input
                          type="text"
                          placeholder="PIN (4 digits)"
                          value={staffPin}
                          onChange={(e) => setStaffPin(e.target.value)}
                          className="min-h-[42px] sm:min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 font-mono"
                        />
                        <button
                          type="submit"
                          className="min-h-[42px] sm:min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Add Staff</span>
                        </button>
                      </form>
                    </div>
                  )}
                </div>

                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex justify-end shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold w-full sm:w-auto cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {/* TAB 6: ACCOUNT & PASSWORD */}
            {activeTab === 'account' && (
              <form onSubmit={handleCredentialsSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
                <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5">
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 p-3.5 space-y-1">
                    <div className="font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>
                        {hasPasswordCredentials
                          ? 'Username & Password Login Active'
                          : 'Set Up Username & Password Login'}
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300 leading-relaxed">
                      Update your POS login username, optional recovery email, and password anytime. Everything works standalone with no external login required.
                    </p>
                  </div>

                  {credSuccess && (
                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-2.5 text-emerald-900 dark:text-emerald-200 font-semibold flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>{credSuccess}</span>
                    </div>
                  )}

                  {credError && (
                    <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2.5 text-rose-700 dark:text-rose-300 font-semibold">
                      {credError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="settings-cred-username"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        POS Login Username *
                      </label>
                      <input
                        id="settings-cred-username"
                        type="text"
                        autoComplete="username"
                        placeholder="e.g. citycare_pos"
                        value={credUsername}
                        onChange={(e) => setCredUsername(e.target.value)}
                        disabled={savingCreds}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="settings-cred-email"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Recovery Email (Optional)
                      </label>
                      <input
                        id="settings-cred-email"
                        type="email"
                        autoComplete="email"
                        placeholder={selectedProfile.labels.emailPlaceholder}
                        value={credEmail}
                        onChange={(e) => setCredEmail(e.target.value)}
                        disabled={savingCreds}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="settings-cred-password"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        New Password *
                      </label>
                      <div className="relative">
                        <input
                          id="settings-cred-password"
                          type={showCredPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="Minimum 6 characters"
                          value={credPassword}
                          onChange={(e) => setCredPassword(e.target.value)}
                          disabled={savingCreds}
                          className="w-full min-h-[42px] pl-3 pr-10 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                        />
                        <button
                          type="button"
                          aria-label={showCredPw ? 'Hide password' : 'Show password'}
                          onClick={() => setShowCredPw((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {showCredPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="settings-cred-confirm"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Confirm Password *
                      </label>
                      <input
                        id="settings-cred-confirm"
                        type={showCredPw ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        value={credConfirmPassword}
                        onChange={(e) => setCredConfirmPassword(e.target.value)}
                        disabled={savingCreds}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm sm:text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </div>
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col-reverse sm:flex-row sm:justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold w-full sm:w-auto cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={savingCreds}
                    className="min-h-[44px] sm:min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-extrabold w-full sm:w-auto cursor-pointer"
                  >
                    {savingCreds ? 'Saving...' : 'Save Username & Password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
