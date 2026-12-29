import { useMemo, useState } from 'react';

export default function ProfitView({ products = [], business = {} }) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('profit');
  const cur = business?.currency || 'USD';
  const sec = business?.secondary_currency || '';
  const rate = Number(business?.exchange_rate || 0);

  const fmt = (n) => `${cur} ${Number(n || 0).toFixed(2)}`;
  const fmtSec = (n) => (sec && rate > 0 ? `${sec} ${(Number(n || 0) * rate).toFixed(2)}` : '');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .map((p) => {
        const stock = Math.max(0, Number(p.stock || 0));
        const cost = Number(p.cost || 0);
        const price = Number(p.price || 0);
        const unitProfit = price - cost;
        const margin = price > 0 ? (unitProfit / price) * 100 : 0;
        const totalCost = cost * stock;
        const totalRetail = price * stock;
        const totalProfit = unitProfit * stock;
        return { ...p, stock, cost, price, unitProfit, margin, totalCost, totalRetail, totalProfit };
      })
      .filter((r) => !q || r.name?.toLowerCase().includes(q) || r.category?.toLowerCase().includes(q) || r.sku?.toLowerCase().includes(q))
      .sort((a, b) => {
        if (sortBy === 'margin') return b.margin - a.margin;
        if (sortBy === 'cost') return b.totalCost - a.totalCost;
        if (sortBy === 'stock') return b.stock - a.stock;
        return b.totalProfit - a.totalProfit;
      });
  }, [products, query, sortBy]);

  const totals = useMemo(() => {
    const t = rows.reduce(
      (acc, r) => {
        acc.units += r.stock;
        acc.cost += r.totalCost;
        acc.retail += r.totalRetail;
        acc.profit += r.totalProfit;
        return acc;
      },
      { units: 0, cost: 0, retail: 0, profit: 0 }
    );
    t.margin = t.retail > 0 ? (t.profit / t.retail) * 100 : 0;
    return t;
  }, [rows]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Stock Profit Forecast</h1>
          <p className="text-sm text-slate-400">
            Projected profit from all products currently in stock (Selling Price minus Buying Cost)
          </p>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by product or category..."
            className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white w-56"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white"
          >
            <option value="profit">Sort: Highest Profit</option>
            <option value="margin">Sort: Highest Margin %</option>
            <option value="cost">Sort: Highest Stock Cost</option>
            <option value="stock">Sort: Most Units</option>
          </select>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">Total Stock Cost</div>
          <div className="text-2xl font-bold text-white mt-1">{fmt(totals.cost)}</div>
          <div className="text-xs text-slate-500 mt-1">{totals.units} total units in stock</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">Expected Retail Sales</div>
          <div className="text-2xl font-bold text-sky-400 mt-1">{fmt(totals.retail)}</div>
          {sec && rate > 0 && <div className="text-xs text-slate-500 mt-1">{fmtSec(totals.retail)}</div>}
        </div>
        <div className="bg-slate-900 border border-emerald-500/30 rounded-xl p-4">
          <div className="text-xs uppercase tracking-wider text-emerald-400">Projected Gross Profit</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">{fmt(totals.profit)}</div>
          {sec && rate > 0 && <div className="text-xs text-emerald-500/70 mt-1">{fmtSec(totals.profit)}</div>}
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="text-xs uppercase tracking-wider text-slate-400">Average Profit Margin</div>
          <div className="text-2xl font-bold text-amber-400 mt-1">{totals.margin.toFixed(1)}%</div>
          <div className="text-xs text-slate-500 mt-1">Across {rows.length} products</div>
        </div>
      </div>

      {/* Product Breakdown Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-800 text-xs uppercase text-slate-400">
              <th className="py-3 px-4">Product</th>
              <th className="py-3 px-4 text-right">Stock</th>
              <th className="py-3 px-4 text-right">Bought At</th>
              <th className="py-3 px-4 text-right">Selling At</th>
              <th className="py-3 px-4 text-right">Unit Profit</th>
              <th className="py-3 px-4 text-right">Total Cost</th>
              <th className="py-3 px-4 text-right">Projected Profit</th>
              <th className="py-3 px-4 text-right">Margin</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-800/40">
                <td className="py-3 px-4">
                  <div className="font-medium text-white">{r.name}</div>
                  <div className="text-xs text-slate-500">{r.category || 'General'}</div>
                </td>
                <td className="py-3 px-4 text-right text-slate-200 font-medium">{r.stock}</td>
                <td className="py-3 px-4 text-right text-slate-300">{fmt(r.cost)}</td>
                <td className="py-3 px-4 text-right text-slate-200">{fmt(r.price)}</td>
                <td className={`py-3 px-4 text-right font-medium ${r.unitProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fmt(r.unitProfit)}
                </td>
                <td className="py-3 px-4 text-right text-slate-300">{fmt(r.totalCost)}</td>
                <td className={`py-3 px-4 text-right font-bold ${r.totalProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fmt(r.totalProfit)}
                </td>
                <td className="py-3 px-4 text-right text-slate-300">{r.margin.toFixed(1)}%</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan="8" className="py-8 text-center text-slate-500">
                  No products found. Add items in Inventory to see projected profits.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}