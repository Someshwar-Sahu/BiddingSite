import {Attendance} from './Attendance';
import { AuctionCountdown } from '../components/AuctionCountdown';
import {localDeadline} from '../types/room-clock';
import { tenderTimeLabel } from '../types/tender-schedule';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { useObserverAudio } from './useObserverAudio';
import { SearchBar } from '../components/SearchBar';

import {AuctionBadge} from '../components/AuctionType';
interface Lot {
  id: string;
  auction_id: string;
  lot_number: number;
  product_name: string;
  category?: string;
  quantity: number;
  uom: string;
  start_price: number;
  reserve_price: number;
  bid_decrement: number;
  status: string;
  auction_type:'reverse'|'forward';
  current_lowest_bid?: number | null;
  current_l1_vendor_id?: string | null;
  current_l1_vendor_name?: string | null;
}

interface AuctionData {
  auction_type:'reverse'|'forward';
  id: string;
  title: string;
  bid_visibility?:string;
  customer_name?: string;
  customer_gstin?: string;
  status: 'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled';
  scheduled_start: string;
  reschedule_required?:number;
  current_end: string;
  duration_minutes: number;
  delivery_location?: string;
  category?: string;
}

interface AuditItem {
  id?: string;
  vendor_name: string;
  product_name: string;
  amount: number;
  deltaDrop?: number;
  uom: string;
  timestamp: string;
}

