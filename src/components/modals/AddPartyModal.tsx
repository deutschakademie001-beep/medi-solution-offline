import React, { useEffect, useState } from 'react';
import { Building2, Calendar, MapPin, Phone, Route, ShieldAlert, StickyNote, Trash2, UserCheck, UserPlus, X } from 'lucide-react';
import type { BusinessType, CurrencyCode, KhataPartyType, PriceTier } from '../../types/pos';
import { getBusinessProfile, resolvePartyGroupsForBusiness } from '../../utils/businessProfiles';

export interface SaveKhataPartyParams {
  partyId?: string;
  oldKey?: string;
  displayName: string;
  phone: string;
  partyType: KhataPartyType;
  dueDate: string;
  address: string;
  notes: string;
  taxId?: string;
  partyGroup?: string;
  routeArea?: string;
  salesmanName?: string;
  creditLimit?: number;
  defaultPriceTier?: PriceTier;
  openingBalance?: number;
  openingType?: 'gave' | 'got';
}

interface AddPartyModalProps {
  open: boolean;
  initialType: KhataPartyType;
  businessType?: BusinessType;
  partyGroups?: string[];
  editingParty?: {
    partyId?: string;
    key: string;
    displayName: string;
    phone: string;
    partyType: KhataPartyType;
    dueDate?: string;
    address?: string;
    notes?: string;
    taxId?: string;
    partyGroup?: string;
    routeArea?: string;
    salesmanName?: string;
    creditLimit?: number;
    defaultPriceTier?: PriceTier;
  } | null;
  currency: CurrencyCode;
  onClose: () => void;
  onSaveParty: (params: SaveKhataPartyParams) => void;
  onDeleteParty?: () => void;
}

