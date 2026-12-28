import { useEffect, useState } from 'react'
import { Clock, ArrowDownCircle, ArrowUpCircle, Lock } from 'lucide-react'
import { fetchShifts, shiftAction } from './db'

const cash = n => Number(n || 0).toFixed(2)

export default function ShiftsView({ currency }) {
  const [data, setData] = useState(null)
  const [openingFloat, setOpeningFloat] = useState('0')
  const [countedCash, setCountedCash] = useState('')
  const [moveAmt, setMoveAmt] = useState('')
  const [moveNote, setMoveNote] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const load = async () => {
    try { setData(await fetchShifts()); setErr('') }
    catch (e) { setErr(e.message) }
  }
  useEffect(() => { load() }, [])

  const run = async (payload, okMsg) => {
    setErr(''); setMsg('')
    try { await shiftAction(payload); setMsg(okMsg); setMoveAmt(''); setMoveNote(''); setCountedCash(''); await load() }
    catch (e) { setErr(e.message) }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold">Shifts & Cash Drawer (Z-Report)</h2>
        <p className="text-sm text-slate-500">Track starting float, petty cash payouts, and end-of-shift cash count</p>
      </div>

      {msg && <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-600 dark:text-emerald-400">{msg}</div>}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-500">{err}</div>}

      {data && !data.active && (
        <div className="card max-w-md space-y-3">
          <h3 className="flex items-center gap-2 font-bold"><Clock size={18} /> Open New Shift</h3>
          <label className="block text-xs text-slate-500">Starting Cash Float ({currency})</label>
          <input className="field" type="number" step="0.01" min="0" value={openingFloat} onChange={e => setOpeningFloat(e.target.value)} />
          <button className="btn w-full" onClick={() => run({ action: 'open', opening_float: Number(openingFloat || 0) }, 'Shift opened!')}>Open Shift</button>
        </div>
      )}

      {data?.active && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card space-y-3">
            <h3 className="font-bold text-emerald-500">Active Shift (Opened {new Date(data.active.opened_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><span className="block text-xs text-slate-500">Opening Float</span><b>{currency} {cash(data.active.opening_float)}</b></div>
              <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><span className="block text-xs text-slate-500">Cash Sales</span><b>{currency} {cash(data.active.cash_sales)}</b></div>
              <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><span className="block text-xs text-slate-500">Cash In</span><b className="text-emerald-500">+{cash(data.active.cash_in)}</b></div>
              <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800"><span className="block text-xs text-slate-500">Cash Out</span><b className="text-rose-500">-{cash(data.active.cash_out)}</b></div>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
              <span className="text-sm font-medium">Expected Cash in Drawer</span>
              <b className="text-xl text-emerald-600 dark:text-emerald-400">{currency} {cash(data.active.expected_cash)}</b>
            </div>
            <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <label className="text-xs font-semibold text-slate-500">Close Shift — Enter Actual Counted Cash ({currency})</label>
              <div className="flex gap-2">
                <input className="field" type="number" step="0.01" min="0" placeholder="Counted cash..." value={countedCash} onChange={e => setCountedCash(e.target.value)} />
                <button className="btn shrink-0 bg-rose-600 hover:bg-rose-500" disabled={countedCash === ''}
                  onClick={() => run({ action: 'close', counted_cash: Number(countedCash) }, 'Shift closed and Z-Report saved.')}>
                  <Lock size={15} /> Close Shift
                </button>
              </div>
            </div>
          </div>

          <div className="card space-y-3">
            <h3 className="font-bold">Cash-In / Cash-Out (Petty Cash)</h3>
            <input className="field" type="number" step="0.01" min="0" placeholder={`Amount (${currency})`} value={moveAmt} onChange={e => setMoveAmt(e.target.value)} />
            <input className="field" placeholder="Reason (e.g. Paid bread delivery, added change)" value={moveNote} onChange={e => setMoveNote(e.target.value)} />
            <div className="flex gap-2">
              <button className="btn flex-1" disabled={!moveAmt} onClick={() => run({ action: 'cash_in', amount: Number(moveAmt), note: moveNote }, 'Cash-In logged.')}><ArrowDownCircle size={16} /> Cash In</button>
              <button className="btn flex-1 bg-amber-600 hover:bg-amber-500" disabled={!moveAmt} onClick={() => run({ action: 'cash_out', amount: Number(moveAmt), note: moveNote }, 'Cash-Out logged.')}><ArrowUpCircle size={16} /> Cash Out</button>
            </div>
          </div>
        </div>
      )}

      {data && (
        <div className="card overflow-x-auto">
          <h3 className="mb-3 font-bold">Recent Closed Shifts</h3>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
              <tr><th className="py-2">Closed</th><th>Cashier</th><th className="text-right">Expected</th><th className="text-right">Counted</th><th className="text-right">Variance</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.history.length === 0 && <tr><td colSpan="5" className="py-6 text-center text-slate-500">No closed shifts yet.</td></tr>}
              {data.history.map(s => (
                <tr key={s.id}>
                  <td className="py-2.5">{new Date(s.closed_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</td>
                  <td>{s.cashier}</td>
                  <td className="text-right">{currency} {cash(s.expected_cash)}</td>
                  <td className="text-right font-semibold">{currency} {cash(s.counted_cash)}</td>
                  <td className={`text-right font-bold ${s.variance < 0 ? 'text-rose-500' : s.variance > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                    {s.variance >= 0 ? '+' : ''}{cash(s.variance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
