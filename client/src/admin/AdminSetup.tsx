import { BrandMark } from '../components/BrandMark';
import React, { useEffect, useState } from 'react';

export const AdminSetup: React.FC = () => {
  const [fullName, setFullName] = useState('Operations Lead');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    fetch('/api/admin/setup-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.needsSetup === false) {
          window.location.replace('/admin/login');
        }
      })
      .catch(() => {})
      .finally(() => setCheckingStatus(false));
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form=e.currentTarget;
    const passwordInput=form.elements.namedItem('password') as HTMLInputElement;
    const password=passwordInput.value;
    const confirmPasswordInput=form.elements.namedItem('confirmPassword') as HTMLInputElement;
    const confirmPassword=confirmPasswordInput.value;
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Password and confirmation do not match.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim() || 'Superadmin',
          email: email.trim().toLowerCase(),
          password,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to initialize admin account');

      window.location.href = data.redirect || '/admin/auctions';
    } catch (err: any) {
      setError(err.message || 'Initial setup failed');
    } finally {
      passwordInput.value='';
      confirmPasswordInput.value='';
      setIsLoading(false);
    }
  };

  if (checkingStatus) {
    return (
      <div className="bg-slate-900 min-h-screen text-slate-300 flex items-center justify-center p-4 text-xs">
        Checking system setup status...
      </div>
    );
  }

  return (
    <div className="bg-slate-900 min-h-screen text-slate-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-slate-800/90 rounded-2xl border border-slate-700 shadow-2xl p-8 space-y-6 backdrop-blur-md">
        <div className="text-center space-y-2">
          <a href="/" aria-label="NexTrade Auctions home"><BrandMark/></a>
          <h1 className="text-2xl font-black text-white tracking-tight">
            First-Run <span className="text-blue-400 font-medium">Admin Setup</span>
          </h1>
          <p className="text-xs text-slate-400">
            Create your primary Operations Desk administrator login. This one-time setup locks permanently after completion.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-900/50 border border-red-700 text-xs text-red-200">
            ⚠️ {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="font-bold text-slate-300 block mb-1">Administrator Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Operations Lead"
              className="w-full bg-slate-900/80 border border-slate-700 p-3 rounded-lg text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="font-bold text-slate-300 block mb-1">Administrator Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@yourcompany.com"
              className="w-full bg-slate-900/80 border border-slate-700 p-3 rounded-lg text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold text-slate-300">Password (min 8 characters)</label>
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="text-[11px] text-blue-400 hover:text-blue-300 cursor-pointer"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              name="password"
              autoComplete="new-password"
              placeholder="••••••••••••"
              className="w-full bg-slate-900/80 border border-slate-700 p-3 rounded-lg text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="font-bold text-slate-300 block mb-1">Confirm Password</label>
            <input
              type={showPassword ? 'text' : 'password'}
              required
              minLength={8}
              name="confirmPassword"
              autoComplete="new-password"
              placeholder="••••••••••••"
              className="w-full bg-slate-900/80 border border-slate-700 p-3 rounded-lg text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-lg text-xs shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <span>🛡️</span> {isLoading ? 'Creating Administrator...' : 'Create Administrator & Enter Desk'}
          </button>
        </form>

        <div className="text-center pt-2">
          <a href="/" className="text-xs text-slate-400 hover:text-white underline">
            &larr; Return to NexTrade Home Gateway
          </a>
        </div>
      </div>
    </div>
  );
};

