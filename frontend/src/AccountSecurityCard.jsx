import { useState } from 'react';

function findToken() {
  for (const k of ['access', 'token', 'access_token', 'pos_access']) {
    const v = localStorage.getItem(k);
    if (v && v.startsWith('eyJ')) return v;
  }
  for (let i = 0; i < localStorage.length; i++) {
    const v = localStorage.getItem(localStorage.key(i));
    if (v && v.startsWith('eyJ') && v.split('.').length === 3) return v;
    try {
      const p = JSON.parse(v);
      if (p?.access?.startsWith?.('eyJ')) return p.access;
    } catch {}
  }
  return '';
}

export default function AccountSecurityCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    setSaving(true);
    try {
      const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
      const res = await fetch(`${base}/api/account/credentials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${findToken()}`,
        },
        body: JSON.stringify({
          current_password: currentPassword,
          new_username: newUsername,
          new_password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not update credentials.');
      setMsg(`Updated! Your username is now "${data.username}". Use your new details next time you sign in.`);
      setCurrentPassword('');
      setNewUsername('');
      setNewPassword('');
    } catch (err) {
      setErrMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 mt-6">
      <h3 className="text-base font-semibold text-white mb-1">Account Security (Username & Password)</h3>
      <p className="text-xs text-slate-400 mb-4">
        Change your login username or password. Leave either field blank to keep it unchanged.
      </p>
      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Current Password *</label>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">New Username (optional)</label>
          <input
            type="text"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            placeholder="e.g. nelson_admin"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">New Password (min 6 chars)</label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Strong new password"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
          />
        </div>
        <div className="md:col-span-3 flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50"
          >
            {saving ? 'Updating...' : 'Update Login Details'}
          </button>
          {msg && <span className="text-xs text-emerald-400">{msg}</span>}
          {errMsg && <span className="text-xs text-rose-400">{errMsg}</span>}
        </div>
      </form>
    </div>
  );
}