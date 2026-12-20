import { BrandMark } from '../components/BrandMark';
import { LegalLinks } from '../components/SupportPages';
import React, { useState } from 'react';

export const VendorLogin: React.FC = () => {
  const [email, setEmail] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form=e.currentTarget;
    const pinInput=form.elements.namedItem('pin') as HTMLInputElement;
    const pin=pinInput.value;
    setError(null);

    if (!email.trim() || !pin.trim()) {
      setError('Please enter both your registered supplier email and PIN/Password.');
      return;
    }

    try {
      setIsLoading(true);
      const res = await fetch('/api/vendor/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), pin: pin.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to authenticate supplier.');
      }

      // Continue to the server-validated auction destination or Supplier Hub.
      window.location.href = data.redirect || '/vendor/dashboard';
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Please check your credentials.');
    } finally {
      pinInput.value='';
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-app text-slate-700 flex flex-col justify-center items-center p-4">
      <div className="max-w-md w-full space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 bg-blue-500/10 border border-blue-500/30 px-3 py-1 rounded-full text-blue-700 text-xs font-mono">
            <BrandMark fallback="🏭"/>
            <span>NEXTRADE SUPPLIER NETWORK</span>
          </div>
          <h1 className="text-2xl font-black text-ink tracking-tight">Supplier Procurement Hub</h1>
          <p className="text-xs text-slate-600">
            Sign in with your verified company credentials to access active e-auctions, submit bids, and download outcome certificates.
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-surface border border-slate-300 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-5">
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-700 p-3 rounded-xl text-xs flex items-center gap-2">
              <span>⚠️</span>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="supplier-login-email" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                Registered Supplier Email
              </label>
              <input
                type="email"
                id="supplier-login-email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="supplier@yourcompany.com"
                required
                className="w-full bg-field border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-ink placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="supplier-login-pin" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Permanent PIN / Access Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  className="text-[11px] text-blue-700 hover:text-blue-700 transition-colors"
                >
                  {showPin ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                type={showPin ? 'text' : 'password'}
                id="supplier-login-pin"
                name="pin"
                autoComplete="current-password"
                placeholder="Enter 6-digit PIN or password"
                required
                className="w-full bg-field border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-ink placeholder-slate-500 focus:outline-hidden focus:border-blue-500 font-mono transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-blue-800 disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-xs shadow-lg shadow-blue-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <span className="animate-spin text-sm">🔄</span>
                  <span>Verifying Credentials...</span>
                </>
              ) : (
                <>
                  <span>🔐</span>
                  <span>Access Supplier Hub</span>
                </>
              )}
            </button>
          </form>

          <a href="/vendor/forgot-pin" className="inline-flex rounded text-sm font-semibold text-blue-800 hover:underline focus-visible:outline focus-visible:outline-blue-700">Forgot PIN?</a>
          {/* Enterprise Onboarding Help */}
          <div className="pt-4 border-t border-slate-300 text-[11px] text-slate-600 space-y-1 text-center">
            <p>
              First time participating? Activate your supplier account using the secure onboarding or PIN setup link sent to your registered corporate email address.
            </p>
          </div>
        </div>

        <LegalLinks realm="vendor" newTab/>
        {/* Back Link */}
        <div className="text-center text-xs text-slate-600">
          Corporate Buyer or Admin?{' '}
          <a href="/customer/login" className="text-slate-600 hover:text-blue-800 underline">
            Customer Portal
          </a>{' '}
          •{' '}
          <a href="/admin/login" className="text-slate-600 hover:text-blue-800 underline">
            Admin Desk
          </a>
        </div>
      </div>
    </div>
  );
};

