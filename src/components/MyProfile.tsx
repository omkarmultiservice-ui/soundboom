import { useState, type FormEvent } from 'react';

interface MyProfileProps {
  user: { phone: string; email: string; mustChangePassword: boolean };
  onPasswordChanged: () => void;
}

export function MyProfile({ user, onPasswordChanged }: MyProfileProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (newPassword.length < 12 || newPassword.length > 128) { setError('Choose a password between 12 and 128 characters.'); return; }
    if (newPassword !== confirmPassword) { setError('The new password and confirmation do not match.'); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/admin/change-password', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) { setError(data.error || 'Could not change your password.'); return; }
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
      setNotice('Your password has been changed successfully.');
      onPasswordChanged();
    } catch { setError('Unable to reach the server. Please try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <div>
        <p className="text-xs font-semibold tracking-widest text-[#e2a45e]">ACCOUNT SETTINGS</p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-[#f3f2ee]">My Profile</h1>
        <p className="mt-2 text-sm text-[#9b9a94]">View your account details and manage your password.</p>
      </div>
      <section className="rounded-2xl border border-white/10 bg-[#15171c] p-5 sm:p-7">
        <h2 className="text-lg font-semibold text-[#f3f2ee]">Account information</h2>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-[#0e0f12] p-4"><dt className="text-xs text-[#9b9a94]">Phone number</dt><dd className="mt-1 break-all text-sm font-medium text-[#f3f2ee]">{user.phone}</dd></div>
          <div className="rounded-xl bg-[#0e0f12] p-4"><dt className="text-xs text-[#9b9a94]">Email ID</dt><dd className="mt-1 break-all text-sm font-medium text-[#f3f2ee]">{user.email}</dd></div>
          <div className="rounded-xl bg-[#0e0f12] p-4"><dt className="text-xs text-[#9b9a94]">Account status</dt><dd className="mt-1 text-sm font-semibold text-emerald-300">Active</dd></div>
        </dl>
      </section>
      <section className="rounded-2xl border border-white/10 bg-[#15171c] p-5 sm:p-7">
        <h2 className="text-lg font-semibold text-[#f3f2ee]">Change password</h2>
        <p className="mt-1 text-sm text-[#9b9a94]">Enter your current password before choosing a new one.</p>
        <form onSubmit={changePassword} className="mt-5 max-w-xl space-y-4">
          <label className="block text-xs text-[#b9b8b2]">Current password<input required type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white" /></label>
          <label className="block text-xs text-[#b9b8b2]">New password (12–128 characters)<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white" /></label>
          <label className="block text-xs text-[#b9b8b2]">Confirm new password<input required minLength={12} maxLength={128} type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-1 w-full rounded-lg border border-white/10 bg-[#0e0f12] px-3 py-3 text-sm text-white" /></label>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
          <button type="submit" disabled={busy} className="rounded-lg bg-[#e2a45e] px-5 py-3 text-sm font-semibold text-[#0e0f12] disabled:opacity-60">{busy ? 'Updating…' : 'Update password'}</button>
        </form>
      </section>
    </div>
  );
}
