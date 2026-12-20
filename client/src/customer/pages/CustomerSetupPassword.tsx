import { BrandMark } from '../../components/BrandMark';
import { LegalLinks } from '../../components/SupportPages';
import React, { useEffect, useState } from 'react';

interface SetupAccountInfo {
  valid: boolean;
  alreadyActivated?: boolean;
  isTeamMember?: boolean;
  companyName: string;
  email: string;
  fullName?: string;
}

export const CustomerSetupPassword: React.FC = () => {
  const [token, setToken] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [info, setInfo] = useState<SetupAccountInfo | null>(null);

  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenParam = (params.get('token') || '').trim();
    setToken(tokenParam);

    if (!tokenParam) {
      setLoadError('An activation token is required in the link to configure your workspace password.');
      setIsLoading(false);
      return;
    }

    fetch(`/api/customer/setup-info?token=${encodeURIComponent(tokenParam)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to verify activation invitation.');
        return data;
      })
      .then((data: SetupAccountInfo) => {
        setInfo(data);
        setFullName(data.fullName || data.companyName || '');
      })
      .catch((err: any) => {
        setLoadError(err.message || 'Invalid or expired activation link.');
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form=e.currentTarget;
    const passwordInput=form.elements.namedItem('password') as HTMLInputElement;
    const password=passwordInput.value;
    const confirmPasswordInput=form.elements.namedItem('confirmPassword') as HTMLInputElement;
    const confirmPassword=confirmPasswordInput.value;
    setFormError(null);

    if (password.length < 8) {
      setFormError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Password and confirmation do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/customer/setup-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          full_name: fullName.trim() || undefined,
          password,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to activate corporate buyer account.');

      window.location.href = data.redirect || '/customer/dashboard';
    } catch (err: any) {
      setFormError(err.message || 'Unable to complete activation.');
    } finally {
      passwordInput.value='';
      confirmPasswordInput.value='';
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-app min-h-screen text-slate-800 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-xl p-8 space-y-6">
        <div className="text-center space-y-2">
          <a
            href="/"
            className="inline-flex items-center gap-2 bg-navy text-white font-black px-3.5 py-1.5 rounded-lg text-sm tracking-wider shadow"
          >
            <BrandMark/>
          </a>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Activate Corporate Buyer Account</h1>
          <p className="text-xs text-slate-500">
            Configure your private enterprise password to enter the NexTrade Corporate Buyer Workspace.
          </p>
        </div>

        {isLoading ? (
          <div className="py-10 text-center space-y-2 text-xs text-slate-500">
            <div className="inline-block animate-spin text-2xl">🔄</div>
            <p>Validating secure activation token...</p>
          </div>
        ) : loadError ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
              ⚠️ <strong>Activation Unavailable:</strong> {loadError}
            </div>
            <a
              href="/customer/login"
              className="w-full block text-center bg-navy hover:bg-slate-800 text-white font-bold py-2.5 rounded-lg text-xs"
            >
              Go to Corporate Buyer Sign In
            </a>
          </div>
        ) : info?.alreadyActivated ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
              ✓ Your corporate buyer workspace for <strong>{info.companyName}</strong> ({info.email}) is already activated.
            </div>
            <a
              href="/customer/login"
              className="w-full block text-center bg-navy hover:bg-slate-800 text-white font-bold py-2.5 rounded-lg text-xs"
            >
              Sign In to Corporate Buyer Workspace
            </a>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Organization</span>
                <strong className="text-slate-900 font-bold text-right">{info?.companyName}</strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Registered Email</span>
                <strong className="text-slate-800 font-mono text-[11px]">{info?.email}</strong>
              </div>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                ⚠️ {formError}
              </div>
            )}

            <div>
              <label className="font-bold text-slate-700 block mb-1">Authorized Representative Name</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Saurabh Verma"
                className="w-full border border-slate-300 p-3 rounded-lg text-slate-900 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none bg-slate-50 focus:bg-white"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-bold text-slate-700">Create Password (min. 8 characters)</label>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-[11px] text-blue-600 hover:underline font-semibold cursor-pointer"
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
                placeholder="Create a strong confidential password"
                className="w-full border border-slate-300 p-3 rounded-lg text-slate-900 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none bg-slate-50 focus:bg-white"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Confirm Password</label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                name="confirmPassword"
                autoComplete="new-password"
                placeholder="Re-enter password"
                className="w-full border border-slate-300 p-3 rounded-lg text-slate-900 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none bg-slate-50 focus:bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-navy hover:bg-slate-800 text-white font-bold py-3 rounded-lg text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>🔐</span> {isSubmitting ? 'Activating Account...' : 'Activate Account & Enter Workspace'}
            </button>
          </form>
        )}

        <LegalLinks realm="customer" newTab/>
        <div className="text-center pt-1 border-t border-slate-100">
          <a href="/customer/login" className="text-xs text-slate-500 hover:text-slate-800 underline">
            Already activated? Sign In &rarr;
          </a>
        </div>
      </div>
    </div>
  );
};

