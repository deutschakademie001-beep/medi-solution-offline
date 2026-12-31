import React, { useState } from 'react';
import {
  CheckCircle2,
  PackageCheck,
  Pill,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { BusinessType } from '../../types/pos';
import {
  BUSINESS_PROFILES,
  BUSINESS_TYPE_LIST,
} from '../../utils/businessProfiles';

interface BusinessModelModalProps {
  open: boolean;
  currentType: BusinessType;
  isFirstTimeSetup: boolean;
  onSelectBusiness: (businessType: BusinessType) => void;
  onOpenFullStoreSettings: () => void;
  onClose: () => void;
}

const BUSINESS_ICONS: Record<BusinessType, React.ComponentType<{ className?: string }>> = {
  pharmacy: Pill,
  retail_shop: ShoppingBag,
  distributor: PackageCheck,
};

export const BusinessModelModal: React.FC<BusinessModelModalProps> = ({
  open,
  currentType,
  isFirstTimeSetup,
  onSelectBusiness,
  onOpenFullStoreSettings,
  onClose,
}) => {
  const [selected, setSelected] = useState<BusinessType>(currentType);

  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (!isFirstTimeSetup && e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[80] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="business-model-modal-title"
        className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2
              id="business-model-modal-title"
              className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100"
            >
              {isFirstTimeSetup
                ? 'Choose Your Business Model'
                : 'Switch Active Business Workspace'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Each business opens its tailored POS interface while keeping all your saved data separated safely.
            </p>
          </div>
          {!isFirstTimeSetup && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close business model picker"
              className="w-9 h-9 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {BUSINESS_TYPE_LIST.map((bt) => {
            const prof = BUSINESS_PROFILES[bt];
            const Icon = BUSINESS_ICONS[bt];
            const active = selected === bt;
            return (
              <button
                key={bt}
                type="button"
                onClick={() => setSelected(bt)}
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-600 ring-2 ring-emerald-600/30'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        {prof.label}
                      </div>
                    </div>
                  </div>
                  {active && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                  {prof.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullStoreSettings();
            }}
            className="h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Full Store Settings
          </button>
          <button
            type="button"
            onClick={() => onSelectBusiness(selected)}
            className="h-10 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer"
          >
            Launch {BUSINESS_PROFILES[selected].shortLabel} Workspace
          </button>
        </div>
      </div>
    </div>
  );
};
