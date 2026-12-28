import { useRef, useState } from 'react'
import { Plus, Pencil, Trash2, PackagePlus, Upload, Download, X, Wand2 } from 'lucide-react'
import { saveProduct, deleteProduct, restockProduct, importProductsCsv } from './db'

const cash = n => Number(n || 0).toFixed(2)
const emptyForm = { name: '', category: 'General', sku: '', barcode: '', cost: '', price: '', stock: 0, low_stock_threshold: 5 }

export default function InventoryView({ products, currency, onRefresh }) {
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [restockTarget, setRestockTarget] = useState(null)
  const [restockForm, setRestockForm] = useState({ qty: 10, unit_cost: '', supplier: '', note: '' })
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef()

  const filtered = products.filter(p =>
    `${p.name} ${p.sku || ''} ${p.barcode || ''} ${p.category || ''}`.toLowerCase().includes(search.toLowerCase())
  )

  const openAdd = () => { setForm(emptyForm); setErr(''); setModal('product') }
  const openEdit = p => {
    setForm({
      id: p.id, name: p.name, category: p.category || 'General', sku: p.sku || '', barcode: p.barcode || '',
      cost: p.cost ?? 0, price: p.price, stock: p.stock, low_stock_threshold: p.low_stock_threshold ?? 5
    })
    setErr(''); setModal('product')
  }
  const openRestock = p => {
    setRestockTarget(p)
    setRestockForm({ qty: 10, unit_cost: p.cost ?? 0, supplier: '', note: '' })
    setErr(''); setModal('restock')
  }

  const autoSku = () => {
    const code = `SKU-${Math.floor(1000 + Math.random() * 9000)}`
    setForm(f => ({ ...f, sku: code }))
  }

  const handleSave = async e => {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      await saveProduct({
        ...form,
        sku: form.sku.trim() || null,
        barcode: form.barcode.trim() || null,
        cost: Number(form.cost || 0),
        price: Number(form.price || 0),
        stock: parseInt(form.stock || 0, 10),
        low_stock_threshold: parseInt(form.low_stock_threshold || 5, 10),
      })
      setModal(null); setMsg(form.id ? 'Product updated.' : 'Product added.'); await onRefresh()
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }

  const handleDelete = async p => {
    if (!confirm(`Delete "${p.name}"?`)) return
    setErr(''); setMsg('')
    try { await deleteProduct(p.id); setMsg(`Deleted ${p.name}.`); await onRefresh() }
    catch (ex) { setErr(ex.message) }
  }

  const handleRestock = async e => {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      await restockProduct(restockTarget.id, {
        qty: parseInt(restockForm.qty, 10),
        unit_cost: Number(restockForm.unit_cost || 0),
        supplier: restockForm.supplier,
        note: restockForm.note,
      })
      setModal(null); setMsg(`Restocked ${restockTarget.name} (+${restockForm.qty}).`); await onRefresh()
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }

  const handleCsvUpload = async e => {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true); setErr(''); setMsg('')
    try {
      const res = await importProductsCsv(await file.text())
      setMsg(`CSV imported: ${res.created} created, ${res.updated} updated.${res.errors.length ? ` (${res.errors.length} skipped)` : ''}`)
      await onRefresh()
    } catch (ex) { setErr(ex.message) }
    finally { setBusy(false); e.target.value = '' }
  }

  const downloadCsv = (filename, content) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = filename; a.click()
  }

  const exportInventory = () => {
    const header = 'name,category,sku,barcode,cost,price,stock,low_stock_threshold'
    const rows = products.map(p => [
      `"${(p.name || '').replace(/"/g, '""')}"`, `"${(p.category || 'General').replace(/"/g, '""')}"`,
      p.sku || '', p.barcode || '', p.cost ?? 0, p.price, p.stock, p.low_stock_threshold ?? 5
    ].join(','))
    downloadCsv('inventory-export.csv', [header, ...rows].join('\n'))
  }

  const downloadTemplate = () => {
    downloadCsv('sample-products.csv',
      'name,category,sku,barcode,cost,price,stock,low_stock_threshold\n"Sample Soda 500ml","Drinks","DRK001","6001234567890",0.60,1.00,40,10')
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Inventory & Stock</h2>
          <p className="text-sm text-slate-500">Add products, receive new stock, or bulk upload via CSV</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={downloadTemplate}><Download size={16} /> Sample CSV</button>
          <button className="btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy}><Upload size={16} /> Import CSV</button>
          <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleCsvUpload} />
          <button className="btn-ghost" onClick={exportInventory}><Download size={16} /> Export</button>
          <button className="btn" onClick={openAdd}><Plus size={16} /> Add Product</button>
        </div>
      </div>

      {msg && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-600 dark:text-emerald-400">{msg}</div>}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-500">{err}</div>}

      <input className="field max-w-md" placeholder="Filter inventory by name, SKU, barcode, or category..." value={search} onChange={e => setSearch(e.target.value)} />

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
            <tr>
              <th className="py-2">Product</th><th>Category</th><th>SKU / Barcode</th>
              <th className="text-right">Cost</th><th className="text-right">Price</th>
              <th className="text-right">Stock</th><th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map(p => (
              <tr key={p.id}>
                <td className="py-2.5 font-medium">{p.name}</td>
                <td className="text-slate-500">{p.category || 'General'}</td>
                <td className="font-mono text-xs text-slate-500">{p.sku || '—'}<br />{p.barcode || ''}</td>
                <td className="text-right">{currency} {cash(p.cost)}</td>
                <td className="text-right font-semibold">{currency} {cash(p.price)}</td>
                <td className={`text-right font-bold ${p.stock <= (p.low_stock_threshold ?? 5) ? 'text-rose-500' : ''}`}>{p.stock}</td>
                <td className="text-right">
                  <div className="inline-flex gap-1">
                    <button onClick={() => openRestock(p)} className="rounded-lg bg-emerald-500/15 p-1.5 text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400" title="Restock"><PackagePlus size={16} /></button>
                    <button onClick={() => openEdit(p)} className="rounded-lg bg-slate-200 p-1.5 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700" title="Edit"><Pencil size={16} /></button>
                    <button onClick={() => handleDelete(p)} className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500 hover:bg-rose-500/25" title="Delete"><Trash2 size={16} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal === 'product' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <form onSubmit={handleSave} className="card w-full max-w-lg space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">{form.id ? 'Edit Product' : 'Add New Product'}</h3>
              <button type="button" onClick={() => setModal(null)}><X size={18} /></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2"><label className="text-xs text-slate-500">Product Name *</label><input className="field" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
              <div><label className="text-xs text-slate-500">Category</label><input className="field" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} /></div>
              <div>
                <label className="text-xs text-slate-500">SKU (optional)</label>
                <div className="flex gap-1.5">
                  <input className="field" placeholder="Skip or click Auto" value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })} />
                  <button type="button" onClick={autoSku} className="btn-ghost shrink-0 px-2.5" title="Auto-generate SKU"><Wand2 size={15} /></button>
                </div>
              </div>
              <div className="sm:col-span-2"><label className="text-xs text-slate-500">Barcode (optional — scan or leave blank)</label><input className="field" placeholder="Optional" value={form.barcode} onChange={e => setForm({ ...form, barcode: e.target.value })} /></div>
              <div><label className="text-xs text-slate-500">Cost Price ({currency}) *</label><input className="field" type="number" step="0.01" min="0" required value={form.cost} onChange={e => setForm({ ...form, cost: e.target.value })} /></div>
              <div><label className="text-xs text-slate-500">Selling Price ({currency}) *</label><input className="field" type="number" step="0.01" min="0" required value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} /></div>
              <div><label className="text-xs text-slate-500">Stock on Hand *</label><input className="field" type="number" required value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value })} /></div>
              <div><label className="text-xs text-slate-500">Low-Stock Alert At *</label><input className="field" type="number" min="0" required value={form.low_stock_threshold} onChange={e => setForm({ ...form, low_stock_threshold: e.target.value })} /></div>
            </div>
            {err && <p className="text-sm text-rose-500">{err}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Save Product'}</button>
            </div>
          </form>
        </div>
      )}

      {modal === 'restock' && restockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <form onSubmit={handleRestock} className="card w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Receive Stock: {restockTarget.name}</h3>
              <button type="button" onClick={() => setModal(null)}><X size={18} /></button>
            </div>
            <p className="text-xs text-slate-500">Current stock: <b>{restockTarget.stock}</b></p>
            <div><label className="text-xs text-slate-500">Quantity Received</label><input className="field" type="number" min="1" required value={restockForm.qty} onChange={e => setRestockForm({ ...restockForm, qty: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Unit Cost Price ({currency})</label><input className="field" type="number" step="0.01" min="0" required value={restockForm.unit_cost} onChange={e => setRestockForm({ ...restockForm, unit_cost: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Supplier (optional)</label><input className="field" value={restockForm.supplier} onChange={e => setRestockForm({ ...restockForm, supplier: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Note / Invoice # (optional)</label><input className="field" value={restockForm.note} onChange={e => setRestockForm({ ...restockForm, note: e.target.value })} /></div>
            {err && <p className="text-sm text-rose-500">{err}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-ghost" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Confirm Restock'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
