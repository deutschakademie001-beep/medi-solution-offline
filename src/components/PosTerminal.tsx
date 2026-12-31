import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronUp,
  Coins,
  FileText,
  Gift,
  Landmark,
  Minus,
  Package,
  PauseCircle,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Save,
  ScanBarcode,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  B2BMode,
  BankAccount,
  BillingDoc,
  BusinessType,
  CartItem,
  CartTotals,
  CurrencyCode,
  GroupedKhataAccount,
  HeldBill,
  KhataPayment,
  Medicine,
  MedicineSortOrder,
  PaymentMethod,
  PriceTier,
  RoundOffMode,
  Sale,
} from '../types/pos';
import {
  buildKhataRecoveryAllocationMap,
  computeCartTotals,
  computeDiscPctFromAmount,
  computeKeepChangeAdjustment,
  computeLineDiscountAmount,
  computeSalesSummary,
  findMedicineByBarcode,
  formatMoney,
  getExpiryStatus,
  parseManualQtyDraft,
  readSavedMedicineSortOrder,
  round2,
  sortMedicines,
  stepCartQty,
  writeSavedMedicineSortOrder,
} from '../utils/posLogic';
import {
  evaluateCreditLimit,
  formatPharmacyMultiUnitStock,
  formatStockWithBulkUnits,
  getBusinessProfile,
  getCartLineKey,
  getRemainingBaseStockForCartLine,
  getTotalStockDeductionForCartItem,
  hasPharmacyMultiUnitConfig,
  resolveItemEffectivePrice,
  resolvePharmacySellingUnitPricing,
  type PharmacySellingUnit,
} from '../utils/businessProfiles';
import { generateDeterministicQrMatrix } from '../utils/vyaparLogic';
import { sanitizePaymentQrImageUrl } from '../utils/qrImageHelper';
import { playBarcodeScanBeep, primeAudioContext } from '../utils/soundEffects';
import { CategoryTypeDropdown } from './CategoryTypeDropdown';
import { PharmacyUnitSelectorModal } from './modals/PharmacyUnitSelectorModal';

interface PosTerminalProps {
  medicines: Medicine[];
  categories: string[];
  onAddCustomCategory?: (cat: string) => void;
  cart: CartItem[];
  totals: CartTotals;
  currency: CurrencyCode;
  hideProfit: boolean;
  editingInvoiceId: string | null;
  customerNames: string[];
  groupedAccounts: GroupedKhataAccount[];
  customerName: string;
  onChangeCustomerName: (name: string) => void;
  customerPhone: string;
  onChangeCustomerPhone: (phone: string) => void;
  doctorName: string;
  onChangeDoctorName: (doctor: string) => void;
  billDateInput: string;
  onChangeBillDateInput: (val: string) => void;
  onResetBillDateToNow: () => void;
  linkedKhataKey: string | null;
  onClearLinkedKhata: () => void;
  overallDiscValue: number;
  onChangeOverallDiscValue: (val: number) => void;
  overallDiscType: 'rs' | 'pct';
  onChangeOverallDiscType: (t: 'rs' | 'pct') => void;
  serviceFee: number;
  onChangeServiceFee: (val: number) => void;
  serviceFeeNote: string;
  onChangeServiceFeeNote: (note: string) => void;
  deliveryFee: number;
  onChangeDeliveryFee: (val: number) => void;
  gstRate: number;
  onChangeGstRate: (rate: number) => void;
  roundOffMode: RoundOffMode;
  onChangeRoundOffMode: (mode: RoundOffMode) => void;
  paymentMethod: PaymentMethod;
  onChangePaymentMethod: (method: PaymentMethod) => void;
  cashTendered: string;
  onChangeCashTendered: (val: string) => void;
  onAddToCart: (med: Medicine, qty?: number) => void;
  onAddToCartWithUnit?: (
    medicine: Medicine,
    sellingUnit: PharmacySellingUnit,
    qty: number,
    unitPrice: number,
    unitCost: number,
    unitMultiplier: number
  ) => void;
  onSwitchCartItemUnit?: (lineKey: string, nextUnit: PharmacySellingUnit) => void;
  onScanBarcodeSell?: (barcode: string) => void;
  onOpenBarcodeScanner?: () => void;
  scannerModalOpen?: boolean;
  onUpdateCartQty: (lineKey: string, qty: number) => void;
  onUpdateCartDisc: (lineKey: string, discPct: number) => void;
  onRemoveFromCart: (lineKey: string) => void;
  onClearCart: () => void;
  onHoldBill: () => void;
  heldBills?: HeldBill[];
  onResumeHeldBill?: (id: string) => void;
  onCompleteSale: (openPrint: boolean, opts?: { holdChangeAsCredit?: boolean }) => void;
  onCancelEditSale: () => void;
  mobilePane?: 'catalog' | 'bill';
  onChangeMobilePane?: (pane: 'catalog' | 'bill') => void;
  qtyModalOpen?: boolean;
  onQtyModalOpenChange?: (open: boolean) => void;
  sortResetSeq?: number;
  invoiceType?: 'gst' | 'non_gst';
  onChangeInvoiceType?: (t: 'gst' | 'non_gst') => void;
  ewayBillNo?: string;
  onChangeEwayBillNo?: (val: string) => void;
  vehicleNo?: string;
  onChangeVehicleNo?: (val: string) => void;
  taxSlabs?: number[];
  paymentQrValue?: string;
  paymentQrImageUrl?: string;
  paymentQrLabel?: string;
  businessType?: BusinessType;
  b2bB2cMode?: B2BMode;
  priceTier?: PriceTier;
  onChangePriceTier?: (tier: PriceTier) => void;
  routeArea?: string;
  onChangeRouteArea?: (val: string) => void;
  salesmanName?: string;
  onChangeSalesmanName?: (val: string) => void;
  onAddToCartBulk?: (med: Medicine, bulkUnits: number) => void;
  onUpdateCartBonusQty?: (medId: string, bonusQty: number) => void;
  sales?: Sale[];
  billingDocs?: BillingDoc[];
  khataPayments?: KhataPayment[];
  bankAccounts?: BankAccount[];
  selectedBankAccountId?: string;
  onChangeSelectedBankAccountId?: (id: string) => void;
  canViewSales?: boolean;
  onJumpToSales?: (targetSubTab?: 'invoices' | 'dashboard' | 'accounting') => void;
  onQuickOpenDailyReportPdf?: () => void;
  onOpenSaleReturn?: (sale?: Sale | null) => void;
}

