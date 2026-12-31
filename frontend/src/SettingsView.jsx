import BillingCard from './BillingCard';
import AccountSecurityCard from './AccountSecurityCard';
import { useEffect, useState } from 'react'
import { Save, UserPlus, Trash2 } from 'lucide-react'
import { updateSettings, fetchStaff, createStaff, deleteStaff } from './db'

const PERM_LABELS = [
  { key: 'pos', label: 'POS Till & Shifts' },
  { key: 'reports', label: 'Daily Sales & Stock Reports' },
  { key: 'costs', label: 'View Cost Prices & Profits' },
  { key: 'inventory', label: 'Manage Inventory & Restock' },
  { key: 'refunds', label: 'Approve Refunds & Change Rate' },
  { key: 'settings', label: 'Store Settings & Staff' },
]

const PRESETS = {
  Cashier: { pos: true, reports: false, costs: false, inventory: false, refunds: false, settings: false },
  'Stock Clerk': { pos: false, reports: true, costs: false, inventory: true, refunds: false, settings: false },
  Accountant: { pos: false, reports: true, costs: true, inventory: false, refunds: false, settings: false },
  Manager: { pos: true, reports: true, costs: true, inventory: true, refunds: true, settings: false },
}

export default function SettingsView({ business, currentUser, subscription, role, onRefresh }) {
  const [form, setForm] = useState({ ...business })
  const [staff, setStaff] = useState([])
  const [newStaff, setNewStaff] = useState({ username: '', password: '', title: 'Cashier', pin: '1234', permissions: { ...PRESETS.Cashier } })
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const loadStaff = async () => {
    try { setStaff(await fetchStaff()) } catch (e) { setErr(e.message) }
  }
  useEffect(() => { loadStaff() }, [])

  const applyPreset = name => setNewStaff(s => ({ ...s, title: name, permissions: { ...PRESETS[name] } }))
  const togglePerm = key => setNewStaff(s => ({ ...s, permissions: { ...s.permissions, [key]: !s.permissions[key] } }))

  const saveStore = async e => {
    e.preventDefault(); setBusy(true); setMsg(''); setErr('')
    try { await updateSettings(form); await onRefresh(); setMsg('Store settings saved.') }
    catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }

  const addStaff = async e => {
    e.preventDefault(); setBusy(true); setMsg(''); setErr('')
    try {
      await createStaff(newStaff)
      setNewStaff({ username: '', password: '', title: 'Cashier', pin: '1234', permissions: { ...PRESETS.Cashier } })
      setMsg('Staff account created.')
      await loadStaff()
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }

  const removeStaff = async s => {
    if (!confirm(`Remove staff account "${s.username}"?`)) return
    setMsg(''); setErr('')
    try { await deleteStaff(s.id); setMsg(`Removed ${s.username}.`); await loadStaff() }
    catch (ex) { setErr(ex.message) }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Store Settings & Staff</h2>
        <p className="text-sm text-slate-500">Customize receipts, currencies, and create custom staff roles with exact permissions</p>
      </div>

      {msg && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-600 dark:text-emerald-400">{msg}</div>}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-500">{err}</div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <form onSubmit={saveStore} className="card space-y-3 self-start">
          <h3 className="font-bold">Business Profile & Receipt</h3>
          <div><label className="text-xs text-slate-500">Business Name</label><input className="field" required value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label className="text-xs text-slate-500">Phone</label><input className="field" value={form.phone || ''} onChange={e => setForm({ ...form, phone: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">VAT / Tax %</label><input className="field" type="number" step="0.01" value={form.tax_rate ?? 0} onChange={e => setForm({ ...form, tax_rate: e.target.value })} /></div>
          </div>
          <div><label className="text-xs text-slate-500">Address</label><input className="field" value={form.address || ''} onChange={e => setForm({ ...form, address: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="text-xs text-slate-500">Main Currency</label><input className="field" value={form.currency || 'USD'} onChange={e => setForm({ ...form, currency: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">2nd Currency</label><input className="field" value={form.secondary_currency || ''} onChange={e => setForm({ ...form, secondary_currency: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Exchange Rate</label><input className="field" type="number" step="0.01" value={form.exchange_rate ?? 0} onChange={e => setForm({ ...form, exchange_rate: e.target.value })} /></div>
          </div>
          <div><label className="text-xs text-slate-500">Receipt Footer Message</label><input className="field" value={form.footer || ''} onChange={e => setForm({ ...form, footer: e.target.value })} /></div>
          <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <p className="text-xs font-bold text-emerald-500">Till EcoCash USSD Push (Paynow — Retail & Business)</p>
            <p className="text-[11px] text-slate-500">Enter your own Paynow Merchant keys so cashiers can push EcoCash PIN prompts straight to customers&apos; phones.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input className="field text-xs" placeholder="Paynow Integration ID" value={form.paynow_id || ''} onChange={e => setForm({ ...form, paynow_id: e.target.value })} />
              <input className="field text-xs" type="password" placeholder={business.has_paynow ? 'Key saved (leave blank to keep)' : 'Paynow Integration Key'} value={form.paynow_key || ''} onChange={e => setForm({ ...form, paynow_key: e.target.value })} />
            </div>
          </div>
          <button className="btn w-full" disabled={busy}><Save size={16} /> Save Settings</button>
        </form>

        <div className="space-y-4">
          <form onSubmit={addStaff} className="card space-y-3">
            <h3 className="font-bold">Add Staff Account (Custom Role)</h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500 mr-1">Quick preset:</span>
              {Object.keys(PRESETS).map(p => (
                <button type="button" key={p} onClick={() => applyPreset(p)}
                  className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-emerald-600 hover:text-white dark:bg-slate-800">{p}</button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input className="field" placeholder="Username" required value={newStaff.username} onChange={e => setNewStaff({ ...newStaff, username: e.target.value })} />
              <input className="field" type="password" placeholder="Password (min 4)" required minLength={4} value={newStaff.password} onChange={e => setNewStaff({ ...newStaff, password: e.target.value })} />
              <input className="field" placeholder="Job Title (e.g. Stock Clerk)" required value={newStaff.title} onChange={e => setNewStaff({ ...newStaff, title: e.target.value })} />
              <input className="field" placeholder="4-Digit PIN" maxLength={8} value={newStaff.pin} onChange={e => setNewStaff({ ...newStaff, pin: e.target.value })} />
            </div>
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <p className="text-xs font-semibold text-slate-500">Allowed Permissions:</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {PERM_LABELS.map(p => (
                  <label key={p.key} className="flex cursor-pointer items-center gap-2 text-xs">
                    <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={!!newStaff.permissions[p.key]} onChange={() => togglePerm(p.key)} />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <button className="btn w-full" disabled={busy}><UserPlus size={16} /> Create Staff Login</button>
          </form>

          <div className="card">
            <h3 className="mb-3 font-bold">Team Members ({staff.length})</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {staff.map(s => (
                <div key={s.id} className="flex items-start justify-between gap-2 py-3 text-sm">
                  <div className="space-y-1">
                    <div>
                      <b className="mr-2">{s.username}</b>
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">{s.title}</span>
                      <span className="ml-2 text-xs text-slate-500">PIN: {s.pin}</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {PERM_LABELS.filter(p => s.permissions?.[p.key]).map(p => (
                        <span key={p.key} className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">{p.key}</span>
                      ))}
                    </div>
                  </div>
                  {s.role !== 'owner' && s.username !== currentUser && (
                    <button onClick={() => removeStaff(s)} className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500 hover:bg-rose-500/25" title="Remove"><Trash2 size={15} /></button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    
      <BillingCard subscription={subscription} role={role} onRefresh={onRefresh} />
      <AccountSecurityCard />
    </div>
  )
}