export const AddPartyModal: React.FC<AddPartyModalProps> = ({
  open,
  initialType,
  businessType,
  partyGroups = ['Retail', 'Wholesale', 'Distributors', 'Hospitals / Clinics'],
  editingParty = null,
  currency,
  onClose,
  onSaveParty,
  onDeleteParty,
}) => {
  const profile = getBusinessProfile(businessType);
  const resolvedPartyGroups = resolvePartyGroupsForBusiness(partyGroups, businessType);
  const [partyType, setPartyType] = useState<KhataPartyType>(initialType);
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [taxId, setTaxId] = useState('');
  const [partyGroup, setPartyGroup] = useState('');
  const [routeArea, setRouteArea] = useState('');
  const [salesmanName, setSalesmanName] = useState('');
  const [creditLimit, setCreditLimit] = useState('');
  const [defaultPriceTier, setDefaultPriceTier] = useState<PriceTier>(profile.defaultPriceTier);
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingType, setOpeningType] = useState<'gave' | 'got'>('gave');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingParty) {
      const isUnnamed = /^walk-in udhaar\b/i.test(editingParty.displayName);
      setPartyType(editingParty.partyType);
      setDisplayName(isUnnamed ? '' : editingParty.displayName);
      setPhone(editingParty.phone || '');
      setDueDate(editingParty.dueDate || '');
      setAddress(editingParty.address || '');
      setNotes(editingParty.notes || '');
      setTaxId(editingParty.taxId || '');
      setPartyGroup(editingParty.partyGroup || '');
      setRouteArea(editingParty.routeArea || '');
      setSalesmanName(editingParty.salesmanName || '');
      setCreditLimit(
        editingParty.creditLimit && editingParty.creditLimit > 0 ? String(editingParty.creditLimit) : ''
      );
      setDefaultPriceTier(editingParty.defaultPriceTier || profile.defaultPriceTier);
      setOpeningBalance('');
      setOpeningType(editingParty.partyType === 'supplier' ? 'got' : 'gave');
    } else {
      setPartyType(initialType);
      setDisplayName('');
      setPhone('');
      setDueDate('');
      setAddress('');
      setNotes('');
      setTaxId('');
      setPartyGroup(
        initialType === 'supplier'
          ? resolvedPartyGroups[resolvedPartyGroups.length - 1] || ''
          : resolvedPartyGroups[0] || ''
      );
      setRouteArea('');
      setSalesmanName('');
      setCreditLimit('');
      setDefaultPriceTier(profile.defaultPriceTier);
      setOpeningBalance('');
      setOpeningType(initialType === 'supplier' ? 'got' : 'gave');
    }
    setError('');
  }, [open, initialType, editingParty, profile.defaultPriceTier, profile.id]);

  if (!open) return null;

  const showDistributorPartyFields =
    profile.showCreditLimits || profile.showRouteSalesman || profile.showWholesaleToggle;
  const currencyLabel = currency === 'USD' ? '$' : 'Rs.';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (!cleanName) {
      setError(`Please enter ${partyType === 'supplier' ? 'supplier' : 'customer'} name.`);
      return;
    }
    const parsedOpen = parseFloat(openingBalance);
    const validOpen = !editingParty && Number.isFinite(parsedOpen) && parsedOpen > 0 ? parsedOpen : 0;
    const parsedCreditLimit = parseFloat(creditLimit);
    const validCreditLimit =
      Number.isFinite(parsedCreditLimit) && parsedCreditLimit > 0 ? parsedCreditLimit : 0;

    onSaveParty({
      partyId: editingParty?.partyId,
      oldKey: editingParty?.key,
      displayName: cleanName,
      phone: phone.trim(),
      partyType,
      dueDate: dueDate.trim(),
      address: address.trim(),
      notes: notes.trim(),
      ...(taxId.trim() ? { taxId: taxId.trim() } : {}),
      ...(partyGroup.trim() ? { partyGroup: partyGroup.trim() } : {}),
      routeArea: routeArea.trim(),
      salesmanName: salesmanName.trim(),
      creditLimit: validCreditLimit,
      defaultPriceTier,
      ...(validOpen > 0 ? { openingBalance: validOpen, openingType } : {}),
    });
  };

  return (
    <div className="fixed inset-0 z-[65] bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {editingParty
                ? `Edit ${partyType === 'supplier' ? 'Supplier' : 'Customer'}`
                : `Add New ${partyType === 'supplier' ? 'Supplier' : 'Customer'}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              DigiKhata Contact &amp; Credit Terms
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close party modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-3.5 text-xs">
          {!editingParty && (
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setPartyType('customer');
                  setOpeningType('gave');
                }}
                className={`min-h-[38px] rounded-lg font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  partyType === 'customer'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Customer</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPartyType('supplier');
                  setOpeningType('got');
                }}
                className={`min-h-[38px] rounded-lg font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  partyType === 'supplier'
                    ? 'bg-indigo-700 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Supplier</span>
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-300 font-semibold">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="party-display-name"
              className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              {partyType === 'supplier' ? 'Supplier / Distributor Name *' : 'Customer Name *'}
            </label>
            <input
              id="party-display-name"
              type="text"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (error) setError('');
              }}
              placeholder={
                partyType === 'supplier'
                  ? businessType === 'retail_shop'
                    ? 'e.g. National Wholesale Traders'
                    : 'e.g. Makkah Distributors'
                  : profile.labels.customerPlaceholder
              }
              autoFocus
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-bold"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="party-group-select"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Party Group
              </label>
              <select
                id="party-group-select"
                value={partyGroup}
                onChange={(e) => setPartyGroup(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="">General / Unassigned</option>
                {Array.from(new Set([...resolvedPartyGroups, ...(partyGroup ? [partyGroup] : [])])).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="party-tax-id"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Tax ID (NTN / GSTIN)
              </label>
              <input
                id="party-tax-id"
                type="text"
                value={taxId}
                onChange={(e) => setTaxId(e.target.value)}
                placeholder="Optional tax registration no."
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="party-phone"
                className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                <Phone className="w-3.5 h-3.5 text-slate-400" />
                <span>Mobile / WhatsApp</span>
              </label>
              <input
                id="party-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0300-1234567"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
            <div>
              <label
                htmlFor="party-due-date"
                className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>Payment Due Date</span>
              </label>
              <input
                id="party-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
              />
            </div>
          </div>

          {/* Credit Limit, Default Price Tier, Route & Salesman Controls (Distributor Mode Only) */}
          {showDistributorPartyFields && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-3 space-y-2.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>Credit Limit, Rate &amp; Territory</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="party-credit-limit"
                  className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Credit Limit ({currencyLabel})
                </label>
                <input
                  id="party-credit-limit"
                  type="number"
                  step="any"
                  min="0"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  placeholder="No limit"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                />
              </div>
              <div>
                <span className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Default Billing Rate
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDefaultPriceTier('retail')}
                    className={`min-h-[38px] px-2 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                      defaultPriceTier === 'retail'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Retail
                  </button>
                  <button
                    type="button"
                    onClick={() => setDefaultPriceTier('wholesale')}
                    className={`min-h-[38px] px-2 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                      defaultPriceTier === 'wholesale'
                        ? 'bg-indigo-700 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Wholesale
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="party-route-area"
                  className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  <Route className="w-3.5 h-3.5 text-slate-400" />
                  <span>Route / Market Area</span>
                </label>
                <input
                  id="party-route-area"
                  type="text"
                  value={routeArea}
                  onChange={(e) => setRouteArea(e.target.value)}
                  placeholder="e.g. Main Bazar / North Route"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="party-salesman"
                  className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                  <span>Salesman / Order Booker</span>
                </label>
                <input
                  id="party-salesman"
                  type="text"
                  value={salesmanName}
                  onChange={(e) => setSalesmanName(e.target.value)}
                  placeholder="e.g. Bilal Ahmed"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>
          )}

          {!editingParty && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
              <label
                htmlFor="party-opening-balance"
                className="block font-bold text-slate-700 dark:text-slate-300"
              >
                Opening Balance ({currencyLabel}) — Optional
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  id="party-opening-balance"
                  type="number"
                  step="any"
                  min="0"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-bold tabular-nums"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOpeningType('gave')}
                    className={`min-h-[38px] px-2 rounded-lg text-[11px] font-bold cursor-pointer ${
                      openingType === 'gave'
                        ? 'bg-rose-600 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {partyType === 'supplier' ? 'Paid Advance' : 'Maine Lene'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpeningType('got')}
                    className={`min-h-[38px] px-2 rounded-lg text-[11px] font-bold cursor-pointer ${
                      openingType === 'got'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {partyType === 'supplier' ? 'Maine Dene' : 'Advance Liye'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="party-address"
              className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>Address / Shop Location (Optional)</span>
            </label>
            <input
              id="party-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Mohalla / Market / City"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="party-notes"
              className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300 mb-1"
            >
              <StickyNote className="w-3.5 h-3.5 text-slate-400" />
              <span>Notes (Optional)</span>
            </label>
            <input
              id="party-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Monthly billing on 5th"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            {editingParty && onDeleteParty ? (
              <button
                type="button"
                onClick={onDeleteParty}
                className="min-h-[42px] px-3 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Khata</span>
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`min-h-[42px] px-5 rounded-xl text-white font-extrabold cursor-pointer ${
                  partyType === 'supplier'
                    ? 'bg-indigo-700 hover:bg-indigo-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {editingParty ? 'Save Changes' : `Save ${partyType === 'supplier' ? 'Supplier' : 'Customer'}`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
