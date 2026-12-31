import React, { useMemo, useState } from 'react';
import { Barcode, Printer, X } from 'lucide-react';
import type { CurrencyCode, Medicine, StoreSettings } from '../../types/pos';
import { formatMoney } from '../../utils/posLogic';
import { generateBarcodeBars } from '../../utils/vyaparLogic';

interface BarcodeLabelsModalProps {
  open: boolean;
  medicines: Medicine[];
  store: StoreSettings;
  currency: CurrencyCode;
  onClose: () => void;
}

export const BarcodeLabelsModal: React.FC<BarcodeLabelsModalProps> = ({
  open,
  medicines,
  store,
  currency,
  onClose,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    medicines.slice(0, 6).map((m) => m.id)
  );
  const [copiesPerItem, setCopiesPerItem] = useState('2');

  const selectedMeds = useMemo(
    () => medicines.filter((m) => selectedIds.includes(m.id)),
    [medicines, selectedIds]
  );

  if (!open) return null;

  const copies = Math.min(12, Math.max(1, parseInt(copiesPerItem, 10) || 1));

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const labels: Medicine[] = [];
  for (const m of selectedMeds) {
    for (let i = 0; i < copies; i += 1) {
      labels.push(m);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Barcode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Printable Barcode Labels Sheet ({labels.length} labels)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[36px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Label Sheet</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close barcode labels modal"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4 overflow-y-auto">
          {/* Left selector */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                Copies Per Selected Item
              </label>
              <input
                type="number"
                min="1"
                max="12"
                value={copiesPerItem}
                onChange={(e) => setCopiesPerItem(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
              Select Medicines / Products
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1 border border-slate-200 dark:border-slate-800 rounded-xl p-2">
              {medicines.slice(0, 60).map((m) => (
                <label
                  key={m.id}
                  className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(m.id)}
                    onChange={() => toggleId(m.id)}
                  />
                  <span className="truncate flex-1 text-slate-800 dark:text-slate-100 font-semibold">
                    {m.name}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {formatMoney(m.price, currency)}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Right Label Sheet Preview */}
          <div className="md:col-span-2 bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {labels.map((m, idx) => {
                const code = m.barcode || m.id;
                const bars = generateBarcodeBars(code);
                let x = 0;
                const totalW = bars.reduce((s, b) => s + b, 0);
                return (
                  <div
                    key={`${m.id}-${idx}`}
                    className="bg-white text-black border border-dashed border-slate-400 rounded-lg p-2.5 text-center space-y-1"
                  >
                    <div className="text-[10px] font-bold uppercase truncate">
                      {store.name || 'MEDI SOLUTION'}
                    </div>
                    <div className="text-[11px] font-extrabold truncate">{m.name}</div>
                    <svg
                      viewBox={`0 0 ${totalW} 28`}
                      className="w-full h-8 mx-auto"
                      preserveAspectRatio="none"
                    >
                      {bars.map((w, bi) => {
                        const rect =
                          bi % 2 === 0 ? (
                            <rect key={bi} x={x} y={0} width={w} height={28} fill="#000000" />
                          ) : null;
                        x += w;
                        return rect;
                      })}
                    </svg>
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="truncate">{code}</span>
                      <span className="font-bold">
                        {formatMoney(m.mrp || m.price, currency)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
