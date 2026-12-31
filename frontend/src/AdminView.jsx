import { useEffect, useState } from 'react'
import { ShieldCheck, CalendarPlus, Ban, CheckCircle2, Infinity as InfinityIcon, RefreshCw, MessageCircle } from 'lucide-react'
import { fetchAdminBusinesses, adminBusinessAction } from './db'

const badgeStyle = {
  active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  expiring: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  lifetime: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  grace: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
  expired: 'bg-rose-500/15 text-rose-500',
  suspended: 'bg-rose-500/20 text-rose-600 dark:text-rose-400',
}

const getCategory = b => {
  if (b.status === 'suspended') return 'suspended'
  if (b.status === 'lifetime') return 'lifetime'
  if (b.status === 'grace' || b.status === 'expired') return 'overdue'
  if (b.status === 'active' && b.days_left !== null && b.days_left <= 7) return 'expiring'
  return 'active'
}

export default function AdminView() {
  const [list, setList] = useState([])
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setBusy(true); setErr('')
    try { setList(await fetchAdminBusinesses()) }
    catch (e) { setErr(e.message) }
    finally { setBusy(false) }
  }
  useEffect(() => { load() }, [])

  const run = async (id, payload, okText) => {
    setErr(''); setMsg('')
    try { await adminBusinessAction(id, payload); setMsg(okText); await load() }
    catch (e) { setErr(e.message) }
  }

  const counts = {
    all: list.length,
    expiring: list.filter(b => getCategory(b) === 'expiring').length,
    overdue: list.filter(b => getCategory(b) === 'overdue').length,
    active: list.filter(b => getCategory(b) === 'active').length,
    lifetime: list.filter(b => getCategory(b) === 'lifetime').length,
    suspended: list.filter(b => getCategory(b) === 'suspended').length,
  }

  const tabs = [
    { id: 'all', label: 'All' },
    { id: 'expiring', label: 'Expiring Soon', alert: counts.expiring > 0 },
    { id: 'overdue', label: 'Grace / Expired', danger: counts.overdue > 0 },
    { id: 'active', label: 'Active' },
    { id: 'lifetime', label: 'Lifetime' },
    { id: 'suspended', label: 'Suspended' },
  ]

  const shown = list.filter(b =>
    (filter === 'all' || getCategory(b) === filter) &&
    `${b.name} ${b.phone || ''}`.toLowerCase().includes(search.toLowerCase())
  )

  const whatsappLink = b => {
    const cleanPhone = (b.phone || '').replace(/[^\d]/g, '')
    const text = b.status === 'expired'
      ? `Hi ${b.name}, your LOA POS subscription expired on ${b.paid_until}. Please renew so we can reactivate your till right away.`
      : `Hi ${b.name}, friendly reminder that your LOA POS subscription is due on ${b.paid_until} (${b.days_left} day(s) left). Reply here once paid to extend for 30 days!`
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold"><ShieldCheck className="text-emerald-500" /> SaaS Subscriptions & Lockout</h2>
          <p className="text-sm text-slate-500">Privacy-first billing control — track expiring shops, renewals, and access</p>
        </div>
        <button className="btn-ghost" onClick={load}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} /> Refresh</button>
      </div>

      {msg && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-600 dark:text-emerald-400">{msg}</div>}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-500">{err}</div>}

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map(t => {
          const isSelected = filter === t.id
          return (
            <button key={t.id} onClick={() => setFilter(t.id)}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                isSelected
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}>
              <span>{t.label}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                isSelected ? 'bg-white/20 text-white'
                  : t.danger ? 'bg-rose-600 text-white'
                  : t.alert ? 'bg-amber-500 text-white'
                  : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
              }`}>{counts[t.id]}</span>
            </button>
          )
        })}
      </div>

      <input className="field max-w-md" placeholder="Search business name or phone..." value={search} onChange={e => setSearch(e.target.value)} />

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
            <tr>
              <th className="py-2">Business</th><th>Staff</th><th>Tier</th><th>Plan</th><th>Status</th><th>Paid Until</th><th className="text-right">Controls</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {shown.length === 0 && (
              <tr><td colSpan="6" className="py-8 text-center text-slate-500">No businesses in this category.</td></tr>
            )}
            {shown.map(b => {
              const cat = getCategory(b)
              const displayStatus = cat === 'expiring' ? `Expiring (${b.days_left}d)` : b.status
              const styleKey = cat === 'expiring' ? 'expiring' : b.status
              return (
                <tr key={b.id}>
                  <td className="py-3"><b className="block">{b.name}</b><span className="text-xs text-slate-500">{b.phone || 'No phone'}</span></td>
                  <td>{b.staff_count}{b.max_staff < 9999 ? / : ''}</td>
                  <td>
                    <select value={b.tier || 'starter'} onChange={e => run(b.id, { action: 'set_tier', tier: e.target.value }, Updated  to  tier.)}
                      className="rounded-lg border border-slate-300 bg-transparent px-2 py-1 text-xs font-semibold capitalize dark:border-slate-700">
                      <option value="starter" className="bg-slate-900">Starter ()</option>
                      <option value="retail" className="bg-slate-900">Retail ()</option>
                      <option value="business" className="bg-slate-900">Business ()</option>
                    </select>
                  </td>
                  <td className="capitalize">{b.plan}</td>
                  <td><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${badgeStyle[styleKey] || ''}`}>{displayStatus}</span></td>
                  <td className="font-mono text-xs">{b.plan === 'lifetime' ? 'Never expires' : (b.paid_until || '—')}</td>
                  <td className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {(cat === 'expiring' || cat === 'overdue') && (
                        <a href={whatsappLink(b)} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-green-600/15 px-2.5 py-1 text-xs font-semibold text-green-600 hover:bg-green-600/25 dark:text-green-400">
                          <MessageCircle size={13} /> Remind
                        </a>
                      )}
                      <button onClick={() => run(b.id, { action: 'extend', days: 30 }, `Extended ${b.name} by 30 days.`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400">
                        <CalendarPlus size={13} /> +30d
                      </button>
                      <button onClick={() => run(b.id, { action: 'extend', days: 365 }, `Extended ${b.name} by 1 year.`)}
                        className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400">
                        +1yr
                      </button>
                      <button onClick={() => run(b.id, { action: 'set_plan', plan: b.plan === 'lifetime' ? 'monthly' : 'lifetime' }, `Updated ${b.name} plan.`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-600 hover:bg-sky-500/25 dark:text-sky-400">
                        <InfinityIcon size={13} /> {b.plan === 'lifetime' ? 'Set Monthly' : 'Set Lifetime'}
                      </button>
                      <button onClick={() => run(b.id, { action: 'toggle_active' }, `${b.name} ${b.is_active ? 'suspended' : 'reactivated'}.`)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          b.is_active ? 'bg-rose-500/15 text-rose-500 hover:bg-rose-500/25' : 'bg-emerald-600 text-white hover:bg-emerald-500'
                        }`}>
                        {b.is_active ? <><Ban size={13} /> Suspend</> : <><CheckCircle2 size={13} /> Activate</>}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
