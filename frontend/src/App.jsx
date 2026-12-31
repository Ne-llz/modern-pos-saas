import BillingCard from './BillingCard'
import { TrendingUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react'
import {
  Camera, LogOut, Minus, Plus, Printer, MessageCircle, ShoppingCart, BarChart3,
  Package, AlertTriangle, Sun, Moon, RefreshCw, Trash2, Boxes, Clock, PauseCircle,
  RotateCcw, Percent, Settings, ShieldCheck, Lock
} from 'lucide-react'
import { Html5QrcodeScanner } from 'html5-qrcode'
import InventoryView from './InventoryView'
import ProfitView from './ProfitView';
import ShiftsView from './ShiftsView'
import SettingsView from './SettingsView'
import AdminView from './AdminView'
import {
  db, get, set, login, sync, saveSale, fetchDailyReport,
  updateExchangeRate, refundSale, registerBusiness, posEcoCashPush, posEcoCashPoll
} from './db'

const cash = n => Number(n || 0).toFixed(2)
const todayIso = () => new Date().toISOString().slice(0, 10)

function Scanner({ onCode, onClose }) {
  useEffect(() => {
    const s = new Html5QrcodeScanner('reader', { fps: 10, qrbox: 220 }, false)
    s.render(code => { onCode(code); onClose() }, () => {})
    return () => { s.clear().catch(() => {}) }
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 p-4 text-white">
      <div className="mb-3 flex items-center justify-between">
        <b className="text-lg">Scan Barcode</b>
        <button className="btn-ghost" onClick={onClose}>Close</button>
      </div>
      <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl bg-white p-2 text-black"><div id="reader" /></div>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState()
  const [data, setData] = useState()
  const [tab, setTab] = useState('pos')
  const [dark, setDark] = useState(() => localStorage.getItem('pos-theme') !== 'light')

  const [cart, setCart] = useState({})
  const [parked, setParked] = useState(() => JSON.parse(localStorage.getItem('pos-parked') || '[]'))
  const [discType, setDiscType] = useState('fixed')
  const [discVal, setDiscVal] = useState('')
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState('Top Sellers')
  const [method, setMethod] = useState('Cash')
  const [given, setGiven] = useState('')
  const [receipt, setReceipt] = useState()
  const [width, setWidth] = useState(58)
  const [camera, setCamera] = useState(false)

  const [pending, setPending] = useState(0)
  const [status, setStatus] = useState('')
  const [authMode, setAuthMode] = useState('login')
  const [reportDate, setReportDate] = useState(todayIso())
  const [report, setReport] = useState(null)
  const [reportErr, setReportErr] = useState('')
  const [loadingReport, setLoadingReport] = useState(false)

  const [refundTarget, setRefundTarget] = useState(null)
  const [refundPin, setRefundPin] = useState('')
  const [refundReason, setRefundReason] = useState('')
  const [refundErr, setRefundErr] = useState('')
  const [priceCheckMode, setPriceCheckMode] = useState(false)
  const [priceCheckItem, setPriceCheckItem] = useState(null)
  const [numpadOpen, setNumpadOpen] = useState(false)
  const [numBuf, setNumBuf] = useState('')
  const [qtyMult, setQtyMult] = useState(1)
  const [ecoPhone, setEcoPhone] = useState('')
  const [ecoBusy, setEcoBusy] = useState(false)
  const [ecoMsg, setEcoMsg] = useState('')
  const [ecoErr, setEcoErr] = useState('')

  const search = useRef()
  const busy = useRef(false)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    localStorage.setItem('pos-theme', dark ? 'dark' : 'light')
  }, [dark])

  useEffect(() => { localStorage.setItem('pos-parked', JSON.stringify(parked)) }, [parked])

  const reload = async () => {
    const s = await get('session')
    setSession(s || null)
    setData(await get('data'))
    setPending(s ? await db.outbox.where({ user: s.user }).count() : 0)
  }

  const refresh = async () => {
    if (!(await get('session'))) return
    if (!navigator.onLine) return setStatus('Offline')
    setStatus('Syncing')
    try { await sync(); setStatus('Online') }
    catch (e) { setStatus(e instanceof TypeError ? 'Offline' : e.message) }
    await reload()
  }

  const loadReport = async (d = reportDate) => {
    if (!navigator.onLine) { setReportErr('Connect to the internet to load server reports.'); return }
    setLoadingReport(true); setReportErr('')
    try { await sync(); setReport(await fetchDailyReport(d)); await reload() }
    catch (e) { setReportErr(e.message) }
    finally { setLoadingReport(false) }
  }

  useEffect(() => {
    reload().then(refresh)
    const timer = setInterval(refresh, 30000)
    addEventListener('online', refresh); addEventListener('offline', refresh)
    return () => { clearInterval(timer); removeEventListener('online', refresh); removeEventListener('offline', refresh) }
  }, [])

  useEffect(() => {
    if (session && (tab === 'sales' || tab === 'stock')) loadReport(reportDate)
  }, [tab, reportDate, session])

  const add = (p, n = 1) => setCart(c => {
    const next = { ...c, [p.id]: (c[p.id] || 0) + n }
    if (next[p.id] <= 0) delete next[p.id]
    return next
  })

  const handleSelect = p => {
    if (priceCheckMode) { setPriceCheckItem(p); setQuery(''); return }
    add(p, qtyMult)
    if (qtyMult !== 1) setQtyMult(1)
    setNumBuf('')
  }

  const scan = code => {
    const p = data?.products.find(p => (p.barcode && p.barcode === code) || (p.sku && p.sku.toLowerCase() === code.toLowerCase()))
    if (p) { handleSelect(p); setQuery('') } else setStatus(`No product with code ${code}`)
  }

  const pushEcoCash = async () => {
    if (ecoBusy || !lines.length) return
    setEcoBusy(true); setEcoErr(''); setEcoMsg('Sending PIN prompt to customer phone...')
    try {
      const res = await posEcoCashPush(ecoPhone, total)
      setEcoMsg(res.instructions || 'Prompt sent! Waiting for customer PIN...')
      let tries = 0
      const timer = setInterval(async () => {
        tries++
        try {
          const st = await posEcoCashPoll(res.poll_url)
          if (st.paid) {
            clearInterval(timer)
            setEcoBusy(false); setEcoMsg(''); setEcoPhone('')
            await pay()
          } else if (tries >= 24) {
            clearInterval(timer)
            setEcoBusy(false); setEcoMsg(''); setEcoErr('Timed out waiting for EcoCash confirmation. You can retry or complete manually.')
          }
        } catch {}
      }, 2500)
    } catch (ex) {
      setEcoErr(ex.message); setEcoMsg(''); setEcoBusy(false)
    }
  }

  const lines = Object.entries(cart).map(([id, qty]) => ({ ...data?.products.find(p => p.id === +id), qty })).filter(l => l.id)
  const subtotal = lines.reduce((sum, l) => sum + Math.round(l.price * 100) * l.qty, 0) / 100
  const rawDisc = Number(discVal || 0)
  const discount = Math.min(subtotal, Math.max(0, discType === 'pct' ? Math.round(subtotal * rawDisc) / 100 : rawDisc))
  const total = Math.max(0, Math.round((subtotal - discount) * 100) / 100)
  const short = method === 'Cash' && given !== '' && +given < total

  const parkCart = () => {
    if (!lines.length) return
    setParked(p => [...p, { id: Date.now(), time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), cart, count: lines.reduce((s, l) => s + l.qty, 0) }])
    setCart({}); setDiscVal('')
  }
  const recallCart = item => {
    setCart(item.cart)
    setParked(p => p.filter(x => x.id !== item.id))
  }

  const pay = async () => {
    if (busy.current || !lines.length || short) return
    busy.current = true
    try {
      const sale = {
        id: crypto.randomUUID(), user: session.user, method, discount, sold_at: new Date().toISOString(),
        items: lines.map(l => ({ product: l.id, qty: l.qty, price: l.price }))
      }
      await saveSale(sale)
      setReceipt({ ...sale, lines, subtotal, discount, total, paid: method === 'Cash' && given !== '' ? +given : total })
      setCart({}); setGiven(''); setDiscVal('')
      await reload(); refresh()
    } catch { setStatus('Sale was not saved. Try again.') }
    finally { busy.current = false }
  }

  const editRate = async () => {
    const val = prompt(`Enter today's exchange rate (1 ${data.business.currency} = ? ${data.business.secondary_currency})`, data.business.exchange_rate)
    if (!val) return
    try { await updateExchangeRate(val, data.business.secondary_currency); await refresh() }
    catch (e) { alert(e.message) }
  }

  const submitRefund = async e => {
    e.preventDefault(); setRefundErr('')
    try {
      await refundSale(refundTarget.id, refundPin, refundReason)
      setRefundTarget(null); setRefundPin(''); setRefundReason('')
      await loadReport(reportDate)
    } catch (ex) { setRefundErr(ex.message) }
  }

  useEffect(() => {
    let buffer = '', last = 0
    const key = e => {
      if (tab !== 'pos') return
      if (e.key === 'F2') { e.preventDefault(); search.current?.focus() }
      else if (e.key === 'F9') { e.preventDefault(); pay() }
      else if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) {
        if (Date.now() - last > 80) buffer = ''
        last = Date.now()
        if (e.key === 'Enter' && buffer.length > 3) { e.preventDefault(); scan(buffer); buffer = '' }
        else if (e.key.length === 1) buffer += e.key
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const signIn = async e => {
    e.preventDefault()
    const f = new FormData(e.target)
    try {
      setStatus('Signing in...')
      await set('data', null)
      await login(f.get('user').trim(), f.get('pass'))
      await sync(); setStatus('Online'); await reload()
    } catch (err) {
      setStatus(err instanceof TypeError ? 'Cannot reach server. Is Django running?' : err.message)
    }
  }

  const signUp = async e => {
    e.preventDefault()
    const f = new FormData(e.target)
    try {
      setStatus('Creating your business...')
      await registerBusiness({
        business_name: f.get('business_name').trim(),
        currency: f.get('currency').trim() || 'USD',
        username: f.get('user').trim(),
        password: f.get('pass'),
        pin: f.get('pin').trim() || '1234',
      })
      await set('data', null)
      await login(f.get('user').trim(), f.get('pass'))
      await sync(); setStatus('Online'); await reload()
    } catch (err) { setStatus(err.message) }
  }

  const signOut = async () => {
    if (!navigator.onLine) return setStatus('Offline: stay signed in until connection returns')
    await db.meta.clear(); setCart({}); setReceipt(); setReport(null); await reload()
  }

  if (session === undefined) return null
  if (!session || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
        <div className="card w-full max-w-sm space-y-4 p-6">
          <div>
            <img src="/icon-192.png" alt="LOA POS" className="w-16 h-16 mb-3 rounded-xl object-cover shadow-lg" />
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">LOA POS</h1>
            <p className="text-sm text-slate-500">{authMode === 'login' ? 'Sign in to open your till' : 'Create your free business workspace'}</p>
          </div>
          {authMode === 'login' ? (
            <form onSubmit={signIn} className="space-y-3">
              <input className="field" name="user" placeholder="Username (e.g. owner)" required />
              <input className="field" name="pass" type="password" placeholder="Password" required />
              <button className="btn w-full py-3">Sign in</button>
            </form>
          ) : (
            <form onSubmit={signUp} className="space-y-3">
              <input className="field" name="business_name" placeholder="Business / Shop Name" required />
              <div className="grid grid-cols-2 gap-2">
                <input className="field" name="currency" defaultValue="USD" placeholder="Currency" required />
                <input className="field" name="pin" defaultValue="1234" placeholder="Manager PIN" required />
              </div>
              <input className="field" name="user" placeholder="Owner Username" required />
              <input className="field" name="pass" type="password" placeholder="Password (min 4 chars)" minLength={4} required />
              <button className="btn w-full py-3">Create Business</button>
            </form>
          )}
          {status && <p role="status" className="text-center text-sm text-rose-500">{status}</p>}
          <button type="button" onClick={() => { setAuthMode(m => m === 'login' ? 'register' : 'login'); setStatus('') }}
            className="w-full text-center text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400">
            {authMode === 'login' ? 'New business? Register a shop here' : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    )
  }

  const shop = data.business
  const sub = data.subscription
  if (sub?.locked && !data.is_superuser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
        <div className="card w-full max-w-xl space-y-4 p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/15 text-rose-500"><Lock size={24} /></div>
          <h1 className="text-xl font-bold">{shop.name}</h1>
          <p className="text-sm text-slate-500">
            {sub.status === 'suspended'
              ? 'This workspace has been temporarily suspended. Please contact your POS provider to reactivate.'
              : `Your monthly subscription expired on ${sub.paid_until}. Please renew to unlock your POS till and reports.`}
          </p>
          {sub.status !== 'suspended' && (
            <BillingCard subscription={sub} role={data.role} onRefresh={refresh} isLockedScreen />
          )}
          <div className="flex gap-2 pt-2">
            <button onClick={refresh} className="btn-ghost flex-1">Check Status</button>
            <button onClick={signOut} className="btn-ghost flex-1">Sign out</button>
          </div>
        </div>
      </div>
    )
  }
  const perms = data.permissions || {
    pos: true,
    reports: data.role !== 'cashier',
    costs: data.role !== 'cashier',
    inventory: data.role !== 'cashier',
    refunds: data.role !== 'cashier',
    settings: data.role === 'owner',
  }
  const rate = Number(shop.exchange_rate || 0)
  const lowItems = data.products.filter(p => p.stock <= (p.low_stock_threshold ?? 5))
  const categories = ['Top Sellers', ...new Set(data.products.map(p => p.category || 'General')), 'All']
  const q = query.trim().toLowerCase()
  const shown = q
    ? data.products.filter(p =>
        `${p.name} ${p.sku || ''} ${p.barcode || ''}`.toLowerCase().includes(q)
      )
    : cat === 'Top Sellers'
      ? [...data.products].sort((a, b) => (b.sold_qty || 0) - (a.sold_qty || 0)).slice(0, 12)
      : data.products.filter(p => cat === 'All' || (p.category || 'General') === cat)

  const receiptText = receipt && [
    shop.name.toUpperCase(), shop.address, shop.phone,
    '--------------------------------',
    `Date: ${new Date(receipt.sold_at).toLocaleString()}`,
    `Ref:  ${receipt.id.slice(0, 8).toUpperCase()} | Cashier: ${session.user}`,
    '--------------------------------',
    ...receipt.lines.map(l => `${l.qty}x ${l.name}  ${shop.currency} ${cash(l.qty * l.price)}`),
    '--------------------------------',
    ...(receipt.discount > 0 ? [`DISCOUNT: -${shop.currency} ${cash(receipt.discount)}`] : []),
    `TOTAL:   ${shop.currency} ${cash(receipt.total)}`,
    ...(rate > 0 ? [`(${shop.secondary_currency} ${cash(receipt.total * rate)} @ ${rate})`] : []),
    `PAID (${receipt.method}): ${shop.currency} ${cash(receipt.paid)}`,
    `CHANGE:  ${shop.currency} ${cash(receipt.paid - receipt.total)}`,
    `Includes ${shop.tax_rate}% VAT`,
    '--------------------------------', shop.footer,
  ].filter(Boolean).join('\n')

  const reorderText = lowItems.length
    ? `*LOW STOCK REORDER LIST - ${shop.name}*\n${new Date().toLocaleDateString()}\n\n` +
      lowItems.map(p => `• ${p.name}: ${p.stock} left (min ${p.low_stock_threshold ?? 5})`).join('\n')
    : ''

  const navItems = [
    ...(perms.pos ? [{ id: 'pos', label: 'POS Till', icon: ShoppingCart }] : []),
    ...(perms.reports ? [
      { id: 'sales', label: 'Daily Sales', icon: BarChart3 },
      { id: 'stock', label: 'Stock Report', icon: Package },
    ] : []),
    ...(perms.pos ? [{ id: 'shifts', label: 'Shifts', icon: Clock }] : []),
    ...((perms.pos || perms.inventory || perms.reports) ? [{ id: 'alerts', label: 'Low Stock', icon: AlertTriangle, badge: lowItems.length }] : []),
    ...(perms.inventory ? [{ id: 'inventory', label: 'Inventory', icon: Boxes }] : []),
    ...(perms.costs ? [{ id: 'profit', label: 'Profit Forecast', icon: TrendingUp }] : []),
    ...(perms.settings ? [{ id: 'settings', label: 'Settings', icon: Settings }] : []),
    ...(data.is_superuser ? [{ id: 'admin', label: 'SaaS Admin', icon: ShieldCheck }] : []),
  ]

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100 md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:flex">
        <div className="mb-5">
          <h1 className="truncate text-lg font-bold text-emerald-600 dark:text-emerald-400">{shop.name}</h1>
          <p className="text-xs capitalize text-slate-500">{data.title || data.role} • {session.user}</p>
          {rate > 0 && (
            <button onClick={(perms.refunds || perms.settings) ? editRate : undefined}
              className="mt-2 w-full rounded-lg bg-slate-100 px-2.5 py-1.5 text-left text-xs font-medium text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300">
              1 {shop.currency} = {rate} {shop.secondary_currency} {(perms.refunds || perms.settings) ? '✎' : ''}
            </button>
          )}
        </div>
        <nav className="flex-1 space-y-1">
          {navItems.map(item => {
            const Icon = item.icon; const active = tab === item.id
            return (
              <button key={item.id} onClick={() => setTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}>
                <span className="flex items-center gap-2.5"><Icon size={18} /> {item.label}</span>
                {item.badge > 0 && <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${active ? 'bg-white text-emerald-700' : 'bg-rose-600 text-white'}`}>{item.badge}</span>}
              </button>
            )
          })}
        </nav>
        <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs">
            <span className={`inline-flex items-center gap-1.5 font-medium ${status === 'Online' ? 'text-emerald-500' : 'text-amber-500'}`}>
              <span className={`h-2 w-2 rounded-full ${status === 'Online' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {status || 'Ready'}{pending > 0 ? ` (${pending})` : ''}
            </span>
            <button onClick={() => setDark(d => !d)} className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          </div>
          <button onClick={signOut} className="btn-ghost w-full"><LogOut size={16} /> Sign out</button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 md:hidden">
        <div>
          <b className="text-emerald-600 dark:text-emerald-400">{shop.name}</b>
          <span className="ml-2 text-xs text-slate-500">{status}{pending > 0 ? ` (${pending})` : ''}</span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setDark(d => !d)} className="p-2">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button onClick={signOut} className="p-2"><LogOut size={18} /></button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 pb-24 md:p-6 md:pb-6">
        {sub && !sub.locked && (sub.status === 'grace' || (sub.days_left !== null && sub.days_left <= 3)) && (
          <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm font-medium text-amber-600 dark:text-amber-400">
            {sub.status === 'grace'
              ? `Grace Period: Your subscription expired on ${sub.paid_until}. Please renew soon to avoid lockout.`
              : `Subscription expires in ${sub.days_left} day${sub.days_left === 1 ? '' : 's'} (${sub.paid_until}).`}
          </div>
        )}

        {lowItems.length > 0 && tab === 'pos' && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-600 dark:text-rose-400">
            <span className="flex items-center gap-2 font-medium"><AlertTriangle size={16} /> {lowItems.length} item{lowItems.length > 1 ? 's are' : ' is'} running low on stock.</span>
            <button onClick={() => setTab('alerts')} className="font-semibold underline">View Reorder List</button>
          </div>
        )}

        {/* TAB 1: POS REGISTER */}
        {tab === 'pos' && perms.pos && (
          <div className="grid gap-5 lg:grid-cols-[1fr_24rem]">
            <section className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <input ref={search} className="field flex-1 min-w-[200px]" placeholder={priceCheckMode ? 'PRICE CHECK MODE: Scan or tap any item...' : 'Search product, SKU, or scan barcode (F2)'} value={query}
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && query && (shown.length === 1 ? (handleSelect(shown[0]), setQuery('')) : scan(query))} />
                <button type="button" onClick={() => { setPriceCheckMode(m => !m); setPriceCheckItem(null) }}
                  className={`rounded-xl px-3 py-2 text-xs font-bold transition ${priceCheckMode ? 'bg-amber-500 text-slate-950' : 'btn-ghost'}`}>
                  {priceCheckMode ? 'Exit Price Check' : 'Price Check'}
                </button>
                <button type="button" onClick={() => setNumpadOpen(n => !n)}
                  className={`rounded-xl px-3 py-2 text-xs font-bold transition ${numpadOpen || qtyMult > 1 ? 'bg-emerald-600 text-white' : 'btn-ghost'}`}>
                  {qtyMult > 1 ? `QTY ×${qtyMult}` : 'Numpad / QTY'}
                </button>
                <button className="btn shrink-0" onClick={() => setCamera(true)}><Camera size={18} /></button>
              </div>

              {priceCheckItem && (
                <div className="flex items-center justify-between rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
                  <div>
                    <p className="text-xs font-bold uppercase text-amber-500">Price Enquiry</p>
                    <p className="text-base font-bold">{priceCheckItem.name}</p>
                    <p className="text-xs text-slate-500">{priceCheckItem.stock} in stock</p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-extrabold text-emerald-500">{shop.currency} {cash(priceCheckItem.price)}</p>
                    {rate > 0 && <p className="text-xs text-slate-500">{shop.secondary_currency} {cash(priceCheckItem.price * rate)}</p>}
                  </div>
                </div>
              )}

              {numpadOpen && (
                <div className="card space-y-2 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-500">Touch Numpad {qtyMult > 1 && <b className="ml-2 text-emerald-500">Next tap adds ×{qtyMult}</b>}</span>
                    <span className="font-mono text-base font-bold">{numBuf || '0'}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {['7','8','9','QTY','4','5','6','CLR','1','2','3','0'].map(k => (
                      <button key={k} type="button" onClick={() => {
                        if (k === 'CLR') { setNumBuf(''); setQtyMult(1) }
                        else if (k === 'QTY') { const n = parseInt(numBuf, 10); if (n > 0) { setQtyMult(n); setNumBuf('') } }
                        else setNumBuf(b => (b + k).slice(0, 6))
                      }} className={`rounded-lg py-2.5 text-sm font-bold ${k === 'QTY' ? 'bg-emerald-600 text-white' : k === 'CLR' ? 'bg-rose-500/20 text-rose-500' : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700'}`}>
                        {k}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {categories.map(c => (
                  <button key={c} onClick={() => setCat(c)}
                    className={`rounded-full px-3.5 py-1 text-xs font-semibold transition ${cat === c ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{c}</button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {shown.map(p => {
                  const isLow = p.stock <= (p.low_stock_threshold ?? 5); const inCart = cart[p.id] || 0
                  return (
                    <button key={p.id} onClick={() => handleSelect(p)} className={`card relative text-left transition hover:border-emerald-500 ${inCart ? 'ring-2 ring-emerald-500' : ''}`}>
                      {inCart > 0 && <span className="absolute right-2.5 top-2.5 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">{inCart}</span>}
                      <span className="block pr-6 text-sm font-semibold">{p.name}</span>
                      <span className="mt-2 block text-lg font-bold text-emerald-600 dark:text-emerald-400">{shop.currency} {cash(p.price)}</span>
                      <span className={`mt-1 block text-xs font-medium ${isLow ? 'text-rose-500' : 'text-slate-500'}`}>{p.stock} in stock {isLow ? '• LOW' : ''}</span>
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Cart Panel */}
            <aside className="card flex flex-col justify-between space-y-4 self-start lg:sticky lg:top-6">
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h2 className="font-bold">Current Sale</h2>
                  <div className="flex gap-2">
                    {lines.length > 0 && <button onClick={parkCart} className="text-xs text-amber-500 hover:underline flex items-center gap-1"><PauseCircle size={14} /> Hold</button>}
                    {lines.length > 0 && <button onClick={() => { setCart({}); setDiscVal('') }} className="text-xs text-rose-500 hover:underline flex items-center gap-1"><Trash2 size={14} /> Clear</button>}
                  </div>
                </div>
                {parked.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {parked.map(p => (
                      <button key={p.id} onClick={() => recallCart(p)} className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                        Recall ({p.count} items • {p.time})
                      </button>
                    ))}
                  </div>
                )}
                {!lines.length && <p className="py-6 text-center text-sm text-slate-500">Tap or scan a product to start a sale.</p>}
                <div className="max-h-60 space-y-2 overflow-y-auto">
                  {lines.map(l => (
                    <div key={l.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-2.5 text-sm dark:bg-slate-800/60">
                      <div className="min-w-0 flex-1"><p className="truncate font-medium">{l.name}</p><p className="text-xs text-slate-500">{cash(l.price)} each</p></div>
                      <div className="flex items-center gap-1.5">
                        <button className="rounded-lg bg-slate-200 p-1 dark:bg-slate-700" onClick={() => add(l, -1)}><Minus size={14} /></button>
                        <span className="w-6 text-center font-semibold">{l.qty}</span>
                        <button className="rounded-lg bg-slate-200 p-1 dark:bg-slate-700" onClick={() => add(l)}><Plus size={14} /></button>
                      </div>
                      <b className="w-16 text-right">{cash(l.qty * l.price)}</b>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                {lines.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 flex items-center gap-1"><Percent size={13} /> Discount</span>
                    <select className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800" value={discType} onChange={e => setDiscType(e.target.value)}>
                      <option value="fixed">{shop.currency}</option><option value="pct">%</option>
                    </select>
                    <input className="field py-1 text-xs" type="number" min="0" step="0.01" placeholder="0" value={discVal} onChange={e => setDiscVal(e.target.value)} />
                  </div>
                )}
                <div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-medium text-slate-500">Total ({shop.currency})</span>
                    <span className="text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">{cash(total)}</span>
                  </div>
                  {rate > 0 && <p className="text-right text-xs font-medium text-slate-500">≈ {shop.secondary_currency} {cash(total * rate)}</p>}
                </div>
                <select className="field" value={method} onChange={e => setMethod(e.target.value)}>
                  {['Cash', 'EcoCash', 'InnBucks', 'Card'].map(m => <option key={m}>{m}</option>)}
                </select>
                {method === 'Cash' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-5 gap-1.5">
                      {[{ l: 'Exact', v: total }, { l: '$5', v: 5 }, { l: '$10', v: 10 }, { l: '$20', v: 20 }, { l: '$50', v: 50 }].map(q => (
                        <button key={q.l} type="button" onClick={() => setGiven(String(q.v))}
                          className="rounded-lg bg-slate-100 py-1.5 text-xs font-bold hover:bg-emerald-600 hover:text-white dark:bg-slate-800">
                          {q.l}
                        </button>
                      ))}
                    </div>
                    <input className="field" type="number" inputMode="decimal" placeholder="Cash received (blank = exact)" value={given} onChange={e => setGiven(e.target.value)} />
                    {given !== '' && (
                      <div className={`rounded-xl p-2.5 text-center ${short ? 'bg-rose-500/15 text-rose-500' : 'bg-emerald-500/15 text-emerald-500'}`}>
                        <span className="block text-[11px] font-bold uppercase">{short ? 'Still Owing' : 'Change Due'}</span>
                        <span className="text-2xl font-black">{shop.currency} {cash(Math.abs(given - total))}</span>
                      </div>
                    )}
                  </div>
                )}

                {method === 'EcoCash' && (
                  <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                    {shop.has_paynow && (sub?.tier === 'retail' || sub?.tier === 'business' || sub?.plan === 'lifetime' || data.is_superuser) ? (
                      <>
                        <div className="flex gap-1.5">
                          <input className="field py-1.5 text-xs" type="tel" placeholder="Customer EcoCash (077...)" value={ecoPhone} onChange={e => setEcoPhone(e.target.value)} />
                          <button type="button" disabled={ecoBusy || !lines.length || !ecoPhone} onClick={pushEcoCash}
                            className="btn shrink-0 px-3 py-1.5 text-xs">
                            {ecoBusy ? 'Waiting...' : 'Send PIN'}
                          </button>
                        </div>
                        {ecoMsg && <p className="text-xs text-emerald-500">{ecoMsg}</p>}
                        {ecoErr && <p className="text-xs text-rose-500">{ecoErr}</p>}
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Tip: Add your Paynow keys in Settings (Retail/Business plan) to send instant EcoCash PIN prompts to customers&apos; phones.
                      </p>
                    )}
                  </div>
                )}

                <button className="btn w-full py-3 text-base" disabled={!lines.length || short || ecoBusy} onClick={pay}>Complete Sale (F9)</button>

                {receipt && (
                  <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                    <div className="rounded-lg bg-emerald-600 py-2 text-center text-white">
                      <span className="block text-[10px] font-bold uppercase opacity-90">Sale Saved • Change</span>
                      <span className="text-2xl font-black">{shop.currency} {cash(receipt.paid - receipt.total)}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800" value={width} onChange={e => setWidth(+e.target.value)}>
                        <option value={58}>58mm</option><option value={80}>80mm</option>
                      </select>
                      <button className="btn flex-1 py-2 text-xs" onClick={() => print()}><Printer size={15} /> Print / PDF</button>
                      <a className="btn flex-1 bg-green-600 py-2 text-xs hover:bg-green-500" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(receiptText)}`}><MessageCircle size={15} /> WhatsApp</a>
                    </div>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}

        {/* TAB 2: DAILY SALES REPORT */}
        {tab === 'sales' && perms.reports && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-2xl font-bold">Daily Sales Report</h2><p className="text-sm text-slate-500">Revenue, profit, and payment breakdown</p></div>
              <div className="flex items-center gap-2">
                <input type="date" className="field w-auto" value={reportDate} onChange={e => setReportDate(e.target.value)} />
                <button className="btn-ghost" onClick={() => loadReport(reportDate)}><RefreshCw size={16} className={loadingReport ? 'animate-spin' : ''} /></button>
              </div>
            </div>
            {reportErr && <p className="text-sm text-rose-500">{reportErr}</p>}
            {report && (
              <>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="card"><p className="text-xs text-slate-500">Total Revenue</p><p className="mt-1 text-2xl font-bold text-emerald-500">{shop.currency} {cash(report.summary.revenue)}</p></div>
                  {report.summary.gross_profit !== undefined && <div className="card"><p className="text-xs text-slate-500">Gross Profit</p><p className="mt-1 text-2xl font-bold text-sky-500">{shop.currency} {cash(report.summary.gross_profit)}</p></div>}
                  <div className="card"><p className="text-xs text-slate-500">Transactions</p><p className="mt-1 text-2xl font-bold">{report.summary.sales_count}</p></div>
                  <div className="card"><p className="text-xs text-slate-500">Items Sold</p><p className="mt-1 text-2xl font-bold">{report.summary.items_sold}</p></div>
                </div>
                <div className="card">
                  <h3 className="mb-3 font-bold">By Payment Method</h3>
                  <div className="flex flex-wrap gap-3">
                    {Object.entries(report.summary.by_method).length === 0 && <p className="text-sm text-slate-500">No sales recorded for this date.</p>}
                    {Object.entries(report.summary.by_method).map(([m, amt]) => (
                      <div key={m} className="rounded-xl bg-slate-100 px-4 py-2.5 dark:bg-slate-800"><span className="block text-xs text-slate-500">{m}</span><b className="text-lg">{shop.currency} {cash(amt)}</b></div>
                    ))}
                  </div>
                </div>
                <div className="card overflow-x-auto">
                  <h3 className="mb-3 font-bold">Transactions ({report.sales.length})</h3>
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                      <tr><th className="py-2">Time</th><th>Ref</th><th>Cashier</th><th>Method</th><th>Items</th><th className="text-right">Total</th><th className="text-right">Action</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {report.sales.map(s => (
                        <tr key={s.id} className={s.is_refunded ? 'opacity-50' : ''}>
                          <td className="py-2.5">{new Date(s.sold_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                          <td className="font-mono text-xs">{s.ref}</td>
                          <td>{s.cashier}</td>
                          <td>{s.method}</td>
                          <td>{s.item_count}</td>
                          <td className={`text-right font-semibold ${s.is_refunded ? 'line-through' : ''}`}>{shop.currency} {cash(s.total)}</td>
                          <td className="text-right">
                            {s.is_refunded ? <span className="text-xs font-semibold text-rose-500">Refunded</span> : (
                              <button onClick={() => { setRefundTarget(s); setRefundErr('') }} className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-xs font-semibold text-rose-500 hover:bg-rose-500/25">
                                <RotateCcw size={12} /> Refund
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: DAILY STOCK REPORT */}
        {tab === 'stock' && perms.reports && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-2xl font-bold">Daily Stock Report</h2><p className="text-sm text-slate-500">Opening stock, restocked, sold, and stock on hand</p></div>
              <div className="flex items-center gap-2">
                <input type="date" className="field w-auto" value={reportDate} onChange={e => setReportDate(e.target.value)} />
                <button className="btn-ghost" onClick={() => loadReport(reportDate)}><RefreshCw size={16} className={loadingReport ? 'animate-spin' : ''} /></button>
              </div>
            </div>
            {report && (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="card"><p className="text-xs text-slate-500">Stock Value (Retail)</p><p className="mt-1 text-2xl font-bold text-emerald-500">{shop.currency} {cash(report.summary.total_retail_value)}</p></div>
                  {report.summary.total_cost_value !== undefined && <div className="card"><p className="text-xs text-slate-500">Stock Value (Cost)</p><p className="mt-1 text-2xl font-bold">{shop.currency} {cash(report.summary.total_cost_value)}</p></div>}
                  <div className="card"><p className="text-xs text-slate-500">Low Stock Items</p><p className="mt-1 text-2xl font-bold text-rose-500">{report.summary.low_stock_count}</p></div>
                </div>
                <div className="card overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                      <tr><th className="py-2">Product</th><th>SKU</th><th className="text-right">Opening</th><th className="text-right">Restocked</th><th className="text-right">Sold</th><th className="text-right">On Hand</th><th className="text-right">Retail Value</th><th>Status</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {report.stock.map(p => (
                        <tr key={p.id}>
                          <td className="py-2.5 font-medium">{p.name}</td>
                          <td className="font-mono text-xs text-slate-500">{p.sku}</td>
                          <td className="text-right">{p.opening_stock}</td>
                          <td className="text-right text-emerald-500">+{p.restocked_today || 0}</td>
                          <td className="text-right font-semibold text-amber-500">{p.sold_today}</td>
                          <td className="text-right font-bold">{p.stock}</td>
                          <td className="text-right">{shop.currency} {cash(p.retail_value)}</td>
                          <td><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.is_low ? 'bg-rose-500/15 text-rose-500' : 'bg-emerald-500/15 text-emerald-500'}`}>{p.is_low ? 'Low Stock' : 'OK'}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: SHIFTS */}
        {tab === 'shifts' && perms.pos && <ShiftsView currency={shop.currency} />}

        {/* TAB 5: INVENTORY */}
        {tab === 'inventory' && perms.inventory && <InventoryView products={data.products} currency={shop.currency} onRefresh={refresh} />}
        {tab === 'profit' && perms.costs && <ProfitView products={data.products} business={shop} />}

        {/* TAB 8: SAAS ADMIN */}
        {tab === 'admin' && data.is_superuser && <AdminView />}

        {/* TAB 6: SETTINGS */}
        {tab === 'settings' && perms.settings && <SettingsView business={shop} currentUser={session.user} subscription={sub} role={data.role} onRefresh={refresh} />}

        {/* TAB 7: LOW STOCK ALERTS */}
        {tab === 'alerts' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-2xl font-bold">Low Stock Alerts</h2><p className="text-sm text-slate-500">Products at or below their minimum threshold</p></div>
              {lowItems.length > 0 && <a className="btn bg-green-600 hover:bg-green-500" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(reorderText)}`}><MessageCircle size={16} /> Send Reorder List on WhatsApp</a>}
            </div>
            {lowItems.length === 0 ? <div className="card py-12 text-center text-slate-500">All products are well stocked. No alerts right now.</div> : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {lowItems.map(p => (
                  <div key={p.id} className="card border-rose-500/40">
                    <div className="flex items-start justify-between">
                      <div><p className="font-bold">{p.name}</p><p className="text-xs text-slate-500">{p.sku || 'No SKU'} • {p.category || 'General'}</p></div>
                      <span className="rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-bold text-rose-500">{p.stock} left</span>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">Alert threshold: {p.low_stock_threshold ?? 5} units</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 flex overflow-x-auto border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:hidden">
        {navItems.map(item => {
          const Icon = item.icon; const active = tab === item.id
          return (
            <button key={item.id} onClick={() => setTab(item.id)}
              className={`relative flex min-w-[4.5rem] flex-1 flex-col items-center py-2.5 text-[10px] font-medium ${active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
              <Icon size={17} /><span className="mt-1">{item.label}</span>
              {item.badge > 0 && <span className="absolute right-2 top-1 rounded-full bg-rose-600 px-1.5 text-[9px] font-bold text-white">{item.badge}</span>}
            </button>
          )
        })}
      </nav>

      {/* Refund Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <form onSubmit={submitRefund} className="card w-full max-w-sm space-y-3 p-5">
            <h3 className="text-lg font-bold">Refund Sale #{refundTarget.ref}</h3>
            <p className="text-xs text-slate-500">Amount: <b>{shop.currency} {cash(refundTarget.total)}</b> (stock will be restored)</p>
            <input className="field" placeholder="Reason for refund" required value={refundReason} onChange={e => setRefundReason(e.target.value)} />
            <input className="field" type="password" placeholder="Manager / Owner PIN (demo: 1234)" required value={refundPin} onChange={e => setRefundPin(e.target.value)} />
            {refundErr && <p className="text-sm text-rose-500">{refundErr}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setRefundTarget(null)}>Cancel</button>
              <button className="btn bg-rose-600 hover:bg-rose-500">Confirm Refund</button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Thermal Receipt */}
      {receipt && (
        <div id="receipt-print" style={{ width: `${width}mm` }}>
          <div style={{ textAlign: 'center', marginBottom: '6px' }}>
            <div style={{ fontSize: '14px', fontWeight: 'bold' }}>{shop.name.toUpperCase()}</div>
            {shop.address && <div>{shop.address}</div>}
            {shop.phone && <div>Tel: {shop.phone}</div>}
          </div>
          <div style={{ borderTop: '1px dashed #000', borderBottom: '1px dashed #000', padding: '4px 0', marginBottom: '6px' }}>
            <div>Date: {new Date(receipt.sold_at).toLocaleString()}</div>
            <div>Ref: {receipt.id.slice(0, 8).toUpperCase()} | Cashier: {session.user}</div>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '6px' }}>
            <tbody>
              {receipt.lines.map(l => (
                <tr key={l.id}><td style={{ padding: '2px 0' }}>{l.qty}x {l.name}</td><td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{cash(l.qty * l.price)}</td></tr>
              ))}
            </tbody>
          </table>
          <div style={{ borderTop: '1px dashed #000', paddingTop: '4px' }}>
            {receipt.discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Discount</span><span>-{cash(receipt.discount)}</span></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', fontSize: '13px' }}><span>TOTAL ({shop.currency})</span><span>{cash(receipt.total)}</span></div>
            {rate > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px' }}><span>{shop.secondary_currency} (@ {rate})</span><span>{cash(receipt.total * rate)}</span></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{receipt.method}</span><span>{cash(receipt.paid)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Change</span><span>{cash(receipt.paid - receipt.total)}</span></div>
            <div style={{ marginTop: '4px', fontSize: '10px' }}>Prices include {shop.tax_rate}% VAT</div>
          </div>
          <div style={{ textAlign: 'center', borderTop: '1px dashed #000', marginTop: '8px', paddingTop: '6px' }}>{shop.footer}</div>
        </div>
      )}

      {camera && <Scanner onCode={scan} onClose={() => setCamera(false)} />}
    </div>
  )
}

