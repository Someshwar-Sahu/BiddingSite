import { tenderTimeLabel } from '../../types/tender-schedule';
import React, { useEffect, useState } from 'react';
import { customerAuctionsUpdated } from '../../hooks/useNotifications';
import { Link, useParams } from 'react-router-dom';

interface AuctionDetailInfo {
  id: string;
  title: string;
  status: string;
  category?: string;
  customer_name?: string;
  delivery_location?: string;
  special_instructions?: string;
  scheduled_start?: string;
  reschedule_required?: number;
  duration_minutes?: number;
  totalReserve: number;
  totalCommittedSpend: number;
  totalSavings: number;
  savingsPercent: string;
  observerUrl?: string;
}

interface LotDetail {
  id: string;
  lot_number: number;
  product_name: string;
  quantity: number;
  uom: string;
  reserve_price: number;
  current_lowest_bid: number | null;
  current_l1_vendor_id?:string|null;
  l1_vendor_name?: string | null;
  l1_contact?: string | null;
  l1_phone?: string | null;
  l1_email?: string | null;
}

interface BidRecord {
  id: string;
  lot_id:string;
  vendor_id:string;
  amount: number;
  created_at: string;
  vendor_name: string;
  product_name: string;
  uom: string;
  reserve_price: number;
}

interface InvitedVendor {
  id: string;
  company_name: string;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  gstin?: string | null;
}

const formatINR = (num: number | null | undefined): string => {
  if (num === null || num === undefined || Number.isNaN(Number(num))) return '—';
  return Number(num).toLocaleString('en-IN');
};