export const PosTerminal: React.FC<PosTerminalProps> = ({
  medicines,
  categories,
  onAddCustomCategory,
  cart,
  totals,
  currency,
  hideProfit,
  editingInvoiceId,
  customerNames,
  groupedAccounts,
  customerName,
  onChangeCustomerName,
  customerPhone,
  onChangeCustomerPhone,
  doctorName,
  onChangeDoctorName,
  billDateInput,
  onChangeBillDateInput,
  onResetBillDateToNow,
  linkedKhataKey,
  onClearLinkedKhata,
  overallDiscValue,
  onChangeOverallDiscValue,
  overallDiscType,
  onChangeOverallDiscType,
  serviceFee,
  onChangeServiceFee,
  serviceFeeNote,
  onChangeServiceFeeNote,
  deliveryFee,
  onChangeDeliveryFee,
  gstRate,
  onChangeGstRate,
  roundOffMode,
  onChangeRoundOffMode,
  paymentMethod,
  onChangePaymentMethod,
  cashTendered,
  onChangeCashTendered,
  onAddToCart,
  onAddToCartWithUnit,
  onSwitchCartItemUnit,
  onScanBarcodeSell,
  onOpenBarcodeScanner,
  scannerModalOpen = false,
  onUpdateCartQty,
  onUpdateCartDisc,
  onRemoveFromCart,
  onClearCart,
  onHoldBill,
  heldBills = [],
  onResumeHeldBill,
  onCompleteSale,
  onCancelEditSale,
  mobilePane: controlledMobilePane,
  onChangeMobilePane,
  qtyModalOpen,
  onQtyModalOpenChange,
  sortResetSeq = 0,
  invoiceType = 'gst',
  onChangeInvoiceType,
  ewayBillNo = '',
  onChangeEwayBillNo,
  vehicleNo = '',
  onChangeVehicleNo,
  taxSlabs,
  paymentQrValue = '',
  paymentQrImageUrl = '',
  paymentQrLabel = 'Scan & Pay (UPI / Raast / Wallet)',
  businessType,
  b2bB2cMode = 'both',
  priceTier = 'retail',
  onChangePriceTier,
  routeArea = '',
  onChangeRouteArea,
  salesmanName = '',
  onChangeSalesmanName,
  onAddToCartBulk,
  onUpdateCartBonusQty,
  sales = [],
  billingDocs = [],
  khataPayments = [],
  bankAccounts = [],
  selectedBankAccountId = '',
  onChangeSelectedBankAccountId,
  canViewSales = true,
  onJumpToSales,
  onQuickOpenDailyReportPdf,
  onOpenSaleReturn,
}) => {
  const [quickSalePopupOpen, setQuickSalePopupOpen] = useState(false);
  const [pharmacyUnitModalMed, setPharmacyUnitModalMed] = useState<Medicine | null>(null);
  const quickSaleRef = useRef<HTMLDivElement>(null);
  const quickSaleBillTriggerRef = useRef<HTMLDivElement>(null);

  const todaySalesSummary = useMemo(
    () => computeSalesSummary(sales, khataPayments, 'daily', undefined, billingDocs),
    [sales, khataPayments, billingDocs]
  );

  const todaySalesAlloc = useMemo(
    () => buildKhataRecoveryAllocationMap(sales, khataPayments),
    [sales, khataPayments]
  );

  const todayRecentFeed = useMemo(() => {
    const items: Array<{
      id: string;
      kind: 'sale' | 'recovery';
      title: string;
      subtitle: string;
      amount: number;
      isPendingUdhaar: boolean;
      timeMs: number;
      timeLabel: string;
    }> = [];

    for (const s of todaySalesSummary.activeSales) {
      const real = todaySalesAlloc.getSaleInitialRealization(s);
      items.push({
        id: `s-${s.id}`,
        kind: 'sale',
        title: s.customerName || 'Walk-in Customer',
        subtitle:
          real.udhaarDeferred > 0.009
            ? `${s.id} · Udhaar Pending ${formatMoney(real.udhaarDeferred, currency)}`
            : s.bankAccountName
            ? `${s.id} · ${s.paymentMethod} (${s.bankAccountName})`
            : `${s.id} · ${s.paymentMethod}`,
        amount: real.initialReceived,
        isPendingUdhaar: real.udhaarDeferred > 0.009 && real.initialReceived <= 0.009,
        timeMs: Date.parse(s.date) || 0,
        timeLabel: new Date(s.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    }

    for (const kp of todaySalesSummary.periodKhataPayments || []) {
      const rec = todaySalesAlloc.getRecoveryRealization(kp);
      if (rec.revenue <= 0.0001) continue;
      items.push({
        id: `kp-${kp.id}`,
        kind: 'recovery',
        title: kp.customerName || 'Customer',
        subtitle: `Udhaar Received · ${kp.method}`,
        amount: rec.revenue,
        isPendingUdhaar: false,
        timeMs: Date.parse(kp.date) || 0,
        timeLabel: new Date(kp.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    }

    return items.sort((a, b) => b.timeMs - a.timeMs).slice(0, 4);
  }, [todaySalesSummary, todaySalesAlloc, currency]);

  useEffect(() => {
    if (!quickSalePopupOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inFloating = quickSaleRef.current?.contains(target) ?? false;
      const inMobileBar = quickSaleBillTriggerRef.current?.contains(target) ?? false;
      if (!inFloating && !inMobileBar) {
        setQuickSalePopupOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickSalePopupOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [quickSalePopupOpen]);
  const profile = getBusinessProfile(businessType);
  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<MedicineSortOrder>(() => readSavedMedicineSortOrder());
  const [activeCategory, setActiveCategory] = useState<string>('ALL');

  const lastSeenResetSeqRef = useRef(sortResetSeq);

  useEffect(() => {
    if (sortResetSeq > lastSeenResetSeqRef.current) {
      lastSeenResetSeqRef.current = sortResetSeq;
      setSortOrder('newest');
      writeSavedMedicineSortOrder('newest');
    }
  }, [sortResetSeq]);

  const handleSelectSortOrder = (order: MedicineSortOrder) => {
    setSortOrder(order);
    writeSavedMedicineSortOrder(order);
  };
  const [internalMobilePane, setInternalMobilePane] = useState<'catalog' | 'bill'>('catalog');
  const mobilePane = controlledMobilePane ?? internalMobilePane;
  const setMobilePane = (pane: 'catalog' | 'bill') => {
    if (onChangeMobilePane) onChangeMobilePane(pane);
    else setInternalMobilePane(pane);
  };
  const [targetTotalInput, setTargetTotalInput] = useState('');
  const [showPaymentQr, setShowPaymentQr] = useState(false);
  const [showExtraCustomerFields, setShowExtraCustomerFields] = useState(
    () => Boolean(editingInvoiceId || doctorName.trim() || ewayBillNo.trim() || vehicleNo.trim())
  );
  const effectiveTaxSlabs = useMemo(
    () => (taxSlabs && taxSlabs.length > 0 ? taxSlabs : [0, 5, 12, 17, 18]),
    [taxSlabs]
  );
  const [showAdjustments, setShowAdjustments] = useState(true);
  const [qtyModalItem, setQtyModalItem] = useState<CartItem | null>(null);
  const [qtyModalVal, setQtyModalVal] = useState('');
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [discDrafts, setDiscDrafts] = useState<Record<string, string>>({});
  const [discAmtDrafts, setDiscAmtDrafts] = useState<Record<string, string>>({});
  const [focusedQtyId, setFocusedQtyId] = useState<string | null>(null);
  const [focusedDiscId, setFocusedDiscId] = useState<string | null>(null);
  const [focusedDiscAmtId, setFocusedDiscAmtId] = useState<string | null>(null);
  const [keepChangeUndo, setKeepChangeUndo] = useState<{
    serviceFee: number;
    serviceFeeNote: string;
    overallDiscValue: number;
    overallDiscType: 'rs' | 'pct';
    roundOffMode: RoundOffMode;
  } | null>(null);
  const [holdChangeAsCredit, setHoldChangeAsCredit] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const cashInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cart.length === 0 && keepChangeUndo) {
      setKeepChangeUndo(null);
    }
  }, [cart.length, keepChangeUndo]);

  useEffect(() => {
    if (editingInvoiceId || doctorName.trim() || ewayBillNo.trim() || vehicleNo.trim()) {
      setShowExtraCustomerFields(true);
    }
  }, [editingInvoiceId, doctorName, ewayBillNo, vehicleNo]);

  useEffect(() => {
    setQtyDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const item of cart) {
        const lineKey = getCartLineKey(item);
        if (focusedQtyId === lineKey && prev[lineKey] !== undefined) {
          next[lineKey] = prev[lineKey];
        } else {
          next[lineKey] = String(item.qty);
        }
      }
      return next;
    });
    setDiscDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const item of cart) {
        const lineKey = getCartLineKey(item);
        if (focusedDiscId === lineKey && prev[lineKey] !== undefined) {
          next[lineKey] = prev[lineKey];
        } else {
          const roundedPct = Math.round(((Number(item.discPct) || 0) + Number.EPSILON) * 100) / 100;
          next[lineKey] = String(roundedPct);
        }
      }
      return next;
    });
    setDiscAmtDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const item of cart) {
        const lineKey = getCartLineKey(item);
        if (focusedDiscAmtId === lineKey && prev[lineKey] !== undefined) {
          next[lineKey] = prev[lineKey];
        } else {
          const amt = computeLineDiscountAmount(item.price, item.qty, item.discPct || 0);
          next[lineKey] = amt > 0 ? String(amt) : '0';
        }
      }
      return next;
    });
  }, [cart, focusedQtyId, focusedDiscId, focusedDiscAmtId]);

  useEffect(() => {
    if (qtyModalOpen === false) {
      setQtyModalItem(null);
    }
  }, [qtyModalOpen]);

  const closeQtyModal = () => {
    setQtyModalItem(null);
    onQtyModalOpenChange?.(false);
  };

  const orderedMedicines = useMemo(
    () => sortMedicines(medicines, sortOrder),
    [medicines, sortOrder]
  );

  const filteredMeds = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeCatLower = activeCategory.trim().toLowerCase();
    return orderedMedicines.filter((m) => {
      const catOk =
        activeCategory === 'ALL' ||
        (m.category || '').trim().toLowerCase() === activeCatLower;
      if (!catOk) return false;
      if (!q) return true;
      return (
        (m.name || '').toLowerCase().includes(q) ||
        (m.generic || '').toLowerCase().includes(q) ||
        (m.batch || '').toLowerCase().includes(q) ||
        (m.category || '').toLowerCase().includes(q) ||
        (m.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [orderedMedicines, activeCategory, search]);

  const matchedCustomerAccount = useMemo(() => {
    const key = customerName.trim().toLowerCase();
    if (!key) return null;
    return groupedAccounts.find((a) => a.key === key) || null;
  }, [customerName, groupedAccounts]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((c) => {
      const prev = map.get(c.medId) || 0;
      map.set(c.medId, Math.round((prev + getTotalStockDeductionForCartItem(c) + Number.EPSILON) * 1000) / 1000);
    });
    return map;
  }, [cart]);

  // Hardware USB / Bluetooth barcode scanner keyboard-wedge listener (when typing is NOT inside a form input)
  useEffect(() => {
    if (qtyModalItem || scannerModalOpen) return;
    let buffer = '';
    let lastKeyTime = 0;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const now = Date.now();
      if (now - lastKeyTime > 85) {
        buffer = '';
      }

      if (e.key === 'Enter') {
        if (buffer.trim().length >= 4) {
          e.preventDefault();
          const scanned = buffer.trim();
          buffer = '';
          if (onScanBarcodeSell) {
            onScanBarcodeSell(scanned);
          } else {
            const matched = findMedicineByBarcode(medicines, scanned);
            if (matched) {
              playBarcodeScanBeep();
              onAddToCart(matched);
            }
          }
        } else {
          buffer = '';
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
        lastKeyTime = now;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [medicines, onAddToCart, onScanBarcodeSell, qtyModalItem, scannerModalOpen]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      primeAudioContext();
      const raw = search.trim();
      if (!raw) return;

      const exactByBarcode = findMedicineByBarcode(medicines, raw);
      if (exactByBarcode) {
        if (onScanBarcodeSell) {
          onScanBarcodeSell(raw);
        } else {
          playBarcodeScanBeep();
          onAddToCart(exactByBarcode);
        }
        setSearch('');
        return;
      }

      const firstSellable = filteredMeds.find(
        (m) =>
          m.itemType === 'service' ||
          ((!profile.showExpiry || getExpiryStatus(m.expiry).status !== 'expired') && m.stock > 0)
      );
      if (firstSellable) {
        onAddToCart(firstSellable);
        setSearch('');
      } else if (onScanBarcodeSell && /^[A-Za-z0-9\-_.]{4,80}$/.test(raw)) {
        onScanBarcodeSell(raw);
        setSearch('');
      }
    }
  };

  const tenderedNum = Math.max(0, parseFloat(cashTendered) || 0);
  const cashChange = round2(Math.max(0, tenderedNum - totals.grandTotal));
  const cashShortfall =
    tenderedNum > 0 && tenderedNum < totals.grandTotal - 0.004
      ? round2(totals.grandTotal - tenderedNum)
      : 0;
  const udhaarPendingAfterPay = round2(Math.max(0, totals.grandTotal - Math.min(totals.grandTotal, tenderedNum)));

  useEffect(() => {
    if ((cart.length === 0 || paymentMethod !== 'Cash' || cashChange <= 0.009) && holdChangeAsCredit) {
      setHoldChangeAsCredit(false);
    }
  }, [cart.length, paymentMethod, cashChange, holdChangeAsCredit]);

  const creditLimitEval = useMemo(
    () =>
      evaluateCreditLimit({
        creditLimit: matchedCustomerAccount?.creditLimit,
        currentPending: matchedCustomerAccount?.pendingBalance || 0,
        additionalPending: paymentMethod === 'Udhaar' ? udhaarPendingAfterPay : 0,
      }),
    [matchedCustomerAccount?.creditLimit, matchedCustomerAccount?.pendingBalance, paymentMethod, udhaarPendingAfterPay]
  );

  const handleCustomerNameChange = (val: string) => {
    onChangeCustomerName(val);
    const trimmedKey = val.trim().toLowerCase();
    if (!trimmedKey && linkedKhataKey) {
      onClearLinkedKhata();
    }
    const found = groupedAccounts.find((a) => a.key === trimmedKey);
    if (found) {
      if (found.phone && !customerPhone) {
        onChangeCustomerPhone(found.phone);
      }
      if (profile.showRouteSalesman && found.routeArea && onChangeRouteArea) {
        onChangeRouteArea(found.routeArea);
      }
      if (profile.showRouteSalesman && found.salesmanName && onChangeSalesmanName) {
        onChangeSalesmanName(found.salesmanName);
      }
      if (
        profile.showWholesaleToggle &&
        found.defaultPriceTier &&
        onChangePriceTier &&
        found.defaultPriceTier !== priceTier
      ) {
        onChangePriceTier(found.defaultPriceTier);
      }
    }
  };

  const keepChangePreview = useMemo(
    () =>
      computeKeepChangeAdjustment({
        cart,
        overallDiscValue,
        overallDiscType,
        gstRate,
        serviceFee,
        serviceFeeNote,
        deliveryFee,
        roundOffMode,
        tenderedAmount: tenderedNum,
        defaultServiceFeeNote: profile.labels.serviceFeeDefaultNote,
      }),
    [cart, overallDiscValue, overallDiscType, gstRate, serviceFee, serviceFeeNote, deliveryFee, roundOffMode, tenderedNum, profile.labels.serviceFeeDefaultNote]
  );

  const handleKeepChange = () => {
    if (cart.length === 0) return;
    if (!keepChangePreview.applied) {
      cashInputRef.current?.focus();
      cashInputRef.current?.select();
      return;
    }
    setKeepChangeUndo({
      serviceFee,
      serviceFeeNote,
      overallDiscValue,
      overallDiscType,
      roundOffMode,
    });
    onChangeRoundOffMode(keepChangePreview.nextRoundOffMode);
    onChangeServiceFee(keepChangePreview.nextServiceFee);
    onChangeServiceFeeNote(keepChangePreview.nextServiceFeeNote);
    onChangeOverallDiscType(keepChangePreview.nextOverallDiscType);
    onChangeOverallDiscValue(keepChangePreview.nextOverallDiscValue);
    setTargetTotalInput('');
  };

  const handleUndoKeepChange = () => {
    if (!keepChangeUndo) return;
    onChangeRoundOffMode(keepChangeUndo.roundOffMode);
    onChangeServiceFee(keepChangeUndo.serviceFee);
    onChangeServiceFeeNote(keepChangeUndo.serviceFeeNote);
    onChangeOverallDiscType(keepChangeUndo.overallDiscType);
    onChangeOverallDiscValue(keepChangeUndo.overallDiscValue);
    setTargetTotalInput('');
    setKeepChangeUndo(null);
  };

  const latestHeldBill = heldBills.length > 0 ? heldBills[0] : null;
  const latestHeldTotals = useMemo(() => {
    if (!latestHeldBill) return null;
    return computeCartTotals({
      cart: latestHeldBill.items,
      overallDiscValue: latestHeldBill.overallDiscValue,
      overallDiscType: latestHeldBill.overallDiscType,
      serviceFee: latestHeldBill.serviceFee || 0,
      deliveryFee: latestHeldBill.deliveryFee || 0,
      gstRate: latestHeldBill.gstRate,
      roundOffMode: latestHeldBill.roundOffMode,
    });
  }, [latestHeldBill]);

  return (
    <div className="space-y-3 [overflow-anchor:none]">
      {/* 1-Click Held Bill / Auto-Hold Resume Banner */}
      {cart.length === 0 && latestHeldBill && latestHeldTotals && onResumeHeldBill && (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <PauseCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-emerald-950 dark:text-emerald-100 truncate">
                Bill on Hold: {latestHeldBill.customerName} ({latestHeldBill.items.length}{' '}
                {latestHeldBill.items.length === 1 ? 'item' : 'items'} &bull;{' '}
                {formatMoney(latestHeldTotals.grandTotal, currency)})
              </div>
              <div className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 truncate">
                {latestHeldBill.items.map((it) => `${it.name} ×${it.qty}`).join(', ')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onResumeHeldBill(latestHeldBill.id)}
            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Continue Held Bill</span>
          </button>
        </div>
      )}

      {/* Sticky Mobile & Tablet Catalog / Bill Switcher */}
      <div className="lg:hidden sticky top-[52px] z-20 -mx-1 px-1 py-1 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-sm">
        <div className="grid grid-cols-2 gap-1.5 bg-slate-200/80 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/70">
          <button
            type="button"
            onClick={() => setMobilePane('catalog')}
            className={`min-h-[38px] px-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer ${
              mobilePane === 'catalog'
                ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {profile.labels.catalogTitle} ({filteredMeds.length})
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('bill')}
            className={`min-h-[38px] px-2 rounded-lg text-xs font-extrabold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
              mobilePane === 'bill'
                ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <span>Current Bill</span>
            <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[10px] tabular-nums">
              {cart.length}
            </span>
          </button>
        </div>
        {mobilePane === 'bill' && canViewSales && onJumpToSales && (
          <div
            ref={quickSaleBillTriggerRef}
            className="mt-1.5 flex items-center justify-between gap-1.5 rounded-xl bg-slate-900 dark:bg-emerald-950 text-white border border-slate-700/80 dark:border-emerald-700/70 px-2 py-1 shadow-xs"
          >
            <button
              type="button"
              onClick={() => setQuickSalePopupOpen((prev) => !prev)}
              aria-expanded={quickSalePopupOpen}
              aria-label="Toggle Today's Sale quick popup"
              className="flex-1 min-h-[32px] px-1.5 flex items-center justify-between gap-2 rounded-lg hover:bg-slate-800 dark:hover:bg-emerald-900/70 transition-colors cursor-pointer min-w-0"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="w-5 h-5 rounded-md bg-emerald-600 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-3 h-3 text-white" />
                </span>
                <span className="text-[11px] font-bold text-emerald-300 shrink-0">Today&apos;s Sale</span>
                <span className="font-mono text-xs font-extrabold tabular-nums truncate">
                  {formatMoney(todaySalesSummary.totalSales, currency)}
                </span>
              </span>
              {quickSalePopupOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickSalePopupOpen(false);
                onJumpToSales('invoices');
              }}
              aria-label="Direct shortcut to Daily Sales"
              className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-extrabold flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
            >
              <span>Sales</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 xl:gap-4 items-start">
        {/* LEFT: CATALOG */}
        <section
          aria-label={profile.labels.catalogTitle}
          className={`lg:col-span-6 xl:col-span-7 2xl:col-span-8 space-y-3 pb-36 lg:pb-16 ${mobilePane === 'bill' ? 'hidden lg:block' : 'block'}`}
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-2.5 sm:p-3 space-y-2">
            {/* Row 1: Search + Barcode Scan */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={profile.labels.searchPlaceholder}
                  className="w-full min-h-[38px] sm:min-h-[40px] pl-9 pr-9 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:bg-white dark:focus:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {onOpenBarcodeScanner && (
                <button
                  type="button"
                  onClick={() => {
                    primeAudioContext();
                    onOpenBarcodeScanner();
                  }}
                  aria-label="Scan Barcode to Sell"
                  title="Scan barcode with camera or scanner"
                  className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <ScanBarcode className="w-4 h-4" />
                  <span className="hidden sm:inline">Scan</span>
                </button>
              )}

              {onOpenSaleReturn && (
                <button
                  type="button"
                  onClick={() => onOpenSaleReturn(null)}
                  aria-label="Return Bill"
                  title="Process full or partial Sale Return / Credit Note"
                  className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 border border-rose-200 dark:border-rose-800/80 text-rose-700 dark:text-rose-300 text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Return</span>
                </button>
              )}
            </div>

            {/* Row 2: Type/Category + Sort + Retail/Wholesale Price Tier Toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <CategoryTypeDropdown
                categories={categories}
                medicines={medicines}
                activeCategory={activeCategory}
                onSelectCategory={setActiveCategory}
                onAddCustomCategory={onAddCustomCategory}
                labelPrefix="Type"
              />

              <div className="relative shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="Catalog sort order"
                  value={sortOrder}
                  onChange={(e) => handleSelectSortOrder(e.target.value as MedicineSortOrder)}
                  className="min-h-[34px] pl-7 pr-6 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
                >
                  <option value="newest">Latest</option>
                  <option value="oldest">Oldest</option>
                  <option value="az">A to Z</option>
                  <option value="za">Z to A</option>
                </select>
              </div>

              {profile.showWholesaleToggle && onChangePriceTier && (
                businessType === 'distributor' && b2bB2cMode !== 'both' ? (
                  <div className="ml-auto px-2.5 py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-[11px] font-extrabold text-indigo-800 dark:text-indigo-200">
                    {b2bB2cMode === 'b2b' ? 'B2B Wholesale Mode' : 'B2C Retail Mode'}
                  </div>
                ) : (
                  <div
                    role="group"
                    aria-label="Billing rate tier"
                    className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 w-full sm:w-auto sm:ml-auto justify-center"
                  >
                    <button
                      type="button"
                      onClick={() => onChangePriceTier('retail')}
                      aria-pressed={priceTier === 'retail'}
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                        priceTier === 'retail'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {businessType === 'distributor' ? 'B2C Retail' : 'Retail Rate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangePriceTier('wholesale')}
                      aria-pressed={priceTier === 'wholesale'}
                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                        priceTier === 'wholesale'
                          ? 'bg-indigo-700 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {businessType === 'distributor' ? 'B2B Wholesale' : 'Wholesale'}
                    </button>
                  </div>
                )
              )}
            </div>
          </div>

          {/* Catalog Grid */}
          {filteredMeds.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm font-semibold text-slate-500 dark:text-slate-400">
              {profile.labels.emptyCatalogText}
            </div>
          ) : (
            <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 min-[2100px]:grid-cols-5 gap-2.5 [overflow-anchor:none]">
              {filteredMeds.map((med) => {
                const isService = med.itemType === 'service';
                const exp = profile.showExpiry ? getExpiryStatus(med.expiry) : { status: 'ok' as const, days: 9999 };
                const isExpired = profile.showExpiry && !isService && exp.status === 'expired';
                const isOut = !isService && med.stock <= 0;
                const isLow = !isService && !isOut && med.stock <= (med.lowThreshold || 10);
                const inCartQty = cartQtyMap.get(med.id) || 0;
                const disabled = isExpired || isOut;
                const activePriceTier = profile.showWholesaleToggle ? priceTier : 'retail';
                const effectivePrice = resolveItemEffectivePrice(med, activePriceTier);
                const usingWholesale =
                  profile.showWholesaleToggle &&
                  activePriceTier === 'wholesale' &&
                  Number(med.wholesalePrice) > 0;
                const isPharmacyMultiUnit = businessType === 'pharmacy' && hasPharmacyMultiUnitConfig(med);
                const stripPricing = isPharmacyMultiUnit
                  ? resolvePharmacySellingUnitPricing(med, 'strip')
                  : null;
                const boxPricing = isPharmacyMultiUnit
                  ? resolvePharmacySellingUnitPricing(med, 'box')
                  : null;
                const hasBulkPack =
                  profile.showBulkUnits &&
                  !isService &&
                  !isPharmacyMultiUnit &&
                  Boolean(med.bulkUnitName) &&
                  Number(med.unitsPerBulk) > 1;
                const bulkLabel = med.bulkUnitName || 'Carton';
                const bulkFactor = Number(med.unitsPerBulk) || 1;
                const canAddBulk = hasBulkPack && !disabled && med.stock >= bulkFactor;

                return (
                  <div
                    key={med.id}
                    className={`rounded-2xl border transition-all flex flex-col justify-between ${
                      disabled
                        ? 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-65'
                        : inCartQty > 0
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/35 border-emerald-400 dark:border-emerald-600 hover:border-emerald-600 dark:hover:border-emerald-400'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-500 hover:shadow-xs'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        if (isPharmacyMultiUnit) {
                          setPharmacyUnitModalMed(med);
                        } else {
                          onAddToCart(med);
                        }
                      }}
                      className={`w-full text-left p-3 flex flex-col justify-between gap-2 flex-1 ${
                        disabled ? 'cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[13px] text-slate-900 dark:text-slate-100 truncate">
                              {med.name}
                            </span>
                            {isService && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-extrabold shrink-0">
                                Service
                              </span>
                            )}
                            {profile.showRx && med.rx && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold shrink-0">
                                Rx
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {[med.generic, med.pack ? `Pack ${med.pack}` : '', med.category]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {isPharmacyMultiUnit && stripPricing && boxPricing && (
                            <p className="text-[10px] font-mono font-bold text-indigo-700 dark:text-indigo-300 truncate mt-0.5 tabular-nums">
                              Box {formatMoney(boxPricing.unitPrice, currency)} · Strip{' '}
                              {formatMoney(stripPricing.unitPrice, currency)}
                            </p>
                          )}
                        </div>

                        <div className="text-right shrink-0">
                          <div
                            className={`font-mono font-extrabold text-[13px] tabular-nums ${
                              usingWholesale
                                ? 'text-indigo-700 dark:text-indigo-300'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {formatMoney(effectivePrice, currency)}
                          </div>
                          {usingWholesale && (
                            <span className="inline-block text-[9px] font-extrabold uppercase text-indigo-600 dark:text-indigo-400">
                              Wholesale
                            </span>
                          )}
                          {inCartQty > 0 && (
                            <span className="block mt-0.5 px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-extrabold tabular-nums">
                              In Bill: {inCartQty}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px]">
                        <span className="text-slate-500 dark:text-slate-400 font-mono truncate">
                          {isService
                            ? [med.hsnCode ? `SAC ${med.hsnCode}` : '', 'Always Available'].filter(Boolean).join(' · ')
                            : [
                                med.barcode ? `#${med.barcode}` : '',
                                med.batch || '',
                                profile.showExpiry ? `Exp ${med.expiry || 'N/A'}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ') || 'Ready'}
                        </span>

                        <div className="flex items-center gap-1 shrink-0">
                          {isService ? (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 font-bold">
                              Service
                            </span>
                          ) : isExpired ? (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 font-bold">
                              EXPIRED
                            </span>
                          ) : isOut ? (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 font-bold">
                              Out
                            </span>
                          ) : (
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold tabular-nums ${
                                isLow
                                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {isPharmacyMultiUnit
                                ? formatPharmacyMultiUnitStock(
                                    med.stock,
                                    med.unitsPerStrip,
                                    med.stripsPerBox
                                  )
                                : hasBulkPack
                                ? formatStockWithBulkUnits(med.stock, bulkLabel, bulkFactor)
                                : `Stock: ${med.stock}`}
                            </span>
                          )}
                          {!disabled && (
                            <span className="w-6 h-6 rounded-lg bg-emerald-700 text-white flex items-center justify-center">
                              <Plus className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {hasBulkPack && onAddToCartBulk && !disabled && (
                      <div className="px-3 pb-2.5 pt-0">
                        <button
                          type="button"
                          disabled={!canAddBulk}
                          onClick={() => onAddToCartBulk(med, 1)}
                          aria-label={`Add 1 ${bulkLabel} of ${med.name} (${bulkFactor} units)`}
                          className="w-full min-h-[28px] px-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 disabled:opacity-45 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 text-[10px] font-extrabold flex items-center justify-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors"
                        >
                          <Package className="w-3 h-3 shrink-0" />
                          <span>
                            +1 {bulkLabel} ({bulkFactor} pcs)
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT: CURRENT BILL & CHECKOUT */}
        <section
          aria-label="Current Bill"
          className={`lg:col-span-6 xl:col-span-5 2xl:col-span-4 lg:sticky lg:top-[64px] flex flex-col min-w-0 ${
            mobilePane === 'catalog' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col lg:h-[calc(100dvh-76px)] lg:overflow-hidden shadow-xs min-w-0">
            {/* TOP & MIDDLE: Customer Info, Cart Items & Collapsible Adjustments (scrolls inside Cart Box without hiding Totals) */}
            <div className="p-2.5 sm:p-3 space-y-2 lg:flex-1 lg:min-h-0 lg:overflow-y-auto [overflow-anchor:none]">
              {/* Compact Customer & Date Bar */}
              <div className="pb-2 border-b border-slate-100 dark:border-slate-800 space-y-2">
                {editingInvoiceId && (
                  <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                      Editing Invoice <span className="font-mono">{editingInvoiceId}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onCancelEditSale}
                      className="text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:text-indigo-950 dark:hover:text-indigo-100 underline cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  </div>
                )}

                {linkedKhataKey && (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5 min-w-0">
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Udhaar Account: {customerName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onClearLinkedKhata}
                      className="text-xs font-bold text-amber-800 dark:text-amber-300 hover:text-amber-950 dark:hover:text-amber-100 shrink-0 cursor-pointer"
                    >
                      Unlink
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-12 gap-1.5 items-end">
                  <div className="col-span-12 sm:col-span-5">
                    <label htmlFor="pos-cust-name" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                      {profile.labels.customerField}
                    </label>
                    <input
                      id="pos-cust-name"
                      type="text"
                      list="pos-customers-list"
                      value={customerName}
                      onChange={(e) => handleCustomerNameChange(e.target.value)}
                      placeholder={profile.labels.customerPlaceholder}
                      className="w-full min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    <datalist id="pos-customers-list">
                      {customerNames.map((n) => (
                        <option key={n} value={n} />
                      ))}
                    </datalist>
                  </div>

                  <div className="col-span-7 sm:col-span-4">
                    <label htmlFor="pos-cust-phone" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                      Phone Number
                    </label>
                    <input
                      id="pos-cust-phone"
                      type="text"
                      value={customerPhone}
                      onChange={(e) => onChangeCustomerPhone(e.target.value)}
                      placeholder="03xx-xxxxxxx"
                      className="w-full min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>

                  <div className="col-span-5 sm:col-span-3">
                    <button
                      type="button"
                      onClick={() => setShowExtraCustomerFields((v) => !v)}
                      aria-expanded={showExtraCustomerFields}
                      className={`w-full min-h-[38px] sm:min-h-[34px] px-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                        showExtraCustomerFields || doctorName.trim() || ewayBillNo.trim() || vehicleNo.trim() || routeArea.trim() || salesmanName.trim() || invoiceType === 'non_gst'
                          ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>GST / More</span>
                      <ChevronDown
                        className={`w-3 h-3 shrink-0 transition-transform ${
                          showExtraCustomerFields ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Distributor Territory Quick Strip (Distributor Mode Only) */}
                {profile.showRouteSalesman &&
                  onChangeRouteArea &&
                  onChangeSalesmanName && (
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <div>
                        <label htmlFor="pos-route-area" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Route / Market Area
                        </label>
                        <input
                          id="pos-route-area"
                          type="text"
                          value={routeArea}
                          onChange={(e) => onChangeRouteArea(e.target.value)}
                          placeholder="e.g. Main Bazar"
                          className="w-full min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                        />
                      </div>
                      <div>
                        <label htmlFor="pos-salesman-name" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Salesman / Order Booker
                        </label>
                        <input
                          id="pos-salesman-name"
                          type="text"
                          value={salesmanName}
                          onChange={(e) => onChangeSalesmanName(e.target.value)}
                          placeholder="e.g. Bilal Ahmed"
                          className="w-full min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                        />
                      </div>
                    </div>
                  )}

                {showExtraCustomerFields && (
                  <div className="space-y-1.5 pt-1">
                    <div
                      className={`grid grid-cols-1 gap-1.5 ${
                        profile.showDoctorOrRefField ? 'sm:grid-cols-2' : ''
                      }`}
                    >
                      {profile.showDoctorOrRefField && (
                        <div>
                          <label htmlFor="pos-doc-name" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                            {profile.labels.extraPersonField}
                          </label>
                          <input
                            id="pos-doc-name"
                            type="text"
                            value={doctorName}
                            onChange={(e) => onChangeDoctorName(e.target.value)}
                            placeholder={profile.labels.extraPersonPlaceholder}
                            className="w-full min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>
                      )}

                      <div>
                        <label htmlFor="pos-bill-date" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Bill Date &amp; Time
                        </label>
                        <div className="flex items-center gap-1">
                          <div className="relative flex-1 min-w-0">
                            <Calendar className="w-3 h-3 text-slate-400 dark:text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="pos-bill-date"
                              type="datetime-local"
                              value={billDateInput}
                              onChange={(e) => onChangeBillDateInput(e.target.value)}
                              className="w-full min-h-[34px] pl-6 pr-1.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={onResetBillDateToNow}
                            title="Reset to current time"
                            className="h-[34px] px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold shrink-0 cursor-pointer"
                          >
                            Now
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-1.5 items-end">
                      <div className={profile.showEwayTransport ? 'col-span-5 sm:col-span-4' : 'col-span-12'}>
                        <span className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Invoice Type
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          <button
                            type="button"
                            onClick={() => onChangeInvoiceType?.('gst')}
                            className={`min-h-[32px] rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                              invoiceType === 'gst'
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            GST
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onChangeInvoiceType?.('non_gst');
                              if (gstRate > 0) onChangeGstRate(0);
                            }}
                            className={`min-h-[32px] rounded-lg text-[10px] font-extrabold border cursor-pointer ${
                              invoiceType === 'non_gst'
                                ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            Non-GST
                          </button>
                        </div>
                      </div>
                      {profile.showEwayTransport && (
                        <>
                          <div className="col-span-4">
                            <label htmlFor="pos-eway-no" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                              E-Way Bill No
                            </label>
                            <input
                              id="pos-eway-no"
                              type="text"
                              value={ewayBillNo}
                              onChange={(e) => onChangeEwayBillNo?.(e.target.value)}
                              placeholder="Optional"
                              className="w-full min-h-[32px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-mono text-slate-900 dark:text-slate-100"
                            />
                          </div>
                          <div className="col-span-3 sm:col-span-4">
                            <label htmlFor="pos-vehicle-no" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                              Vehicle No
                            </label>
                            <input
                              id="pos-vehicle-no"
                              type="text"
                              value={vehicleNo}
                              onChange={(e) => onChangeVehicleNo?.(e.target.value)}
                              placeholder="Optional"
                              className="w-full min-h-[32px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-mono text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {matchedCustomerAccount &&
                  (matchedCustomerAccount.pendingBalance > 0 || (profile.showCreditLimits && creditLimitEval.hasLimit)) && (
                    <div className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="font-semibold text-amber-900 dark:text-amber-200">
                        Existing Khata Pending ({matchedCustomerAccount.bills.length} {matchedCustomerAccount.bills.length === 1 ? 'bill' : 'bills'})
                      </span>
                      <div className="flex items-center gap-2 font-mono tabular-nums">
                        <span className="font-extrabold text-amber-900 dark:text-amber-200">
                          {formatMoney(matchedCustomerAccount.pendingBalance, currency)}
                        </span>
                        {profile.showCreditLimits && creditLimitEval.hasLimit && (
                          <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                            / Limit {formatMoney(creditLimitEval.creditLimit, currency)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                {profile.showCreditLimits && creditLimitEval.hasLimit && creditLimitEval.exceeded && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 px-2.5 py-2 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-extrabold">
                        Credit Limit Exceeded by {formatMoney(creditLimitEval.overBy, currency)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums">
                        Projected Khata: {formatMoney(creditLimitEval.projectedPending, currency)} · Cap: {formatMoney(creditLimitEval.creditLimit, currency)}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Cart Items */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Bill Items ({cart.length})
                    </h2>
                    {profile.showWholesaleToggle && (businessType === 'distributor' || priceTier === 'wholesale') && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                          priceTier === 'wholesale'
                            ? 'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300'
                            : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {businessType === 'distributor'
                          ? priceTier === 'wholesale'
                            ? 'B2B Wholesale'
                            : 'B2C Retail'
                          : 'Wholesale'}
                      </span>
                    )}
                    {cart.length > 0 && (
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                        · Auto-saved
                      </span>
                    )}
                  </div>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearCart}
                      className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {cart.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-3.5 px-3 text-center text-xs text-slate-400 dark:text-slate-500 font-medium">
                    Select {profile.labels.itemPlural.toLowerCase()} from the catalog to start billing.
                  </div>
                ) : (
                  <div className="space-y-1.5 [overflow-anchor:none]">
                    {cart.map((item) => {
                      const lineKey = getCartLineKey(item);
                      const mult = Math.max(0.01, Number(item.unitMultiplier) || 1);
                      const remainingBase = getRemainingBaseStockForCartLine(cart, item);
                      const bonusQty = Math.max(0, Number(item.bonusQty) || 0);
                      const maxInUnit =
                        item.itemType === 'service'
                          ? 99999
                          : Math.max(
                              0.01,
                              Math.round(((remainingBase / mult - bonusQty) + Number.EPSILON) * 1000) / 1000
                            );
                      const lineGross = round2(item.price * item.qty);
                      const lineDiscAmt = computeLineDiscountAmount(item.price, item.qty, item.discPct || 0);
                      const lineNet = round2(lineGross - lineDiscAmt);
                      const qtyDisplayValue =
                        qtyDrafts[lineKey] !== undefined
                          ? qtyDrafts[lineKey]
                          : String(item.qty);
                      const discDisplayValue =
                        discDrafts[lineKey] !== undefined
                          ? discDrafts[lineKey]
                          : String(
                              Math.round(((Number(item.discPct) || 0) + Number.EPSILON) * 100) / 100
                            );
                      const discAmtDisplayValue =
                        discAmtDrafts[lineKey] !== undefined
                          ? discAmtDrafts[lineKey]
                          : lineDiscAmt > 0
                          ? String(lineDiscAmt)
                          : '0';
                      const currShortLabel = currency === 'USD' ? '$' : 'Rs.';
                      const totalStockDeduct = getTotalStockDeductionForCartItem(item);
                      const sourceMed = medicines.find((m) => m.id === item.medId);
                      const canSwitchUnits =
                        businessType === 'pharmacy' &&
                        Boolean(onSwitchCartItemUnit) &&
                        item.itemType !== 'service' &&
                        (hasPharmacyMultiUnitConfig(item) || hasPharmacyMultiUnitConfig(sourceMed));
                      const activeSellingUnit: PharmacySellingUnit = item.sellingUnit || 'loose';
                      const unitLabelText =
                        activeSellingUnit === 'box'
                          ? 'box'
                          : activeSellingUnit === 'strip'
                          ? 'strip'
                          : 'unit';

                      return (
                        <div
                          key={lineKey}
                          className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-2 sm:px-2.5 sm:py-2 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                                <span className="truncate">
                                  {item.name}
                                  {profile.showRx && item.rx ? ' [Rx]' : ''}
                                </span>
                                {profile.showWholesaleToggle && item.priceTier === 'wholesale' && (
                                  <span className="px-1 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 text-[9px] font-extrabold shrink-0">
                                    W/S
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                                {formatMoney(item.price, currency)} / {unitLabelText} ·{' '}
                                {item.itemType === 'service'
                                  ? 'Service'
                                  : `Max ${maxInUnit} ${unitLabelText}`}
                                {item.itemType !== 'service' && (mult > 1 || bonusQty > 0)
                                  ? ` · Stock Out: ${totalStockDeduct} base`
                                  : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <div className="text-right leading-tight">
                                <span className="font-mono font-extrabold text-xs sm:text-sm text-slate-900 dark:text-slate-100 tabular-nums block">
                                  {formatMoney(lineNet, currency)}
                                </span>
                                {lineDiscAmt > 0 && (
                                  <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400 tabular-nums block">
                                    -{formatMoney(lineDiscAmt, currency)}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => onRemoveFromCart(lineKey)}
                                aria-label={`Remove ${item.name}`}
                                className="w-8 h-8 sm:w-7 sm:h-7 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {canSwitchUnits && onSwitchCartItemUnit && (
                            <div className="flex items-center gap-1 pt-0.5">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                                Unit
                              </span>
                              {(['box', 'strip', 'loose'] as const).map((u) => {
                                const isActiveUnit = activeSellingUnit === u;
                                return (
                                  <button
                                    key={u}
                                    type="button"
                                    onClick={() => onSwitchCartItemUnit(lineKey, u)}
                                    aria-label={`Sell ${item.name} as ${u}`}
                                    aria-pressed={isActiveUnit}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-colors cursor-pointer ${
                                      isActiveUnit
                                        ? 'bg-emerald-700 text-white shadow-xs'
                                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-500'
                                    }`}
                                  >
                                    {u === 'box' ? 'Box' : u === 'strip' ? 'Strip' : 'Loose'}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0 mr-0.5">Qty</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextQty = stepCartQty(item.qty, -1, maxInUnit);
                                  setQtyDrafts((prev) => ({ ...prev, [lineKey]: String(nextQty) }));
                                  onUpdateCartQty(lineKey, nextQty);
                                }}
                                aria-label={`Decrease quantity for ${item.name}`}
                                className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Quantity for ${item.name}`}
                                value={qtyDisplayValue}
                                onFocus={() => setFocusedQtyId(lineKey)}
                                onChange={(e) => {
                                  const parsed = parseManualQtyDraft(e.target.value, maxInUnit);
                                  setQtyDrafts((prev) => ({ ...prev, [lineKey]: parsed.draft }));
                                  if (parsed.numericQty !== null) {
                                    onUpdateCartQty(lineKey, parsed.numericQty);
                                  }
                                }}
                                onBlur={() => {
                                  setFocusedQtyId((curr) => (curr === lineKey ? null : curr));
                                  const currentDraft = qtyDrafts[lineKey];
                                  const parsed = parseManualQtyDraft(currentDraft ?? '', maxInUnit);
                                  if (parsed.numericQty === null) {
                                    setQtyDrafts((prev) => ({
                                      ...prev,
                                      [lineKey]: String(item.qty || 1),
                                    }));
                                  } else {
                                    setQtyDrafts((prev) => ({
                                      ...prev,
                                      [lineKey]: String(parsed.numericQty),
                                    }));
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-14 sm:w-16 h-9 sm:h-8 px-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-center font-mono text-xs font-extrabold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextQty = stepCartQty(item.qty, 1, maxInUnit);
                                  setQtyDrafts((prev) => ({ ...prev, [lineKey]: String(nextQty) }));
                                  if (item.qty >= maxInUnit) {
                                    onUpdateCartQty(lineKey, item.qty + 1);
                                  } else {
                                    onUpdateCartQty(lineKey, nextQty);
                                  }
                                }}
                                aria-label={`Increase quantity for ${item.name}`}
                                className="w-9 h-9 sm:w-8 sm:h-8 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setQtyModalItem(item);
                                  setQtyModalVal(String(item.qty));
                                  onQtyModalOpenChange?.(true);
                                }}
                                title="Quick Quantity Keypad"
                                aria-label={`Quick quantity keypad for ${item.name}`}
                                className="h-9 sm:h-8 px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold shrink-0 cursor-pointer"
                              >
                                10+
                              </button>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap shrink-0 max-w-full">
                              {profile.showBonusQty &&
                                item.itemType !== 'service' &&
                                onUpdateCartBonusQty && (
                                  <div className="flex items-center gap-1 shrink-0">
                                    <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-0.5 shrink-0">
                                      <Gift className="w-3 h-3" />
                                      <span>Free</span>
                                    </span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      aria-label={`Free bonus quantity for ${item.name}`}
                                      value={bonusQty || ''}
                                      placeholder="0"
                                      onChange={(e) => {
                                        const v = Math.max(0, parseFloat(e.target.value) || 0);
                                        onUpdateCartBonusQty(lineKey, v);
                                      }}
                                      className="w-12 h-9 sm:h-8 px-1.5 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 text-center font-mono text-xs font-bold text-indigo-800 dark:text-indigo-200 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-600"
                                    />
                                  </div>
                                )}

                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">Disc%</span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={`Discount percent for ${item.name}`}
                                  value={discDisplayValue}
                                  onFocus={() => setFocusedDiscId(lineKey)}
                                  onChange={(e) => {
                                    const cleaned = e.target.value.replace(/[^\d.]/g, '');
                                    setDiscDrafts((prev) => ({ ...prev, [lineKey]: cleaned }));
                                    if (cleaned === '' || cleaned === '.') {
                                      setDiscAmtDrafts((prev) => ({ ...prev, [lineKey]: '0' }));
                                      onUpdateCartDisc(lineKey, 0);
                                    } else {
                                      const v = parseFloat(cleaned);
                                      if (!Number.isNaN(v)) {
                                        const clampedPct = Math.min(100, Math.max(0, v));
                                        const nextAmt = computeLineDiscountAmount(item.price, item.qty, clampedPct);
                                        setDiscAmtDrafts((prev) => ({
                                          ...prev,
                                          [lineKey]: nextAmt > 0 ? String(nextAmt) : '0',
                                        }));
                                        onUpdateCartDisc(lineKey, clampedPct);
                                      }
                                    }
                                  }}
                                  onBlur={() => {
                                    setFocusedDiscId((curr) => (curr === lineKey ? null : curr));
                                    const roundedPct =
                                      Math.round(((Number(item.discPct) || 0) + Number.EPSILON) * 100) / 100;
                                    setDiscDrafts((prev) => ({
                                      ...prev,
                                      [lineKey]: String(roundedPct),
                                    }));
                                  }}
                                  className="w-12 sm:w-14 h-9 sm:h-8 px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                />
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                                  {currShortLabel}
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  aria-label={`Discount amount in ${currShortLabel} for ${item.name}`}
                                  value={discAmtDisplayValue}
                                  onFocus={() => setFocusedDiscAmtId(lineKey)}
                                  onChange={(e) => {
                                    const cleaned = e.target.value.replace(/[^\d.]/g, '');
                                    setDiscAmtDrafts((prev) => ({ ...prev, [lineKey]: cleaned }));
                                    if (cleaned === '' || cleaned === '.') {
                                      setDiscDrafts((prev) => ({ ...prev, [lineKey]: '0' }));
                                      onUpdateCartDisc(lineKey, 0);
                                    } else {
                                      const v = parseFloat(cleaned);
                                      if (!Number.isNaN(v)) {
                                        const clampedAmt = Math.min(lineGross, Math.max(0, v));
                                        const nextPct = computeDiscPctFromAmount(item.price, item.qty, clampedAmt);
                                        const displayPct =
                                          Math.round((nextPct + Number.EPSILON) * 100) / 100;
                                        setDiscDrafts((prev) => ({
                                          ...prev,
                                          [lineKey]: String(displayPct),
                                        }));
                                        onUpdateCartDisc(lineKey, nextPct);
                                      }
                                    }
                                  }}
                                  onBlur={() => {
                                    setFocusedDiscAmtId((curr) => (curr === lineKey ? null : curr));
                                    const syncedAmt = computeLineDiscountAmount(
                                      item.price,
                                      item.qty,
                                      item.discPct || 0
                                    );
                                    setDiscAmtDrafts((prev) => ({
                                      ...prev,
                                      [lineKey]: syncedAmt > 0 ? String(syncedAmt) : '0',
                                    }));
                                  }}
                                  className="w-16 sm:w-[70px] h-9 sm:h-8 px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible Adjustments: Discount, GST, Round-Off, Extra Charges, Delivery */}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdjustments((v) => !v)}
                  aria-expanded={showAdjustments}
                  className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100 truncate">
                      Discount, GST, Charges &amp; Delivery
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(overallDiscValue > 0 ||
                      gstRate > 0 ||
                      roundOffMode !== 'exact' ||
                      serviceFee > 0 ||
                      deliveryFee > 0) && (
                      <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                        {[
                          overallDiscValue > 0
                            ? `Disc ${overallDiscType === 'pct' ? `${overallDiscValue}%` : formatMoney(overallDiscValue, currency)}`
                            : '',
                          gstRate > 0 ? `GST ${gstRate}%` : '',
                          serviceFee > 0 ? `+${formatMoney(serviceFee, currency)}` : '',
                          deliveryFee > 0 ? `Del +${formatMoney(deliveryFee, currency)}` : '',
                          roundOffMode === 'keep'
                            ? 'Keep Change'
                            : roundOffMode === 'round5'
                            ? 'Rnd 5'
                            : roundOffMode === 'round10'
                            ? 'Rnd 10'
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    )}
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 dark:text-slate-400 transition-transform ${
                        showAdjustments ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </button>

                {showAdjustments && (
                  <div className="pt-2 space-y-2">
                    {/* Row 1: Overall Discount + GST Tax + Loose Change Round-Off */}
                    <div className="grid grid-cols-12 gap-1.5 items-start">
                      <div className="col-span-12 sm:col-span-3">
                        <label htmlFor="pos-overall-disc" className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Overall Discount
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            id="pos-overall-disc"
                            type="number"
                            step="any"
                            min="0"
                            value={overallDiscValue || ''}
                            onChange={(e) => onChangeOverallDiscValue(Math.max(0, parseFloat(e.target.value) || 0))}
                            placeholder="0"
                            className="w-full min-h-[32px] px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs font-bold tabular-nums"
                          />
                          <select
                            aria-label="Discount type"
                            value={overallDiscType}
                            onChange={(e) => onChangeOverallDiscType(e.target.value as 'rs' | 'pct')}
                            className="min-h-[32px] px-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-bold"
                          >
                            <option value="rs">{currency === 'USD' ? '$' : 'Rs'}</option>
                            <option value="pct">%</option>
                          </select>
                        </div>
                      </div>

                      <div className="col-span-12 sm:col-span-5">
                        <span className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          {invoiceType === 'non_gst' ? 'Non-GST Mode' : 'GST Tax'}
                        </span>
                        <div className="grid grid-cols-5 gap-1">
                          {invoiceType === 'non_gst' ? (
                            <span className="col-span-5 min-h-[32px] px-2 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center">
                              0% (Non-GST)
                            </span>
                          ) : (
                            effectiveTaxSlabs.map((rate) => (
                              <button
                                key={rate}
                                type="button"
                                onClick={() => onChangeGstRate(rate)}
                                className={`min-h-[32px] px-0.5 rounded-lg text-[10px] font-bold border cursor-pointer flex items-center justify-center ${
                                  gstRate === rate
                                    ? 'bg-slate-900 dark:bg-emerald-700 text-white border-slate-900 dark:border-emerald-700'
                                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                                }`}
                              >
                                {rate}%
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="col-span-12 sm:col-span-4">
                        <span className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">Round-Off</span>
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              ['exact', 'Exact'],
                              ['round5', 'Rnd 5'],
                              ['round10', 'Rnd 10'],
                              ['keep', 'Keep Chg'],
                            ] as const
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => onChangeRoundOffMode(mode)}
                              className={`min-h-[32px] px-1 rounded-lg text-[10px] font-bold border cursor-pointer flex items-center justify-center ${
                                roundOffMode === mode
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Row 2: Extra Charges & Delivery side-by-side cleanly */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                      <div className="sm:col-span-7 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/35 border border-indigo-200/80 dark:border-indigo-800/70 p-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-extrabold text-indigo-950 dark:text-indigo-200 truncate">
                            Extra Charges (100% Profit)
                          </span>
                          {serviceFee > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                onChangeServiceFee(0);
                                setTargetTotalInput('');
                              }}
                              className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline shrink-0 cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-1">
                          <input
                            id="pos-service-fee"
                            type="number"
                            step="any"
                            min="0"
                            aria-label="Extra Charge amount"
                            value={serviceFee || ''}
                            onChange={(e) => {
                              const val = Math.max(0, round2(parseFloat(e.target.value) || 0));
                              onChangeServiceFee(val);
                              setTargetTotalInput('');
                            }}
                            placeholder={`Fee (${currency === 'USD' ? '$' : 'Rs.'})`}
                            className="w-full min-h-[30px] px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs font-bold tabular-nums"
                          />
                          <input
                            id="pos-target-total"
                            type="number"
                            step="any"
                            min="0"
                            aria-label="Set Final Bill"
                            value={targetTotalInput}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setTargetTotalInput(raw);
                              const target = parseFloat(raw);
                              if (!Number.isNaN(target) && target > 0) {
                                if (roundOffMode !== 'exact') {
                                  onChangeRoundOffMode('exact');
                                }
                                const baseBeforeFee = round2(totals.taxable + totals.gstAmount + deliveryFee);
                                onChangeServiceFee(Math.max(0, round2(target - baseBeforeFee)));
                              } else if (raw === '') {
                                onChangeServiceFee(0);
                              }
                            }}
                            placeholder="Set Final Bill"
                            className="w-full min-h-[30px] px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs font-bold tabular-nums"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {[20, 30, 50, 100].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => {
                                onChangeServiceFee(round2((serviceFee || 0) + amt));
                                setTargetTotalInput('');
                              }}
                              className="px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 font-mono text-[10px] font-extrabold cursor-pointer"
                            >
                              +{amt}
                            </button>
                          ))}
                          <input
                            type="text"
                            aria-label="Service charge label"
                            value={serviceFeeNote}
                            onChange={(e) => onChangeServiceFeeNote(e.target.value)}
                            placeholder={profile.labels.serviceFeeDefaultNote}
                            className="flex-1 min-w-[70px] min-h-[26px] px-1.5 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-[10px] text-slate-800 dark:text-slate-100"
                          />
                        </div>
                      </div>

                      <div className="sm:col-span-5 rounded-xl bg-sky-50/70 dark:bg-sky-950/35 border border-sky-200/80 dark:border-sky-800/70 p-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="pos-delivery-fee" className="text-[10px] font-extrabold text-sky-950 dark:text-sky-200">
                            Delivery ({currency === 'USD' ? '$' : 'Rs.'})
                          </label>
                          {deliveryFee > 0 && (
                            <button
                              type="button"
                              onClick={() => onChangeDeliveryFee(0)}
                              className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>

                        <input
                          id="pos-delivery-fee"
                          type="number"
                          step="any"
                          min="0"
                          value={deliveryFee || ''}
                          onChange={(e) => {
                            const val = Math.max(0, round2(parseFloat(e.target.value) || 0));
                            onChangeDeliveryFee(val);
                          }}
                          placeholder="0"
                          className="w-full min-h-[30px] px-2 py-0.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs font-bold tabular-nums"
                        />

                        <div className="grid grid-cols-4 gap-1">
                          {[50, 100, 150, 200].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => onChangeDeliveryFee(round2((deliveryFee || 0) + amt))}
                              className="px-1 py-0.5 rounded-md bg-white dark:bg-slate-900 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200 font-mono text-[10px] font-extrabold cursor-pointer"
                            >
                              +{amt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* CHECKOUT: Pinned Totals Summary, Payment Mode & Checkout Buttons (always visible on desktop) */}
            <div className="p-2.5 sm:px-3 sm:py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-1.5 shrink-0 lg:max-h-[56%] lg:overflow-y-auto">
              <div className="rounded-xl bg-slate-900 dark:bg-gradient-to-br dark:from-[#122a24] dark:via-[#122223] dark:to-[#151e28] border border-transparent dark:border-emerald-700/45 text-white px-3 py-2 space-y-0.5 text-xs shadow-xs">
                <div className="flex justify-between text-slate-300 text-[11px]">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatMoney(totals.grossSubtotal, currency)}</span>
                </div>
                {totals.totalDiscount > 0 && (
                  <div className="flex justify-between text-emerald-300 text-[11px]">
                    <span>Total Discount</span>
                    <span className="font-mono tabular-nums">-{formatMoney(totals.totalDiscount, currency)}</span>
                  </div>
                )}
                {totals.gstAmount > 0 && (
                  <div className="flex justify-between text-slate-300 text-[11px]">
                    <span>GST ({gstRate}%)</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.gstAmount, currency)}</span>
                  </div>
                )}
                {totals.serviceFee > 0 && (
                  <div className="flex justify-between text-indigo-300 font-semibold text-[11px]">
                    <span className="truncate pr-2">{serviceFeeNote || profile.labels.serviceFeeDefaultNote}</span>
                    <span className="font-mono tabular-nums shrink-0">+{formatMoney(totals.serviceFee, currency)}</span>
                  </div>
                )}
                {totals.deliveryFee > 0 && (
                  <div className="flex justify-between text-sky-300 font-semibold text-[11px]">
                    <span>Delivery Charges</span>
                    <span className="font-mono tabular-nums shrink-0">+{formatMoney(totals.deliveryFee, currency)}</span>
                  </div>
                )}
                {totals.roundOff !== 0 && (
                  <div className="flex justify-between text-slate-300 text-[11px]">
                    <span>Round-Off</span>
                    <span className="font-mono tabular-nums">+{formatMoney(totals.roundOff, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-1 border-t border-slate-700">
                  <span className="text-xs font-extrabold">GRAND TOTAL</span>
                  <span className="font-mono text-base sm:text-lg font-extrabold text-emerald-400 tabular-nums">
                    {formatMoney(totals.grandTotal, currency)}
                  </span>
                </div>
                {!hideProfit && cart.length > 0 && (
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Est. Bachat (Profit)</span>
                    <span className="font-mono font-bold text-emerald-300 tabular-nums">
                      {formatMoney(totals.netProfit, currency)}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1">
                  <div className="grid grid-cols-5 gap-1 flex-1">
                    {(['Cash', 'Wallet', 'Bank', 'Card', 'Udhaar'] as const).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => onChangePaymentMethod(method)}
                        className={`min-h-[36px] sm:min-h-[32px] px-0.5 sm:px-1 rounded-lg text-[10px] sm:text-xs font-extrabold border cursor-pointer transition-colors truncate ${
                          paymentMethod === method
                            ? method === 'Udhaar'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {method}
                      </button>
                    ))}
                  </div>
                  {(sanitizePaymentQrImageUrl(paymentQrImageUrl) || paymentQrValue.trim()) && (
                    <button
                      type="button"
                      onClick={() => setShowPaymentQr((v) => !v)}
                      aria-expanded={showPaymentQr}
                      title="Toggle Payment QR Code"
                      className={`min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer ${
                        showPaymentQr
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>QR</span>
                    </button>
                  )}
                </div>

                {showPaymentQr && (sanitizePaymentQrImageUrl(paymentQrImageUrl) || paymentQrValue.trim()) && (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5 flex items-center gap-3">
                    {sanitizePaymentQrImageUrl(paymentQrImageUrl) ? (
                      <img
                        src={sanitizePaymentQrImageUrl(paymentQrImageUrl)}
                        alt={paymentQrLabel}
                        className="w-20 h-20 shrink-0 object-contain bg-white p-1 rounded border border-slate-200"
                      />
                    ) : (() => {
                      const matrix = generateDeterministicQrMatrix(
                        `${paymentQrValue.trim()}?amt=${totals.grandTotal}`,
                        21
                      );
                      return (
                        <svg
                          viewBox={`0 0 ${matrix.length} ${matrix.length}`}
                          className="w-16 h-16 shrink-0 bg-white p-1 rounded border border-slate-200"
                          shapeRendering="crispEdges"
                        >
                          {matrix.map((row, r) =>
                            row.map((cell, c) =>
                              cell ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" /> : null
                            )
                          )}
                        </svg>
                      );
                    })()}
                    <div className="min-w-0 flex-1 text-[11px]">
                      <div className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {paymentQrLabel}
                      </div>
                      {paymentQrValue.trim() && (
                        <div className="font-mono text-slate-500 dark:text-slate-400 truncate">
                          {paymentQrValue}
                        </div>
                      )}
                      <div className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        Pay: {formatMoney(totals.grandTotal, currency)}
                      </div>
                    </div>
                  </div>
                )}

                {(paymentMethod === 'Wallet' || paymentMethod === 'Bank' || paymentMethod === 'Card') && (
                  <div className="rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="pos-bank-account"
                        className="text-[11px] font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-1"
                      >
                        <Landmark className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span>Receive Into Business Account</span>
                      </label>
                      {canViewSales && onJumpToSales && (
                        <button
                          type="button"
                          onClick={() => onJumpToSales('accounting')}
                          className="text-[10px] font-bold text-emerald-800 dark:text-emerald-300 underline hover:no-underline cursor-pointer"
                        >
                          {bankAccounts.length > 0 ? 'Manage Accounts' : '+ Add Wallet / Bank'}
                        </button>
                      )}
                    </div>
                    {bankAccounts.length > 0 ? (
                      <select
                        id="pos-bank-account"
                        value={selectedBankAccountId}
                        onChange={(e) => onChangeSelectedBankAccountId?.(e.target.value)}
                        className="w-full min-h-[34px] sm:min-h-[30px] px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      >
                        <option value="">Not linked to any Business account</option>
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName}
                            {b.accountTitle ? ` · ${b.accountTitle}` : ''} ({formatMoney(b.currentBalance, currency)})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-[11px] text-emerald-800 dark:text-emerald-300 leading-snug">
                        Add EasyPaisa, JazzCash, or Bank accounts in Business → Cash, Bank &amp; Loans so received payments auto-appear there.
                      </p>
                    )}
                  </div>
                )}

                {(paymentMethod === 'Cash' || paymentMethod === 'Udhaar') && (
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 space-y-1">
                    {paymentMethod === 'Udhaar' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pb-1.5 border-b border-amber-200/70 dark:border-amber-800/60">
                        <div>
                          <label
                            htmlFor="pos-udhaar-customer-name"
                            className="block text-[10px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300 mb-0.5"
                          >
                            Khata Customer Name *
                          </label>
                          <input
                            id="pos-udhaar-customer-name"
                            type="text"
                            list="pos-customers-list"
                            value={customerName}
                            onChange={(e) => handleCustomerNameChange(e.target.value)}
                            placeholder="Type customer name..."
                            className="w-full min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/30 text-xs font-bold text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="pos-udhaar-customer-phone"
                            className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-0.5"
                          >
                            Customer Phone (Optional)
                          </label>
                          <input
                            id="pos-udhaar-customer-phone"
                            type="text"
                            value={customerPhone}
                            onChange={(e) => onChangeCustomerPhone(e.target.value)}
                            placeholder="03XX-XXXXXXX"
                            className="w-full min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-800 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <label htmlFor="pos-cash-tendered" className="text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0">
                          {paymentMethod === 'Udhaar' ? 'Paid Now' : 'Cash Tendered'}
                        </label>
                        <input
                          ref={cashInputRef}
                          id="pos-cash-tendered"
                          type="number"
                          step="any"
                          min="0"
                          value={cashTendered}
                          onChange={(e) => onChangeCashTendered(e.target.value)}
                          placeholder={paymentMethod === 'Udhaar' ? '0' : String(totals.grandTotal)}
                          className="w-24 min-h-[32px] sm:min-h-[28px] px-2 py-0.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-right font-mono text-xs font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                      <div className="text-[11px] flex items-center gap-1.5 ml-auto">
                        {paymentMethod === 'Udhaar' ? (
                          <>
                            <span className="font-bold text-amber-800 dark:text-amber-300">Khata Due:</span>
                            <span className="font-mono font-extrabold text-amber-800 dark:text-amber-300 tabular-nums">
                              {formatMoney(udhaarPendingAfterPay, currency)}
                            </span>
                          </>
                        ) : cashShortfall > 0 ? (
                          <>
                            <span className="font-bold text-amber-700 dark:text-amber-300">Short:</span>
                            <span className="font-mono font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                              {formatMoney(cashShortfall, currency)}
                            </span>
                          </>
                        ) : holdChangeAsCredit && cashChange > 0.009 ? (
                          <>
                            <span className="font-bold text-indigo-700 dark:text-indigo-300">Left to Give:</span>
                            <span className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                              {formatMoney(cashChange, currency)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="font-bold text-slate-600 dark:text-slate-300">Change:</span>
                            <span className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                              {formatMoney(cashChange, currency)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-5 gap-1">
                      <button
                        type="button"
                        onClick={() => onChangeCashTendered(String(totals.grandTotal))}
                        className="min-h-[28px] sm:min-h-[26px] px-1 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10px] font-bold cursor-pointer"
                      >
                        Exact
                      </button>
                      {[100, 500, 1000, 5000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => onChangeCashTendered(String(amt))}
                          className="min-h-[28px] sm:min-h-[26px] px-1 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10px] font-mono font-bold cursor-pointer"
                        >
                          {amt}
                        </button>
                      ))}
                    </div>

                    {paymentMethod === 'Udhaar' && tenderedNum > 0.009 && bankAccounts.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <label
                          htmlFor="pos-udhaar-paid-account"
                          className="text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0"
                        >
                          Paid Now Account:
                        </label>
                        <select
                          id="pos-udhaar-paid-account"
                          value={selectedBankAccountId}
                          onChange={(e) => onChangeSelectedBankAccountId?.(e.target.value)}
                          className="flex-1 min-w-[160px] min-h-[30px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-900 dark:text-slate-100"
                        >
                          <option value="">Cash Counter (Drawer)</option>
                          {bankAccounts.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.bankName} ({formatMoney(b.currentBalance, currency)})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {paymentMethod === 'Cash' && cashShortfall > 0.009 && (
                      <button
                        type="button"
                        onClick={() => onChangePaymentMethod('Udhaar')}
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-extrabold cursor-pointer"
                      >
                        Record Partial Pay ({formatMoney(tenderedNum, currency)}) · Remaining{' '}
                        {formatMoney(cashShortfall, currency)} to Udhaar
                      </button>
                    )}

                    {paymentMethod === 'Cash' && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          disabled={cart.length === 0}
                          onClick={handleKeepChange}
                          title="Enter the bill or cash amount above and click Keep Change to auto-adjust the grand total"
                          className={`flex-1 min-h-[32px] sm:min-h-[28px] px-2.5 rounded-lg border text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                            keepChangePreview.applied && keepChangePreview.direction === 'keep_change'
                              ? 'bg-emerald-700 hover:bg-emerald-800 text-white border-emerald-700 shadow-xs'
                              : keepChangePreview.applied && keepChangePreview.direction === 'discount'
                              ? 'bg-indigo-700 hover:bg-indigo-800 text-white border-indigo-700 shadow-xs'
                              : keepChangePreview.applied && keepChangePreview.direction === 'ceil'
                              ? 'bg-teal-700 hover:bg-teal-800 text-white border-teal-700 shadow-xs'
                              : 'bg-emerald-50/80 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200 border-emerald-300/80 dark:border-emerald-700/70'
                          }`}
                        >
                          <Coins className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {keepChangePreview.applied
                              ? keepChangePreview.delta > 0
                                ? `Keep Change (+${formatMoney(keepChangePreview.delta, currency)})`
                                : `Keep Change (-${formatMoney(Math.abs(keepChangePreview.delta), currency)})`
                              : 'Keep Change'}
                          </span>
                        </button>
                        {cashChange > 0.009 && (
                          <button
                            type="button"
                            aria-pressed={holdChangeAsCredit}
                            onClick={() => setHoldChangeAsCredit((v) => !v)}
                            className={`min-h-[32px] sm:min-h-[28px] px-2.5 rounded-lg border text-[11px] font-extrabold cursor-pointer transition-colors ${
                              holdChangeAsCredit
                                ? 'bg-indigo-700 hover:bg-indigo-800 text-white border-indigo-700 shadow-xs'
                                : 'bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 border-indigo-300 dark:border-indigo-700'
                            }`}
                          >
                            {holdChangeAsCredit
                              ? `Holding ${formatMoney(cashChange, currency)} (Left to Give)`
                              : `Hold Change (Left to Give ${formatMoney(cashChange, currency)})`}
                          </button>
                        )}
                        {keepChangeUndo && (
                          <button
                            type="button"
                            onClick={handleUndoKeepChange}
                            aria-label="Undo Keep Change"
                            className="min-h-[32px] sm:min-h-[28px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Checkout Action Buttons */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={cart.length === 0}
                    onClick={onHoldBill}
                    className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Hold Bill</span>
                  </button>
                  <button
                    type="button"
                    disabled={cart.length === 0}
                    onClick={() => onCompleteSale(false, { holdChangeAsCredit })}
                    className="min-h-[40px] sm:min-h-[36px] px-2.5 rounded-xl bg-yellow-400 hover:bg-yellow-500 dark:bg-yellow-400 dark:hover:bg-yellow-300 border border-yellow-500/70 dark:border-yellow-300/60 disabled:opacity-50 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span>{editingInvoiceId ? 'Update Bill' : 'Save Bill'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={cart.length === 0}
                    onClick={() => onCompleteSale(true, { holdChangeAsCredit })}
                    className="col-span-2 sm:col-span-1 min-h-[42px] sm:min-h-[36px] px-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 shrink-0" />
                    <span>{editingInvoiceId ? 'Update & PDF' : 'Save & PDF'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Slim Sticky Mobile Checkout Bar when browsing Catalog */}
      {mobilePane === 'catalog' && cart.length > 0 && (
        <div className="lg:hidden fixed bottom-[calc(64px+env(safe-area-inset-bottom,0px))] inset-x-3 z-30 bg-slate-900 dark:bg-slate-950 border border-slate-700/80 dark:border-slate-800 text-white rounded-2xl px-4 py-2.5 shadow-xl flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-300 font-medium">
              {cart.length} {cart.length === 1 ? 'item' : 'items'} in bill
            </div>
            <div className="font-mono font-extrabold text-sm text-emerald-400 tabular-nums">
              {formatMoney(totals.grandTotal, currency)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobilePane('bill')}
            className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>View Bill</span>
          </button>
        </div>
      )}
      {/* Quick 1-Tap Cart Quantity Keypad Modal */}
      {qtyModalItem && (() => {
        const modalLineKey = getCartLineKey(qtyModalItem);
        const modalMult = Math.max(0.01, Number(qtyModalItem.unitMultiplier) || 1);
        const modalRemainingBase = getRemainingBaseStockForCartLine(cart, qtyModalItem);
        const modalBonus = Math.max(0, Number(qtyModalItem.bonusQty) || 0);
        const maxInModalUnit =
          qtyModalItem.itemType === 'service'
            ? 99999
            : Math.max(
                0.01,
                Math.round(((modalRemainingBase / modalMult - modalBonus) + Number.EPSILON) * 1000) / 1000
              );

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="w-full sm:max-w-xs bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">{qtyModalItem.name}</h3>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {qtyModalItem.itemType === 'service'
                      ? 'Service Item (Unlimited Quantity)'
                      : `Max available: ${maxInModalUnit}`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeQtyModal}
                  aria-label="Close quantity keypad"
                  className="w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  max={maxInModalUnit}
                  value={qtyModalVal}
                  onChange={(e) => setQtyModalVal(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-center font-mono text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums"
                />
                <div className="grid grid-cols-4 gap-1.5">
                  {[0.5, 1, 2, 5, 10, 20, 30, 50].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        const clamped = Math.min(maxInModalUnit, preset);
                        onUpdateCartQty(modalLineKey, clamped);
                        closeQtyModal();
                      }}
                      className="min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 hover:text-emerald-900 dark:hover:text-emerald-300 text-slate-900 dark:text-slate-100 font-mono text-xs font-extrabold cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseFloat(qtyModalVal);
                    if (!Number.isNaN(parsed) && parsed > 0) {
                      onUpdateCartQty(modalLineKey, Math.min(maxInModalUnit, parsed));
                    }
                    closeQtyModal();
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer"
                >
                  Apply Quantity
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Quick Daily Sale Pop-up & 1-Click Direct Shortcut inside POS */}
      {canViewSales && onJumpToSales && (
        <div
          ref={quickSaleRef}
          className={`fixed z-30 right-3 lg:right-auto lg:left-[256px] xl:left-[272px] transition-all ${
            mobilePane === 'bill'
              ? quickSalePopupOpen
                ? 'top-[146px] lg:top-auto lg:bottom-4'
                : 'hidden lg:block lg:bottom-4'
              : cart.length > 0
              ? 'hidden lg:block lg:bottom-4'
              : 'bottom-[calc(70px+env(safe-area-inset-bottom,0px))] lg:bottom-4'
          }`}
        >
          {quickSalePopupOpen && (
            <div
              role="dialog"
              aria-label="Today's Sale Quick View"
              className="mb-2.5 w-[calc(100vw-24px)] max-w-[340px] sm:w-[340px] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
            >
              {/* Pop-up Header */}
              <div className="px-3.5 py-2.5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-emerald-600 flex items-center justify-center shrink-0">
                    <BarChart3 className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold leading-tight truncate">Today&apos;s Live Sale</div>
                    <div className="text-[10px] text-slate-300 font-medium">
                      {new Date().toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      })}
                      {' · '}
                      {todaySalesSummary.activeSales.length}{' '}
                      {todaySalesSummary.activeSales.length === 1 ? 'bill' : 'bills'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickSalePopupOpen(false)}
                  aria-label="Close quick sale popup"
                  className="w-7 h-7 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Pop-up Body */}
              <div className="p-3 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Today&apos;s Sale
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums truncate">
                      {formatMoney(todaySalesSummary.totalSales, currency)}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/70">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      Net Profit
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums truncate">
                      {hideProfit ? '••••••' : formatMoney(todaySalesSummary.totalProfit, currency)}
                    </div>
                  </div>
                </div>

                {/* Compact Breakdown Row (Cash + Bank + Udhaar) */}
                <div className="grid grid-cols-2 gap-1.5 text-center">
                  <div className="px-2 py-1.5 rounded-lg bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40">
                    <div className="text-[9px] font-bold uppercase text-emerald-700 dark:text-emerald-400">Cash</div>
                    <div className="font-mono text-[11px] font-extrabold text-slate-900 dark:text-slate-100 tabular-nums truncate">
                      {formatMoney(todaySalesSummary.totalCashReceived, currency)}
                    </div>
                  </div>
                  <div className="px-2 py-1.5 rounded-lg bg-sky-50/50 dark:bg-sky-950/25 border border-sky-100 dark:border-sky-900/50">
                    <div className="text-[9px] font-bold uppercase text-sky-700 dark:text-sky-400">Bank / Wallet</div>
                    <div className="font-mono text-[11px] font-extrabold text-sky-800 dark:text-sky-300 tabular-nums truncate">
                      {formatMoney(todaySalesSummary.totalBankReceived, currency)}
                    </div>
                  </div>
                  <div className="px-2 py-1.5 rounded-lg bg-emerald-50/50 dark:bg-emerald-950/25 border border-emerald-100 dark:border-emerald-900/50">
                    <div className="text-[9px] font-bold uppercase text-emerald-700 dark:text-emerald-400">Udhaar Recv</div>
                    <div className="font-mono text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums truncate">
                      {formatMoney(todaySalesSummary.khataRecoveries, currency)}
                    </div>
                  </div>
                  <div className="px-2 py-1.5 rounded-lg bg-amber-50/60 dark:bg-amber-950/25 border border-amber-100 dark:border-amber-900/50">
                    <div className="text-[9px] font-bold uppercase text-amber-700 dark:text-amber-400">Pending Udh.</div>
                    <div className="font-mono text-[11px] font-extrabold text-amber-700 dark:text-amber-300 tabular-nums truncate">
                      {formatMoney(todaySalesSummary.udhaarPending, currency)}
                    </div>
                  </div>
                </div>

                {/* Recent Activity Today */}
                {todayRecentFeed.length > 0 ? (
                  <div className="space-y-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Latest Today
                    </div>
                    <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
                      {todayRecentFeed.map((row) => (
                        <div
                          key={row.id}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-slate-50/80 dark:bg-slate-800/50 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-800 dark:text-slate-100 truncate flex items-center gap-1">
                              {row.kind === 'recovery' && (
                                <ArrowDownLeft className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              )}
                              <span className="truncate">{row.title}</span>
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {row.timeLabel} · {row.subtitle}
                            </div>
                          </div>
                          <div
                            className={`font-mono font-extrabold tabular-nums shrink-0 ${
                              row.kind === 'recovery'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : row.isPendingUdhaar
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {row.kind === 'recovery' ? '+' : ''}
                            {formatMoney(row.amount, currency)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-2 text-[11px] font-medium text-slate-400 dark:text-slate-500 border-t border-slate-100 dark:border-slate-800">
                    No sales recorded yet today.
                  </div>
                )}

                {/* Direct 1-Click Shortcut Actions */}
                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSalePopupOpen(false);
                      onJumpToSales('invoices');
                    }}
                    className="flex-1 min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <span>Open Daily Sales</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  {onQuickOpenDailyReportPdf && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSalePopupOpen(false);
                        onQuickOpenDailyReportPdf();
                      }}
                      title="Print / Download Today's 80mm Sales PDF"
                      className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span>PDF</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Compact Floating Trigger Bar (hidden on mobile Current Bill where inline sticky strip is used) */}
          <div className={`items-center justify-end lg:justify-start ${mobilePane === 'bill' ? 'hidden lg:flex' : 'flex'}`}>
            <div className="inline-flex items-center rounded-2xl bg-slate-900 dark:bg-emerald-950 text-white shadow-xl border border-slate-700/80 dark:border-emerald-700/70 overflow-hidden">
              <button
                type="button"
                onClick={() => setQuickSalePopupOpen((prev) => !prev)}
                aria-expanded={quickSalePopupOpen}
                aria-label="Toggle Today's Sale quick popup"
                className="min-h-[40px] pl-3 pr-2.5 py-1.5 flex items-center gap-2 hover:bg-slate-800 dark:hover:bg-emerald-900/80 transition-colors cursor-pointer"
              >
                <span className="w-6 h-6 rounded-lg bg-emerald-600 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-3.5 h-3.5 text-white" />
                </span>
                <span className="text-left leading-tight">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                    Today&apos;s Sale
                  </span>
                  <span className="block font-mono text-xs font-extrabold tabular-nums">
                    {formatMoney(todaySalesSummary.totalSales, currency)}
                  </span>
                </span>
                {quickSalePopupOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickSalePopupOpen(false);
                  onJumpToSales('invoices');
                }}
                title="Direct shortcut to Daily Sales"
                aria-label="Direct shortcut to Daily Sales"
                className="min-h-[40px] px-2.5 border-l border-slate-700/80 dark:border-emerald-800/80 bg-emerald-700 hover:bg-emerald-600 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
      <PharmacyUnitSelectorModal
        open={Boolean(pharmacyUnitModalMed)}
        medicine={pharmacyUnitModalMed}
        currency={currency}
        alreadyInCartBaseUnits={
          pharmacyUnitModalMed
            ? Math.round(
                (cart
                  .filter((c) => c.medId === pharmacyUnitModalMed.id)
                  .reduce((sum, c) => sum + getTotalStockDeductionForCartItem(c), 0) +
                  Number.EPSILON) *
                  1000
              ) / 1000
            : 0
        }
        onClose={() => setPharmacyUnitModalMed(null)}
        onAddToCartWithUnit={(med, sellingUnit, qty, unitPrice, unitCost, unitMultiplier) => {
          if (onAddToCartWithUnit) {
            onAddToCartWithUnit(med, sellingUnit, qty, unitPrice, unitCost, unitMultiplier);
          } else {
            onAddToCart(med, qty);
          }
        }}
      />
    </div>
  );
};
