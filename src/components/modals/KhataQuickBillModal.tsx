import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  FilePlus2,
  Landmark,
  Layers,
  Minus,
  Package,
  PackagePlus,
  Pill,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BankAccount,
  BusinessType,
  CartItem,
  CurrencyCode,
  GroupedKhataAccount,
  KhataPayment,
  Medicine,
  Sale,
} from '../../types/pos';
import {
  computeCartTotals,
  formatMoney,
  generateNextInvoiceId,
  getExpiryStatus,
  getSaleCheckoutPaidAmount,
  round2,
  roundQty,
  type DirectKhataBillLineInput,
  type KhataBillPaymentMode,
} from '../../utils/posLogic';
import { getBusinessProfile } from '../../utils/businessProfiles';

function toLocalDateTimeInput(d: Date): string {
  if (Number.isNaN(d.getTime())) return toLocalDateTimeInput(new Date());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface SaveKhataQuickBillParams {
  account: GroupedKhataAccount;
  editingSaleId?: string | null;
  customBillNumber?: string;
  items: DirectKhataBillLineInput[];
  overallDiscountRs: number;
  overallDiscountType: 'rs' | 'pct';
  gstRate: number;
  billPaymentMode: KhataBillPaymentMode;
  bankAccountId?: string;
  bankAccountName?: string;
  paidNow: number;
  note: string;
  dateIso: string;
  targetSaleId?: string | null;
  importedFromPosCart?: boolean;
}

export interface QuickNewInventoryItemInput {
  name: string;
  price: number;
  stock: number;
  isService: boolean;
}

interface KhataQuickBillModalProps {
  open: boolean;
  businessType?: BusinessType;
  account: GroupedKhataAccount | null;
  medicines: Medicine[];
  allSales?: Sale[];
  khataPayments?: KhataPayment[];
  bankAccounts?: BankAccount[];
  currency: CurrencyCode;
  initialMode?: 'new' | 'append';
  initialTargetSaleId?: string | null;
  editingSale?: Sale | null;
  posCart?: CartItem[];
  posCartGrandTotal?: number;
  autoImportPosCart?: boolean;
  onClose: () => void;
  onSaveBill: (params: SaveKhataQuickBillParams) => void;
  onCreateInventoryItem?: (item: QuickNewInventoryItemInput) => Medicine | null;
}

interface DraftLine extends DirectKhataBillLineInput {
  lineKey: string;
  maxStock: number;
}

export const KhataQuickBillModal: React.FC<KhataQuickBillModalProps> = ({
  open,
  businessType = 'pharmacy',
  account,
  medicines,
  allSales = [],
  khataPayments = [],
  bankAccounts = [],
  currency,
  initialMode = 'new',
  initialTargetSaleId = null,
  editingSale = null,
  posCart = [],
  posCartGrandTotal = 0,
  autoImportPosCart = false,
  onClose,
  onSaveBill,
  onCreateInventoryItem,
}) => {
  const profile = getBusinessProfile(businessType);
  const servicePresets = profile.serviceChargePresets;
  const StockItemIcon =
    profile.id === 'pharmacy'
      ? Pill
      : profile.id === 'retail_shop'
      ? ShoppingBag
      : Package;
  const [billMode, setBillMode] = useState<'new' | 'append'>('new');
  const [targetSaleId, setTargetSaleId] = useState<string>('');
  const [importedPosCart, setImportedPosCart] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [showNewItemForm, setShowNewItemForm] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemIsService, setNewItemIsService] = useState(false);
  const [newItemStock, setNewItemStock] = useState('10');

  const [billNumberInput, setBillNumberInput] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [discountType, setDiscountType] = useState<'rs' | 'pct'>('pct');
  const [gstRateInput, setGstRateInput] = useState('');
  const [paymentMode, setPaymentMode] = useState<KhataBillPaymentMode>('Unpaid');
  const [selectedBankId, setSelectedBankId] = useState('');
  const [paidNowInput, setPaidNowInput] = useState('');
  const [note, setNote] = useState('');
  const [dateInput, setDateInput] = useState(() => toLocalDateTimeInput(new Date()));
  const [initialDateInput, setInitialDateInput] = useState(() => toLocalDateTimeInput(new Date()));
  const [error, setError] = useState('');

  const customPriceRef = useRef<HTMLInputElement>(null);
  const serviceSeqRef = useRef(1);
  const paidManuallyEditedRef = useRef(false);

  const isEditMode = Boolean(editingSale);

  const defaultBankId = useMemo(() => {
    const def = bankAccounts.find((b) => b.isDefault) || bankAccounts[0];
    return def?.id || '';
  }, [bankAccounts]);

  const editableBills = useMemo(() => {
    if (!account) return [];
    return (account.bills || []).filter((b) => b.status !== 'Voided');
  }, [account]);

  const origQtyByMedIdInEditing = useMemo(() => {
    const map = new Map<string, number>();
    if (!editingSale) return map;
    for (const it of editingSale.items || []) {
      if (it.itemType === 'service') continue;
      map.set(
        it.medId,
        roundQty((map.get(it.medId) || 0) + (Number(it.qty) || 0) + (Number(it.bonusQty) || 0))
      );
    }
    return map;
  }, [editingSale]);

  const buildLinesFromPosCart = (cartItems: CartItem[]): DraftLine[] => {
    const now = Date.now();
    return cartItems.map((c, idx) => {
      const isService = c.itemType === 'service';
      const liveMed = !isService ? medicines.find((m) => m.id === c.medId) : undefined;
      return {
        lineKey: `POS-${c.medId}-${now}-${idx}`,
        medId: c.medId,
        name: c.name,
        batch: c.batch || (isService ? 'SERVICE' : ''),
        cost: round2(Number(c.cost) || 0),
        price: round2(Number(c.price) || 0),
        qty: roundQty(Math.max(0.01, Number(c.qty) || 1)),
        discPct: Math.min(100, Math.max(0, Number(c.discPct) || 0)),
        rx: Boolean(c.rx),
        ...(isService ? { itemType: 'service' as const } : {}),
        maxStock: isService
          ? 999999
          : liveMed
          ? Number(liveMed.stock) || 0
          : Number(c.maxStock) || 999999,
      };
    });
  };

  useEffect(() => {
    if (!open || !account) return;
    setPickerOpen(false);
    setPickerSearch('');
    setShowNewItemForm(false);
    setNewItemName('');
    setNewItemPrice('');
    setNewItemIsService(false);
    setNewItemStock('10');
    setCustomName('');
    setCustomPrice('');
    setError('');

    if (editingSale) {
      setBillMode('new');
      setTargetSaleId('');
      setImportedPosCart(false);
      setBillNumberInput(editingSale.id);

      const editLines: DraftLine[] = (editingSale.items || []).map((it, idx) => {
        const isService = it.itemType === 'service';
        const liveMed = !isService ? medicines.find((m) => m.id === it.medId) : undefined;
        const origQty = (editingSale.items || [])
          .filter((row) => row.medId === it.medId)
          .reduce((sum, row) => sum + (Number(row.qty) || 0) + (Number(row.bonusQty) || 0), 0);
        return {
          lineKey: `EDIT-${it.medId}-${idx}`,
          medId: it.medId,
          name: it.name,
          batch: it.batch || (isService ? 'SERVICE' : ''),
          cost: round2(Number(it.cost) || 0),
          price: round2(Number(it.price) || 0),
          qty: roundQty(Math.max(0.01, Number(it.qty) || 1)),
          discPct: Math.min(100, Math.max(0, Number(it.discPct) || 0)),
          rx: Boolean(it.rx),
          ...(isService ? { itemType: 'service' as const } : {}),
          maxStock: isService
            ? 999999
            : liveMed
            ? roundQty((Number(liveMed.stock) || 0) + origQty)
            : 999999,
        };
      });
      setLines(editLines);

      const itemDiscSum = round2(
        editLines.reduce((sum, l) => {
          const lineGross = l.price * l.qty;
          return sum + lineGross * (Math.min(100, Math.max(0, l.discPct || 0)) / 100);
        }, 0)
      );
      const extraDiscRs = Math.max(0, round2((Number(editingSale.totalDiscount) || 0) - itemDiscSum));
      setDiscountType('rs');
      setDiscountInput(extraDiscRs > 0.009 ? String(extraDiscRs) : '');
      setGstRateInput(Number(editingSale.gstRate) > 0 ? String(editingSale.gstRate) : '');

      const checkoutPaidVal = getSaleCheckoutPaidAmount(editingSale, khataPayments);
      const hasBank =
        editingSale.paymentMethod === 'Bank' ||
        Boolean(editingSale.bankAccountId) ||
        editingSale.paymentLog?.some(
          (l) => !String(l.id || '').startsWith('KP-') && l.method === 'Bank'
        );
      const resolvedMode: KhataBillPaymentMode =
        hasBank && checkoutPaidVal > 0.009
          ? 'Online'
          : checkoutPaidVal >= round2(Number(editingSale.grandTotal) || 0) - 0.01 &&
            editingSale.paymentMethod === 'Cash'
          ? 'Cash'
          : checkoutPaidVal > 0.009 && editingSale.paymentMethod !== 'Udhaar'
          ? 'Cash'
          : 'Unpaid';

      setPaymentMode(resolvedMode);
      setSelectedBankId(editingSale.bankAccountId || defaultBankId);
      setPaidNowInput(checkoutPaidVal > 0.009 ? String(checkoutPaidVal) : '');
      paidManuallyEditedRef.current =
        resolvedMode === 'Unpaid'
          ? checkoutPaidVal > 0.009
          : checkoutPaidVal < round2(Number(editingSale.grandTotal) || 0) - 0.01;
      setNote(editingSale.notes || '');

      const saleLocal = toLocalDateTimeInput(new Date(editingSale.date));
      setDateInput(saleLocal);
      setInitialDateInput(saleLocal);
      return;
    }

    const validBills = (account.bills || []).filter((b) => b.status !== 'Voided');
    const resolvedTarget =
      initialTargetSaleId && validBills.some((b) => b.id === initialTargetSaleId)
        ? initialTargetSaleId
        : validBills[0]?.id || '';
    const resolvedMode: 'new' | 'append' =
      initialMode === 'append' && resolvedTarget ? 'append' : 'new';

    setBillMode(resolvedMode);
    setTargetSaleId(resolvedTarget);
    setBillNumberInput(generateNextInvoiceId(allSales));
    if (autoImportPosCart && posCart.length > 0) {
      setLines(buildLinesFromPosCart(posCart));
      setImportedPosCart(true);
    } else {
      setLines([]);
      setImportedPosCart(false);
    }
    setDiscountType('pct');
    setDiscountInput('');
    setGstRateInput('');
    setPaymentMode('Unpaid');
    setSelectedBankId(defaultBankId);
    setPaidNowInput('');
    paidManuallyEditedRef.current = false;
    setNote('');
    const nowLocal = toLocalDateTimeInput(new Date());
    setDateInput(nowLocal);
    setInitialDateInput(nowLocal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, account?.key, editingSale?.id, initialMode, initialTargetSaleId, autoImportPosCart]);

  const selectedExistingBill = useMemo(
    () => (!isEditMode && billMode === 'append' ? editableBills.find((b) => b.id === targetSaleId) || null : null),
    [isEditMode, billMode, editableBills, targetSaleId]
  );

  // Full inventory list for the Add Items drawer (plus anything checked or editable in current edit)
  const pickerInventoryList = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const checkedMedIds = new Set(lines.map((l) => l.medId));
    return medicines
      .filter((m) => {
        const isService = m.itemType === 'service';
        const extraOrig = origQtyByMedIdInEditing.get(m.id) || 0;
        const effectiveStock = roundQty((Number(m.stock) || 0) + extraOrig);
        if (!isService && effectiveStock <= 0 && !checkedMedIds.has(m.id)) {
          return false;
        }
        if (!isService && getExpiryStatus(m.expiry).status === 'expired' && !checkedMedIds.has(m.id)) {
          return false;
        }
        if (!q) return true;
        return (
          (m.name || '').toLowerCase().includes(q) ||
          (m.generic || '').toLowerCase().includes(q) ||
          (m.batch || '').toLowerCase().includes(q) ||
          (m.barcode || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [medicines, pickerSearch, lines, origQtyByMedIdInEditing]);

  const pendingCustomLine = useMemo<DraftLine | null>(() => {
    const label = customName.trim();
    const amt = round2(parseFloat(customPrice) || 0);
    if (!label || amt <= 0) return null;
    return {
      lineKey: 'pending-custom',
      medId: 'SVC-PENDING',
      name: label,
      batch: 'SERVICE',
      cost: 0,
      price: amt,
      qty: 1,
      discPct: 0,
      rx: false,
      itemType: 'service',
      maxStock: 999999,
    };
  }, [customName, customPrice]);

  const effectiveLines = useMemo(
    () => (pendingCustomLine ? [...lines, pendingCustomLine] : lines),
    [lines, pendingCustomLine]
  );

  const discValue = Math.max(0, round2(parseFloat(discountInput) || 0));
  const gstRate =
    !isEditMode && billMode === 'append'
      ? 0
      : Math.max(0, Math.min(100, round2(parseFloat(gstRateInput) || 0)));

  const totals = useMemo(() => {
    const cartShape: CartItem[] = effectiveLines.map((l) => ({
      medId: l.medId,
      name: l.name,
      batch: l.batch,
      cost: l.cost,
      price: l.price,
      qty: l.qty,
      discPct: l.discPct || 0,
      rx: Boolean(l.rx),
      maxStock: l.maxStock,
      ...(l.itemType === 'service' ? { itemType: 'service' as const } : {}),
    }));
    return computeCartTotals({
      cart: cartShape,
      overallDiscValue: discValue,
      overallDiscType: !isEditMode && billMode === 'append' ? 'rs' : discountType,
      gstRate,
      roundOffMode: editingSale?.roundOffMode || 'exact',
      serviceFee: editingSale ? Number(editingSale.serviceFee) || 0 : 0,
      deliveryFee: editingSale ? Number(editingSale.deliveryFee) || 0 : 0,
    });
  }, [effectiveLines, discValue, discountType, gstRate, isEditMode, billMode, editingSale]);

  const additionTotal = totals.grandTotal;

  // Keep Advance synced to full bill total automatically when Cash / Online is active and not manually overridden
  useEffect(() => {
    if (!open || billMode === 'append') return;
    if ((paymentMode === 'Cash' || paymentMode === 'Online') && !paidManuallyEditedRef.current) {
      setPaidNowInput(additionTotal > 0 ? String(additionTotal) : '');
    }
  }, [open, billMode, paymentMode, additionTotal]);

  const maxReceivable = selectedExistingBill
    ? round2(selectedExistingBill.pendingBalance + additionTotal)
    : additionTotal;

  const paidNow = Math.min(
    maxReceivable,
    round2(Math.max(0, parseFloat(paidNowInput) || 0))
  );
  const balanceDue = round2(Math.max(0, additionTotal - paidNow));

  if (!open || !account) return null;

  const currencyLabel = currency === 'USD' ? '$' : 'Rs.';
  const checkoutPaidOnEditing = editingSale
    ? getSaleCheckoutPaidAmount(editingSale, khataPayments)
    : 0;
  const totalNetPaidOnEditing = editingSale
    ? round2(Math.max(0, (Number(editingSale.amountPaid) || 0) - (Number(editingSale.changeDue) || 0)))
    : 0;
  const fifoAppliedOnEditing = editingSale
    ? Math.max(0, round2(totalNetPaidOnEditing - checkoutPaidOnEditing))
    : 0;
  const origEditingDueContribution = editingSale
    ? round2(Math.max(0, (Number(editingSale.grandTotal) || 0) - checkoutPaidOnEditing))
    : 0;
  const projectedBalance = Math.max(
    0,
    round2(account.pendingBalance - account.payableBalance - origEditingDueContribution + balanceDue)
  );
  const projectedExistingBillTotal = selectedExistingBill
    ? round2(selectedExistingBill.grandTotal + additionTotal)
    : additionTotal;

  const handleSelectPaymentMode = (nextMode: KhataBillPaymentMode) => {
    setPaymentMode(nextMode);
    paidManuallyEditedRef.current = false;
    if (nextMode === 'Unpaid') {
      setPaidNowInput('');
    } else {
      if (nextMode === 'Online' && !selectedBankId && defaultBankId) {
        setSelectedBankId(defaultBankId);
      }
      setPaidNowInput(additionTotal > 0 ? String(additionTotal) : '');
    }
  };

  const handleImportPosCartNow = () => {
    if (posCart.length === 0) return;
    setError('');
    const imported = buildLinesFromPosCart(posCart);
    setLines((prev) => {
      const next = [...prev];
      for (const inc of imported) {
        const idx = next.findIndex(
          (l) => l.medId === inc.medId && l.itemType !== 'service' && inc.itemType !== 'service'
        );
        if (idx >= 0) {
          const mergedQty = roundQty(next[idx].qty + inc.qty);
          next[idx] = { ...next[idx], qty: Math.min(next[idx].maxStock, mergedQty) };
        } else {
          next.push(inc);
        }
      }
      return next;
    });
    setImportedPosCart(true);
  };

  const getAvailableStockForMed = (med: Medicine): number => {
    if (med.itemType === 'service') return 999999;
    return roundQty((Number(med.stock) || 0) + (origQtyByMedIdInEditing.get(med.id) || 0));
  };

  const handleToggleChecklistItem = (med: Medicine) => {
    setError('');
    const isService = med.itemType === 'service';
    const available = getAvailableStockForMed(med);
    setLines((prev) => {
      const existsIdx = prev.findIndex((l) => l.medId === med.id);
      if (existsIdx >= 0) {
        return prev.filter((_, i) => i !== existsIdx);
      }
      if (!isService && available <= 0) {
        setError(`${med.name} is out of stock.`);
        return prev;
      }
      return [
        ...prev,
        {
          lineKey: `MED-${med.id}-${Date.now()}`,
          medId: med.id,
          name: med.name,
          batch: med.batch || (isService ? 'SERVICE' : ''),
          cost: round2(Number(med.cost) || 0),
          price: round2(Number(med.price) || 0),
          qty: 1,
          discPct: 0,
          rx: Boolean(med.rx),
          ...(isService ? { itemType: 'service' as const } : {}),
          maxStock: available,
        },
      ];
    });
  };

  const handleStepChecklistMed = (med: Medicine, delta: number) => {
    setError('');
    const available = getAvailableStockForMed(med);
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.medId === med.id);
      if (idx < 0) {
        if (delta <= 0) return prev;
        if (med.itemType !== 'service' && available <= 0) {
          setError(`${med.name} is out of stock.`);
          return prev;
        }
        return [
          ...prev,
          {
            lineKey: `MED-${med.id}-${Date.now()}`,
            medId: med.id,
            name: med.name,
            batch: med.batch || (med.itemType === 'service' ? 'SERVICE' : ''),
            cost: round2(Number(med.cost) || 0),
            price: round2(Number(med.price) || 0),
            qty: delta,
            discPct: 0,
            rx: Boolean(med.rx),
            ...(med.itemType === 'service' ? { itemType: 'service' as const } : {}),
            maxStock: available,
          },
        ];
      }
      const nextQty = roundQty(prev[idx].qty + delta);
      if (nextQty <= 0) return prev.filter((_, i) => i !== idx);
      if (med.itemType !== 'service' && nextQty > available + 0.0001) {
        setError(`Only ${available} available in stock for ${med.name}.`);
        return prev;
      }
      return prev.map((l, i) => (i === idx ? { ...l, qty: nextQty, maxStock: available } : l));
    });
  };

  const handleCreateAndAddNewItem = () => {
    const cleanName = newItemName.trim();
    const rate = round2(parseFloat(newItemPrice) || 0);
    const stock = newItemIsService ? 0 : Math.max(1, roundQty(parseFloat(newItemStock) || 1));
    if (!cleanName) {
      setError('Enter item name.');
      return;
    }
    if (rate <= 0) {
      setError('Enter selling rate greater than zero.');
      return;
    }
    setError('');
    if (onCreateInventoryItem) {
      const created = onCreateInventoryItem({
        name: cleanName,
        price: rate,
        stock,
        isService: newItemIsService,
      });
      if (created) {
        const isService = created.itemType === 'service';
        setLines((prev) => [
          ...prev,
          {
            lineKey: `NEW-${created.id}-${Date.now()}`,
            medId: created.id,
            name: created.name,
            batch: created.batch || (isService ? 'SERVICE' : ''),
            cost: round2(Number(created.cost) || 0),
            price: round2(Number(created.price) || rate),
            qty: 1,
            discPct: 0,
            rx: Boolean(created.rx),
            ...(isService ? { itemType: 'service' as const } : {}),
            maxStock: isService ? 999999 : Number(created.stock) || stock,
          },
        ]);
      }
    } else {
      const seq = serviceSeqRef.current++;
      setLines((prev) => [
        ...prev,
        {
          lineKey: `SVC-${Date.now()}-${seq}`,
          medId: `SVC-${Date.now().toString(36)}-${seq}`,
          name: cleanName,
          batch: 'SERVICE',
          cost: 0,
          price: rate,
          qty: 1,
          discPct: 0,
          rx: false,
          itemType: 'service',
          maxStock: 999999,
        },
      ]);
    }
    setShowNewItemForm(false);
    setNewItemName('');
    setNewItemPrice('');
    setNewItemStock('10');
  };

  const handleAddCustomService = () => {
    const label = customName.trim();
    const amt = round2(parseFloat(customPrice) || 0);
    if (!label) {
      setError(`Enter a service or charge description (${profile.serviceEmptyErrorHint}).`);
      return;
    }
    if (amt <= 0) {
      setError('Enter a valid amount greater than zero.');
      customPriceRef.current?.focus();
      return;
    }
    setError('');
    const seq = serviceSeqRef.current++;
    setLines((prev) => [
      ...prev,
      {
        lineKey: `SVC-${Date.now()}-${seq}`,
        medId: `SVC-${Date.now().toString(36)}-${seq}`,
        name: label,
        batch: 'SERVICE',
        cost: 0,
        price: amt,
        qty: 1,
        discPct: 0,
        rx: false,
        itemType: 'service',
        maxStock: 999999,
      },
    ]);
    setCustomName('');
    setCustomPrice('');
  };

  const handleStepLineQty = (lineKey: string, delta: number) => {
    setError('');
    setLines((prev) =>
      prev
        .map((l) => {
          if (l.lineKey !== lineKey) return l;
          const nextQty = roundQty(l.qty + delta);
          if (nextQty <= 0) return null;
          if (l.itemType !== 'service' && nextQty > l.maxStock + 0.0001) {
            setError(`Only ${l.maxStock} in stock for ${l.name}.`);
            return l;
          }
          return { ...l, qty: nextQty };
        })
        .filter(Boolean) as DraftLine[]
    );
  };

  const handleUpdateLineQty = (lineKey: string, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const nextQty = roundQty(parsed);
    setLines((prev) =>
      prev.map((l) => {
        if (l.lineKey !== lineKey) return l;
        if (l.itemType !== 'service' && nextQty > l.maxStock + 0.0001) {
          setError(`Only ${l.maxStock} in stock for ${l.name}.`);
          return l;
        }
        setError('');
        return { ...l, qty: nextQty };
      })
    );
  };

  const handleUpdateLinePrice = (lineKey: string, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const nextPrice = Number.isFinite(parsed) && parsed >= 0 ? round2(parsed) : 0;
    setLines((prev) => prev.map((l) => (l.lineKey === lineKey ? { ...l, price: nextPrice } : l)));
  };

  const handleRemoveLine = (lineKey: string) => {
    setLines((prev) => prev.filter((l) => l.lineKey !== lineKey));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalItems: DirectKhataBillLineInput[] = lines.map(
      ({ lineKey: _k, maxStock: _m, ...rest }) => rest
    );

    if (pendingCustomLine) {
      const seq = serviceSeqRef.current++;
      finalItems.push({
        medId: `SVC-${Date.now().toString(36)}-${seq}`,
        name: pendingCustomLine.name,
        batch: 'SERVICE',
        cost: 0,
        price: pendingCustomLine.price,
        qty: 1,
        discPct: 0,
        rx: false,
        itemType: 'service',
      });
    }

    if (finalItems.length === 0) {
      setError('Add at least one item from inventory or a service charge first.');
      return;
    }

    if (additionTotal <= 0) {
      setError('Bill total must be greater than zero.');
      return;
    }

    if (!isEditMode && billMode === 'append' && !selectedExistingBill) {
      setError('Please select an existing bill to add items into.');
      return;
    }

    let dateIso: string;
    if (dateInput === initialDateInput) {
      dateIso = editingSale ? editingSale.date : new Date().toISOString();
    } else {
      const parsedDate = dateInput ? new Date(dateInput) : new Date();
      dateIso = Number.isNaN(parsedDate.getTime())
        ? editingSale
          ? editingSale.date
          : new Date().toISOString()
        : parsedDate.toISOString();
    }

    const activeBank =
      paymentMode === 'Online' && selectedBankId
        ? bankAccounts.find((b) => b.id === selectedBankId) || null
        : null;

    onSaveBill({
      account,
      editingSaleId: editingSale ? editingSale.id : null,
      customBillNumber: billNumberInput.trim(),
      items: finalItems,
      overallDiscountRs: discValue,
      overallDiscountType: !isEditMode && billMode === 'append' ? 'rs' : discountType,
      gstRate,
      billPaymentMode: paymentMode,
      ...(activeBank
        ? {
            bankAccountId: activeBank.id,
            bankAccountName: `${activeBank.bankName}${activeBank.accountNumber ? ` (${activeBank.accountNumber})` : ''}`,
          }
        : {}),
      paidNow,
      note: note.trim(),
      dateIso,
      targetSaleId: !isEditMode && billMode === 'append' ? selectedExistingBill?.id || null : null,
      importedFromPosCart: importedPosCart,
    });
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] bg-slate-900/70 dark:bg-slate-950/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[94vh] flex flex-col overflow-hidden">
        {pickerOpen ? (
          /* ===================== ADD ITEMS CHECKLIST DRAWER ===================== */
          <>
            <div className="px-4 py-3 bg-emerald-700 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  aria-label="Back to bill"
                  className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-extrabold truncate">Add Items</h2>
                  <p className="text-[11px] text-emerald-100 truncate">
                    Select store stock items or create a new item
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewItemForm((v) => !v)}
                className="min-h-[34px] px-3 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>+ Add New Item</span>
              </button>
            </div>

            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50/70 dark:bg-slate-800/40">
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                  {error}
                </div>
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder={profile.labels.searchPlaceholder}
                  className="w-full min-h-[38px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {pickerSearch && (
                  <button
                    type="button"
                    onClick={() => setPickerSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {showNewItemForm && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 p-3 space-y-2 text-xs">
                  <div className="font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
                    <span>Create New {profile.labels.itemSingular} / Charge</span>
                    <button
                      type="button"
                      onClick={() => setShowNewItemForm(false)}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      placeholder={profile.quickNewItemPlaceholder}
                      className="col-span-7 min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                    />
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={newItemPrice}
                      onChange={(e) => setNewItemPrice(e.target.value)}
                      placeholder={`Rate (${currencyLabel})`}
                      className="col-span-5 min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newItemIsService}
                          onChange={(e) => setNewItemIsService(e.target.checked)}
                          className="w-4 h-4 accent-emerald-700"
                        />
                        <span>Service (no stock)</span>
                      </label>
                      {!newItemIsService && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-500">Stock:</span>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            value={newItemStock}
                            onChange={(e) => setNewItemStock(e.target.value)}
                            className="w-16 min-h-[32px] px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono font-bold text-center text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleCreateAndAddNewItem}
                      className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save &amp; Add</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {pickerInventoryList.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  No matching inventory items found. Use <span className="font-bold">+ Add New Item</span> above.
                </div>
              ) : (
                pickerInventoryList.map((med) => {
                  const matchedLine = lines.find((l) => l.medId === med.id);
                  const isChecked = Boolean(matchedLine);
                  const available = getAvailableStockForMed(med);
                  return (
                    <div
                      key={med.id}
                      className={`px-4 py-2.5 flex items-center justify-between gap-3 ${
                        isChecked
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleChecklistItem(med)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isChecked
                              ? 'bg-emerald-700 border-emerald-700 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {med.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {med.itemType === 'service'
                              ? 'Service'
                              : `Stock: ${available} pcs`}
                            {' · '}
                            Rate {formatMoney(med.price, currency)}
                          </div>
                        </div>
                      </button>

                      {isChecked && matchedLine ? (
                        <div className="flex items-center rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStepChecklistMed(med, -1)}
                            aria-label={`Decrease quantity for ${med.name}`}
                            className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-l-lg cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2.5 text-xs font-mono font-extrabold text-emerald-800 dark:text-emerald-300 tabular-nums">
                            {matchedLine.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStepChecklistMed(med, 1)}
                            aria-label={`Increase quantity for ${med.name}`}
                            className="w-8 h-8 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-r-lg cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleToggleChecklistItem(med)}
                          className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer shrink-0"
                        >
                          Add
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-900 text-white flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-slate-300">
                  {lines.length} {lines.length === 1 ? 'item' : 'items'} selected
                </div>
                <div className="text-base font-mono font-extrabold text-emerald-300 tabular-nums">
                  Total {formatMoney(additionTotal, currency)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="min-h-[40px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          /* ===================== MAIN DIGIKHATA BILL FORM ===================== */
          <>
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-emerald-50/60 dark:bg-emerald-950/30">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {isEditMode
                      ? `Edit Bill ${editingSale?.id} — ${account.displayName}`
                      : billMode === 'append' && selectedExistingBill
                      ? `Add Items to ${selectedExistingBill.id} — ${account.displayName}`
                      : `Create Bill — ${account.displayName}`}
                  </h2>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Current Khata Balance:{' '}
                  <span className="font-mono font-extrabold text-rose-700 dark:text-rose-400">
                    {formatMoney(account.pendingBalance, currency)}
                  </span>
                  {account.phone ? ` · ${account.phone}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Khata bill modal"
                className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              id="khata-quick-bill-form"
              onSubmit={handleSubmit}
              className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 text-xs"
            >
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-300 font-semibold">
                  {error}
                </div>
              )}

              {/* New vs Append Switcher (hidden while editing a specific existing bill) */}
              {!isEditMode && editableBills.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-2.5 space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBillMode('new');
                        setError('');
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        billMode === 'new'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
                      <span>New Bill</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBillMode('append');
                        if (!targetSaleId && editableBills[0]) {
                          setTargetSaleId(editableBills[0].id);
                        }
                        setError('');
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        billMode === 'append'
                          ? 'bg-indigo-700 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span>Add to Existing ({editableBills.length})</span>
                    </button>
                  </div>

                  {billMode === 'append' && (
                    <div className="space-y-1.5">
                      <select
                        id="khata-target-existing-bill"
                        aria-label="Select existing bill"
                        value={targetSaleId}
                        onChange={(e) => setTargetSaleId(e.target.value)}
                        className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                      >
                        {editableBills.map((b) => {
                          const dStr = new Date(b.date).toLocaleDateString('en-US', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          });
                          return (
                            <option key={b.id} value={b.id}>
                              {b.id} · {dStr} · {formatMoney(b.grandTotal, currency)} ({b.items.length}{' '}
                              {b.items.length === 1 ? 'item' : 'items'})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Bill Number & Date/Time Row (DigiKhata top metadata row) */}
              {(isEditMode || billMode === 'new') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="khata-bill-number"
                      className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Bill Number
                    </label>
                    <input
                      id="khata-bill-number"
                      type="text"
                      value={billNumberInput}
                      onChange={(e) => setBillNumberInput(e.target.value)}
                      placeholder="Auto (e.g. 423)"
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="khata-bill-date"
                      className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Date &amp; Time
                    </label>
                    <input
                      id="khata-bill-date"
                      type="datetime-local"
                      value={dateInput}
                      onChange={(e) => setDateInput(e.target.value)}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>
                </div>
              )}

              {/* Active POS Cart Banner */}
              {posCart.length > 0 && !isEditMode && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/80 dark:bg-emerald-950/40 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5">
                      <ShoppingBag className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>
                        Active POS Bill ({posCart.length} {posCart.length === 1 ? 'item' : 'items'} ·{' '}
                        {formatMoney(posCartGrandTotal, currency)})
                      </span>
                    </div>
                    <div className="text-[11px] text-emerald-800 dark:text-emerald-300 truncate mt-0.5">
                      {posCart.map((c) => `${c.name} ×${c.qty}`).join(', ')}
                    </div>
                  </div>
                  {importedPosCart ? (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-extrabold shrink-0">
                      Loaded
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleImportPosCartNow}
                      className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Import POS Items</span>
                    </button>
                  )}
                </div>
              )}

              {/* Primary "+ Add Items" Button + Quick Service Entry */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setPickerOpen(true);
                  }}
                  className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <StockItemIcon className="w-4 h-4 shrink-0" />
                  <span>+ Add {profile.labels.itemPlural} from Stock ({medicines.length})</span>
                </button>
                {lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLines([]);
                      setImportedPosCart(false);
                    }}
                    className="min-h-[42px] px-3 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Selected Items List */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-slate-800 dark:text-slate-200">
                    {billMode === 'append' ? 'Items to Add' : 'Bill Items'} ({effectiveLines.length})
                  </span>
                  <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                    SubTotal {formatMoney(totals.grossSubtotal, currency)}
                  </span>
                </div>

                {effectiveLines.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-4 text-center text-slate-400 dark:text-slate-500 font-semibold">
                    Tap <span className="font-bold text-emerald-700 dark:text-emerald-400">+ Add Items from Stock</span> or enter a service charge below.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {lines.map((line) => (
                      <div
                        key={line.lineKey}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                            {line.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            {line.itemType === 'service'
                              ? 'Service / Charge'
                              : `${profile.labels.batchField} ${line.batch || '—'}`}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
                            <button
                              type="button"
                              onClick={() => handleStepLineQty(line.lineKey, -1)}
                              aria-label={`Decrease quantity for ${line.name}`}
                              className="w-7 h-7 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-l-lg cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              step="any"
                              min="0.01"
                              aria-label={`Quantity for ${line.name}`}
                              value={line.qty}
                              onChange={(e) => handleUpdateLineQty(line.lineKey, e.target.value)}
                              className="w-12 text-center bg-transparent font-mono font-extrabold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleStepLineQty(line.lineKey, 1)}
                              aria-label={`Increase quantity for ${line.name}`}
                              className="w-7 h-7 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-r-lg cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          <input
                            type="number"
                            step="any"
                            min="0"
                            aria-label={`Unit price for ${line.name}`}
                            value={line.price || ''}
                            onChange={(e) => handleUpdateLinePrice(line.lineKey, e.target.value)}
                            className="w-20 min-h-[28px] px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-right font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums"
                          />

                          <span className="w-20 text-right font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatMoney(round2(line.price * line.qty), currency)}
                          </span>

                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.lineKey)}
                            aria-label={`Remove ${line.name}`}
                            className="w-7 h-7 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}

                    {pendingCustomLine && (
                      <div className="p-2.5 rounded-xl border border-dashed border-indigo-300 dark:border-indigo-700 bg-indigo-50/40 dark:bg-indigo-950/25 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-bold text-indigo-900 dark:text-indigo-200">
                            {pendingCustomLine.name}
                          </span>
                          <span className="ml-1.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                            (will be included)
                          </span>
                        </div>
                        <span className="font-mono font-extrabold text-indigo-800 dark:text-indigo-300 tabular-nums">
                          {formatMoney(pendingCustomLine.price, currency)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Quick Charge / Extra Item Entry (strictly scoped to active business mode) */}
              <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-800/70 bg-indigo-50/40 dark:bg-indigo-950/20 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  {servicePresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setCustomName(preset);
                        setError('');
                        setTimeout(() => customPriceRef.current?.focus(), 0);
                      }}
                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 text-[11px] font-bold cursor-pointer"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-12 gap-1.5">
                  <input
                    type="text"
                    aria-label="Service or custom item name"
                    value={customName}
                    onChange={(e) => {
                      setCustomName(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder={profile.serviceChargePlaceholder}
                    className="col-span-6 min-h-[36px] px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold"
                  />
                  <input
                    ref={customPriceRef}
                    type="number"
                    step="any"
                    min="0"
                    aria-label="Service or custom item amount"
                    value={customPrice}
                    onChange={(e) => {
                      setCustomPrice(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder={`Amount (${currencyLabel})`}
                    className="col-span-4 min-h-[36px] px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomService}
                    className="col-span-2 min-h-[36px] px-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Add</span>
                  </button>
                </div>
              </div>

              {/* Discount (% / Rs) & Tax (%) */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="khata-bill-discount"
                      className="font-bold text-slate-700 dark:text-slate-300"
                    >
                      Disc.
                    </label>
                    {(isEditMode || billMode === 'new') && (
                      <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[10px] font-extrabold">
                        <button
                          type="button"
                          onClick={() => setDiscountType('pct')}
                          className={`px-2 py-0.5 cursor-pointer ${
                            discountType === 'pct'
                              ? 'bg-emerald-700 text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          %
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiscountType('rs')}
                          className={`px-2 py-0.5 cursor-pointer ${
                            discountType === 'rs'
                              ? 'bg-emerald-700 text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {currencyLabel}
                        </button>
                      </div>
                    )}
                  </div>
                  <input
                    id="khata-bill-discount"
                    type="number"
                    step="any"
                    min="0"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder={
                      !isEditMode && billMode === 'append'
                        ? `0 (${currencyLabel})`
                        : discountType === 'pct'
                        ? '0 %'
                        : `0 ${currencyLabel}`
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                  />
                </div>

                {isEditMode || billMode === 'new' ? (
                  <div>
                    <label
                      htmlFor="khata-bill-gst"
                      className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Tax (%)
                    </label>
                    <input
                      id="khata-bill-gst"
                      type="number"
                      step="any"
                      min="0"
                      max="100"
                      value={gstRateInput}
                      onChange={(e) => setGstRateInput(e.target.value)}
                      placeholder="0 %"
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                    />
                  </div>
                ) : (
                  <div className="flex flex-col justify-end">
                    <div className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center">
                      Appending to {selectedExistingBill?.id}
                    </div>
                  </div>
                )}
              </div>

              {/* Payment Mode Radio Toggle (Unpaid | Cash | Online) + Advance + Balance Due */}
              {(isEditMode || billMode === 'new') ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-800 dark:text-slate-200">
                      Payment Mode
                    </span>
                    <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Bill Payment Mode">
                      {(['Unpaid', 'Cash', 'Online'] as const).map((mode) => {
                        const active = paymentMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => handleSelectPaymentMode(mode)}
                            className={`min-h-[34px] px-3 rounded-lg text-xs font-extrabold border flex items-center gap-1.5 cursor-pointer ${
                              active
                                ? mode === 'Unpaid'
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : mode === 'Cash'
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-sky-700 text-white border-sky-700'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span
                              className={`w-3 h-3 rounded-full border flex items-center justify-center ${
                                active ? 'border-white bg-white/25' : 'border-slate-400'
                              }`}
                            >
                              {active && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                            </span>
                            <span>{mode}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {paymentMode === 'Online' && bankAccounts.length > 0 && (
                    <div className="flex items-center gap-2">
                      <Landmark className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                      <select
                        aria-label="Select online bank or wallet account"
                        value={selectedBankId}
                        onChange={(e) => setSelectedBankId(e.target.value)}
                        className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                      >
                        {bankAccounts.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} {b.accountNumber ? `(${b.accountNumber})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="khata-bill-advance"
                        className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Advance ({currencyLabel})
                      </label>
                      <input
                        id="khata-bill-advance"
                        type="number"
                        step="any"
                        min="0"
                        value={paidNowInput}
                        onChange={(e) => {
                          paidManuallyEditedRef.current = true;
                          setPaidNowInput(e.target.value);
                        }}
                        placeholder="0"
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                      />
                    </div>
                    <div>
                      <div className="font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Balance Due
                      </div>
                      <div
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl border font-mono font-extrabold text-sm flex items-center justify-end tabular-nums ${
                          balanceDue > 0.009
                            ? 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                            : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {formatMoney(balanceDue, currency)}
                      </div>
                    </div>
                  </div>
                  {fifoAppliedOnEditing > 0.009 && (
                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Khata recovery already applied: {formatMoney(fifoAppliedOnEditing, currency)} (re-applied automatically on save)
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="khata-bill-advance"
                    className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Paid Now ({currencyLabel})
                  </label>
                  <input
                    id="khata-bill-advance"
                    type="number"
                    step="any"
                    min="0"
                    value={paidNowInput}
                    onChange={(e) => setPaidNowInput(e.target.value)}
                    placeholder="0 (Add to Udhaar)"
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="khata-bill-note"
                  className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Bill Note (Optional)
                </label>
                <input
                  id="khata-bill-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={profile.billNotePlaceholder}
                  className="w-full min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* Totals Summary Card */}
              <div className="rounded-xl bg-slate-900 dark:bg-gradient-to-br dark:from-[#122a24] dark:via-[#122223] dark:to-[#151e28] border border-transparent dark:border-emerald-700/45 text-white p-3 space-y-1">
                {selectedExistingBill && (
                  <div className="flex justify-between text-[11px] text-slate-300">
                    <span>Existing Bill ({selectedExistingBill.id})</span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatMoney(selectedExistingBill.grandTotal, currency)}
                    </span>
                  </div>
                )}
                {totals.totalDiscount > 0.009 && (
                  <div className="flex justify-between text-[11px] text-amber-300">
                    <span>Discount</span>
                    <span className="font-mono font-bold tabular-nums">
                      -{formatMoney(totals.totalDiscount, currency)}
                    </span>
                  </div>
                )}
                {totals.gstAmount > 0.009 && (
                  <div className="flex justify-between text-[11px] text-sky-300">
                    <span>Tax ({gstRate}%)</span>
                    <span className="font-mono font-bold tabular-nums">
                      +{formatMoney(totals.gstAmount, currency)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-xs font-extrabold text-white">
                  <span>{selectedExistingBill ? 'Updated Bill Total' : 'Total'}</span>
                  <span className="font-mono text-sm font-extrabold tabular-nums">
                    {formatMoney(
                      selectedExistingBill ? projectedExistingBillTotal : additionTotal,
                      currency
                    )}
                  </span>
                </div>
                {paidNow > 0 && (
                  <div className="flex justify-between text-[11px] text-emerald-300">
                    <span>Advance / Received ({paymentMode})</span>
                    <span className="font-mono font-bold tabular-nums">
                      -{formatMoney(paidNow, currency)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-1 border-t border-slate-700">
                  <span className="font-extrabold">Balance Due</span>
                  <span className="font-mono text-base font-extrabold text-amber-300 tabular-nums">
                    {formatMoney(balanceDue, currency)}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>Projected Khata Balance</span>
                  <span className="font-mono font-extrabold text-emerald-300 tabular-nums">
                    {formatMoney(projectedBalance, currency)}
                  </span>
                </div>
              </div>

            </form>

            {/* Sticky Footer Actions */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  {balanceDue > 0.009 ? 'Balance Due' : 'Total Paid'}
                </div>
                <div
                  className={`text-sm font-mono font-extrabold tabular-nums ${
                    balanceDue > 0.009
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {formatMoney(
                    balanceDue > 0.009
                      ? balanceDue
                      : selectedExistingBill
                      ? projectedExistingBillTotal
                      : additionTotal,
                    currency
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="khata-quick-bill-form"
                  disabled={effectiveLines.length === 0 || additionTotal <= 0}
                  className={`min-h-[40px] px-5 rounded-xl disabled:opacity-50 text-white font-extrabold flex items-center gap-1.5 cursor-pointer ${
                    !isEditMode && billMode === 'append'
                      ? 'bg-indigo-700 hover:bg-indigo-800'
                      : 'bg-emerald-700 hover:bg-emerald-800'
                  }`}
                >
                  {!isEditMode && billMode === 'append' ? (
                    <>
                      <Layers className="w-4 h-4" />
                      <span>Add Items to {selectedExistingBill?.id || 'Bill'}</span>
                    </>
                  ) : isEditMode ? (
                    <>
                      <Receipt className="w-4 h-4" />
                      <span>Update Bill</span>
                    </>
                  ) : (
                    <>
                      <Receipt className="w-4 h-4" />
                      <span>Save Bill</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
