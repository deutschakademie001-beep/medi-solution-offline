import React, { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type { BusinessType, CurrencyCode, ShiftHistoryEntry, ShiftInfo, ShiftStats } from '../../types/pos';
import { formatMoney } from '../../utils/posLogic';
import { getBusinessProfile, resolveStaffDisplayForBusiness } from '../../utils/businessProfiles';

interface ShiftModalProps {
  open: boolean;
  businessType?: BusinessType;
  shift: ShiftInfo;
  stats: ShiftStats;
  shiftHistory: ShiftHistoryEntry[];
  hideProfit: boolean;
  currency: CurrencyCode;
  onClose: () => void;
  onUpdateCurrentShift: (pharmacist: string, shiftName: string, openingFloat: number) => void;
  onSwitchShift: (pharmacist: string, shiftName: string, openingFloat: number) => void;
  onPrintZReport: () => void;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({
  open,
  businessType,
  shift,
  stats,
  shiftHistory,
  hideProfit,
  currency,
  onClose,
  onUpdateCurrentShift,
  onSwitchShift,
  onPrintZReport,
}) => {
  const profile = getBusinessProfile(businessType);
  const resolvedActiveStaff = resolveStaffDisplayForBusiness(shift.pharmacist, businessType);
  const [pharmacist, setPharmacist] = useState(resolvedActiveStaff);
  const [shiftName, setShiftName] = useState(shift.shiftName || 'Single Shift');
  const [openingFloat, setOpeningFloat] = useState(String(shift.openingFloat));

  useEffect(() => {
    if (!open) return;
    setPharmacist(resolveStaffDisplayForBusiness(shift.pharmacist, businessType));
    setShiftName(shift.shiftName || 'Single Shift');
    setOpeningFloat(String(shift.openingFloat));
  }, [open, shift, businessType]);

  if (!open) return null;

  const handleUpdateCurrent = () => {
    if (!pharmacist.trim()) return;
    onUpdateCurrentShift(
      pharmacist.trim(),
      shiftName || 'Single Shift',
      Math.max(0, parseFloat(openingFloat) || 0)
    );
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pharmacist.trim()) return;
    onSwitchShift(
      pharmacist.trim(),
      shiftName || 'Single Shift',
      Math.max(0, parseFloat(openingFloat) || 0)
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Shift & Cash Drawer"
        className="w-full sm:max-w-xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">Shift &amp; Cash Drawer</h2>
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold">
                Single Shift Mode
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Active: {resolvedActiveStaff} [{shift.shiftName || 'Single Shift'}] · {stats.count} invoices
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shift modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Drawer Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Opening Float</div>
              <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {formatMoney(stats.openingFloat, currency)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Cash + Khata</div>
              <div className="font-mono font-extrabold text-sm text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
                {formatMoney(stats.cashIn, currency)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Card / Wallet</div>
              <div className="font-mono font-extrabold text-sm text-indigo-700 dark:text-indigo-400 mt-0.5 tabular-nums">
                {formatMoney(stats.digitalIn, currency)}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70">
              <div className="text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300">Expected Drawer</div>
              <div className="font-mono font-extrabold text-sm text-emerald-900 dark:text-emerald-200 mt-0.5 tabular-nums">
                {formatMoney(stats.expectedDrawer, currency)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Shift Sales</div>
              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatMoney(stats.totalSales, currency)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">COGS</div>
              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {hideProfit ? '••••' : formatMoney(stats.totalCost, currency)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Net Bachat</div>
              <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {hideProfit ? '••••' : formatMoney(stats.totalProfit, currency)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Round-Off Adj.</div>
              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatMoney(stats.totalRoundOff, currency)}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                onClose();
                onPrintZReport();
              }}
              className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print 80mm Z-Report</span>
            </button>
          </div>

          {/* Update or Close / Start Shift */}
          <form onSubmit={handleSubmit} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="font-extrabold text-slate-800 dark:text-slate-200 uppercase tracking-wider text-[11px]">
                Manage Current Shift / Day Close
              </h3>
              <div className="flex gap-1.5 flex-wrap">
                {[
                  [resolvedActiveStaff || profile.labels.staffFallback, 'Single Shift'],
                  [resolvedActiveStaff || profile.labels.staffFallback, 'Morning'],
                  [resolvedActiveStaff || profile.labels.staffFallback, 'Evening'],
                  ['Night Duty', 'Night'],
                ].map(([p, s]) => (
                  <button
                    key={`${p}-${s}`}
                    type="button"
                    onClick={() => {
                      setPharmacist(p);
                      setShiftName(s);
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {profile.labels.shiftStaffFieldLabel}
                </label>
                <input
                  type="text"
                  required
                  value={pharmacist}
                  onChange={(e) => setPharmacist(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Shift Name</label>
                <select
                  value={shiftName}
                  onChange={(e) => setShiftName(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="Single Shift">Single Shift (Full Day)</option>
                  <option value="Morning">Morning</option>
                  <option value="Evening">Evening</option>
                  <option value="Night">Night</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">Opening Float</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleUpdateCurrent}
                className="w-full min-h-[42px] px-3 rounded-xl bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 dark:hover:bg-slate-600 text-white font-bold cursor-pointer"
              >
                Update Current Shift Name / Float
              </button>
              <button
                type="submit"
                className="w-full min-h-[42px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold cursor-pointer"
              >
                Close Shift &amp; Start Next Day
              </button>
            </div>
          </form>

          {/* Shift History */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="font-extrabold text-slate-800 dark:text-slate-200 uppercase tracking-wider text-[11px]">
              Recent Closed Shifts ({shiftHistory.length})
            </h3>
            {shiftHistory.length === 0 ? (
              <p className="text-slate-400 dark:text-slate-500">No closed shifts logged yet.</p>
            ) : (
              <div className="space-y-1.5">
                {shiftHistory.slice(0, 5).map((h) => (
                  <div
                    key={h.id + h.closedAt}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {h.pharmacist} [{h.shiftName}]
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        Closed: {new Date(h.closedAt).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      Drawer: {formatMoney(h.expectedDrawer, currency)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