export const ObserverApp: React.FC = () => {
  const { isMuted, toggleMute, playBidChime, playExtensionAlert } = useObserverAudio();

  // Extract auctionId from URL pathname: /observer/:id
  const auctionId = useMemo(() => {
    const parts = window.location.pathname.split('/').filter(Boolean);
    return parts.length >= 2 && parts[0] === 'observer' ? parts[1] : '';
  }, []);

  // Extract key token if provided via query param
  const token = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('key') || undefined;
  }, []);

  const [auction, setAuction] = useState<AuctionData | null>(null);
  const sale=auction?.auction_type==='forward';
  const [internal,setInternal]=useState(false);
  const [lots, setLots] = useState<Lot[]>([]);
  const [auditFeed, setAuditFeed] = useState<AuditItem[]>([]);
  const [totalBidsCount, setTotalBidsCount] = useState<number>(0);
  const [currentStatus, setCurrentStatus] = useState<'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled'>('scheduled');
  const [deadline, setDeadline] = useState<number | null>(null);
  const [clockStart, setClockStart] = useState<string>();
  const [revision,setRevision]=useState(0);
  const [extensionNotice, setExtensionNotice] = useState<string | null>(null);
  const [flashingLotId, setFlashingLotId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Search states for Lots and Audit Feed
  const [lotSearch, setLotSearch] = useState<string>('');
  const [auditSearch, setAuditSearch] = useState<string>('');

  const socketRef = useRef<Socket | null>(null);

  // 1. Fetch Initial Room State via REST
  useEffect(() => {
    if (!auctionId) {
      setErrorMessage('Invalid or missing auction ID in URL.');
      setIsLoading(false);
      return;
    }
    let isMounted = true;
    const fetchRoomState = async () => {
      try {
        setIsLoading(true);
        const roomStateUrl = token
          ? `/api/auctions/${auctionId}/room-state?key=${encodeURIComponent(token)}`
          : `/api/auctions/${auctionId}/room-state`;
        const res = await fetch(roomStateUrl);
        if (!res.ok) {
          throw new Error(`Failed to load auction room (HTTP ${res.status})`);
        }
        const data = await res.json();
        if (!isMounted) return;

        setInternal(data.internal===true);
        setAuditFeed([]);setTotalBidsCount(0);
        setClockStart(data.auction.scheduled_start);
        setErrorMessage(null);
        setAuction(data.auction);
        setCurrentStatus(data.auction.status);
        setLots(data.lots || []);

        if (Array.isArray(data.bids) && data.bids.length > 0) {
          setTotalBidsCount(data.bidCount ?? data.bids.length);
          const initialFeed: AuditItem[] = data.bids.map((b: any) => ({
            id: b.id,
            vendor_name: b.vendor_name || 'Approved Bidder',
            product_name: b.product_name,
            amount: b.amount,
            uom: b.uom,
            timestamp: b.created_at,
          }));
          setAuditFeed(initialFeed);
        }
      } catch (err: any) {
        if (isMounted) setErrorMessage(err.message || 'Error connecting to room');
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    fetchRoomState();
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void fetchRoomState();
    };
    const verifyExternalContext = () => {
      if (token) void fetchRoomState();
    };
    window.addEventListener('pageshow', restore);
    window.addEventListener('focus', verifyExternalContext);
    return () => {
      isMounted = false;
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('focus', verifyExternalContext);
    };
  }, [auctionId, revision, token]);

  // 2. Establish WebSocket Real-Time Connection
  useEffect(() => {
    if (!auctionId) return;
    const socket = io();
    socketRef.current = socket;

    let connected=false;
    socket.on('schedule_changed',()=>{
      setDeadline(null);
      setRevision(v=>v+1);
    });
    socket.on('connect', () => {
      if(connected) setRevision(v=>v+1);
      connected=true;
      socket.emit('join_room', { auctionId, token });
    });

    socket.on('room_joined', (data: any) => {
      setDeadline(localDeadline(data.clock));
      setClockStart(data.clock?.scheduledStart);
      if (data.status) setCurrentStatus(data.status);
      if (Array.isArray(data.lots) && data.lots.length > 0) {
        setLots(data.lots);
      }
    });

    socket.on('clock_tick', (data: { remainingSeconds: number; status: AuctionData['status']; scheduledStart?: string }) => {
      setDeadline(localDeadline(data));
      setClockStart(data.scheduledStart);
      setCurrentStatus(data.status);
    });
    socket.on('disconnect', () => setDeadline(null));

    socket.on('bid_placed', (data: { lotId: string; amount: number; leading?:boolean; vendorCompanyName: string; timestamp: string }) => {
      playBidChime(750, 0.15);
      setTotalBidsCount((prev) => prev + 1);

      // Flash ring on updated lot
      setFlashingLotId(data.lotId);
      setTimeout(() => setFlashingLotId((cur) => (cur === data.lotId ? null : cur)), 1200);

      setLots((prevLots) => {
        let lotProductName = 'Procurement Lot';
        let lotUom = 'Nos';
        let delta = 0;

        const updated = prevLots.map((lot) => {
          if (lot.id === data.lotId) {
            lotProductName = lot.product_name;
            lotUom = lot.uom;
            if(data.leading===false) return lot;
            const previousPrice = lot.current_lowest_bid || lot.start_price;
            delta = lot.auction_type==='forward'?data.amount-previousPrice:previousPrice-data.amount;

            return {
              ...lot,
              current_lowest_bid: data.amount,
              current_l1_vendor_name: data.vendorCompanyName || 'Confidential Bidder',
            };
          }
          return lot;
        });

        // Prepend to audit feed
        setAuditFeed((prevFeed) => [
          {
            id: `bid_${Date.now()}_${Math.random()}`,
            vendor_name: data.vendorCompanyName || 'Bidder',
            product_name: lotProductName,
            amount: data.amount,
            deltaDrop: delta > 0 ? delta : undefined,
            uom: lotUom,
            timestamp: data.timestamp || new Date().toISOString(),
          },
          ...prevFeed,
        ]);

        return updated;
      });
    });

    socket.on('auction_extended', (data?:{manual?:boolean;remainingMs?:number}) => {
      setDeadline(localDeadline(data));
      playExtensionAlert();
      setCurrentStatus('extended');
      setExtensionNotice(data?.manual?'Auction extended by operations.':'Anti-sniping extension applied.');
      setTimeout(() => setExtensionNotice(null), 8000);
    });

    socket.on('auction_cancelled', () => { setCurrentStatus('cancelled'); });
    socket.on('auction_status_changed', (data: { auctionId: string; status: 'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled' }) => {
      if (data.auctionId !== auctionId) return;
      setCurrentStatus(data.status);
    });
    socket.on('auction_ended', () => {
      setCurrentStatus('ended');
    });

    socket.on('error_message', (err: { code?: string; message: string }) => {
      setErrorMessage(err.message || 'Auction access ended.');
      setAuction(null);
      setLots([]);
      setAuditFeed([]);
      setIsLoading(false);
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') window.location.reload();
    });

    return () => {
      socket.disconnect();
    };
  }, [auctionId, token, playBidChime, playExtensionAlert]);

  // 3. Procurement Financial KPI Calculations
  const kpis = useMemo(() => {
    let totalReserveBudget = 0;
    let totalCommittedSpend = 0;
    let totalSavings = 0;
    let awardedBaseline = 0;
    let unallocatedReserve = 0;

    lots.forEach((lot) => {
      const baseline = (lot.reserve_price || 0) * (lot.quantity || 0);
      totalReserveBudget += baseline;

      if (currentStatus !== 'cancelled' && lot.current_lowest_bid && lot.current_lowest_bid > 0) {
        const spend = lot.current_lowest_bid * (lot.quantity || 0);
        totalCommittedSpend += spend;
        awardedBaseline += baseline;
        if (lot.auction_type==='reverse' && lot.current_lowest_bid < lot.reserve_price) {
          totalSavings += baseline - spend;
        }
      } else {
        unallocatedReserve += baseline;
      }
    });

    const savingsBase = awardedBaseline > 0 ? awardedBaseline : totalReserveBudget;
    const savingsPct = savingsBase > 0 ? ((totalSavings / savingsBase) * 100).toFixed(1) : '0.0';

    return {
      totalReserveBudget,
      totalCommittedSpend,
      unallocatedReserve,
      totalSavings,
      savingsPct,
    };
  }, [lots, currentStatus]);

  // Filter lots by search query
  const displayedLots = useMemo(() => {
    if (!lotSearch.trim()) return lots;
    const q = lotSearch.toLowerCase().trim();
    return lots.filter((lot) => {
      return (
        lot.product_name.toLowerCase().includes(q) ||
        (lot.category && lot.category.toLowerCase().includes(q)) ||
        (lot.current_l1_vendor_name && lot.current_l1_vendor_name.toLowerCase().includes(q)) ||
        lot.id.toLowerCase().includes(q)
      );
    });
  }, [lots, lotSearch]);

  // Filter audit trail items by search query
  const displayedAuditFeed = useMemo(() => {
    if (!auditSearch.trim()) return auditFeed;
    const q = auditSearch.toLowerCase().trim();
    return auditFeed.filter((item) => {
      return (
        item.vendor_name.toLowerCase().includes(q) ||
        item.product_name.toLowerCase().includes(q) ||
        String(item.amount).includes(q)
      );
    });
  }, [auditFeed, auditSearch]);

  const isEnded = currentStatus === 'ended';
  const isLive = currentStatus === 'live' || currentStatus === 'extended';

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-6 text-white space-y-3">
        <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-sm font-semibold tracking-wide text-slate-300">Connecting to Live Spectator Stream...</p>
        <span className="text-xs text-slate-500 font-mono">{auctionId}</span>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6 text-white">
        <div className="max-w-md w-full bg-slate-800 p-8 rounded-2xl border border-slate-700 text-center space-y-4 shadow-xl">
          <div className="text-4xl text-amber-400">⚠️</div>
          <h2 className="text-lg font-bold text-white">Observer Connection Failed</h2>
          <p className="text-xs text-slate-400">{errorMessage}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow transition-colors cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-800 antialiased">
      {/* 1. TOP EXECUTIVE HEADER */}
      <header className="bg-[#1e2238] text-white shadow-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-blue-600 text-white font-black px-2.5 py-1 rounded text-xs tracking-wider shadow-xs">
              NTA
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-white tracking-tight">
                  Executive Spectator Console
                </h1>
                <span className="bg-blue-900/90 text-blue-200 text-[10px] font-bold px-2 py-0.5 rounded border border-blue-700 font-mono">
                  READ-ONLY
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                {internal?'Corporate Client · '+auction?.customer_name:'External observer'}
                {auction?.title && <span className="text-slate-400 ml-1.5"><AuctionBadge type={auction.auction_type}/>{auction.title}</span>}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Event Status Badge */}
            <span
              className={`text-xs font-bold px-3 py-1.5 rounded-xl border uppercase font-mono tracking-wider ${
                currentStatus === 'live'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-600 animate-pulse'
                  : currentStatus === 'extended'
                  ? 'bg-amber-950 text-amber-300 border-amber-600 animate-pulse'
                  : currentStatus === 'ended'
                  ? 'bg-slate-800 text-slate-300 border-slate-700'
                  : 'bg-blue-950 text-blue-300 border-blue-700'
              }`}
            >
              {currentStatus === 'cancelled' ? '● CANCELLED' : isEnded ? '● CONCLUDED' : isLive ? '● LIVE BIDDING' : currentStatus}
            </span>

            {currentStatus==='scheduled' && auction?.reschedule_required ? <strong role="status" className="rounded-lg bg-amber-100 p-2 text-amber-950">Awaiting a new start time</strong> : <AuctionCountdown status={currentStatus} deadline={deadline} scheduledStart={clockStart ?? auction?.scheduled_start} />}

            {/* Audio Alert Toggle */}
            <button
              type="button"
              onClick={toggleMute}
              title={isMuted ? 'Unmute Audio Alert Chimes' : 'Mute Audio Alert Chimes'}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 p-2 rounded-xl text-sm transition-colors border border-slate-700 cursor-pointer shadow-xs"
            >
              {isMuted ? '🔇' : '🔊'}
            </button>
          </div>
        </div>
      </header>

      {/* Dynamic Anti-Sniping Notification Banner */}
      {extensionNotice && (
        <div className="bg-amber-500 text-amber-950 font-bold px-4 py-2.5 text-center text-xs shadow-inner animate-in fade-in duration-200 flex items-center justify-center gap-2">
          <span>⚡</span>
          <span>{extensionNotice}</span>
        </div>
      )}

      {/* 2. MAIN EXECUTIVE DASHBOARD */}
      <main className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8 space-y-6 flex-1 w-full">
        {internal&&<Attendance key={currentStatus} id={auctionId} closed={isEnded||currentStatus==='cancelled'}/>}
        {currentStatus==='cancelled'&&<p className="rounded-xl bg-amber-50 p-4 text-amber-900">Auction cancelled. Recorded bids are retained for audit only. No award was made.</p>}
        {!internal&&auction?.bid_visibility==='rank_only'&&<p>Rank Only · Bid prices and bidder details are private.</p>}
        {/* EXECUTIVE KPI SUMMARY CARDS */}
        {internal&&<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Procurement savings apply only to purchases. */}
          {!sale&&<div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block font-mono">
              Total Procurement Savings
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-emerald-600 font-mono">
                ₹{kpis.totalSavings.toLocaleString('en-IN')}
              </span>
              <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                {kpis.savingsPct}%
              </span>
            </div>
            <p className="text-[11px] text-slate-400">Calculated vs. baseline reserve ceiling</p>
          </div>}

          {/* Card 2: Current Committed Spend */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block font-mono">
              {sale?'Highest offer total':'Lowest bid total'}
            </span>
            <span className="text-2xl font-black text-slate-900 font-mono block">
              ₹{kpis.totalCommittedSpend.toLocaleString('en-IN')}
            </span>
            <p className="text-[11px] text-slate-400">
                {currentStatus==='cancelled'?'No award':sale?'Subject to seller approval':'Subject to buyer approval'}
            </p>
          </div>

          {/* Card 3: Baseline Reserve Budget */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block font-mono">
              {sale?'Sale reserve total':'Baseline Reserve Budget'}
            </span>
            <span className="text-2xl font-black text-slate-700 font-mono block">
              ₹{kpis.totalReserveBudget.toLocaleString('en-IN')}
            </span>
            <p className="text-[11px] text-slate-400">Reserve prices multiplied by quantities</p>
          </div>

          {/* Card 4: Total Bids Submitted */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block font-mono">
              Competitive Bids Logged
            </span>
            <span className="text-2xl font-black text-blue-600 font-mono block">
              {totalBidsCount}
            </span>
            <p className="text-[11px] text-slate-400">Accepted offers</p>
          </div>
        </div>}

        {/* SETTLEMENT NOTICE (SHOWN WHEN AUCTION IS CONCLUDED) */}
        {internal && isEnded && (
          <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in duration-200">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                <strong className="text-sm font-bold text-emerald-950">
                Procurement Auction Concluded
                </strong>
              </div>
              <p className="text-xs text-emerald-800">
              Final bids are recorded. The {sale?'seller decides whether to sell':'buyer decides whether to purchase'}, including when the reserve is not met.
              </p>
            </div>
          </div>
        )}

        {/* 3. TWO-COLUMN LAYOUT: LOTS PERFORMANCE TABLE & LIVE AUDIT TRAIL */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* LEFT 2 COLUMNS: PROCUREMENT LOTS */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-sm text-slate-900">Procurement Items & Lead Bid Status</h2>
                <p className="text-xs text-slate-400">Live prices and leading bidders for each lot.</p>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <SearchBar
                  value={lotSearch}
                  onChange={setLotSearch}
                  placeholder="Filter lots by name, category, bidder..."
                  className="w-full sm:w-64"
                />
                <span className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200 font-mono whitespace-nowrap">
                  {displayedLots.length} of {lots.length} Lot(s)
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px] tracking-wider font-mono">
                  <tr>
                    <th className="p-3.5">Product Lot</th>
                    <th className="p-3.5">Qty & UOM</th>
                  {internal&&<th className="p-3.5">Reserve</th>}
                    <th className="p-3.5 text-center">{sale?'Current Highest (H1)':'Current Lowest (L1)'}</th>
                    <th className="p-3.5">Leading bidder</th>
{internal&&!sale&&<th className="p-3.5 text-right">Lot Savings</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lots.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400 font-medium">
                        No procurement tender items loaded for this event.
                      </td>
                    </tr>
                  ) : displayedLots.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400 font-medium">
                        No lots match "<strong>{lotSearch}</strong>"
                      </td>
                    </tr>
                  ) : (
                    displayedLots.map((lot) => {
                      const hasBid = Boolean(lot.current_lowest_bid && lot.current_lowest_bid > 0);
                      const lotSavings =
                        currentStatus!=='cancelled' && hasBid && lot.current_lowest_bid! < lot.reserve_price
                          ? (lot.reserve_price - lot.current_lowest_bid!) * lot.quantity
                          : 0;

                      const isFlashing = flashingLotId === lot.id;

                      return (
                        <tr key={lot.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3.5">
                            <strong className="text-slate-900 font-semibold block text-xs">
                              {lot.product_name}
                            </strong>
                            <span className="text-[10px] text-slate-400 font-mono">{lot.id}</span>
                          </td>

                          <td className="p-3.5 font-semibold text-slate-700 whitespace-nowrap">
                            {lot.quantity} {lot.uom}
                          </td>

{internal&&                          <td className="p-3.5 font-mono text-slate-600 whitespace-nowrap">
                            ₹{lot.reserve_price.toLocaleString('en-IN')}
                          </td>}

                          <td className="p-3.5 text-center whitespace-nowrap">
                            {hasBid ? (
                              <span
                                className={`bg-[#1e2238] text-white font-mono font-bold px-3.5 py-1.5 rounded-full text-xs inline-block transition-all duration-300 shadow-2xs ${
                                  isFlashing ? 'flash-bid ring-4 ring-emerald-400' : ''
                                }`}
                              >
                                ₹{lot.current_lowest_bid!.toLocaleString('en-IN')}
                              </span>
                            ) : isEnded ? (
                              <span className="text-slate-500 font-bold text-[11px] bg-slate-100 px-3 py-1 rounded-full border border-slate-200">
                                  No bids
                              </span>
                            ) : (
                              <span className="text-slate-400 italic text-xs">{currentStatus==='cancelled'?'No bids':'Awaiting Bid'}</span>
                            )}
                              {internal && hasBid && currentStatus!=='cancelled' && <p className="mt-1 text-xs font-semibold text-slate-600">{(sale?lot.current_lowest_bid! >= lot.reserve_price:lot.current_lowest_bid! <= lot.reserve_price)?'Reserve met':'Reserve not met'}</p>}
                            </td>

                          <td className="p-3.5 whitespace-nowrap">
                            {currentStatus==='cancelled' ? 'No award' : hasBid ? (
                              <span className="font-bold text-slate-800">
                                {lot.current_l1_vendor_name || 'Anonymous bidder'}
                              </span>
                            ) : isEnded ? (
                              <span className="text-slate-400 italic">Unallocated</span>
                            ) : (
                              <span className="text-slate-400 italic">None</span>
                            )}
                          </td>

{internal&&!sale&&<td
                            className={`p-3.5 text-right font-mono font-bold whitespace-nowrap ${
                              lotSavings > 0 ? 'text-emerald-600' : 'text-slate-400'
                            }`}
                          >
                            {hasBid ? (
                              lotSavings > 0 ? (
                                `+ ₹${lotSavings.toLocaleString('en-IN')}`
                              ) : (
                                '₹0'
                              )
                            ) : isEnded ? (
                              <span className="text-slate-400 font-normal">—</span>
                            ) : (
                              '₹0'
                            )}
                          </td>}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* RIGHT 1 COLUMN: LIVE BIDDING AUDIT TRAIL STREAM */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs flex flex-col h-[600px] overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-xs text-slate-900 uppercase tracking-wider flex items-center gap-2 font-mono">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    Live Bidding Audit Trail
                  </h2>
                  <p className="text-[11px] text-slate-400">Bid history, most recent first</p>
                </div>
                <span className="text-[10px] font-mono font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                  {displayedAuditFeed.length}
                </span>
              </div>

              <SearchBar
                value={auditSearch}
                onChange={setAuditSearch}
                placeholder="Filter stream by bidder or product..."
                className="w-full"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-xs">
              {auditFeed.length === 0 ? (
                <div className="text-center py-16 text-slate-400 space-y-2">
                  <span className="text-2xl block">📡</span>
                  <p className="font-semibold text-slate-600 text-xs">Waiting for live bids...</p>
                  <p className="text-[11px] text-slate-400">Competitive price reductions will stream here in real time.</p>
                </div>
              ) : displayedAuditFeed.length === 0 ? (
                <div className="text-center py-12 text-slate-400 space-y-2">
                  <p className="text-xs">No bids match "<strong>{auditSearch}</strong>"</p>
                </div>
              ) : (
                displayedAuditFeed.map((item, idx) => {
                  const timeFormatted = tenderTimeLabel(item.timestamp);

                  return (
                    <div
                      key={item.id || idx}
                      className="p-3 bg-slate-50 hover:bg-slate-100/70 border border-slate-200 rounded-xl space-y-1.5 transition-all shadow-2xs animate-in fade-in duration-150"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-slate-800 font-bold text-xs">{item.vendor_name}</strong>
                        <span className="text-[10px] font-mono text-slate-400">{timeFormatted}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 text-[11px] truncate max-w-[140px]">
                          {item.product_name}
                        </span>
                        <span className="font-mono font-bold text-slate-900 text-xs">
                          ₹{item.amount.toLocaleString('en-IN')} / {item.uom}
                        </span>
                      </div>
                      {item.deltaDrop && item.deltaDrop > 0 && (
                        <div className="text-[10px] text-emerald-700 font-bold font-mono text-right bg-emerald-50/80 px-2 py-0.5 rounded-md border border-emerald-100">
                          {sale?'↑ Increase':'↓ Decrease'}: ₹{item.deltaDrop.toLocaleString('en-IN')}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

