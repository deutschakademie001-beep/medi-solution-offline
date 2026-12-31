import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Calculator, Camera, PackagePlus, ScanBarcode, Wand2, X } from 'lucide-react';
import type { BusinessType, Medicine } from '../../types/pos';
import {
  extractMedicineTimestamps,
  generateInternalBarcode,
  getNextTopMedicineTimestamp,
  normalizeBarcodeValue,
  round2,
  roundQty,
} from '../../utils/posLogic';
import {
  calculatePharmacyMultiUnitPrices,
  convertBulkToBaseUnits,
  getBusinessProfile,
} from '../../utils/businessProfiles';
import { readMedicineFormDraft, writeMedicineFormDraft } from '../../utils/offlineSupport';
import { playMedicineBarcodeRing, primeAudioContext } from '../../utils/soundEffects';

interface MedicineModalProps {
  open: boolean;
  businessType?: BusinessType;
  editingMedicine: Medicine | null;
  categories: string[];
  existingMedicines?: Medicine[];
  initialBarcode?: string | null;
  scannedBarcode?: { code: string; seq: number } | null;
  injectedCalcCost?: number | null;
  injectedCalcRetail?: number | null;
  onOpenCalculator?: () => void;
  onOpenBarcodeScanner?: () => void;
  onOpenRestock?: (med: Medicine) => void;
  onClose: () => void;
  onSave: (med: Medicine, newCategory?: string) => void;
}

