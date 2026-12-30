import React, { useEffect, useState } from 'react';
import {passwordHint,passwordIssue} from '../../../../src/customer-password';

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
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const issue=passwordIssue(password,{name:fullName,email:info?.email,company:info?.companyName})||passwordIssue(password,{name:info?.fullName});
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (issue) {
      setFormError(issue);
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
      if (!res.ok) throw new Error(data.error || 'Failed to activate corporate customer account.');

      window.location.href = data.redirect || '/customer/dashboard';
    } catch (err: any) {
      setFormError(err.message || 'Unable to complete activation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-slate-100 min-h-screen text-slate-800 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-xl p-8 space-y-6">
        <div className="text-center space-y-2">
          <a
            href="/"
            className="inline-flex items-center gap-2 bg-[#1e2238] text-white font-black px-3.5 py-1.5 rounded-lg text-sm tracking-wider shadow"
          >
            <span className="text-blue-400">NTA</span>
          </a>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Activate Corporate Customer Account</h1>
          <p className="text-xs text-slate-500">
            Configure your private enterprise password to enter the NexTrade Corporate Customer Workspace.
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
              className="w-full block text-center bg-[#1e2238] hover:bg-slate-800 text-white font-bold py-2.5 rounded-lg text-xs"
            >
              Go to Corporate Customer Sign In
            </a>
          </div>
        ) : info?.alreadyActivated ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
              ✓ Your corporate customer workspace for <strong>{info.companyName}</strong> ({info.email}) is already activated.
            </div>
            <a
              href="/customer/login"
              className="w-full block text-center bg-[#1e2238] hover:bg-slate-800 text-white font-bold py-2.5 rounded-lg text-xs"
            >
              Sign In to Corporate Customer Workspace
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
                <label htmlFor="setup-password" className="font-bold text-slate-700">Create password</label>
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
                id="setup-password" autoComplete="new-password" aria-describedby="setup-password-hint"
                value={password}
                onChange={(e) => {setPassword(e.target.value);setFormError('');}}
                placeholder="Create a strong confidential password"
                className="w-full border border-slate-300 p-3 rounded-lg text-slate-900 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none bg-slate-50 focus:bg-white"
              />
              <p id="setup-password-hint" className="mt-2 text-sm text-slate-600">{passwordHint}<span aria-live="polite" className="block text-amber-800">{password&&issue}</span></p>
            </div>

            <div>
              <label htmlFor="setup-confirm" className="font-bold text-slate-700 block mb-1">Confirm password</label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                id="setup-confirm" autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full border border-slate-300 p-3 rounded-lg text-slate-900 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none bg-slate-50 focus:bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-[#1e2238] hover:bg-slate-800 text-white font-bold py-3 rounded-lg text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>🔐</span> {isSubmitting ? 'Activating Account...' : 'Activate Account & Enter Workspace'}
            </button>
          </form>
        )}

        <div className="text-center pt-1 border-t border-slate-100">
          <a href="/customer/login" className="text-xs text-slate-500 hover:text-slate-800 underline">
            Already activated? Sign In &rarr;
          </a>
        </div>
      </div>
    </div>
  );
};