export const CustomerAuctionDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auction, setAuction] = useState<AuctionDetailInfo | null>(null);
  const [lots, setLots] = useState<LotDetail[]>([]);
  const [bids, setBids] = useState<BidRecord[]>([]);
  const [invitedVendors, setInvitedVendors] = useState<InvitedVendor[]>([]);

  useEffect(() => {
    if (!id) {
      setError('Missing tender event identifier.');
      setLoading(false);
      return;
    }

    let revision = 0;
    const loadDetail = async () => {
      const current = ++revision;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/customer/auctions/${encodeURIComponent(id)}`);
        if (res.status === 401) {
          window.location.href = '/customer/login';
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          if (current === revision) {
            setError(data?.error || 'Unable to load procurement audit details.');
          }
          return;
        }
        if (current === revision) {
          setAuction(data.auction);
          setLots(data.lots || []);
          setBids(data.bids || []);
          setInvitedVendors(data.invitedVendors || []);
        }
      } catch (err: any) {
        if (current === revision) {
          setError(err?.message || 'Network failure loading procurement dossier.');
        }
      } finally {
        if (current === revision) {
          setLoading(false);
        }
      }
    };

    window.addEventListener(customerAuctionsUpdated, loadDetail);
    loadDetail();
    return () => {
      revision++;
      window.removeEventListener(customerAuctionsUpdated, loadDetail);
    };
  }, [id]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-5 w-44 bg-slate-200 rounded" />
        <div className="h-44 bg-white rounded-2xl border border-slate-200" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-24 bg-white rounded-2xl border border-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !auction) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center shadow-xs space-y-4">
        <p className="text-sm font-bold text-rose-700">{error || 'Auction not found.'}</p>
        <Link
          to="/customer/dashboard"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition-colors"
        >
          &larr; Back to Procurement Overview
        </Link>
      </div>
    );
  }

  const isLive = auction.status === 'live' || auction.status === 'extended';
  const statusClasses = isLive
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : auction.status === 'scheduled'
    ? 'bg-blue-50 text-blue-700 border-blue-200'
    : 'bg-slate-100 text-slate-600 border-slate-200';

  const cancelled=auction.status==='cancelled';
  const lotById=new Map(lots.map(lot=>[lot.id,lot] as const));

  const matchedLeadLots = new Set<string>();
  const observerHref = auction.observerUrl || `/observer/${encodeURIComponent(auction.id)}`;
  const pdfHref = `/api/customer/auctions/${encodeURIComponent(auction.id)}/pdf`;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/customer/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 transition-colors"
        >
          <span>&larr;</span> Back to Overview
        </Link>
        <span className="text-[11px] font-semibold text-slate-500 font-mono">
          Dossier Reference: {auction.id}
        </span>
      </div>

      {/* Top Action & Overview Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 md:p-8 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-6">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-mono">
                {auction.id}
              </span>
              <span className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded border ${statusClasses}`}>
                {isLive ? 'LIVE BIDDING NOW' : (auction.status || 'scheduled').toUpperCase()}
              </span>
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded bg-blue-50 text-blue-700 border border-blue-100">
                {auction.category || 'General Procurement'}
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-extrabold text-slate-900 tracking-tight">{auction.title}</h1>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Corporate Buyer: {auction.customer_name || 'Enterprise Client'}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href={observerHref}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs transition-all flex items-center gap-2 shadow-xs"
            >
              <span>👁️</span> Enter Live Spectator Console
            </a>
            {auction.status === 'ended' && <a
              href={pdfHref}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs transition-all flex items-center gap-2 shadow-xs"
            >
              <span>📄</span> Settlement PDF
            </a>}
          </div>
        </div>

        {/* Tender Parameters */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-6">
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Delivery Facility</span>
            <span className="text-xs font-bold text-slate-800">
              {auction.delivery_location || 'Customer Facility'}
            </span>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Commercial Terms</span>
            <span className="text-xs font-bold text-slate-800">
              {auction.special_instructions || 'Standard Settlement'}
            </span>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Scheduled Window</span>
            <span className="text-xs font-bold text-slate-800">{auction.status==='scheduled' && auction.reschedule_required?'Awaiting a new start time':tenderTimeLabel(auction.scheduled_start)}</span>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
            <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Event Duration</span>
            <span className="text-xs font-bold text-slate-800">{auction.duration_minutes || 60} Minutes</span>
          </div>
        </div>
      </div>

      {/* Executive KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
              Lowest bid total
          </span>
          <span className="text-xl font-black text-slate-900 mt-1 block font-mono">
            ₹{formatINR(auction.totalCommittedSpend)}
          </span>
          <span className="text-[10px] font-semibold text-slate-400 mt-1 block">Subject to buyer approval</span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
            Baseline Reserve Ceiling
          </span>
          <span className="text-xl font-black text-slate-900 mt-1 block font-mono">
            ₹{formatINR(auction.totalReserve)}
          </span>
          <span className="text-[10px] font-semibold text-slate-400 mt-1 block">Approved Budget Cap</span>
        </div>

        <div className="bg-emerald-50 rounded-2xl border border-emerald-200 p-5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase text-emerald-700 tracking-wider block">
            Total Direct Savings
          </span>
          <span className="text-xl font-black text-emerald-700 mt-1 block font-mono">
            +₹{formatINR(auction.totalSavings)}
          </span>
          <span className="text-[11px] font-bold text-emerald-800 mt-1 block">
            {auction.savingsPercent}% vs ceiling
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
          <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider block">
            Bidding Activity
          </span>
          <span className="text-xl font-black text-slate-900 mt-1 block font-mono">
            {bids.length} {bids.length === 1 ? 'Bid Logged' : 'Bids Logged'}
          </span>
          <span className="text-[10px] font-semibold text-slate-400 mt-1 block">
            Across {invitedVendors.length} invited {invitedVendors.length === 1 ? 'supplier' : 'suppliers'}
          </span>
        </div>
      </div>

      {/* 2-Column Layout: Lots/Awards + Bid Audit Trail & Suppliers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Lots Breakdown */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/70">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                <span>📦</span> Procurement Items &amp; Bid Results
              </h2>
              <span className="text-xs font-bold text-slate-500">
                {lots.length} {lots.length === 1 ? 'Lot' : 'Lots'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase text-[10px] bg-slate-50/50">
                    <th className="py-3 px-4 font-bold">Product Lot</th>
                    <th className="py-3 px-4 font-bold">Quantity &amp; UOM</th>
                    <th className="py-3 px-4 font-bold text-right">Reserve Ceiling</th>
                    <th className="py-3 px-4 font-bold text-right">Lowest bid</th>
                    <th className="py-3 px-4 font-bold">Lowest bidder</th>
                    <th className="py-3 px-4 font-bold text-right">Lot Savings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lots.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400 font-medium">
                        No procurement lots configured.
                      </td>
                    </tr>
                  ) : (
                    lots.map((l) => {
                      const hasBid = l.current_lowest_bid !== null && l.current_lowest_bid > 0;
                      const lotSavings = !cancelled && hasBid
                        ? Math.max(0, (l.reserve_price - (l.current_lowest_bid as number)) * l.quantity)
                        : 0;
                      return (
                        <tr key={l.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-4 font-semibold text-slate-900">
                            <span className="text-[10px] text-slate-400 font-mono mr-1.5">#{l.lot_number}</span>
                            {l.product_name}
                          </td>
                          <td className="py-3.5 px-4 text-slate-600 font-mono">
                            {formatINR(l.quantity)} {l.uom}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-slate-600">
                            ₹{formatINR(l.reserve_price)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900">
                            {hasBid ? `₹${formatINR(l.current_lowest_bid)}` : '—'}
                        <p className="mt-1 text-xs font-medium text-slate-600">{cancelled?'Cancelled · No award':!hasBid?'No bids':l.current_lowest_bid! <= l.reserve_price?'Reserve met':'Reserve not met'}</p>
                          </td>
                          <td className="py-3.5 px-4">
                            {cancelled ? 'No award' : l.l1_vendor_name ? (
                              <div>
                                <div className="font-bold text-emerald-700">{l.l1_vendor_name}</div>
                                <div className="text-[10px] text-slate-400">
                                  {l.l1_phone || l.l1_email || ''}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 text-xs">No Bids</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-600">
                            {lotSavings > 0 ? `+₹${formatINR(lotSavings)}` : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Complete Bidding Audit Trail */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/70">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                <span>⏱️</span> Chronological Bidding Audit Trail
              </h2>
              <span className="text-xs font-bold text-slate-500">
                {bids.length} {bids.length === 1 ? 'Bid' : 'Bids'}
              </span>
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="py-3 px-4 font-bold">Timestamp</th>
                    <th className="py-3 px-4 font-bold">Product Lot</th>
                    <th className="py-3 px-4 font-bold">Supplier Name</th>
                    <th className="py-3 px-4 font-bold text-right">Unit Bid</th>
                    <th className="py-3 px-4 font-bold text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bids.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400 font-medium">
                        No bidding activity logged yet.
                      </td>
                    </tr>
                  ) : (
                    bids.map((b) => {
                      const lot = lotById.get(b.lot_id);
                      let isLead = false;
                      if (
                      !cancelled && lot && lot.current_l1_vendor_id===b.vendor_id &&
                        lot.current_lowest_bid === b.amount &&
                        lot.l1_vendor_name === b.vendor_name &&
                        !matchedLeadLots.has(lot.id)
                      ) {
                        isLead = true;
                        matchedLeadLots.add(lot.id);
                      }
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 text-slate-500 text-[11px] font-mono">
                            {tenderTimeLabel(b.created_at)}
                          </td>
                          <td className="py-3 px-4 text-slate-700 font-semibold">{b.product_name}</td>
                          <td className="py-3 px-4 text-slate-800 font-medium">{b.vendor_name}</td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                            ₹{formatINR(b.amount)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                isLead ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {cancelled ? 'RECORDED' : isLead ? 'LEAD L1' : 'OUTBID'}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Sidebar: Invited Suppliers & Settlement Actions */}
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <span>📜</span> Official Settlement Package
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {cancelled?'Cancelled auction. Bids remain in the audit history. No award was made.':'The report records bids and reserve results. The buyer decides whether to purchase.'}
            </p>
            {auction.status === 'ended' && <a
              href={pdfHref}
              target="_blank"
              rel="noreferrer"
              className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs transition-all flex items-center justify-center gap-2 shadow-xs"
            >
              <span>📥</span> Download Official Settlement PDF
            </a>}
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-center gap-2.5">
              <span className="text-base">🔒</span>
              <span className="text-[10px] font-semibold text-slate-500">
                Up to 8-page summary document formatted for ERP &amp; procurement board submission.
              </span>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex justify-between items-center">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                <span>🏢</span> Invited Supplier Pool
              </h3>
              <span className="text-[11px] font-bold text-slate-500">
                {invitedVendors.length} {invitedVendors.length === 1 ? 'Supplier' : 'Suppliers'}
              </span>
            </div>
            <div className="p-4 space-y-3 max-h-96 overflow-y-auto">
              {invitedVendors.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">No suppliers invited.</div>
              ) : (
                invitedVendors.map((v) => (
                  <div
                    key={v.id}
                    className="p-3 rounded-xl border border-slate-100 bg-slate-50 flex flex-col gap-1"
                  >
                    <div className="font-bold text-slate-900 text-xs">{v.company_name}</div>
                    <div className="text-[11px] text-slate-500 font-medium">
                      {v.contact_person || 'Representative'} • {v.phone || v.email || '—'}
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">GSTIN: {v.gstin || 'N/A'}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
