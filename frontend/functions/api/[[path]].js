const ALL_PERMS = ['pos', 'reports', 'costs', 'inventory', 'refunds', 'settings'];

const TIERS = {
  starter: { id: 'starter', name: 'Starter', price: 7, max_staff: 2 },
  retail: { id: 'retail', name: 'Retail', price: 15, max_staff: 5 },
  business: { id: 'business', name: 'Business', price: 27, max_staff: 9999 },
};
const getTier = (t) => TIERS[t] || TIERS.starter;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const err = (detail, status = 400) => json({ detail }, status);

const toB64Url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const fromB64Url = (str) => {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return `${toB64Url(salt)}.${toB64Url(bits)}`;
}

async function verifyPassword(password, stored) {
  const [saltStr, hashStr] = (stored || '').split('.');
  if (!saltStr || !hashStr) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromB64Url(saltStr), iterations: 100000, hash: 'SHA-256' }, key, 256);
  return toB64Url(bits) === hashStr;
}

async function signJwt(payload, secret, ttlSeconds) {
  const header = toB64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = toB64Url(new TextEncoder().encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${header}.${body}`));
  return `${header}.${body}.${toB64Url(sig)}`;
}

async function verifyJwt(token, secret) {
  try {
    const [h, b, s] = token.split('.');
    if (!h || !b || !s) return null;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('HMAC', key, fromB64Url(s), new TextEncoder().encode(`${h}.${b}`));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromB64Url(b)));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

async function paynowHash(entries, integrationKey) {
  let str = '';
  for (const [k, v] of entries) {
    if (k.toLowerCase() !== 'hash') str += String(v ?? '');
  }
  str += integrationKey;
  const buf = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function parseFormEncoded(text) {
  const out = {};
  for (const part of String(text || '').split('&')) {
    if (!part) continue;
    const idx = part.indexOf('=');
    const k = decodeURIComponent((idx >= 0 ? part.slice(0, idx) : part).replace(/\+/g, ' '));
    const v = decodeURIComponent((idx >= 0 ? part.slice(idx + 1) : '').replace(/\+/g, ' '));
    out[k.toLowerCase()] = v;
  }
  return out;
}

const todayStr = () => new Date().toISOString().slice(0, 10);
const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function subStatus(b) {
  const t = getTier(b.tier);
  const base = { tier: t.id, tier_name: t.name, tier_price: t.price, max_staff: t.max_staff };
  if (!b.is_active) {
    return { ...base, plan: b.plan, is_active: false, paid_until: b.paid_until || null, grace_days: b.grace_days, status: 'suspended', locked: true, days_left: 0 };
  }
  if (b.plan === 'lifetime') {
    return { ...base, plan: 'lifetime', is_active: true, paid_until: null, grace_days: b.grace_days, status: 'lifetime', locked: false, days_left: null };
  }
  if (!b.paid_until) {
    return { ...base, plan: 'monthly', is_active: true, paid_until: null, grace_days: b.grace_days, status: 'active', locked: false, days_left: null };
  }
  const diff = Math.floor((new Date(`${b.paid_until}T00:00:00Z`) - new Date(`${todayStr()}T00:00:00Z`)) / 86400000);
  if (diff >= 0) return { ...base, plan: 'monthly', is_active: true, paid_until: b.paid_until, grace_days: b.grace_days, status: 'active', locked: false, days_left: diff };
  if (diff >= -b.grace_days) return { ...base, plan: 'monthly', is_active: true, paid_until: b.paid_until, grace_days: b.grace_days, status: 'grace', locked: false, days_left: diff };
  return { ...base, plan: 'monthly', is_active: true, paid_until: b.paid_until, grace_days: b.grace_days, status: 'expired', locked: true, days_left: diff };
}

async function applyPaidSubscription(db, payment) {
  const res = await db.prepare(`UPDATE payments SET status='paid', paid_at=? WHERE id=? AND status != 'paid'`)
    .bind(new Date().toISOString(), payment.id).run();
  if (!res.meta || res.meta.changes === 0) return;

  const biz = await db.prepare('SELECT * FROM businesses WHERE id=?').bind(payment.business_id).first();
  if (!biz) return;

  const currentTier = biz.tier || 'starter';
  let nextDate;
  if (payment.tier !== currentTier) {
    // Switching tiers overrides the current plan and starts a fresh 30-day streak
    nextDate = addDays(todayStr(), 30);
  } else {
    // Renewing the same tier extends from paid_until (or today if expired)
    const base = biz.paid_until && biz.paid_until > todayStr() ? biz.paid_until : todayStr();
    nextDate = addDays(base, 30);
  }

  await db.prepare(`UPDATE businesses SET tier=?, plan='monthly', is_active=1, paid_until=? WHERE id=?`)
    .bind(payment.tier, nextDate, biz.id).run();
}

function resolvePerms(u) {
  if (u.role === 'owner') return Object.fromEntries(ALL_PERMS.map((k) => [k, true]));
  let parsed = {};
  try { parsed = JSON.parse(u.permissions || '{}'); } catch {}
  if (Object.keys(parsed).length > 0) return Object.fromEntries(ALL_PERMS.map((k) => [k, Boolean(parsed[k])]));
  if (u.role === 'manager') return { pos: true, reports: true, costs: true, inventory: true, refunds: true, settings: false };
  return { pos: true, reports: false, costs: false, inventory: false, refunds: false, settings: false };
}

async function ensureSeeded(db) {
  const count = await db.prepare('SELECT COUNT(*) as c FROM users').first('c');
  if (count > 0) return;
  const biz = await db.prepare(
    `INSERT INTO businesses (name, address, phone, currency, secondary_currency, exchange_rate, plan, tier, is_active)
     VALUES ('Demo Shop', 'Kwekwe, Zimbabwe', '+263770000000', 'USD', 'ZiG', 28.0, 'lifetime', 'business', 1)`
  ).run();
  const bizId = biz.meta.last_row_id;
  const pw = await hashPassword('owner123');
  await db.prepare(
    `INSERT INTO users (username, password_hash, is_superuser, business_id, role, title, pin)
     VALUES ('owner', ?, 1, ?, 'owner', 'Owner', '1234')`
  ).bind(pw, bizId).run();
}

async function getAuthUser(request, db, secret) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const payload = await verifyJwt(auth.slice(7), secret);
  if (!payload || !payload.uid) return null;
  const user = await db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').bind(payload.uid).first();
  if (!user) return null;
  // Single-Session Lock: if user logged in elsewhere, reject older tokens
  if (user.session_id && payload.sid !== user.session_id) return null;
  const business = await db.prepare('SELECT * FROM businesses WHERE id = ?').bind(user.business_id).first();
  if (!business) return null;
  return { user, business };
}

const cleanOpt = (v) => { const s = String(v ?? '').trim(); return s ? s : null; };

export async function onRequest(context) {
  const { request, env, params } = context;
  const db = env.DB;
  if (!db) return err("D1 database binding 'DB' is missing.", 500);

  const secret = env.JWT_SECRET || 'modern-pos-cloudflare-secret-key';
  const method = request.method.toUpperCase();
  const rawPath = Array.isArray(params.path) ? params.path.join('/') : (params.path || '');
  const path = '/' + rawPath.replace(/^\/+|\/+$/g, '');
  const url = new URL(request.url);

  try {
    // Public Paynow Webhook (form-urlencoded, verified by SHA-512 hash)
    if (path === '/billing/webhook' && method === 'POST') {
      const raw = await request.text();
      const data = parseFormEncoded(raw);
      const pnKey = env.PAYNOW_KEY || '';
      if (!pnKey) return new Response('Not configured', { status: 200 });
      const entries = Object.entries(data).filter(([k]) => k !== 'hash');
      const expected = await paynowHash(entries, pnKey);
      if (expected !== String(data.hash || '').toUpperCase()) {
        return new Response('Invalid hash', { status: 400 });
      }
      if (String(data.status || '').toLowerCase() === 'paid' && data.reference) {
        const pay = await db.prepare('SELECT * FROM payments WHERE reference=?').bind(data.reference).first();
        if (pay) await applyPaidSubscription(db, pay);
      }
      return new Response('OK', { status: 200 });
    }

    const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await request.json().catch(() => ({})) : {};

    if (path === '/token' && method === 'POST') {
      await ensureSeeded(db);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const u = await db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND is_active = 1').bind(username).first();
      if (!u || !(await verifyPassword(password, u.password_hash))) {
        return err('Invalid username or password.', 401);
      }
      const sid = crypto.randomUUID();
      await db.prepare('UPDATE users SET session_id=? WHERE id=?').bind(sid, u.id).run();
      const access = await signJwt({ uid: u.id, sid, type: 'access' }, secret, 60 * 60 * 24);
      const refresh = await signJwt({ uid: u.id, sid, type: 'refresh' }, secret, 60 * 60 * 24 * 30);
      return json({ access, refresh });
    }

    if (path === '/token/refresh' && method === 'POST') {
      const payload = await verifyJwt(String(body.refresh || ''), secret);
      if (!payload || !payload.uid) return err('Invalid refresh token.', 401);
      const u = await db.prepare('SELECT * FROM users WHERE id=? AND is_active=1').bind(payload.uid).first();
      if (!u || (u.session_id && payload.sid !== u.session_id)) {
        return err('Signed in on another device. Please log in again.', 401);
      }
      const access = await signJwt({ uid: u.id, sid: u.session_id, type: 'access' }, secret, 60 * 60 * 24);
      return json({ access });
    }

    if (path === '/register' && method === 'POST') {
      await ensureSeeded(db);
      const bName = String(body.business_name || '').trim();
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const currency = String(body.currency || 'USD').trim().slice(0, 8) || 'USD';
      const pin = String(body.pin || '1234').trim().slice(0, 8) || '1234';
      if (!bName || !username || password.length < 4) return err('Business name, username, and password (min 4 chars) are required.');
      const exists = await db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').bind(username).first();
      if (exists) return err('That username is already taken. Try another.');
      const trialEnd = addDays(todayStr(), 14);
      const biz = await db.prepare(
        `INSERT INTO businesses (name, currency, plan, tier, is_active, paid_until) VALUES (?, ?, 'monthly', 'starter', 1, ?)`
      ).bind(bName, currency, trialEnd).run();
      const pw = await hashPassword(password);
      await db.prepare(
        `INSERT INTO users (username, password_hash, is_superuser, business_id, role, title, pin) VALUES (?, ?, 0, ?, 'owner', 'Owner', ?)`
      ).bind(username, pw, biz.meta.last_row_id, pin).run();
      return json({ business: bName, username }, 201);
    }

    const ctx = await getAuthUser(request, db, secret);
    if (!ctx) return err('Session expired or signed in on another device.', 401);
    const { user: me, business: b } = ctx;
    const perms = resolvePerms(me);
    const sub = subStatus(b);
    const checkActive = () => { if (!me.is_superuser && sub.locked) throw { status: 403, msg: 'Subscription expired or suspended. Please renew to continue.' }; };
    const checkPerm = (p) => { checkActive(); if (!perms[p]) throw { status: 403, msg: `You do not have permission for: ${p}.` }; };

    if (path === '/bootstrap' && method === 'GET') {
      let products = [];
      if (!sub.locked || me.is_superuser) {
        const res = await db.prepare('SELECT p.*, COALESCE(SUM(CASE WHEN s.is_refunded = 0 OR s.is_refunded IS NULL THEN si.qty ELSE 0 END), 0) AS sold_qty FROM products p LEFT JOIN sale_items si ON si.product_id = p.id LEFT JOIN sales s ON s.id = si.sale_id WHERE p.business_id = ? GROUP BY p.id ORDER BY sold_qty DESC, p.name ASC').bind(b.id).all();
        products = res.results.map((p) => {
          const item = { id: p.id, name: p.name, category: p.category, sku: p.sku, barcode: p.barcode, price: p.price, stock: p.stock, low_stock_threshold: p.low_stock_threshold, sold_qty: Number(p.sold_qty || 0) };
          if (perms.costs) item.cost = p.cost;
          return item;
        });
      }
      return json({
        role: me.role,
        title: me.title || me.role,
        is_superuser: Boolean(me.is_superuser),
        permissions: perms,
        subscription: sub,
        username: me.username,
        business: {
          id: b.id, name: b.name, address: b.address, phone: b.phone,
          currency: b.currency, secondary_currency: b.secondary_currency,
          exchange_rate: Number(b.exchange_rate), tax_rate: Number(b.tax_rate), footer: b.footer, paynow_id: b.paynow_id || '', has_paynow: Boolean(b.paynow_id && b.paynow_key),
        },
        products,
      });
    }

    // Paynow Billing Checkout (allowed even when subscription is locked so owner can pay!)
    if (path === '/billing/checkout' && method === 'POST') {
      if (me.role !== 'owner' && !me.is_superuser) return err('Only the shop Owner can manage billing.', 403);
      const pnId = env.PAYNOW_ID || '';
      const pnKey = env.PAYNOW_KEY || '';
      if (!pnId || !pnKey) {
        return err('Online Paynow checkout is being activated. Please check back shortly or contact support.', 503);
      }
      const targetTier = TIERS[body.tier];
      if (!targetTier) return err('Invalid subscription tier selected.');

      // Downgrade guardrail
      const activeStaff = await db.prepare('SELECT COUNT(*) as c FROM users WHERE business_id=? AND is_active=1').bind(b.id).first('c');
      if (activeStaff > targetTier.max_staff) {
        return err(`You currently have ${activeStaff} active accounts. Remove ${activeStaff - targetTier.max_staff} staff account(s) in Settings before switching to ${targetTier.name}.`);
      }

      const payMethod = body.method === 'ecocash' ? 'ecocash' : 'web';
      const phone = String(body.phone || '').replace(/[^\d]/g, '');
      if (payMethod === 'ecocash' && phone.length < 9) {
        return err('Enter a valid EcoCash mobile number (e.g. 0771234567).');
      }

      const reference = `LOA-${b.id}-${Date.now()}`;
      const origin = url.origin;
      const entries = [
        ['id', pnId],
        ['reference', reference],
        ['amount', targetTier.price.toFixed(2)],
        ['additionalinfo', `LOA POS ${targetTier.name} Plan (${b.name})`],
        ['returnurl', `${origin}/?billing_ref=${reference}`],
        ['resulturl', `${origin}/api/billing/webhook`],
        ['authemail', env.PAYNOW_EMAIL || 'loastudios.hq@gmail.com'],
        ['status', 'Message'],
      ];
      if (payMethod === 'ecocash') {
        entries.push(['phone', phone], ['method', 'ecocash']);
      }
      const hash = await paynowHash(entries, pnKey);
      entries.push(['hash', hash]);

      const formBody = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
      const endpoint = payMethod === 'ecocash'
        ? 'https://www.paynow.co.zw/interface/remotetransaction'
        : 'https://www.paynow.co.zw/interface/initiatetransaction';

      const pnRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody,
      });
      const pnData = parseFormEncoded(await pnRes.text());
      if (String(pnData.status || '').toLowerCase() !== 'ok') {
        return err(pnData.error || 'Paynow could not start the transaction. Try again.');
      }

      await db.prepare(
        `INSERT INTO payments (reference, business_id, tier, amount, method, poll_url, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).bind(reference, b.id, targetTier.id, targetTier.price, payMethod, pnData.pollurl || '', new Date().toISOString()).run();

      return json({
        reference,
        method: payMethod,
        browser_url: pnData.browserurl || null,
        instructions: pnData.instructions || 'Enter your EcoCash PIN on the prompt sent to your phone.',
      });
    }

    if (path === '/billing/verify' && method === 'POST') {
      const ref = String(body.reference || '').trim();
      const pay = await db.prepare('SELECT * FROM payments WHERE reference=? AND business_id=?').bind(ref, b.id).first();
      if (!pay) return err('Payment reference not found.');
      if (pay.status === 'paid') return json({ paid: true, status: 'Paid' });
      if (!pay.poll_url) return json({ paid: false, status: 'Pending' });

      const pollRes = await fetch(pay.poll_url);
      const pollData = parseFormEncoded(await pollRes.text());
      const st = String(pollData.status || 'Pending');
      if (st.toLowerCase() === 'paid') {
        await applyPaidSubscription(db, pay);
        return json({ paid: true, status: 'Paid' });
      }
      return json({ paid: false, status: st });
    }

    if (path === '/account/credentials' && method === 'POST') {
      const currentPw = String(body.current_password || '');
      const newUsername = String(body.new_username || '').trim();
      const newPassword = String(body.new_password || '');
      if (!(await verifyPassword(currentPw, me.password_hash))) {
        return err('Current password is incorrect.', 401);
      }
      if (!newUsername && !newPassword) {
        return err('Enter a new username or a new password.');
      }
      let finalUsername = me.username;
      if (newUsername && newUsername !== me.username) {
        if (newUsername.length < 3) return err('Username must be at least 3 characters.');
        const taken = await db.prepare('SELECT id FROM users WHERE LOWER(username)=LOWER(?) AND id != ?').bind(newUsername, me.id).first();
        if (taken) return err('That username is already taken.');
        finalUsername = newUsername;
      }
      let finalHash = me.password_hash;
      if (newPassword) {
        if (newPassword.length < 6) return err('New password must be at least 6 characters.');
        finalHash = await hashPassword(newPassword);
      }
      await db.prepare('UPDATE users SET username=?, password_hash=? WHERE id=?').bind(finalUsername, finalHash, me.id).run();
      return json({ ok: true, username: finalUsername });
    }

    if (path === '/settings' && method === 'PUT') {
      checkPerm('settings');
      const pnId = body.paynow_id !== undefined ? String(body.paynow_id || '').trim() : (b.paynow_id || '');
      const pnKey = body.paynow_key && String(body.paynow_key).trim() ? String(body.paynow_key).trim() : (b.paynow_key || '');
      await db.prepare(
        `UPDATE businesses SET name=?, address=?, phone=?, currency=?, secondary_currency=?, exchange_rate=?, tax_rate=?, footer=?, paynow_id=?, paynow_key=? WHERE id=?`
      ).bind(
        String(body.name || b.name).trim(), String(body.address ?? b.address).trim(),
        String(body.phone ?? b.phone).trim(), String(body.currency || b.currency).trim().slice(0, 8),
        String(body.secondary_currency ?? b.secondary_currency).trim().slice(0, 8),
        Number(body.exchange_rate ?? b.exchange_rate), Number(body.tax_rate ?? b.tax_rate),
        String(body.footer ?? b.footer).trim(), pnId || null, pnKey || null, b.id
      ).run();
      return json({ ok: true });
    }

    // Shop-level EcoCash USSD Push at the POS Till (Retail & Business tiers)
    if (path === '/pos/ecocash-push' && method === 'POST') {
      checkPerm('pos');
      const allowed = me.is_superuser || b.plan === 'lifetime' || b.tier === 'retail' || b.tier === 'business';
      if (!allowed) return err('EcoCash USSD Push at the till requires the Retail ($15) or Business ($27) plan.', 403);
      if (!b.paynow_id || !b.paynow_key) return err('Add your shop Paynow Integration ID and Key in Settings first.');
      const phone = String(body.phone || '').replace(/[^\d]/g, '');
      const amount = Number(body.amount || 0);
      if (phone.length < 9) return err('Enter a valid customer EcoCash number (e.g. 0771234567).');
      if (amount <= 0) return err('Sale total must be greater than 0.');

      const ref = `POS-${b.id}-${Date.now()}`;
      const entries = [
        ['id', b.paynow_id],
        ['reference', ref],
        ['amount', amount.toFixed(2)],
        ['additionalinfo', `${b.name} POS Sale`],
        ['returnurl', `${url.origin}/`],
        ['resulturl', `${url.origin}/api/billing/webhook`],
        ['authemail', env.PAYNOW_EMAIL || 'loastudios.hq@gmail.com'],
        ['status', 'Message'],
        ['phone', phone],
        ['method', 'ecocash'],
      ];
      const hash = await paynowHash(entries, b.paynow_key);
      entries.push(['hash', hash]);
      const formBody = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
      const pnRes = await fetch('https://www.paynow.co.zw/interface/remotetransaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody,
      });
      const pnData = parseFormEncoded(await pnRes.text());
      if (String(pnData.status || '').toLowerCase() !== 'ok') {
        return err(pnData.error || 'Paynow rejected the EcoCash prompt. Check your Paynow keys or customer number.');
      }
      return json({ poll_url: pnData.pollurl || '', instructions: pnData.instructions || 'PIN prompt sent to customer phone.' });
    }

    if (path === '/pos/ecocash-poll' && method === 'POST') {
      checkPerm('pos');
      const pollUrl = String(body.poll_url || '');
      if (!pollUrl.startsWith('https://www.paynow.co.zw/')) return err('Invalid poll URL.');
      const res = await fetch(pollUrl);
      const data = parseFormEncoded(await res.text());
      const st = String(data.status || 'Pending');
      return json({ paid: st.toLowerCase() === 'paid', status: st });
    }

    if (path === '/settings/rate' && method === 'POST') {
      checkActive();
      if (!perms.refunds && !perms.settings) return err('Not allowed to change exchange rate.', 403);
      const rate = Number(body.exchange_rate);
      if (!rate || rate <= 0) return err('Exchange rate must be a positive number.');
      const sec = String(body.secondary_currency || b.secondary_currency).trim().slice(0, 8);
      await db.prepare('UPDATE businesses SET exchange_rate=?, secondary_currency=? WHERE id=?').bind(rate, sec, b.id).run();
      return json({ exchange_rate: rate, secondary_currency: sec });
    }

    if (path === '/products' && method === 'POST') {
      checkPerm('inventory');
      try {
        const res = await db.prepare(
          `INSERT INTO products (business_id, name, category, sku, barcode, cost, price, stock, low_stock_threshold)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          b.id, String(body.name || '').trim(), String(body.category || 'General').trim() || 'General',
          cleanOpt(body.sku), cleanOpt(body.barcode), Number(body.cost || 0), Number(body.price || 0),
          parseInt(body.stock || 0, 10), parseInt(body.low_stock_threshold ?? 5, 10)
        ).run();
        return json({ id: res.meta.last_row_id }, 201);
      } catch {
        return err('A product with that SKU or barcode already exists.');
      }
    }

    if (path === '/products/import' && method === 'POST') {
      checkPerm('inventory');
      const lines = String(body.csv || '').trim().split(/\r?\n/);
      if (lines.length < 2) return err('CSV content is empty.');
      const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
      let created = 0, updated = 0; const errors = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.trim());
        const row = Object.fromEntries(headers.map((h, idx) => [h, cols[idx] || '']));
        if (!row.name) { errors.push(`Row ${i + 1}: missing name`); continue; }
        const sku = cleanOpt(row.sku), barcode = cleanOpt(row.barcode);
        const existing = sku ? await db.prepare('SELECT id FROM products WHERE business_id=? AND sku=?').bind(b.id, sku).first() : null;
        if (existing) {
          await db.prepare('UPDATE products SET name=?, category=?, barcode=?, cost=?, price=?, stock=?, low_stock_threshold=? WHERE id=?')
            .bind(row.name, row.category || 'General', barcode, Number(row.cost || 0), Number(row.price || 0), parseInt(row.stock || 0, 10), parseInt(row.low_stock_threshold || 5, 10), existing.id).run();
          updated++;
        } else {
          try {
            await db.prepare('INSERT INTO products (business_id, name, category, sku, barcode, cost, price, stock, low_stock_threshold) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
              .bind(b.id, row.name, row.category || 'General', sku, barcode, Number(row.cost || 0), Number(row.price || 0), parseInt(row.stock || 0, 10), parseInt(row.low_stock_threshold || 5, 10)).run();
            created++;
          } catch { errors.push(`Row ${i + 1}: duplicate SKU/barcode`); }
        }
      }
      return json({ created, updated, errors: errors.slice(0, 10) });
    }

    const prodMatch = path.match(/^\/products\/(\d+)(\/restock)?$/);
    if (prodMatch) {
      checkPerm('inventory');
      const pid = Number(prodMatch[1]);
      const p = await db.prepare('SELECT * FROM products WHERE id=? AND business_id=?').bind(pid, b.id).first();
      if (!p) return err('Product not found.');
      if (prodMatch[2] === '/restock' && method === 'POST') {
        const qty = parseInt(body.qty || 0, 10);
        if (qty < 1) return err('Quantity must be at least 1.');
        const unitCost = body.unit_cost !== undefined && body.unit_cost !== '' ? Number(body.unit_cost) : Number(p.cost);
        await db.batch([
          db.prepare('INSERT INTO stock_receipts (business_id, product_id, received_by, qty, unit_cost, supplier, note, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(b.id, pid, me.id, qty, unitCost, String(body.supplier || ''), String(body.note || ''), new Date().toISOString()),
          db.prepare('UPDATE products SET stock = stock + ?, cost = ? WHERE id = ?').bind(qty, unitCost, pid),
        ]);
        return json({ id: pid, stock: p.stock + qty, cost: unitCost });
      }
      if (method === 'DELETE') {
        const used = await db.prepare('SELECT id FROM sale_items WHERE product_id=? LIMIT 1').bind(pid).first();
        if (used) return err('Cannot delete a product that already has sales history.');
        await db.prepare('DELETE FROM products WHERE id=?').bind(pid).run();
        return json({ deleted: pid });
      }
      if (method === 'PUT') {
        try {
          await db.prepare('UPDATE products SET name=?, category=?, sku=?, barcode=?, cost=?, price=?, stock=?, low_stock_threshold=? WHERE id=?')
            .bind(String(body.name || '').trim(), String(body.category || 'General').trim() || 'General', cleanOpt(body.sku), cleanOpt(body.barcode), Number(body.cost || 0), Number(body.price || 0), parseInt(body.stock || 0, 10), parseInt(body.low_stock_threshold ?? 5, 10), pid).run();
          return json({ id: pid });
        } catch { return err('Another product already uses that SKU or barcode.'); }
      }
    }

    if (path === '/sales' && method === 'POST') {
      checkPerm('pos');
      const old = await db.prepare('SELECT id, business_id FROM sales WHERE id=?').bind(body.id).first();
      if (old) {
        if (old.business_id !== b.id) return err('Forbidden', 403);
        return json({ id: old.id });
      }
      const items = body.items || [];
      if (!items.length) return err('Sale must include at least one item.');
      let subtotal = 0, mismatch = 0;
      const stmts = [];
      const itemRows = [];
      for (const it of items) {
        const p = await db.prepare('SELECT * FROM products WHERE id=? AND business_id=?').bind(it.product, b.id).first();
        if (!p) return err('Unknown product.');
        const qty = parseInt(it.qty, 10), price = Number(it.price);
        subtotal += price * qty;
        if (price !== Number(p.price)) mismatch = 1;
        itemRows.push({ pid: p.id, qty, price, cost: Number(p.cost) });
      }
      const discount = Number(body.discount || 0);
      const total = Math.max(0, subtotal - discount);
      stmts.push(
        db.prepare('INSERT INTO sales (id, business_id, cashier_id, method, discount, total, price_mismatch, sold_at, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(body.id, b.id, me.id, body.method, discount, total, mismatch, body.sold_at, new Date().toISOString())
      );
      for (const r of itemRows) {
        stmts.push(db.prepare('INSERT INTO sale_items (sale_id, product_id, qty, price, cost) VALUES (?, ?, ?, ?, ?)').bind(body.id, r.pid, r.qty, r.price, r.cost));
        stmts.push(db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').bind(r.qty, r.pid));
      }
      await db.batch(stmts);
      return json({ id: body.id }, 201);
    }

    const refundMatch = path.match(/^\/sales\/([^/]+)\/refund$/);
    if (refundMatch && method === 'POST') {
      checkActive();
      const saleId = refundMatch[1];
      const pin = String(body.pin || '').trim(), reason = String(body.reason || '').trim();
      if (!reason) return err('Please enter a reason for the refund.');
      const cands = (await db.prepare('SELECT * FROM users WHERE business_id=? AND pin=? AND is_active=1').bind(b.id, pin).all()).results;
      const approver = cands.find((c) => resolvePerms(c).refunds);
      if (!approver) return err('Invalid PIN or user lacks refund permission.', 403);
      const sale = await db.prepare('SELECT * FROM sales WHERE id=? AND business_id=?').bind(saleId, b.id).first();
      if (!sale) return err('Sale not found.');
      if (sale.is_refunded) return err('This sale was already refunded.');
      const items = (await db.prepare('SELECT * FROM sale_items WHERE sale_id=?').bind(saleId).all()).results;
      const stmts = items.map((i) => db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').bind(i.qty, i.product_id));
      stmts.push(db.prepare('UPDATE sales SET is_refunded=1, refund_reason=?, refunded_by=?, refunded_at=? WHERE id=?').bind(reason, approver.id, new Date().toISOString(), saleId));
      await db.batch(stmts);
      return json({ id: saleId, is_refunded: true });
    }

    if (path === '/shifts') {
      checkPerm('pos');
      if (method === 'GET') {
        const active = await db.prepare('SELECT * FROM shifts WHERE business_id=? AND cashier_id=? AND closed_at IS NULL').bind(b.id, me.id).first();
        let activeOut = null;
        if (active) {
          const cs = (await db.prepare(`SELECT COALESCE(SUM(total), 0) as s FROM sales WHERE business_id=? AND cashier_id=? AND method='Cash' AND is_refunded=0 AND sold_at >= ?`)
            .bind(b.id, me.id, active.opened_at).first('s')) || 0;
          activeOut = {
            id: active.id, opened_at: active.opened_at, opening_float: active.opening_float,
            cash_in: active.cash_in, cash_out: active.cash_out, cash_sales: cs,
            expected_cash: active.opening_float + cs + active.cash_in - active.cash_out,
          };
        }
        const hist = (await db.prepare(
          `SELECT s.*, u.username as cashier FROM shifts s JOIN users u ON s.cashier_id=u.id
           WHERE s.business_id=? AND s.closed_at IS NOT NULL ORDER BY s.closed_at DESC LIMIT 15`
        ).bind(b.id).all()).results;
        return json({
          active: activeOut,
          history: hist.map((s) => ({
            id: s.id, cashier: s.cashier, opened_at: s.opened_at, closed_at: s.closed_at,
            opening_float: s.opening_float, expected_cash: s.expected_cash || 0,
            counted_cash: s.counted_cash || 0, variance: (s.counted_cash || 0) - (s.expected_cash || 0), notes: s.notes,
          })),
        });
      }
      if (method === 'POST') {
        const action = body.action;
        if (action === 'open') {
          const exists = await db.prepare('SELECT id FROM shifts WHERE business_id=? AND cashier_id=? AND closed_at IS NULL').bind(b.id, me.id).first();
          if (exists) return err('You already have an open shift.');
          const res = await db.prepare('INSERT INTO shifts (business_id, cashier_id, opened_at, opening_float) VALUES (?, ?, ?, ?)')
            .bind(b.id, me.id, new Date().toISOString(), Number(body.opening_float || 0)).run();
          return json({ id: res.meta.last_row_id }, 201);
        }
        const active = await db.prepare('SELECT * FROM shifts WHERE business_id=? AND cashier_id=? AND closed_at IS NULL').bind(b.id, me.id).first();
        if (!active) return err('No active shift found.');
        if (action === 'cash_in' || action === 'cash_out') {
          const amt = Number(body.amount || 0);
          if (amt <= 0) return err('Amount must be greater than 0.');
          const note = body.note ? `${active.notes ? active.notes + '\n' : ''}${action.toUpperCase()} ${amt}: ${body.note}` : active.notes;
          const col = action === 'cash_in' ? 'cash_in' : 'cash_out';
          await db.prepare(`UPDATE shifts SET ${col} = ${col} + ?, notes = ? WHERE id = ?`).bind(amt, note, active.id).run();
          return json({ ok: true });
        }
        if (action === 'close') {
          const counted = Number(body.counted_cash || 0);
          const cs = (await db.prepare(`SELECT COALESCE(SUM(total), 0) as s FROM sales WHERE business_id=? AND cashier_id=? AND method='Cash' AND is_refunded=0 AND sold_at >= ?`)
            .bind(b.id, me.id, active.opened_at).first('s')) || 0;
          const expected = active.opening_float + cs + active.cash_in - active.cash_out;
          await db.prepare('UPDATE shifts SET expected_cash=?, counted_cash=?, closed_at=? WHERE id=?').bind(expected, counted, new Date().toISOString(), active.id).run();
          return json({ expected_cash: expected, counted_cash: counted });
        }
        return err('Unknown shift action.');
      }
    }

    if (path === '/reports/daily' && method === 'GET') {
      checkPerm('reports');
      const reportDate = url.searchParams.get('date') || todayStr();
      const salesRows = (await db.prepare(
        `SELECT s.*, u.username as cashier FROM sales s JOIN users u ON s.cashier_id=u.id
         WHERE s.business_id=? AND substr(s.sold_at, 1, 10)=? ORDER BY s.sold_at DESC`
      ).bind(b.id, reportDate).all()).results;
      const itemsRows = (await db.prepare(
        `SELECT si.* FROM sale_items si JOIN sales s ON si.sale_id=s.id WHERE s.business_id=? AND substr(s.sold_at, 1, 10)=?`
      ).bind(b.id, reportDate).all()).results;
      const receiptsRows = (await db.prepare(
        `SELECT product_id, SUM(qty) as qty FROM stock_receipts WHERE business_id=? AND substr(received_at, 1, 10)=? GROUP BY product_id`
      ).bind(b.id, reportDate).all()).results;

      const itemsBySale = {};
      for (const it of itemsRows) { (itemsBySale[it.sale_id] ||= []).push(it); }
      const restockedMap = Object.fromEntries(receiptsRows.map((r) => [r.product_id, r.qty]));
      const soldMap = {};
      let revenue = 0, totalCost = 0, itemsSold = 0, activeCount = 0;
      const byMethod = {};

      const salesList = salesRows.map((s) => {
        const sItems = itemsBySale[s.id] || [];
        const sQty = sItems.reduce((a, i) => a + i.qty, 0);
        if (!s.is_refunded) {
          activeCount++; revenue += s.total; itemsSold += sQty;
          byMethod[s.method] = (byMethod[s.method] || 0) + s.total;
          for (const i of sItems) { totalCost += i.cost * i.qty; soldMap[i.product_id] = (soldMap[i.product_id] || 0) + i.qty; }
        }
        return { id: s.id, ref: s.id.slice(0, 8), sold_at: s.sold_at, method: s.method, cashier: s.cashier, discount: s.discount, total: s.total, item_count: sQty, is_refunded: Boolean(s.is_refunded), refund_reason: s.refund_reason };
      });

      const prods = (await db.prepare('SELECT * FROM products WHERE business_id=? ORDER BY name').bind(b.id).all()).results;
      let totalRetail = 0, totalCostVal = 0, lowCount = 0;
      const stockList = prods.map((p) => {
        const soldToday = soldMap[p.id] || 0, restockedToday = restockedMap[p.id] || 0;
        const retailVal = p.price * Math.max(p.stock, 0), costVal = p.cost * Math.max(p.stock, 0);
        totalRetail += retailVal; totalCostVal += costVal;
        const isLow = p.stock <= p.low_stock_threshold;
        if (isLow) lowCount++;
        const row = { id: p.id, name: p.name, category: p.category, sku: p.sku || '—', stock: p.stock, low_stock_threshold: p.low_stock_threshold, sold_today: soldToday, restocked_today: restockedToday, opening_stock: p.stock + soldToday - restockedToday, price: p.price, retail_value: retailVal, is_low: isLow };
        if (perms.costs) { row.cost = p.cost; row.cost_value = costVal; }
        return row;
      });

      const summary = { revenue, sales_count: activeCount, items_sold: itemsSold, by_method: byMethod, total_retail_value: totalRetail, low_stock_count: lowCount };
      if (perms.costs) { summary.cost = totalCost; summary.gross_profit = revenue - totalCost; summary.total_cost_value = totalCostVal; }
      return json({ date: reportDate, role: me.role, summary, sales: salesList, stock: stockList });
    }

    if (path === '/staff') {
      checkPerm('settings');
      if (method === 'GET') {
        const rows = (await db.prepare('SELECT * FROM users WHERE business_id=? AND is_active=1 ORDER BY id').bind(b.id).all()).results;
        return json(rows.map((u) => ({ id: u.id, username: u.username, role: u.role, title: u.title || u.role, pin: u.pin, permissions: resolvePerms(u) })));
      }
      if (method === 'POST') {
        const tierInfo = getTier(b.tier);
        const currentCount = await db.prepare('SELECT COUNT(*) as c FROM users WHERE business_id=? AND is_active=1').bind(b.id).first('c');
        if (!me.is_superuser && b.plan !== 'lifetime' && currentCount >= tierInfo.max_staff) {
          return err(`Your ${tierInfo.name} plan ($${tierInfo.price}/mo) allows up to ${tierInfo.max_staff} accounts. Upgrade your plan below to add more tills.`, 403);
        }
        const username = String(body.username || '').trim(), password = String(body.password || '');
        if (!username || password.length < 4) return err('Username and password (min 4 chars) are required.');
        const exists = await db.prepare('SELECT id FROM users WHERE LOWER(username)=LOWER(?)').bind(username).first();
        if (exists) return err('That username is already taken.');
        const cleanPerms = Object.fromEntries(ALL_PERMS.map((k) => [k, Boolean((body.permissions || {})[k])]));
        const pw = await hashPassword(password);
        const res = await db.prepare('INSERT INTO users (username, password_hash, is_superuser, business_id, role, title, permissions, pin) VALUES (?, ?, 0, ?, ?, ?, ?, ?)')
          .bind(username, pw, b.id, 'staff', String(body.title || 'Staff').slice(0, 60), JSON.stringify(cleanPerms), String(body.pin || '1234').slice(0, 8)).run();
        return json({ id: res.meta.last_row_id, username, title: body.title || 'Staff' }, 201);
      }
    }

    const staffMatch = path.match(/^\/staff\/(\d+)$/);
    if (staffMatch && method === 'DELETE') {
      checkPerm('settings');
      const sid = Number(staffMatch[1]);
      const target = await db.prepare('SELECT * FROM users WHERE id=? AND business_id=?').bind(sid, b.id).first();
      if (!target) return err('Staff member not found.');
      if (target.role === 'owner' || target.id === me.id) return err('Cannot delete the main Owner account.');
      await db.prepare('UPDATE users SET is_active=0 WHERE id=?').bind(sid).run();
      return json({ deleted: sid });
    }

    if (path === '/admin/businesses' && method === 'GET') {
      if (!me.is_superuser) return err('Super-Admin access only.', 403);
      const rows = (await db.prepare(
        `SELECT b.*, (SELECT COUNT(*) FROM users u WHERE u.business_id=b.id AND u.is_active=1) as staff_count FROM businesses b ORDER BY b.id`
      ).all()).results;
      return json(rows.map((row) => ({ id: row.id, name: row.name, phone: row.phone, staff_count: row.staff_count, ...subStatus(row) })));
    }

    const adminMatch = path.match(/^\/admin\/businesses\/(\d+)$/);
    if (adminMatch && method === 'POST') {
      if (!me.is_superuser) return err('Super-Admin access only.', 403);
      const bid = Number(adminMatch[1]);
      const target = await db.prepare('SELECT * FROM businesses WHERE id=?').bind(bid).first();
      if (!target) return err('Business not found.');
      const action = body.action;
      if (action === 'extend') {
        const days = parseInt(body.days || 30, 10);
        const base = target.paid_until && target.paid_until > todayStr() ? target.paid_until : todayStr();
        const nextDate = addDays(base, days);
        await db.prepare(`UPDATE businesses SET plan='monthly', is_active=1, paid_until=? WHERE id=?`).bind(nextDate, bid).run();
      } else if (action === 'toggle_active') {
        await db.prepare('UPDATE businesses SET is_active=? WHERE id=?').bind(target.is_active ? 0 : 1, bid).run();
      } else if (action === 'set_plan') {
        const plan = body.plan === 'lifetime' ? 'lifetime' : 'monthly';
        const nextDate = plan === 'monthly' && !target.paid_until ? addDays(todayStr(), 30) : target.paid_until;
        await db.prepare('UPDATE businesses SET plan=?, paid_until=? WHERE id=?').bind(plan, nextDate, bid).run();
      } else if (action === 'set_tier') {
        const tier = TIERS[body.tier] ? body.tier : 'starter';
        await db.prepare('UPDATE businesses SET tier=? WHERE id=?').bind(tier, bid).run();
      } else {
        return err('Unknown admin action.');
      }
      const updated = await db.prepare('SELECT * FROM businesses WHERE id=?').bind(bid).first();
      return json({ id: bid, ...subStatus(updated) });
    }

    return err(`Not found: ${path}`, 404);
  } catch (e) {
    if (e && e.status) return err(e.msg, e.status);
    return err(e?.message || 'Internal server error', 500);
  }
}