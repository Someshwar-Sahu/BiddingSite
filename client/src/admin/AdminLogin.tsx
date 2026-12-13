import { BrandMark } from '../components/BrandMark';
import React, { useEffect, useRef, useState } from 'react';

export const AdminLogin: React.FC = () => {
  const [email, setEmail] = useState('');
  const passwordInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    fetch('/api/admin/setup-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.needsSetup) {
          window.location.replace('/admin/setup');
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const field = passwordInput.current;
    if (!field || isLoading) return;
    setError(null);
    setIsLoading(true);

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), password: field.value }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid credentials');

      window.location.href = data.redirect || '/admin/auctions';
    } catch (err: any) {
      field.value = '';
      setError(err.message || 'Authentication failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-slate-900 min-h-screen text-slate-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-slate-800/90 rounded-2xl border border-slate-700 shadow-2xl p-8 space-y-6 backdrop-blur-md">
        {/* BRAND LOGO & TITLE */}
        <div className="text-center space-y-2">
          <a href="/" aria-label="NexTrade Auctions home"><BrandMark/></a>
          <h1 className="text-2xl font-black text-white tracking-tight">
            NexTrade <span className="text-blue-400 font-medium">Auctions</span>
          </h1>
          <p className="text-xs text-slate-400">Restricted Operations Desk & Superadmin Control Portal</p>
        </div>

        {/* ERROR ALERT */}
        {error && (
          <div className="p-3 rounded-lg bg-red-900/50 border border-red-700 text-xs text-red-200">
            ⚠️ {error}
          </div>
        )}

        {/* LOGIN FORM */}
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label htmlFor="admin-login-email" className="font-bold text-slate-300 block mb-1">Administrative Email</label>
            <input
              id="admin-login-email"
              name="username"
              autoComplete="username"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@yourcompany.com"
              className="w-full bg-slate-900/80 border border-slate-700 p-3 rounded-lg text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="admin-login-password" className="font-bold text-slate-300 block mb-1">Security Passkey / Password</label>
            <input
              id="admin-login-password"
              name="password"
              autoComplete="current-password"
              ref={passwordInput}
              type="password"
              required
              placeholder="••••••••••••"
              className="w-full bg-slate-900/80 border border-slate-700 p-3 rounded-lg text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-lg text-xs shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <span>🔒</span> {isLoading ? 'Authenticating...' : 'Authenticate & Enter Operations Desk'}
          </button>
        </form>

        {/* RETURN TO PORTAL */}
        <div className="text-center pt-2">
          <a href="/" className="text-xs text-slate-400 hover:text-white underline">
            &larr; Return to NexTrade Home Gateway
          </a>
        </div>
      </div>
    </div>
  );
};
