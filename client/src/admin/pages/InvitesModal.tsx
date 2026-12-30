import React, { useEffect, useState, useMemo } from 'react';
import { SearchBar } from '../../components/SearchBar';

interface Invite {
  auction_id: string;
  role: string;
  company_name?: string;
  phone?: string;
  accessUrl: string;
  waUrl?: string;
  expires_at?: string;
  is_revoked?: number | boolean;
}

interface Props {
  auctionId: string;
  auctionTitle: string;
  invites: Invite[];
  canIssueObserver: boolean;
  onInvitesChanged: () => Promise<void>;
  onClose: () => void;
}

const isActive = (invite: Invite) =>
  !invite.is_revoked && Boolean(invite.expires_at && Date.parse(invite.expires_at) > Date.now());

export const InvitesModal: React.FC<Props> = ({ auctionId, auctionTitle, invites, canIssueObserver, onInvitesChanged, onClose }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleCopy = async (url: string) => {
    setError('');
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
    } catch {
      setError('Clipboard unavailable. Select and copy the link from its field.');
    }
  };

  const currentInvites = useMemo(() => {
    return invites.filter((i) => i.auction_id === auctionId);
  }, [invites, auctionId]);

  const hasObserver = currentInvites.some(inv => inv.role === 'customer_observer' && isActive(inv));
  const issueObserver = async () => {
    setIssuing(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/auctions/${encodeURIComponent(auctionId)}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'customer_observer' }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || 'Unable to issue an external observer link.');
      }
      setSearchQuery('');
      await onInvitesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to issue an external observer link.');
    } finally {
      setIssuing(false);
    }
  };

  const filteredInvites = useMemo(() => {
    if (!searchQuery.trim()) return currentInvites;
    const q = searchQuery.toLowerCase().trim();
    return currentInvites.filter((inv) => {
      return (
        (inv.company_name && inv.company_name.toLowerCase().includes(q)) ||
        (inv.role==='vendor' && 'bidder'.includes(q)) || (inv.role && inv.role.toLowerCase().includes(q)) ||
        (inv.phone && inv.phone.includes(q)) ||
        (inv.accessUrl && inv.accessUrl.toLowerCase().includes(q))
      );
    });
  }, [currentInvites, searchQuery]);

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
      <div role="dialog" aria-modal="true" aria-labelledby="magic-links-title" className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 text-xs space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b pb-3">
          <div>
            <h2 id="magic-links-title" className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <span>🔑</span> Magic Access Links
            </h2>
            <p className="text-[11px] text-slate-500 font-mono">
              {auctionId} • {auctionTitle}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close magic links"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 font-bold p-1 text-base rounded-md hover:bg-slate-100 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-slate-600">Share an external observer link with intended recipients. They must open it while signed out.</p>
          {!hasObserver && canIssueObserver && (
            <button type="button" disabled={issuing} onClick={issueObserver}
              className="rounded-lg bg-purple-50 px-3 py-2 font-bold text-purple-800 disabled:opacity-60">
              {issuing ? 'Generating…' : 'Generate External Observer Link'}
            </button>
          )}
          {error && <p role="alert" className="text-red-700">{error}</p>}
        </div>

        {/* Search Bar & Stats */}
        <div className="flex items-center justify-between gap-3">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search link by company, role (bidder/observer)..."
            className="flex-1"
          />
          <span className="text-[11px] font-mono font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 whitespace-nowrap">
            {filteredInvites.length} of {currentInvites.length}
          </span>
        </div>

        {/* Invites Cards List */}
        <div className="max-h-80 overflow-y-auto space-y-2.5 pr-0.5">
          {currentInvites.length === 0 ? (
            <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              No access links for this auction yet.
            </div>
          ) : filteredInvites.length === 0 ? (
            <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              No access links match "<strong>{searchQuery}</strong>"
            </div>
          ) : (
            filteredInvites.map((inv, idx) => {
              const isCopied = copiedUrl === inv.accessUrl;
              const inactive = !isActive(inv);
              const observer = inv.role === 'customer_observer';
              return (
                <div key={idx} className="p-3 bg-slate-50 hover:bg-slate-100/70 border border-slate-200 rounded-xl space-y-2 transition-colors">
                  <div className="flex items-center justify-between">
                    <strong className="text-slate-800 font-bold text-xs">{observer ? 'External Observer Link' : inv.company_name || 'Invited Bidder'}</strong>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full font-mono uppercase ${
                        inv.role === 'customer_observer'
                          ? 'bg-purple-100 text-purple-800 border border-purple-200'
                          : 'bg-blue-100 text-blue-800 border border-blue-200'
                      }`}
                    >
                      {inv.role}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      aria-label={observer ? 'External observer URL' : 'Bidder invitation URL'}
                      value={inactive ? 'Expired or revoked — issue a fresh invitation' : inv.accessUrl}
                      className="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-600 select-all"
                    />
                    <button
                      type="button"
                      onClick={() => !inactive && handleCopy(inv.accessUrl)}
                      disabled={inactive}
                      className={`font-bold px-3 py-1.5 rounded-lg text-[11px] transition-colors whitespace-nowrap cursor-pointer shadow-2xs ${
                        isCopied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                      }`}
                    >
                      {inactive ? (inv.is_revoked ? 'Revoked' : 'Expired') : isCopied ? '✓ Copied' : observer ? 'Copy External Observer Link' : 'Copy'}
                    </button>
                    {inv.waUrl && !inactive && (
                      <a
                        href={inv.waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] whitespace-nowrap shadow-2xs btn-white"
                        style={{ color: '#ffffff' }}
                      >
                        <span className="btn-white" style={{ color: '#ffffff' }}>WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex justify-end pt-2 border-t">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
