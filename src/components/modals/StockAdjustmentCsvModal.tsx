import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, History, SlidersHorizontal, Upload, X } from 'lucide-react';
import type {
  CurrencyCode,
  Medicine,
  StockAdjustmentReason,
  StockAdjustmentRecord,
} from '../../types/pos';
import { formatMoney, roundQty } from '../../utils/posLogic';
import {
  buildCsvContent,
  buildInventoryCsvTemplate,
  parseInventoryCsvImport,
} from '../../utils/vyaparLogic';
import { sanitizeDriveFilenamePart } from '../../utils/googleDriveHelpers';

interface StockAdjustmentCsvModalProps {
  open: boolean;
  initialTab?: 'adjustment' | 'csv';
  storeName?: string;
  medicines: Medicine[];
  stockAdjustments: StockAdjustmentRecord[];
  currency: CurrencyCode;
  onClose: () => void;
  onApplyStockAdjustment: (params: {
    med: Medicine;
    adjustmentType: 'add' | 'reduce';
    qty: number;
    reason: StockAdjustmentReason;
    note: string;
  }) => void;
  onImportMedicines: (items: Medicine[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const StockAdjustmentCsvModal: React.FC<StockAdjustmentCsvModalProps> = ({
  open,
  initialTab = 'adjustment',
  storeName,
  medicines,
  stockAdjustments,
  currency,
  onClose,
  onApplyStockAdjustment,
  onImportMedicines,
  onNotify,
}) => {
  const [tab, setTab] = useState<'adjustment' | 'csv'>(initialTab);
  const [medId, setMedId] = useState(medicines[0]?.id || '');
  const [adjType, setAdjType] = useState<'add' | 'reduce'>('reduce');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState<StockAdjustmentReason>('damaged');
  const [note, setNote] = useState('');
  const [csvText, setCsvText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const selectedMed = medicines.find((m) => m.id === medId) || medicines[0];

  const handleSubmitAdj = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMed) return;
    const cleanQty = roundQty(parseFloat(qty) || 0);
    if (cleanQty <= 0) return;
    onApplyStockAdjustment({
      med: selectedMed,
      adjustmentType: adjType,
      qty: cleanQty,
      reason,
      note,
    });
    setQty('1');
    setNote('');
  };

  const handleDownloadTemplate = () => {
    const csv = buildInventoryCsvTemplate();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeDriveFilenamePart(storeName || 'Store')}_Inventory_Template.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify('Inventory CSV template downloaded!', 'success');
  };

  const handleExportCatalog = () => {
    const headers = [
      'name',
      'generic',
      'category',
      'itemType',
      'pack',
      'batch',
      'mfgDate',
      'expiry',
      'cost',
      'price',
      'wholesalePrice',
      'mrp',
      'taxRate',
      'hsnCode',
      'stock',
      'lowThreshold',
      'barcode',
      'sizeVariant',
      'serialNumber',
      'rx',
    ];
    const rows = medicines.map((m) => [
      m.name,
      m.generic,
      m.category,
      m.itemType || 'product',
      m.pack,
      m.batch,
      m.mfgDate || '',
      m.expiry,
      m.cost,
      m.price,
      m.wholesalePrice || '',
      m.mrp || '',
      m.taxRate || '',
      m.hsnCode || '',
      m.stock,
      m.lowThreshold,
      m.barcode || '',
      m.sizeVariant || '',
      m.serialNumber || '',
      String(Boolean(m.rx)),
    ]);
    const csv = buildCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeDriveFilenamePart(storeName || 'Store')}_Inventory_Export_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onNotify(`Exported ${medicines.length} items to CSV!`, 'success');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleRunImport = () => {
    try {
      const res = parseInventoryCsvImport(csvText, medicines);
      if (res.imported.length === 0) {
        onNotify('No valid rows found in CSV.', 'warning');
        return;
      }
      onImportMedicines(res.imported);
      onNotify(`Imported ${res.imported.length} items (${res.skippedRows} skipped).`, 'success');
      setCsvText('');
    } catch (err) {
      onNotify((err as Error).message || 'Invalid CSV format.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Stock Adjustments & Bulk CSV Import/Export
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 pt-3 flex gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-2.5">
          <button
            type="button"
            onClick={() => setTab('adjustment')}
            className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold cursor-pointer ${
              tab === 'adjustment'
                ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            Stock Adjustment & Audit Log
          </button>
          <button
            type="button"
            onClick={() => setTab('csv')}
            className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold cursor-pointer ${
              tab === 'csv'
                ? 'bg-slate-900 dark:bg-emerald-700 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            Bulk CSV Import / Export
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {tab === 'adjustment' ? (
            <>
              <form onSubmit={handleSubmitAdj} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Select Medicine / Item
                    </label>
                    <select
                      value={selectedMed?.id || ''}
                      onChange={(e) => setMedId(e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {medicines
                        .filter((m) => m.itemType !== 'service')
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} (Stock: {m.stock})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Adjustment Type
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAdjType('reduce');
                          setReason('damaged');
                        }}
                        className={`min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                          adjType === 'reduce'
                            ? 'bg-rose-700 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        Reduce Stock (-)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAdjType('add');
                          setReason('audit_add');
                        }}
                        className={`min-h-[38px] rounded-xl text-xs font-bold cursor-pointer ${
                          adjType === 'add'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        Add Stock (+)
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Quantity
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Reason
                    </label>
                    <select
                      value={reason}
                      onChange={(e) => setReason(e.target.value as StockAdjustmentReason)}
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="damaged">Damaged</option>
                      <option value="lost">Lost / Shrinkage</option>
                      <option value="expired">Expired Write-off</option>
                      <option value="opening">Opening Stock Correction</option>
                      <option value="audit_add">Audit Addition</option>
                      <option value="audit_reduce">Audit Deduction</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      Note
                    </label>
                    <input
                      type="text"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Audit note..."
                      className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Apply Stock Adjustment
                </button>
              </form>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                  <History className="w-3.5 h-3.5" />
                  <span>Adjustment Audit History ({stockAdjustments.length})</span>
                </div>
                <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-500">
                      <tr>
                        <th className="p-2.5">Date & Item</th>
                        <th className="p-2.5">Reason</th>
                        <th className="p-2.5 text-right">Qty Change</th>
                        <th className="p-2.5 text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {stockAdjustments.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-slate-400">
                            No stock adjustments logged yet.
                          </td>
                        </tr>
                      ) : (
                        stockAdjustments.map((a) => (
                          <tr key={a.id}>
                            <td className="p-2.5">
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {a.medName}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                {new Date(a.date).toLocaleDateString()} {a.note ? `· ${a.note}` : ''}
                              </div>
                            </td>
                            <td className="p-2.5 uppercase text-[11px] font-semibold">
                              {a.reason.replace('_', ' ')}
                            </td>
                            <td
                              className={`p-2.5 text-right font-mono font-bold tabular-nums ${
                                a.adjustmentType === 'add'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {a.adjustmentType === 'add' ? `+${a.qty}` : `-${a.qty}`}
                            </td>
                            <td className="p-2.5 text-right font-mono tabular-nums">
                              {formatMoney(a.qty * a.unitCost, currency)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Download CSV Template</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCatalog}
                  className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Export Catalog CSV ({medicines.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="min-h-[38px] px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Load CSV File</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Paste CSV Content or Load File Above
                </label>
                <textarea
                  rows={7}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="name,generic,category,itemType,pack,batch,mfgDate,expiry,cost,price,wholesalePrice,mrp,taxRate,hsnCode,stock,lowThreshold,barcode"
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!csvText.trim()}
                  onClick={handleRunImport}
                  className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  Import Items from CSV
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
