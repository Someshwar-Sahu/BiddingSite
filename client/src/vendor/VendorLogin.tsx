import React, { useState } from 'react';
import {useLoginChallenge} from '../components/LoginChallenge';

export const VendorLogin: React.FC = () => {
  const challenge=useLoginChallenge('bidder_login');
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(!challenge.ready||isLoading)return;
    setError(null);

    if (!email.trim() || !pin.trim()) {
      setError('Please enter both your registered bidder email and PIN/Password.');
      return;
    }

    try {
      setIsLoading(true);
      const res = await fetch('/api/vendor/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...challenge.headers },
        body: JSON.stringify({ email: email.trim(), pin: pin.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to authenticate bidder.');
      }

      // Successful login -> Redirect to Bidder Hub
      window.location.href = data.redirect || '/vendor/dashboard';
    } catch (err: any) {
      challenge.retry();
      setError(err.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col justify-center items-center p-4">
      <div className="max-w-md w-full space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 bg-blue-500/10 border border-blue-500/30 px-3 py-1 rounded-full text-blue-800 text-sm font-mono">
            <span>🏭</span>
            <span>NEXTRADE SUPPLIER NETWORK</span>
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Bidder Hub</h1>
          <p className="text-sm text-slate-600">
            Sign in with your verified company credentials to access active e-auctions, submit bids, and review auction history.
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-800 p-3 rounded-xl text-sm flex items-center gap-2">
              <span>⚠️</span>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                Registered Bidder Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="bidder@yourcompany.com"
                required
                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:outline-hidden focus:border-blue-500 transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-bold text-slate-700 uppercase tracking-wider">
                  Permanent PIN / Access Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPin(!showPin)}
                  className="text-sm text-blue-800 hover:text-blue-800 transition-colors"
                >
                  {showPin ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                type={showPin ? 'text' : 'password'}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter 6-digit PIN or password"
                required
                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-500 focus:outline-hidden focus:border-blue-500 font-mono transition-colors"
              />
            </div>

            {challenge.widget}
            <button
              type="submit"
              disabled={isLoading||!challenge.ready}
              className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-blue-800 disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-sm shadow-sm shadow-blue-600/30 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <span className="animate-spin text-sm">🔄</span>
                  <span>Verifying Credentials...</span>
                </>
              ) : (
                <>
                  <span>🔐</span>
                  <span>Access Bidder Hub</span>
                </>
              )}
            </button>
          </form>

          {/* Enterprise Onboarding Help */}
          <div className="pt-4 border-t border-slate-200 text-sm text-slate-600 space-y-1 text-center">
            <p>
              First time participating? Open the <strong className="text-blue-800 font-semibold">onboarding or PIN setup link</strong> sent to your corporate email.
            </p>
          </div>
        </div>

        <a href="/vendor/forgot-pin" className="block text-center text-sm font-semibold text-blue-800 underline">Forgot your PIN?</a>
        <div className="text-center text-sm text-slate-500">
          <a href="/account-help" className="text-slate-600 hover:text-blue-800 underline">
            Account help
          </a>
        </div>
      </div>
    </div>
  );
};

