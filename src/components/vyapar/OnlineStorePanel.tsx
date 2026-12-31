import React, { useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Check,
  Copy,
  Globe,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  CurrencyCode,
  Medicine,
  OnlineStoreOrder,
  StoreSettings,
  VyaparSettings,
} from '../../types/pos';
import { formatMoney, round2 } from '../../utils/posLogic';
import { createOnlineOrderRecord, generateDeterministicQrMatrix } from '../../utils/vyaparLogic';
import { sanitizePaymentQrImageUrl } from '../../utils/qrImageHelper';

interface OnlineStorePanelProps {
  store: StoreSettings;
  vyaparSettings: VyaparSettings;
  medicines: Medicine[];
  onlineOrders: OnlineStoreOrder[];
  currency: CurrencyCode;
  onCreateOnlineOrder: (order: OnlineStoreOrder) => void;
  onUpdateOrderStatus: (order: OnlineStoreOrder, status: OnlineStoreOrder['status']) => void;
  onConvertOrderToSale: (order: OnlineStoreOrder) => void;
  onDeleteOnlineOrder: (order: OnlineStoreOrder) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const OnlineStorePanel: React.FC<OnlineStorePanelProps> = ({
  store,
  vyaparSettings,
  medicines,
  onlineOrders,
  currency,
  onCreateOnlineOrder,
  onUpdateOrderStatus,
  onConvertOrderToSale,
  onDeleteOnlineOrder,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [basket, setBasket] = useState<Array<{ medId: string; name: string; price: number; qty: number }>>([]);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [payPref, setPayPref] = useState<OnlineStoreOrder['paymentPreference']>('Cash on Delivery');

  const catalogItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return medicines
      .filter((m) => m.itemType === 'service' || (Number(m.stock) || 0) > 0)
      .filter((m) =>
        !q
          ? true
          : m.name.toLowerCase().includes(q) ||
            m.generic.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [medicines, search]);

  const basketTotal = useMemo(
    () => round2(basket.reduce((s, it) => s + it.price * it.qty, 0)),
    [basket]
  );

  const qrMatrix = useMemo(
    () => generateDeterministicQrMatrix(vyaparSettings.paymentQrValue || store.phone || store.name, 21),
    [vyaparSettings.paymentQrValue, store.phone, store.name]
  );

  const handleAddToBasket = (med: Medicine) => {
    setBasket((prev) => {
      const idx = prev.findIndex((p) => p.medId === med.id);
      if (idx >= 0) {
        return prev.map((p, i) => (i === idx ? { ...p, qty: p.qty + 1 } : p));
      }
      return [...prev, { medId: med.id, name: med.name, price: med.price, qty: 1 }];
    });
  };

  const handlePlaceTestOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (basket.length === 0) return;
    const ord = createOnlineOrderRecord({
      customerName: custName.trim() || 'Online Customer',
      customerPhone: custPhone.trim(),
      customerAddress: custAddress.trim(),
      items: basket,
      paymentPreference: payPref,
      existingOrders: onlineOrders,
    });
    onCreateOnlineOrder(ord);
    setBasket([]);
    setCustName('');
    setCustPhone('');
    setCustAddress('');
  };

  const handleCopyCatalogShareText = () => {
    const topItems = catalogItems
      .slice(0, 12)
      .map((m) => `- ${m.name}: ${formatMoney(m.price, currency)}`)
      .join('\n');
    const text = `*${store.name}* — Digital Catalog\n${vyaparSettings.onlineStoreTagline}\nTel: ${store.phone}\n\nAvailable Items:\n${topItems}`;
    navigator.clipboard
      ?.writeText(text)
      .then(() => onNotify('Digital store catalog message copied for WhatsApp!', 'success'))
      .catch(() => onNotify('Could not access clipboard.', 'warning'));
  };

  return (
    <div className="space-y-4">
      {/* Storefront Header Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              {store.name || 'My Online Store'} · Digital Catalog
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {vyaparSettings.onlineStoreEnabled
              ? vyaparSettings.onlineStoreTagline
              : 'Online Store is currently paused in Settings.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleCopyCatalogShareText}
          className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Share Store Catalog (WhatsApp)</span>
        </button>
      </div>

      {/* Storefront Interactive Catalog & Order Submission */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Live Online Catalog ({catalogItems.length} available)
            </h3>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search medicines or services..."
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {catalogItems.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {m.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {m.category} · {m.itemType === 'service' ? 'Service' : `In Stock: ${m.stock}`}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatMoney(m.price, currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddToBasket(m)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Customer Order Builder */}
        <form
          onSubmit={handlePlaceTestOrder}
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 h-fit"
        >
          <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-slate-100">
            <ShoppingBag className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>Submit Customer Order ({basket.length})</span>
          </div>

          {basket.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-400">
              Select items from the catalog to build an online storefront order.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {basket.map((it) => (
                <div
                  key={it.medId}
                  className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800 p-2 rounded-lg"
                >
                  <span className="truncate flex-1 font-semibold">
                    {it.name} x {it.qty}
                  </span>
                  <span className="font-mono font-bold mx-2 tabular-nums">
                    {formatMoney(it.price * it.qty, currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBasket((prev) => prev.filter((x) => x.medId !== it.medId))}
                    className="text-rose-600 font-bold"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          <input
            type="text"
            value={custName}
            onChange={(e) => setCustName(e.target.value)}
            placeholder="Customer Name"
            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={custPhone}
            onChange={(e) => setCustPhone(e.target.value)}
            placeholder="Phone / WhatsApp"
            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={custAddress}
            onChange={(e) => setCustAddress(e.target.value)}
            placeholder="Delivery Address / Pickup"
            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          />
          <select
            value={payPref}
            onChange={(e) =>
              setPayPref(e.target.value as OnlineStoreOrder['paymentPreference'])
            }
            className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="Cash on Delivery">Cash on Delivery</option>
            <option value="Online QR / Bank">Online QR / Bank</option>
          </select>

          {payPref === 'Online QR / Bank' && (
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <div className="p-1 bg-white rounded-lg">
                {sanitizePaymentQrImageUrl(vyaparSettings.paymentQrImageUrl) ? (
                  <img
                    src={sanitizePaymentQrImageUrl(vyaparSettings.paymentQrImageUrl)}
                    alt="Merchant Payment QR"
                    className="w-16 h-16 object-contain"
                  />
                ) : (
                  <svg viewBox="0 0 21 21" className="w-14 h-14" shapeRendering="crispEdges">
                    <rect width="21" height="21" fill="#ffffff" />
                    {qrMatrix.map((row, r) =>
                      row.map((on, c) =>
                        on ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#0f172a" /> : null
                      )
                    )}
                  </svg>
                )}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                Scan merchant QR to pay {formatMoney(basketTotal, currency)}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Order Total:</span>
            <span className="font-mono text-base font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatMoney(basketTotal, currency)}
            </span>
          </div>
          <button
            type="submit"
            disabled={basket.length === 0}
            className="w-full min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            Place Online Order
          </button>
        </form>
      </div>

      {/* Incoming Online Orders Queue */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
            Online Store Orders Queue ({onlineOrders.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500">
              <tr>
                <th className="p-3.5">Order #</th>
                <th className="p-3.5">Customer & Address</th>
                <th className="p-3.5">Items & Payment</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Total</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {onlineOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    No online store orders yet. Use the storefront catalog builder above to test or receive orders.
                  </td>
                </tr>
              ) : (
                [...onlineOrders]
                  .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
                  .map((ord) => (
                    <tr key={ord.id}>
                      <td className="p-3.5">
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {ord.orderNumber}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {new Date(ord.date).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {ord.customerName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {ord.customerPhone} · {ord.customerAddress || 'Store Pickup'}
                        </div>
                      </td>
                      <td className="p-3.5">
                        <div>{ord.items.length} items</div>
                        <div className="text-[11px] text-slate-500">{ord.paymentPreference}</div>
                      </td>
                      <td className="p-3.5 uppercase font-bold text-[11px]">
                        {ord.status}
                        {ord.convertedSaleId && (
                          <div className="font-mono text-emerald-700 dark:text-emerald-400">
                            → {ord.convertedSaleId}
                          </div>
                        )}
                      </td>
                      <td className="p-3.5 text-right font-mono font-extrabold tabular-nums">
                        {formatMoney(ord.totalAmount, currency)}
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {ord.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => onUpdateOrderStatus(ord, 'accepted')}
                              className="px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Accept</span>
                            </button>
                          )}
                          {(ord.status === 'pending' || ord.status === 'accepted') && (
                            <>
                              <button
                                type="button"
                                onClick={() => onConvertOrderToSale(ord)}
                                className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <ArrowRightCircle className="w-3.5 h-3.5" />
                                <span>Convert to Sale</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onUpdateOrderStatus(ord, 'cancelled')}
                                className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Cancel</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteOnlineOrder(ord)}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
