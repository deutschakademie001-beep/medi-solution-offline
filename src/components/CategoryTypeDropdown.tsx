import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, Tag, X } from 'lucide-react';
import type { Medicine } from '../types/pos';

interface CategoryTypeDropdownProps {
  categories: string[];
  medicines: Medicine[];
  activeCategory: string;
  onSelectCategory: (cat: string) => void;
  onAddCustomCategory?: (newCategory: string) => void;
  labelPrefix?: string;
}

export const CategoryTypeDropdown: React.FC<CategoryTypeDropdownProps> = ({
  categories,
  medicines,
  activeCategory,
  onSelectCategory,
  onAddCustomCategory,
  labelPrefix = 'Type',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const { mergedCategories, countsByCategory } = useMemo(() => {
    const counts = new Map<string, number>();
    const seenLower = new Map<string, string>();
    const ordered: string[] = [];

    const register = (raw: string | undefined) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      if (!seenLower.has(lower)) {
        seenLower.set(lower, clean);
        ordered.push(clean);
      }
    };

    for (const c of categories) register(c);
    for (const m of medicines) {
      const clean = String(m.category || '').trim();
      if (!clean) continue;
      register(clean);
      const canonical = seenLower.get(clean.toLowerCase()) || clean;
      counts.set(canonical, (counts.get(canonical) || 0) + 1);
    }

    return { mergedCategories: ordered, countsByCategory: counts };
  }, [categories, medicines]);

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mergedCategories;
    return mergedCategories.filter((c) => c.toLowerCase().includes(q));
  }, [mergedCategories, query]);

  const canCreateCustom = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed || !onAddCustomCategory) return false;
    return !mergedCategories.some((c) => c.toLowerCase() === trimmed.toLowerCase());
  }, [query, mergedCategories, onAddCustomCategory]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const activeCount =
    activeCategory === 'ALL' ? medicines.length : countsByCategory.get(activeCategory) || 0;

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (next) {
                setQuery('');
              }
              return next;
            });
          }}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label="Filter by product type or category"
          className={`w-full min-h-[34px] px-2.5 py-1 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
            activeCategory !== 'ALL'
              ? 'border-emerald-400 dark:border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <Tag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="truncate">
              {activeCategory === 'ALL'
                ? `${labelPrefix}: All (${medicines.length})`
                : `${activeCategory} (${activeCount})`}
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        {activeCategory !== 'ALL' && (
          <button
            type="button"
            onClick={() => {
              onSelectCategory('ALL');
              setOpen(false);
            }}
            aria-label="Reset category filter to All"
            title="Show all types"
            className="min-h-[34px] w-[34px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          aria-label="Medicine types and categories"
          className="absolute left-0 right-0 sm:min-w-[260px] mt-1.5 z-40 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden"
        >
          {/* Search types inside dropdown */}
          <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (filteredCategories.length > 0) {
                      onSelectCategory(filteredCategories[0]);
                      setOpen(false);
                    } else if (canCreateCustom && onAddCustomCategory) {
                      const nextCat = query.trim();
                      onAddCustomCategory(nextCat);
                      onSelectCategory(nextCat);
                      setOpen(false);
                    }
                  }
                }}
                placeholder="Search type / custom category..."
                className="w-full min-h-[34px] pl-8 pr-7 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear type search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Options list */}
          <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
            {(!query.trim() || 'all types'.includes(query.trim().toLowerCase())) && (
              <button
                type="button"
                role="option"
                aria-selected={activeCategory === 'ALL'}
                onClick={() => {
                  onSelectCategory('ALL');
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                  activeCategory === 'ALL'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  {activeCategory === 'ALL' && <Check className="w-3.5 h-3.5 shrink-0" />}
                  <span>All Types</span>
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                    activeCategory === 'ALL'
                      ? 'bg-emerald-800/80 text-emerald-100'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {medicines.length}
                </span>
              </button>
            )}

            {filteredCategories.map((cat) => {
              const selected = activeCategory === cat;
              const count = countsByCategory.get(cat) || 0;
              return (
                <button
                  key={cat}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onSelectCategory(cat);
                    setOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                    selected
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span className="truncate">{cat}</span>
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums shrink-0 ${
                      selected
                        ? 'bg-emerald-800/80 text-emerald-100'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}

            {filteredCategories.length === 0 && !canCreateCustom && (
              <div className="px-3 py-4 text-center text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                No matching type found.
              </div>
            )}

            {canCreateCustom && onAddCustomCategory && (
              <button
                type="button"
                onClick={() => {
                  const nextCat = query.trim();
                  onAddCustomCategory(nextCat);
                  onSelectCategory(nextCat);
                  setOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Add Custom Type &ldquo;{query.trim()}&rdquo;</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
