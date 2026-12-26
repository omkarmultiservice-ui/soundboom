import { useEffect, useState, type FormEvent } from 'react';

export type AdminSession = { authenticated: boolean; setupRequired?: boolean; user?: { email: string; phone: string; mustChangePassword: boolean }; error?: string };

interface AdminAccessProps { onSessionChange?: (session: AdminSession) => void; }

export function AdminAccess({ onSessionChange }: AdminAccessProps) {
  const [session, setSession] = useState<AdminSession>({ authenticated: false });
  const [open, setOpen] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = async () => {
    try {
      const response = await fetch('/api/admin/session', { credentials: 'include', cache: 'no-store' });
      const data = await response.json() as AdminSession;
      setSession(data);
      onSessionChange?.(data);
      if (data.authenticated) setOpen(true);
    } catch { /* Admin access remains available through the sign-in control. */ }
  };
  useEffect(() => { void refresh(); }, []);

  const initialSetup = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/admin/initial-setup', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setupToken, phone: setupPhone, email: setupEmail, password: setupPassword }) });
      const data = await response.json() as AdminSession & { error?: string };
      if (!response.ok) { setError(data.error || 'Initial Admin setup failed.'); return; }
      setSetupToken(''); setSetupPassword(''); await refresh();
    } catch { setError('Unable to reach the server. Please try again.'); }
    finally { setBusy(false); }
  };

  const login = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/admin/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
      const data = await response.json() as AdminSession & { error?: string };
      if (!response.ok) { setError(data.error || 'Admin login failed.'); return; }
      setPassword(''); await refresh();
    } catch { setError('Unable to reach the server. Please try again.'); }
    finally { setBusy(false); }
  };
  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/admin/change-password', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword, newPassword }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) { setError(data.error || 'Password update failed.'); return; }
      setSession((prev) => ({ ...prev, user: prev.user ? { ...prev.user, mustChangePassword: false } : undefined }));
      setCurrentPassword(''); setNewPassword('');
    } catch { setError('Unable to reach the server. Please try again.'); }
    finally { setBusy(false); }
  };
  const logout = async () => {
    setBusy(true);
    try { await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' }); }
    finally { const signedOut = { authenticated: false }; setSession(signedOut); onSessionChange?.(signedOut); setOpen(false); setBusy(false); }
  };

  return <>
    <button type="button" onClick={() => { setError(''); setOpen(true); }} className="fixed bottom-5 right-5 z-40 rounded-full border border-[#e2a45e]/50 bg-[#15171c] px-4 py-2.5 text-xs font-semibold text-[#e2a45e] shadow-xl hover:bg-[#1c1f26]">
      {session.authenticated ? 'Admin account' : 'Admin Login'}
    </button>
    {open && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-labelledby="admin-dialog-title">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#15171c] p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <div><p className="text-xs font-semibold tracking-widest text-[#e2a45e]">SOUNDBOX ADMIN</p><h2 id="admin-dialog-title" className="mt-1 text-xl font-semibold text-[#f3f2ee]">{session.authenticated ? (session.user?.mustChangePassword ? 'Change your password' : 'Admin account') : session.setupRequired ? 'Create initial Admin account' : 'Admin sign in'}</h2></div>
          {!session.authenticated && <button type="button" onClick={() => setOpen(false)} className="text-xl text-[#9b9a94]" aria-label="Close">×</button>}
        </div>
        {session.authenticated && !session.user?.mustChangePassword ? <div className="space-y-4"><p className="text-sm text-[#b9b8b2]">Signed in as {session.user?.email}</p><button type="button" disabled={busy} onClick={() => void logout()} className="w-full rounded-lg bg-[#e2a45e] px-4 py-3 text-sm font-semibold text-[#0e0f12] disabled:opacity-60">{busy ? 'Please wait…' : 'Sign out'}</button><button type="button" onClick={() => setOpen(false)} className="w-full text-sm text-[#9b9a94]">Close</button></div>
        : <form onSubmit={session.authenticated ? changePassword : session.setupRequired ? initialSetup : login} className="space-y-4">
          {session.authenticated ? <><p className="text-sm text-[#b9b8b2]">Your account requires a password change before continuing. Choose a new password of at least 12 characters.</p><label className="block text-xs text-[#b9b8b2]">Current password<input required type="password" autoComplete="current-password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" /></label><label className="block text-xs text-[#b9b8b2]">New password<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" /></label></>
          : session.setupRequired ? <><p className="text-sm text-[#b9b8b2]">One-time setup. Create the first Admin account. This form closes automatically after an Admin is created.</p><label className="block text-xs text-[#b9b8b2]">Setup token<input required type="password" autoComplete="off" value={setupToken} onChange={e => setSetupToken(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" /></label><label className="block text-xs text-[#b9b8b2]">Admin phone<input required autoComplete="tel" value={setupPhone} onChange={e => setSetupPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" /></label><label className="block text-xs text-[#b9b8b2]">Admin email<input required type="email" autoComplete="email" value={setupEmail} onChange={e => setSetupEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" /></label><label className="block text-xs text-[#b9b8b2]">Temporary password (minimum 12 characters)<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={setupPassword} onChange={e => setSetupPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" /></label></> : <><label className="block text-xs text-[#b9b8b2]">Registered phone or email<input required autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" placeholder="Phone number or email" /></label><label className="block text-xs text-[#b9b8b2]">Password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white outline-none focus:border-[#e2a45e]" /></label></>}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-[#e2a45e] px-4 py-3 text-sm font-semibold text-[#0e0f12] disabled:opacity-60">{busy ? 'Please wait…' : session.authenticated ? 'Update password' : session.setupRequired ? 'Create Admin account' : 'Sign in as Admin'}</button>
          {session.authenticated && <button type="button" onClick={() => void logout()} className="w-full text-sm text-[#9b9a94]">Sign out</button>}
        </form>}
      </div>
    </div>}
  </>;
}
