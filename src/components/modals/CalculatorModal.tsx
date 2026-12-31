import React, { useEffect, useState } from 'react';
import { Copy, Delete, X } from 'lucide-react';
import { round2 } from '../../utils/posLogic';

interface CalculatorModalProps {
  open: boolean;
  onClose: () => void;
  onUseAsCashPaid: (val: number) => void;
  onUseAsCost?: (val: number) => void;
  onUseAsRetail?: (val: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const CalculatorModal: React.FC<CalculatorModalProps> = ({
  open,
  onClose,
  onUseAsCashPaid,
  onUseAsCost,
  onUseAsRetail,
  onNotify,
}) => {
  const [display, setDisplay] = useState('0');
  const [prev, setPrev] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [resetNext, setResetNext] = useState(false);
  const [pctAmt, setPctAmt] = useState('');
  const [pctRate, setPctRate] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const safeResult = (val: number, decimals = 4): number => {
    if (!Number.isFinite(val)) return 0;
    const rounded = Number(val.toFixed(decimals));
    return Number.isFinite(rounded) ? (Object.is(rounded, -0) ? 0 : rounded) : 0;
  };

  const inputDigit = (d: string) => {
    if (resetNext) {
      setDisplay(d === '.' ? '0.' : d);
      setResetNext(false);
    } else if (d === '.' && display.includes('.')) {
      return;
    } else {
      setDisplay(display === '0' && d !== '.' ? d : display + d);
    }
  };

  const clearAll = () => {
    setDisplay('0');
    setPrev(null);
    setOp(null);
    setResetNext(false);
  };

  const backspace = () => {
    if (resetNext) return;
    setDisplay(display.length > 1 ? display.slice(0, -1) : '0');
  };

  const compute = (a: number, b: number, operator: string) => {
    if (operator === '+') return a + b;
    if (operator === '-') return a - b;
    if (operator === '*') return a * b;
    if (operator === '/') return b === 0 ? 0 : a / b;
    return b;
  };

  const pressOp = (nextOp: string) => {
    const curr = parseFloat(display) || 0;
    if (prev !== null && op && !resetNext) {
      const res = safeResult(compute(prev, curr, op), 4);
      setDisplay(String(res));
      setPrev(res);
    } else {
      setPrev(curr);
    }
    setOp(nextOp);
    setResetNext(true);
  };

  const pressEquals = () => {
    if (prev === null || !op) return;
    const curr = parseFloat(display) || 0;
    const res = safeResult(compute(prev, curr, op), 4);
    setDisplay(String(res));
    setPrev(null);
    setOp(null);
    setResetNext(true);
  };

  const pressPercent = () => {
    const curr = parseFloat(display) || 0;
    if (prev !== null && (op === '+' || op === '-')) {
      setDisplay(String(safeResult((prev * curr) / 100, 4)));
    } else {
      setDisplay(String(safeResult(curr / 100, 6)));
    }
  };

  const applyQuickPct = (mode: 'of' | 'off' | 'add') => {
    const amt = parseFloat(pctAmt) || 0;
    const rate = parseFloat(pctRate) || 0;
    const part = (amt * rate) / 100;
    const res = mode === 'off' ? amt - part : mode === 'add' ? amt + part : part;
    setDisplay(String(round2(safeResult(res, 4))));
    setPrev(null);
    setOp(null);
    setResetNext(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="POS & Percentage Calculator"
        className="w-full sm:max-w-sm bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">POS & Percentage Calculator</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calculator"
            className="w-8 h-8 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {/* Display */}
          <div className="rounded-xl bg-slate-900 dark:bg-slate-950 border border-transparent dark:border-slate-800 text-white p-3.5 text-right">
            <div className="text-xs font-mono text-slate-400 min-h-[16px]">
              {prev !== null && op ? `${prev} ${op}` : ''}
            </div>
            <div className="font-mono text-2xl font-extrabold tabular-nums truncate">{display}</div>
          </div>

          {/* Keypad */}
          <div className="grid grid-cols-4 gap-1.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
            <button
              type="button"
              onClick={clearAll}
              className="min-h-[42px] rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/70"
            >
              C
            </button>
            <button
              type="button"
              onClick={backspace}
              aria-label="Backspace"
              className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center"
            >
              <Delete className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={pressPercent}
              className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              %
            </button>
            <button
              type="button"
              onClick={() => pressOp('/')}
              className="min-h-[42px] rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70"
            >
              ÷
            </button>

            {['7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => inputDigit(d)}
                className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => pressOp('*')}
              className="min-h-[42px] rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70"
            >
              ×
            </button>

            {['4', '5', '6'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => inputDigit(d)}
                className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => pressOp('-')}
              className="min-h-[42px] rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70"
            >
              −
            </button>

            {['1', '2', '3'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => inputDigit(d)}
                className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => pressOp('+')}
              className="min-h-[42px] rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/70"
            >
              +
            </button>

            <button
              type="button"
              onClick={() => {
                const n = -(parseFloat(display) || 0);
                setDisplay(Object.is(n, -0) || n === 0 ? '0' : String(n));
              }}
              className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              ±
            </button>
            <button
              type="button"
              onClick={() => inputDigit('0')}
              className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => inputDigit('.')}
              className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              .
            </button>
            <button
              type="button"
              onClick={pressEquals}
              className="min-h-[42px] rounded-xl bg-emerald-700 text-white hover:bg-emerald-800"
            >
              =
            </button>
          </div>

          {/* Quick Percentage Helper */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-2.5 space-y-2 text-xs">
            <div className="font-bold text-slate-700 dark:text-slate-200">Quick Discount / Margin Helper</div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                step="any"
                value={pctAmt}
                onChange={(e) => setPctAmt(e.target.value)}
                placeholder="Amount"
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
              />
              <input
                type="number"
                step="any"
                value={pctRate}
                onChange={(e) => setPctRate(e.target.value)}
                placeholder="Rate %"
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono"
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => applyQuickPct('of')}
                className="min-h-[34px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-slate-200 font-bold hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                % Of
              </button>
              <button
                type="button"
                onClick={() => applyQuickPct('off')}
                className="min-h-[34px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-slate-200 font-bold hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                -% Off
              </button>
              <button
                type="button"
                onClick={() => applyQuickPct('add')}
                className="min-h-[34px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-slate-200 font-bold hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                +% Add
              </button>
            </div>
          </div>

          {(onUseAsCost || onUseAsRetail) && (
            <div className="grid grid-cols-2 gap-2">
              {onUseAsCost && (
                <button
                  type="button"
                  onClick={() => {
                    const val = Math.max(0, round2(parseFloat(display) || 0));
                    onUseAsCost(val);
                    onClose();
                  }}
                  className="min-h-[38px] rounded-xl bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold cursor-pointer"
                >
                  Use as Cost
                </button>
              )}
              {onUseAsRetail && (
                <button
                  type="button"
                  onClick={() => {
                    const val = Math.max(0.01, round2(parseFloat(display) || 0));
                    onUseAsRetail(val);
                    onClose();
                  }}
                  className="min-h-[38px] rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 text-xs font-bold cursor-pointer"
                >
                  Use as Retail
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(display)
                  .then(() => onNotify(`Copied ${display}`, 'success'))
                  .catch(() => onNotify('Could not copy to clipboard.', 'error'));
              }}
              className="min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const val = Math.max(0, parseFloat(display) || 0);
                onUseAsCashPaid(val);
                onClose();
              }}
              className="min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
            >
              Use as Cash Paid
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
