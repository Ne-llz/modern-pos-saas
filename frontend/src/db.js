import Dexie from 'dexie'
export const db = new Dexie('modern-pos')
db.version(1).stores({ meta: 'key', outbox: 'id, user' })
export const get = async key => (await db.meta.get(key))?.value
export const set = (key, value) => db.meta.put({ key, value })

const req = (url, body, token, method) => fetch(url, {
  method: method || (body ? 'POST' : 'GET'),
  body: body ? JSON.stringify(body) : undefined,
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }
})

export async function api(url, body, method) {
  const s = await get('session')
  let r = await req(url, body, s.access, method)
  if (r.status === 401) {
    const t = await req('/api/token/refresh/', { refresh: s.refresh }, null, 'POST')
    if (!t.ok) throw new Error('Session expired. Log out and sign in again.')
    s.access = (await t.json()).access
    await set('session', s)
    r = await req(url, body, s.access, method)
  }
  return r
}

async function parseError(r, fallback) {
  try {
    const j = await r.json()
    if (typeof j === 'string') return j
    if (Array.isArray(j)) return j[0]
    if (j.detail) return j.detail
    return Object.values(j).flat().join(' ') || fallback
  } catch { return fallback }
}

export async function login(username, password) {
  const r = await req('/api/token/', { username, password }, null, 'POST')
  if (r.status === 401) throw new Error('Wrong username or password.')
  if (!r.ok) throw new Error(`Server error (${r.status}). Make sure Django backend is running.`)
  await set('session', { ...(await r.json()), user: username })
}

export async function fetchDailyReport(dateStr) {
  const q = dateStr ? `?date=${encodeURIComponent(dateStr)}` : ''
  const r = await api(`/api/reports/daily/${q}`)
  if (!r.ok) throw new Error(await parseError(r, 'Could not load daily report.'))
  return r.json()
}

export async function updateExchangeRate(exchange_rate, secondary_currency) {
  const r = await api('/api/settings/rate/', { exchange_rate, secondary_currency }, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not update rate.'))
  return r.json()
}

export async function refundSale(saleId, pin, reason) {
  const r = await api(`/api/sales/${saleId}/refund/`, { pin, reason }, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Refund failed.'))
  return r.json()
}

export async function fetchShifts() {
  const r = await api('/api/shifts/')
  if (!r.ok) throw new Error(await parseError(r, 'Could not load shifts.'))
  return r.json()
}

export async function shiftAction(payload) {
  const r = await api('/api/shifts/', payload, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Shift action failed.'))
  return r.json()
}

export async function saveProduct(product) {
  const isEdit = Boolean(product.id)
  const r = await api(isEdit ? `/api/products/${product.id}/` : '/api/products/', product, isEdit ? 'PUT' : 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not save product.'))
  return r.json()
}

export async function deleteProduct(id) {
  const r = await api(`/api/products/${id}/`, null, 'DELETE')
  if (!r.ok) throw new Error(await parseError(r, 'Could not delete product.'))
  return r.json()
}

export async function restockProduct(id, payload) {
  const r = await api(`/api/products/${id}/restock/`, payload, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not restock product.'))
  return r.json()
}

export async function importProductsCsv(csvText) {
  const r = await api('/api/products/import/', { csv: csvText }, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'CSV import failed.'))
  return r.json()
}

let running
export function sync() {
  running ||= (async () => {
    const { user } = await get('session')
    for (const sale of await db.outbox.where({ user }).sortBy('sold_at')) {
      const r = await api('/api/sales/', sale, 'POST')
      if (r.ok) await db.outbox.delete(sale.id)
      else if (r.status === 400) await db.outbox.update(sale.id, { error: await r.text() })
      else throw new Error('Server unavailable. Sales are saved on this device.')
    }
    const r = await api('/api/bootstrap/')
    if (!r.ok) throw new Error('Could not refresh products.')
    const data = await r.json()
    await db.transaction('rw', db.meta, db.outbox, async () => {
      for (const sale of await db.outbox.where({ user }).toArray())
        for (const i of sale.items) {
          const p = data.products.find(p => p.id === i.product)
          if (p) p.stock -= i.qty
        }
      await set('data', data)
    })
  })().finally(() => { running = null })
  return running
}

export async function saveSale(sale) {
  await db.transaction('rw', db.meta, db.outbox, async () => {
    const data = await get('data')
    for (const i of sale.items) {
      const p = data.products.find(p => p.id === i.product)
      if (p) p.stock -= i.qty
    }
    await set('data', data)
    await db.outbox.add(sale)
  })
}

export async function registerBusiness(payload) {
  const r = await req('/api/register/', payload, null, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Registration failed.'))
  return r.json()
}

export async function updateSettings(payload) {
  const r = await api('/api/settings/', payload, 'PUT')
  if (!r.ok) throw new Error(await parseError(r, 'Could not update settings.'))
  return r.json()
}

export async function fetchStaff() {
  const r = await api('/api/staff/')
  if (!r.ok) throw new Error(await parseError(r, 'Could not load staff.'))
  return r.json()
}

export async function createStaff(payload) {
  const r = await api('/api/staff/', payload, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not add staff member.'))
  return r.json()
}

export async function deleteStaff(id) {
  const r = await api(`/api/staff/${id}/`, null, 'DELETE')
  if (!r.ok) throw new Error(await parseError(r, 'Could not remove staff member.'))
  return r.json()
}

export async function fetchAdminBusinesses() {
  const r = await api('/api/admin/businesses/')
  if (!r.ok) throw new Error(await parseError(r, 'Could not load businesses.'))
  return r.json()
}

export async function adminBusinessAction(id, payload) {
  const r = await api(`/api/admin/businesses/${id}/`, payload, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Admin action failed.'))
  return r.json()
}

export async function startBillingCheckout(payload) {
  const r = await api('/api/billing/checkout/', payload, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not start Paynow checkout.'))
  return r.json()
}

export async function verifyBillingPayment(reference) {
  const r = await api('/api/billing/verify/', { reference }, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not verify payment.'))
  return r.json()
}
export async function posEcoCashPush(phone, amount) {
  const r = await api('/api/pos/ecocash-push/', { phone, amount }, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not send EcoCash prompt.'))
  return r.json()
}

export async function posEcoCashPoll(poll_url) {
  const r = await api('/api/pos/ecocash-poll/', { poll_url }, 'POST')
  if (!r.ok) throw new Error(await parseError(r, 'Could not check EcoCash status.'))
  return r.json()
}