export const MedicineModal: React.FC<MedicineModalProps> = ({
  open,
  businessType = 'pharmacy',
  editingMedicine,
  categories,
  existingMedicines = [],
  initialBarcode,
  scannedBarcode,
  injectedCalcCost,
  injectedCalcRetail,
  onOpenCalculator,
  onOpenBarcodeScanner,
  onOpenRestock,
  onClose,
  onSave,
}) => {
  const profile = getBusinessProfile(businessType);
  const [itemType, setItemType] = useState<'product' | 'service'>('product');
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [generic, setGeneric] = useState('');
  const [categorySelect, setCategorySelect] = useState('');
  const [useCustomCat, setUseCustomCat] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [pack, setPack] = useState('1');
  const [batch, setBatch] = useState('');
  const [expiry, setExpiry] = useState('2027-12-04');
  const [cost, setCost] = useState('');
  const [price, setPrice] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [taxRate, setTaxRate] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [mfgDate, setMfgDate] = useState('');
  const [sizeVariant, setSizeVariant] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [bulkUnitName, setBulkUnitName] = useState('');
  const [unitsPerBulk, setUnitsPerBulk] = useState('');
  const [unitsPerStrip, setUnitsPerStrip] = useState('');
  const [stripsPerBox, setStripsPerBox] = useState('');
  const [boxPurchasePrice, setBoxPurchasePrice] = useState('');
  const [boxRetailPrice, setBoxRetailPrice] = useState('');
  const [boxStockInput, setBoxStockInput] = useState('');
  const [bulkStockInput, setBulkStockInput] = useState('');
  const [showExtended, setShowExtended] = useState(false);
  const [stock, setStock] = useState('');
  const [lowThreshold, setLowThreshold] = useState('10');
  const [rx, setRx] = useState(false);
  const [error, setError] = useState('');
  const [barcodeRingActive, setBarcodeRingActive] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const ringTimerRef = useRef<number | null>(null);

  const triggerBarcodeRing = (withSound: boolean) => {
    if (withSound) {
      playMedicineBarcodeRing();
    }
    setBarcodeRingActive(true);
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
    }
    ringTimerRef.current = window.setTimeout(() => {
      setBarcodeRingActive(false);
      ringTimerRef.current = null;
    }, 1800);
  };

  useEffect(() => {
    return () => {
      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingMedicine) {
      setItemType(editingMedicine.itemType === 'service' ? 'service' : 'product');
      setBarcode(editingMedicine.barcode || '');
      setName(editingMedicine.name);
      setGeneric(editingMedicine.generic);
      const inList = categories.includes(editingMedicine.category);
      setCategorySelect(inList ? editingMedicine.category : categories[0] || 'Other');
      setUseCustomCat(!inList && Boolean(editingMedicine.category));
      setCustomCategory(!inList ? editingMedicine.category : '');
      setPack(editingMedicine.pack || '1');
      setBatch(editingMedicine.batch || '');
      setExpiry(editingMedicine.expiry || '2027-12-04');
      setCost(String(editingMedicine.cost));
      setPrice(String(editingMedicine.price));
      setWholesalePrice(editingMedicine.wholesalePrice ? String(editingMedicine.wholesalePrice) : '');
      setMrp(editingMedicine.mrp ? String(editingMedicine.mrp) : '');
      setTaxRate(editingMedicine.taxRate !== undefined ? String(editingMedicine.taxRate) : '');
      setHsnCode(editingMedicine.hsnCode || '');
      setMfgDate(editingMedicine.mfgDate || '');
      setSizeVariant(editingMedicine.sizeVariant || '');
      setSerialNumber(editingMedicine.serialNumber || '');
      setBulkUnitName(editingMedicine.bulkUnitName || '');
      setUnitsPerBulk(editingMedicine.unitsPerBulk ? String(editingMedicine.unitsPerBulk) : '');
      setUnitsPerStrip(editingMedicine.unitsPerStrip ? String(editingMedicine.unitsPerStrip) : '');
      setStripsPerBox(editingMedicine.stripsPerBox ? String(editingMedicine.stripsPerBox) : '');
      setBoxPurchasePrice(
        editingMedicine.boxPurchasePrice
          ? String(editingMedicine.boxPurchasePrice)
          : editingMedicine.unitsPerStrip && editingMedicine.stripsPerBox && editingMedicine.cost > 0
          ? String(round2(editingMedicine.cost * editingMedicine.unitsPerStrip * editingMedicine.stripsPerBox))
          : ''
      );
      setBoxRetailPrice(
        editingMedicine.boxRetailPrice
          ? String(editingMedicine.boxRetailPrice)
          : editingMedicine.mrp
          ? String(editingMedicine.mrp)
          : editingMedicine.unitsPerStrip && editingMedicine.stripsPerBox && editingMedicine.price > 0
          ? String(round2(editingMedicine.price * editingMedicine.unitsPerStrip * editingMedicine.stripsPerBox))
          : ''
      );
      setBoxStockInput('');
      setBulkStockInput('');
      setShowExtended(
        Boolean(
          editingMedicine.wholesalePrice ||
            editingMedicine.mrp ||
            editingMedicine.taxRate ||
            editingMedicine.hsnCode ||
            editingMedicine.mfgDate ||
            editingMedicine.sizeVariant ||
            editingMedicine.serialNumber ||
            editingMedicine.bulkUnitName
        )
      );
      setStock(String(editingMedicine.stock));
      setLowThreshold(String(editingMedicine.lowThreshold || 10));
      setRx(Boolean(editingMedicine.rx));
    } else {
      const savedDraft = readMedicineFormDraft(null);
      const prefilledCode = normalizeBarcodeValue(initialBarcode);
      if (savedDraft) {
        setItemType(savedDraft.itemType === 'service' ? 'service' : 'product');
        setBarcode(prefilledCode || savedDraft.barcode || '');
        setName(savedDraft.name);
        setGeneric(savedDraft.generic);
        setCategorySelect(
          savedDraft.categorySelect && categories.includes(savedDraft.categorySelect)
            ? savedDraft.categorySelect
            : categories[0] || 'Other'
        );
        setUseCustomCat(savedDraft.useCustomCat);
        setCustomCategory(savedDraft.customCategory);
        setPack(savedDraft.pack || '1');
        setBatch(savedDraft.batch || '');
        setExpiry(savedDraft.expiry || (profile.requireExpiryDefault ? '2027-12-04' : ''));
        setCost(savedDraft.cost || '');
        setPrice(savedDraft.price || '');
        setWholesalePrice(savedDraft.wholesalePrice || '');
        setMrp(savedDraft.mrp || '');
        setTaxRate(savedDraft.taxRate || '');
        setHsnCode(savedDraft.hsnCode || '');
        setMfgDate(savedDraft.mfgDate || '');
        setSizeVariant(savedDraft.sizeVariant || '');
        setSerialNumber(savedDraft.serialNumber || '');
        setBulkUnitName(savedDraft.bulkUnitName || '');
        setUnitsPerBulk(savedDraft.unitsPerBulk || '');
        setUnitsPerStrip(savedDraft.unitsPerStrip || '');
        setStripsPerBox(savedDraft.stripsPerBox || '');
        setBoxPurchasePrice(savedDraft.boxPurchasePrice || '');
        setBoxRetailPrice(savedDraft.boxRetailPrice || '');
        setBoxStockInput('');
        setBulkStockInput('');
        setShowExtended(
          Boolean(
            savedDraft.wholesalePrice ||
              savedDraft.mrp ||
              savedDraft.taxRate ||
              savedDraft.hsnCode ||
              savedDraft.mfgDate ||
              savedDraft.sizeVariant ||
              savedDraft.serialNumber ||
              savedDraft.bulkUnitName
          )
        );
        setStock(savedDraft.stock || '50');
        setLowThreshold(savedDraft.lowThreshold || '10');
        setRx(Boolean(savedDraft.rx));
      } else {
        const nextYear = new Date();
        nextYear.setFullYear(nextYear.getFullYear() + 1);
        setItemType('product');
        setBarcode(prefilledCode);
        setName('');
        setGeneric('');
        setCategorySelect(categories[0] || 'Other');
        setUseCustomCat(false);
        setCustomCategory('');
        setPack('1');
        setBatch('');
        setExpiry(profile.requireExpiryDefault ? nextYear.toISOString().slice(0, 10) : '');
        setCost('');
        setPrice('');
        setWholesalePrice('');
        setMrp('');
        setTaxRate('');
        setHsnCode('');
        setMfgDate('');
        setSizeVariant('');
        setSerialNumber('');
        setBulkUnitName(businessType === 'distributor' ? 'Carton' : '');
        setUnitsPerBulk('');
        setUnitsPerStrip('');
        setStripsPerBox('');
        setBoxPurchasePrice('');
        setBoxRetailPrice('');
        setBoxStockInput('');
        setBulkStockInput('');
        setShowExtended(false);
        setStock('50');
        setLowThreshold('10');
        setRx(false);
      }
      if (prefilledCode) {
        triggerBarcodeRing(false);
        window.setTimeout(() => nameInputRef.current?.focus(), 60);
      } else {
        setBarcodeRingActive(false);
      }
    }
  }, [open, editingMedicine, categories, initialBarcode, businessType, profile.requireExpiryDefault]);

  useEffect(() => {
    if (!open || !scannedBarcode?.code) return;
    const clean = normalizeBarcodeValue(scannedBarcode.code);
    if (!clean) return;
    setBarcode(clean);
    triggerBarcodeRing(false);
    if (!name.trim()) {
      window.setTimeout(() => nameInputRef.current?.focus(), 60);
    }
  }, [open, scannedBarcode, name]);

  // Auto-save new medicine draft while typing so going to Home Screen or pressing Back never loses typed fields
  useEffect(() => {
    if (!open || editingMedicine) return;
    writeMedicineFormDraft(null, {
      itemType,
      name,
      generic,
      barcode,
      categorySelect,
      useCustomCat,
      customCategory,
      pack,
      batch,
      expiry,
      cost,
      price,
      wholesalePrice,
      mrp,
      taxRate,
      hsnCode,
      mfgDate,
      sizeVariant,
      serialNumber,
      bulkUnitName,
      unitsPerBulk,
      unitsPerStrip,
      stripsPerBox,
      boxPurchasePrice,
      boxRetailPrice,
      stock,
      lowThreshold,
      rx,
      updatedAt: new Date().toISOString(),
    });
  }, [
    open,
    editingMedicine,
    itemType,
    barcode,
    name,
    generic,
    categorySelect,
    useCustomCat,
    customCategory,
    pack,
    batch,
    expiry,
    cost,
    price,
    wholesalePrice,
    mrp,
    taxRate,
    hsnCode,
    mfgDate,
    sizeVariant,
    serialNumber,
    bulkUnitName,
    unitsPerBulk,
    unitsPerStrip,
    stripsPerBox,
    boxPurchasePrice,
    boxRetailPrice,
    stock,
    lowThreshold,
    rx,
  ]);

  useEffect(() => {
    if (open && injectedCalcCost !== null && injectedCalcCost !== undefined) {
      setCost(String(injectedCalcCost));
    }
  }, [open, injectedCalcCost]);

  useEffect(() => {
    if (open && injectedCalcRetail !== null && injectedCalcRetail !== undefined) {
      setPrice(String(injectedCalcRetail));
    }
  }, [open, injectedCalcRetail]);

  const duplicateBarcodeMed = useMemo(() => {
    const clean = normalizeBarcodeValue(barcode).toLowerCase();
    if (!clean) return null;
    return (
      existingMedicines.find(
        (m) =>
          m.id !== editingMedicine?.id &&
          normalizeBarcodeValue(m.barcode).toLowerCase() === clean
      ) || null
    );
  }, [barcode, editingMedicine?.id, existingMedicines]);

  if (!open) return null;

  const syncFromBoxFields = (
    nextUpsStr: string,
    nextSpbStr: string,
    nextBoxTpStr: string,
    nextBoxMrpStr: string
  ) => {
    const ups = parseFloat(nextUpsStr) || 0;
    const spb = parseFloat(nextSpbStr) || 0;
    if (ups < 1 || spb < 1 || ups * spb <= 1) return;
    const calc = calculatePharmacyMultiUnitPrices({
      unitsPerStrip: ups,
      stripsPerBox: spb,
      boxPurchasePrice: parseFloat(nextBoxTpStr) || 0,
      boxRetailPrice: parseFloat(nextBoxMrpStr) || 0,
    });
    if ((parseFloat(nextBoxTpStr) || 0) > 0) {
      setCost(String(calc.unitPurchasePrice));
    }
    if ((parseFloat(nextBoxMrpStr) || 0) > 0) {
      setPrice(String(calc.unitRetailPrice));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const chosenCategory = (useCustomCat ? customCategory : categorySelect).trim();
    const parsedUnitsPerStrip = Math.max(0, parseFloat(unitsPerStrip) || 0);
    const parsedStripsPerBox = Math.max(0, parseFloat(stripsPerBox) || 0);
    const parsedBoxTp = Math.max(0, parseFloat(boxPurchasePrice) || 0);
    const parsedBoxMrp = Math.max(0, parseFloat(boxRetailPrice) || 0);
    const hasPharmacyMulti =
      businessType === 'pharmacy' &&
      itemType === 'product' &&
      parsedUnitsPerStrip >= 1 &&
      parsedStripsPerBox >= 1 &&
      parsedUnitsPerStrip * parsedStripsPerBox > 1;

    const multiCalc = hasPharmacyMulti
      ? calculatePharmacyMultiUnitPrices({
          unitsPerStrip: parsedUnitsPerStrip,
          stripsPerBox: parsedStripsPerBox,
          boxPurchasePrice: parsedBoxTp,
          boxRetailPrice: parsedBoxMrp,
          unitPurchasePrice: parseFloat(cost) || 0,
          unitRetailPrice: parseFloat(price) || 0,
        })
      : null;

    const parsedPrice = round2(parseFloat(price) || 0);
    const effectiveRetailPrice =
      hasPharmacyMulti && multiCalc && parsedBoxMrp > 0
        ? multiCalc.unitRetailPrice
        : parsedPrice;

    if (!trimmedName) {
      setError(`${profile.labels.nameField} is required.`);
      return;
    }
    if (!chosenCategory) {
      setError(`Please select or enter a ${profile.labels.categoryField.toLowerCase()}.`);
      return;
    }
    if (effectiveRetailPrice <= 0) {
      setError('Selling price (Retail Price or Box MRP) must be greater than zero.');
      return;
    }

    const cleanBarcode = normalizeBarcodeValue(barcode);
    const topMs = getNextTopMedicineTimestamp(existingMedicines);
    const existingTs = editingMedicine ? extractMedicineTimestamps(editingMedicine) : null;
    const resolvedCreatedAt = existingTs
      ? Math.max(existingTs.createdTs, existingTs.idTs) || topMs
      : topMs;
    const parsedWholesale = round2(parseFloat(wholesalePrice) || 0);
    const parsedMrp = round2(parseFloat(mrp) || 0);
    const parsedTax = round2(Math.max(0, parseFloat(taxRate) || 0));
    const parsedUnitsPerBulk = round2(parseFloat(unitsPerBulk) || 0);

    const finalPrice = Math.max(0.01, round2(effectiveRetailPrice));
    const finalCost =
      hasPharmacyMulti && multiCalc && parsedBoxTp > 0
        ? multiCalc.unitPurchasePrice
        : Math.max(0, round2(parseFloat(cost) || 0));
    const finalMrp =
      hasPharmacyMulti && multiCalc && multiCalc.boxRetailPrice > 0
        ? multiCalc.boxRetailPrice
        : parsedMrp;

    const cleanBulkUnit = bulkUnitName.trim();
    const med: Medicine = {
      id: editingMedicine?.id || `MED-${topMs}`,
      name: trimmedName,
      generic: generic.trim(),
      category: chosenCategory,
      pack: pack.trim() || '1',
      batch: itemType === 'service' ? '' : batch.trim(),
      expiry: itemType === 'service' || !profile.showExpiry ? '' : expiry,
      cost: finalCost,
      price: finalPrice,
      stock: itemType === 'service' ? 0 : Math.max(0, roundQty(parseFloat(stock) || 0)),
      lowThreshold: Math.max(1, Math.round(parseFloat(lowThreshold) || 10)),
      rx: itemType === 'service' || !profile.showRx ? false : rx,
      ...(itemType === 'service' ? { itemType: 'service' as const } : {}),
      ...(parsedWholesale > 0 ? { wholesalePrice: parsedWholesale } : {}),
      ...(finalMrp > 0 ? { mrp: finalMrp } : {}),
      ...(parsedTax > 0 ? { taxRate: parsedTax } : {}),
      ...(hasPharmacyMulti && multiCalc
        ? {
            unitsPerStrip: multiCalc.unitsPerStrip,
            stripsPerBox: multiCalc.stripsPerBox,
            boxPurchasePrice: multiCalc.boxPurchasePrice,
            boxRetailPrice: multiCalc.boxRetailPrice,
            stripPurchasePrice: multiCalc.stripPurchasePrice,
            stripRetailPrice: multiCalc.stripRetailPrice,
          }
        : {}),
      ...(hsnCode.trim() ? { hsnCode: hsnCode.trim() } : {}),
      ...(mfgDate.trim() ? { mfgDate: mfgDate.trim() } : {}),
      ...(sizeVariant.trim() ? { sizeVariant: sizeVariant.trim() } : {}),
      ...(serialNumber.trim() ? { serialNumber: serialNumber.trim() } : {}),
      ...(itemType === 'product' && cleanBulkUnit && parsedUnitsPerBulk > 1
        ? { bulkUnitName: cleanBulkUnit, unitsPerBulk: parsedUnitsPerBulk }
        : {}),
      ...(cleanBarcode ? { barcode: cleanBarcode } : {}),
      createdAt: resolvedCreatedAt,
    };

    if (!editingMedicine) {
      writeMedicineFormDraft(null, null);
    }
    onSave(med, categories.includes(chosenCategory) ? undefined : chosenCategory);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingMedicine ? `Edit ${profile.labels.itemSingular}` : `Add New ${profile.labels.itemSingular}`}
        className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            {editingMedicine
              ? `Edit ${profile.labels.itemSingular}`
              : `Add New ${profile.labels.itemSingular}`}
          </h2>
          <div className="flex items-center gap-1.5">
            {editingMedicine && onOpenRestock && (
              <button
                type="button"
                onClick={() => onOpenRestock(editingMedicine)}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <PackagePlus className="w-3.5 h-3.5" />
                <span>Restock / New Rate</span>
              </button>
            )}
            {onOpenCalculator && (
              <button
                type="button"
                onClick={onOpenCalculator}
                className="px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Calculator</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-3.5 text-xs">
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-200 font-semibold">
              {error}
            </div>
          )}

          {/* Product vs Service Switcher */}
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
            <span className="font-bold text-slate-700 dark:text-slate-300">Item Type</span>
            <div className="inline-flex rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5">
              <button
                type="button"
                onClick={() => setItemType('product')}
                className={`px-3 py-1 rounded-md text-xs font-extrabold cursor-pointer ${
                  itemType === 'product'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Product (Tracked Stock)
              </button>
              <button
                type="button"
                onClick={() => setItemType('service')}
                className={`px-3 py-1 rounded-md text-xs font-extrabold cursor-pointer ${
                  itemType === 'service'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Service (No Stock)
              </button>
            </div>
          </div>

          {/* Barcode Scan / Entry Row */}
          <div
            data-testid="medicine-barcode-box"
            className={`rounded-xl border p-3 space-y-2 transition-all ${
              barcodeRingActive
                ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-500 dark:border-emerald-400 ring-2 ring-emerald-500/80'
                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="med-barcode-input" className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <ScanBarcode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>{profile.labels.barcodeLabel}</span>
              </label>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                {barcodeRingActive ? 'Barcode Linked' : 'Optional'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="med-barcode-input"
                type="text"
                maxLength={80}
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    // Hardware barcode scanners emit Enter after scanning — move to Brand Name & play ring
                    e.preventDefault();
                    if (normalizeBarcodeValue(barcode)) {
                      triggerBarcodeRing(true);
                    }
                    nameInputRef.current?.focus();
                  }
                }}
                placeholder="Scan box barcode with camera/USB gun..."
                className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {onOpenBarcodeScanner && (
                <button
                  type="button"
                  onClick={() => {
                    primeAudioContext();
                    onOpenBarcodeScanner();
                  }}
                  aria-label="Scan barcode using mobile camera"
                  title="Scan barcode using mobile or webcam camera"
                  className="min-h-[38px] px-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Camera</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  primeAudioContext();
                  setBarcode(generateInternalBarcode(existingMedicines));
                  triggerBarcodeRing(true);
                }}
                title="Generate internal store barcode"
                className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="hidden sm:inline">Generate</span>
              </button>
            </div>
            {duplicateBarcodeMed && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  Shared barcode with <strong>{duplicateBarcodeMed.name}</strong> ({duplicateBarcodeMed.batch || 'No Batch'}) — multi-batch / different rates supported.
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="med-modal-name" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {profile.labels.nameField} *
              </label>
              <input
                id="med-modal-name"
                ref={nameInputRef}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={profile.labels.namePlaceholder}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
            <div>
              <label htmlFor="med-modal-generic" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {profile.labels.secondaryField}
              </label>
              <input
                id="med-modal-generic"
                type="text"
                value={generic}
                onChange={(e) => setGeneric(e.target.value)}
                placeholder={profile.labels.secondaryPlaceholder}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold text-slate-700 dark:text-slate-300">
                {profile.labels.categoryField}
              </label>
              <button
                type="button"
                onClick={() => setUseCustomCat((prev) => !prev)}
                className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {useCustomCat ? 'Select Existing' : '+ Custom Category'}
              </button>
            </div>
            {useCustomCat ? (
              <input
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="Enter new category name"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            ) : (
              <select
                value={categorySelect}
                onChange={(e) => setCategorySelect(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </div>

          {itemType === 'product' && (
            <div className={`grid gap-2.5 ${profile.showExpiry ? 'grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 min-[420px]:grid-cols-2'}`}>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {profile.labels.packField}
                </label>
                <input
                  type="text"
                  value={pack}
                  onChange={(e) => setPack(e.target.value)}
                  placeholder={profile.labels.packPlaceholder}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {profile.labels.batchField}
                </label>
                <input
                  type="text"
                  value={batch}
                  onChange={(e) => setBatch(e.target.value)}
                  placeholder={profile.labels.batchPlaceholder}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
                />
              </div>
              {profile.showExpiry && (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Expiry Date {!profile.requireExpiryDefault && '(Opt.)'}
                  </label>
                  <input
                    type="date"
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              )}
            </div>
          )}

          <div className={`grid gap-2.5 ${itemType === 'service' ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'}`}>
            <div>
              <label htmlFor="med-modal-cost" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {itemType === 'service' ? 'Service Cost' : businessType === 'pharmacy' ? 'Unit Cost (TP)' : 'Purchase Cost'}
              </label>
              <input
                id="med-modal-cost"
                type="number"
                step="any"
                min="0"
                value={cost}
                onChange={(e) => {
                  const val = e.target.value;
                  setCost(val);
                  const ups = parseFloat(unitsPerStrip) || 0;
                  const spb = parseFloat(stripsPerBox) || 0;
                  const unitTp = parseFloat(val);
                  if (businessType === 'pharmacy' && ups >= 1 && spb >= 1 && ups * spb > 1 && Number.isFinite(unitTp) && unitTp >= 0) {
                    setBoxPurchasePrice(String(round2(unitTp * ups * spb)));
                  }
                }}
                placeholder="0.00"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
              />
            </div>
            <div>
              <label htmlFor="med-modal-price" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {itemType === 'service' ? 'Service Rate *' : businessType === 'pharmacy' ? 'Unit Price (MRP) *' : 'Retail Price *'}
              </label>
              <input
                id="med-modal-price"
                type="number"
                step="any"
                min="0"
                value={price}
                onChange={(e) => {
                  const val = e.target.value;
                  setPrice(val);
                  const ups = parseFloat(unitsPerStrip) || 0;
                  const spb = parseFloat(stripsPerBox) || 0;
                  const unitMrp = parseFloat(val);
                  if (businessType === 'pharmacy' && ups >= 1 && spb >= 1 && ups * spb > 1 && Number.isFinite(unitMrp) && unitMrp >= 0) {
                    setBoxRetailPrice(String(round2(unitMrp * ups * spb)));
                  }
                }}
                placeholder="0.00"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
              />
            </div>
            {itemType === 'product' && (
              <>
                <div>
                  <label htmlFor="med-modal-stock" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {businessType === 'pharmacy' ? 'Base Stock (Units)' : 'Stock Qty'}
                  </label>
                  <input
                    id="med-modal-stock"
                    type="number"
                    step="any"
                    min="0"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="med-modal-low" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Low Alert</label>
                  <input
                    id="med-modal-low"
                    type="number"
                    min="1"
                    value={lowThreshold}
                    onChange={(e) => setLowThreshold(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </>
            )}
          </div>

          {/* Pharmacy Multi-Unit Pricing (Box -> Strip -> Tablet) */}
          {itemType === 'product' && businessType === 'pharmacy' && (() => {
            const ups = parseFloat(unitsPerStrip) || 0;
            const spb = parseFloat(stripsPerBox) || 0;
            const hasMulti = ups >= 1 && spb >= 1 && ups * spb > 1;
            const previewCalc = hasMulti
              ? calculatePharmacyMultiUnitPrices({
                  unitsPerStrip: ups,
                  stripsPerBox: spb,
                  boxPurchasePrice: parseFloat(boxPurchasePrice) || 0,
                  boxRetailPrice: parseFloat(boxRetailPrice) || 0,
                  unitPurchasePrice: parseFloat(cost) || 0,
                  unitRetailPrice: parseFloat(price) || 0,
                })
              : null;

            return (
              <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/30 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-emerald-950 dark:text-emerald-200">
                    Multi-Unit Selling (Box → Strip → Loose Tablet/Capsule)
                  </span>
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Auto-Calculates Strip &amp; Tablet Prices
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label htmlFor="med-units-per-strip" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Units per Strip
                    </label>
                    <input
                      id="med-units-per-strip"
                      type="number"
                      step="any"
                      min="1"
                      value={unitsPerStrip}
                      onChange={(e) => {
                        const val = e.target.value;
                        setUnitsPerStrip(val);
                        syncFromBoxFields(val, stripsPerBox, boxPurchasePrice, boxRetailPrice);
                      }}
                      placeholder="e.g. 10"
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="med-strips-per-box" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Strips per Box
                    </label>
                    <input
                      id="med-strips-per-box"
                      type="number"
                      step="any"
                      min="1"
                      value={stripsPerBox}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStripsPerBox(val);
                        syncFromBoxFields(unitsPerStrip, val, boxPurchasePrice, boxRetailPrice);
                      }}
                      placeholder="e.g. 10"
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="med-box-tp" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Box TP (Purchase)
                    </label>
                    <input
                      id="med-box-tp"
                      type="number"
                      step="any"
                      min="0"
                      value={boxPurchasePrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBoxPurchasePrice(val);
                        syncFromBoxFields(unitsPerStrip, stripsPerBox, val, boxRetailPrice);
                      }}
                      placeholder="e.g. 800"
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="med-box-mrp" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Box MRP (Retail)
                    </label>
                    <input
                      id="med-box-mrp"
                      type="number"
                      step="any"
                      min="0"
                      value={boxRetailPrice}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBoxRetailPrice(val);
                        syncFromBoxFields(unitsPerStrip, stripsPerBox, boxPurchasePrice, val);
                      }}
                      placeholder="e.g. 1000"
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>
                </div>
                {hasMulti && previewCalc && (
                  <div className="space-y-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-900/60">
                    <div
                      data-testid="pharmacy-multi-unit-preview"
                      className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono text-emerald-900 dark:text-emerald-200"
                    >
                      <div className="rounded-lg bg-white/80 dark:bg-slate-900/60 px-2.5 py-1.5 border border-emerald-200/70 dark:border-emerald-900/60">
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Strip Price</div>
                        <div>
                          TP <strong>{previewCalc.stripPurchasePrice}</strong> · MRP{' '}
                          <strong>{previewCalc.stripRetailPrice}</strong>
                        </div>
                      </div>
                      <div className="rounded-lg bg-white/80 dark:bg-slate-900/60 px-2.5 py-1.5 border border-emerald-200/70 dark:border-emerald-900/60">
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Single Tablet</div>
                        <div>
                          TP <strong>{previewCalc.unitPurchasePrice}</strong> · MRP{' '}
                          <strong>{previewCalc.unitRetailPrice}</strong>
                        </div>
                      </div>
                      <div className="col-span-2 sm:col-span-1 rounded-lg bg-white/80 dark:bg-slate-900/60 px-2.5 py-1.5 border border-emerald-200/70 dark:border-emerald-900/60">
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Box Pack</div>
                        <div>
                          <strong>{previewCalc.totalUnitsPerBox}</strong> units / box
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="med-box-stock-calc" className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        Stock by Boxes:
                      </label>
                      <input
                        id="med-box-stock-calc"
                        type="number"
                        step="any"
                        min="0"
                        value={boxStockInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setBoxStockInput(raw);
                          const boxes = parseFloat(raw);
                          if (Number.isFinite(boxes) && boxes >= 0) {
                            setStock(String(roundQty(boxes * previewCalc.totalUnitsPerBox)));
                          }
                        }}
                        placeholder="e.g. 5 boxes"
                        className="w-28 min-h-[32px] px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono text-xs"
                      />
                      <span className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300">
                        = <strong>{stock || 0}</strong> base tablets/units
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Distributor / Bulk Pack Conversion + Wholesale Rate Bar */}
          {itemType === 'product' && profile.showBulkUnits && (
            <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/25 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-emerald-950 dark:text-emerald-200">
                  Wholesale &amp; Bulk Pack Conversion (Carton / Box → Units)
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Optional
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor="med-wholesale-direct" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Wholesale / Trade Rate
                  </label>
                  <input
                    id="med-wholesale-direct"
                    type="number"
                    step="any"
                    min="0"
                    value={wholesalePrice}
                    onChange={(e) => setWholesalePrice(e.target.value)}
                    placeholder="Per unit rate"
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="med-bulk-unit-name" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Bulk Pack Name
                  </label>
                  <input
                    id="med-bulk-unit-name"
                    type="text"
                    value={bulkUnitName}
                    onChange={(e) => setBulkUnitName(e.target.value)}
                    placeholder="e.g. Carton / Box / Dozen"
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor="med-units-per-bulk" className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Units per {bulkUnitName.trim() || 'Carton'}
                  </label>
                  <input
                    id="med-units-per-bulk"
                    type="number"
                    step="any"
                    min="1"
                    value={unitsPerBulk}
                    onChange={(e) => setUnitsPerBulk(e.target.value)}
                    placeholder="e.g. 24"
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>
              {bulkUnitName.trim() && (parseFloat(unitsPerBulk) || 0) > 1 && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-200/70 dark:border-emerald-900/60">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    Quick Convert Stock:
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={bulkStockInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setBulkStockInput(raw);
                      const num = parseFloat(raw);
                      if (Number.isFinite(num) && num >= 0) {
                        setStock(String(convertBulkToBaseUnits(num, parseFloat(unitsPerBulk) || 1)));
                      }
                    }}
                    placeholder={`Enter ${bulkUnitName.trim()}s...`}
                    className="w-28 min-h-[34px] px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono text-xs"
                  />
                  <span className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300">
                    = <strong>{stock || 0}</strong> base units ({unitsPerBulk} per {bulkUnitName.trim()})
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowExtended((prev) => !prev)}
              className="w-full flex items-center justify-between font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <span>
                {profile.showWholesaleToggle
                  ? 'MRP, GST / HSN & Extra Tracking'
                  : 'MRP, GST / HSN & Extra Details'}
              </span>
              <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">
                {showExtended ? 'Hide' : 'Show Fields'}
              </span>
            </button>
            {showExtended && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">MRP</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={mrp}
                    onChange={(e) => setMrp(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">GST Slab (%)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">HSN / SAC Code</label>
                  <input
                    type="text"
                    value={hsnCode}
                    onChange={(e) => setHsnCode(e.target.value)}
                    placeholder={itemType === 'service' ? 'SAC 9993' : profile.labels.hsnPlaceholder}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                {itemType === 'product' && (
                  <>
                    {profile.showMfgDate && (
                      <div>
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Mfg Date</label>
                        <input
                          type="date"
                          value={mfgDate}
                          onChange={(e) => setMfgDate(e.target.value)}
                          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Size / Variant</label>
                      <input
                        type="text"
                        value={sizeVariant}
                        onChange={(e) => setSizeVariant(e.target.value)}
                        placeholder={profile.labels.packPlaceholder}
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-3">
                      <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Serial / Item Ref</label>
                      <input
                        type="text"
                        value={serialNumber}
                        onChange={(e) => setSerialNumber(e.target.value)}
                        placeholder="Optional serial / reference code"
                        className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono"
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {itemType === 'product' && profile.showRx && (
            <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={rx}
                onChange={(e) => setRx(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-rose-600"
              />
              <span>Requires Prescription [Rx]</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              onClick={() => primeAudioContext()}
              className="min-h-[42px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold cursor-pointer"
            >
              {editingMedicine ? 'Save Changes' : `Add ${profile.labels.itemSingular}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
