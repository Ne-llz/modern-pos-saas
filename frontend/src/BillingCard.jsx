import { useEffect, useState } from 'react'
import { CreditCard, Smartphone, CheckCircle2, RefreshCw, ExternalLink } from 'lucide-react'
import { startBillingCheckout, verifyBillingPayment } from './db'

const TIER_LIST = [
  { id: 'starter', name: 'Starter', price: 7, limit: 'Up to 2 accounts', desc: 'Ideal for tuckshops & solo counters' },
  { id: 'retail', name: 'Retail', price: 15, limit: 'Up to 5 accounts', desc: 'Ideal for retail shops & multi-till counters' },
  { id: 'business', name: 'Business', price: 27, limit: 'Unlimited accounts', desc: 'Hardware stores & busy supermarkets' },
]

export default function BillingCard({ subscription, role, onRefresh, isLockedScreen = false }) {
  const currentTier = subscription?.tier || 'starter'
  const [selected, setSelected] = useState(currentTier)
  const [method, setMethod] = useState('ecocash')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingRef, setPendingRef] = useState('')
  const [browserUrl, setBrowserUrl] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const isOwner = role === 'owner'

  useEffect(() => {
    if (!pendingRef) return
    const timer = setInterval(async () => {
      try {
        const res = await verifyBillingPayment(pendingRef)
        if (res.paid) {
          clearInterval(timer)
          setPendingRef('')
          setBrowserUrl('')
          setMsg('Payment confirmed! Your subscription has been updated.')
          if (onRefresh) await onRefresh()
        }
      } catch {}
    }, 3500)
    return () => clearInterval(timer)
  }, [pendingRef])

  const handlePay = async (e) => {
    e.preventDefault()
    setBusy(true); setErr(''); setMsg(''); setBrowserUrl('')
    try {
      const res = await startBillingCheckout({ tier: selected, method, phone })
      setPendingRef(res.reference)
      if (res.browser_url) {
        setBrowserUrl(res.browser_url)
        window.open(res.browser_url, '_blank', 'noopener')
        setMsg('Paynow checkout opened in a new tab. Complete payment there—this screen will update automatically.')
      } else {
        setMsg(res.instructions || 'EcoCash PIN prompt sent to your phone. Enter your PIN to complete.')
      }
    } catch (ex) {
      setErr(ex.message)
    } finally {
      setBusy(false)
    }
  }

  const checkNow = async () => {
    if (!pendingRef) return
    setBusy(true); setErr('')
    try {
      const res = await verifyBillingPayment(pendingRef)
      if (res.paid) {
        setPendingRef(''); setBrowserUrl('')
        setMsg('Payment confirmed! Your subscription is now active.')
        if (onRefresh) await onRefresh()
      } else {
        setMsg(`Current status: ${res.status}. Complete the prompt on your phone and check again.`)
      }
    } catch (ex) { setErr(ex.message) }
    finally { setBusy(false) }
  }

  if (!isOwner) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-500">
          This shop&apos;s subscription is managed by the Owner. Please notify the shop owner to renew or upgrade.
        </p>
      </div>
    )
  }

  return (
    <div className={isLockedScreen ? 'space-y-4 text-left' : 'card space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-base">Subscription & Billing (Paynow)</h3>
          <p className="text-xs text-slate-500">
            Current Plan: <b className="capitalize text-emerald-500">{subscription?.tier_name || 'Starter'}</b>
            {subscription?.plan === 'lifetime'
              ? ' (Lifetime)'
              : subscription?.paid_until
                ? ` • Paid until ${subscription.paid_until}`
                : ''}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {TIER_LIST.map((t) => {
          const active = selected === t.id
          return (
            <button key={t.id} type="button" onClick={() => setSelected(t.id)}
              className={`rounded-xl border p-3.5 text-left transition ${
                active
                  ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                  : 'border-slate-200 hover:border-slate-400 dark:border-slate-800'
              }`}>
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm">{t.name}</span>
                <span className="font-bold text-emerald-500">${t.price}/mo</span>
              </div>
              <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">{t.limit}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">{t.desc}</p>
            </button>
          )
        })}
      </div>

      {selected !== currentTier && (
        <p className="text-xs text-amber-500">
          Switching tiers will immediately override your current plan and start a fresh 30-day cycle.
        </p>
      )}

      <form onSubmit={handlePay} className="space-y-3">
        <div className="flex gap-2">
          <button type="button" onClick={() => setMethod('ecocash')}
            className={`flex-1 flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold ${
              method === 'ecocash' ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500' : 'border-slate-200 dark:border-slate-800 text-slate-500'
            }`}>
            <Smartphone size={15} /> EcoCash PIN Prompt
          </button>
          <button type="button" onClick={() => setMethod('web')}
            className={`flex-1 flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold ${
              method === 'web' ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500' : 'border-slate-200 dark:border-slate-800 text-slate-500'
            }`}>
            <CreditCard size={15} /> InnBucks / Card (Paynow)
          </button>
        </div>

        {method === 'ecocash' && (
          <input className="field" type="tel" required placeholder="EcoCash number (e.g. 0771234567)"
            value={phone} onChange={(e) => setPhone(e.target.value)} />
        )}

        <button className="btn w-full" disabled={busy}>
          {busy ? 'Processing...' : `Pay $${TIER_LIST.find(x => x.id === selected)?.price} via Paynow`}
        </button>
      </form>

      {msg && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-500">{msg}</div>}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">{err}</div>}

      {pendingRef && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="button" onClick={checkNow} disabled={busy} className="btn-ghost text-xs">
            <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Verify Payment Now
          </button>
          {browserUrl && (
            <a href={browserUrl} target="_blank" rel="noreferrer" className="btn-ghost text-xs">
              <ExternalLink size={14} /> Re-open Paynow Page
            </a>
          )}
        </div>
      )}
    </div>
  )
}