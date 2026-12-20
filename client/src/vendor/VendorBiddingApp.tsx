import { BrandMark } from '../components/BrandMark';
import { ProcurementNumberInput } from '../components/ProcurementNumberInput';
import { procurementNumber, type NumericDraft } from '../types/procurement-numbers';
import { AuctionCountdown } from '../components/AuctionCountdown';
import { tenderTimeLabel } from '../types/tender-schedule';
import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { useVendorAudio } from './useVendorAudio';
import { SearchBar } from '../components/SearchBar';

interface LotItem {
  id: string;
  auction_id: string;
  lot_number: number;
  product_name: string;
  category?: string;
  quantity: number;
  uom: string;
  start_price: number;
  bid_decrement: number;
  specifications?: string | null;
  current_lowest_bid?: number | null;
  current_l1_vendor_id?: string | null;
  current_l1_vendor_name?: string | null;
  status: string;
  myLastBid?: number | null;
}

interface AuctionData {
  id: string;
  title: string;
  customer_name?: string;
  customer_gstin?: string;
  status: 'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled';
  scheduled_start: string;
  current_end: string;
  duration_minutes: number;
  delivery_location?: string;
  payment_terms?: string;
  delivery_timeline?: string;
  compliance_requirements?: string;
  special_instructions?: string;
}

interface ToastNotice {
  id: string;
  message: string;
  type: 'success' | 'warning' | 'error' | 'info';
}

interface CrossAuctionAlertNotice {
  auctionId: string;
  auctionTitle: string;
  message: string;
}

export const VendorBiddingApp: React.FC = () => {
  const { isMuted, toggleMute, playBidSuccess, playOutbidWarning, playExtensionAlert } = useVendorAudio();

  // Extract auctionId from URL path (/live-auction/:id or /auction/:id)
  const auctionId = useMemo(() => {
    const parts = window.location.pathname.split('/').filter(Boolean);
    return parts.length >= 2 && (parts[0] === 'live-auction' || parts[0] === 'auction') ? parts[1] : '';
  }, []);

  // Extract token from query params (?key=token_...)
  const token = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('key') || '';
  }, []);

  const [auction, setAuction] = useState<AuctionData | null>(null);
  const [lots, setLots] = useState<LotItem[]>([]);
  const [myCompanyName, setMyCompanyName] = useState<string>('');
  const [myVendorId, setMyVendorId] = useState<string>('');
  const [currentStatus, setCurrentStatus] = useState<'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled'>('scheduled');
  const [clockSeconds, setClockSeconds] = useState<number | null>(null);
  const [clockStart, setClockStart] = useState<string>();
  const [flashingLotId, setFlashingLotId] = useState<string | null>(null);
  const [extensionNotice, setExtensionNotice] = useState<string | null>(null);
  const [lotSearch, setLotSearch] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Concurrency & Seat Locking States
  const [isPrimaryBidder, setIsPrimaryBidder] = useState<boolean>(false);
  const [connection,setConnection]=useState<'connecting'|'ready'|'reconnecting'>('connecting');
  const [pendingLot,setPendingLot]=useState<string|null>(null);
  const pendingBid=useRef<string|null>(null);
  const bidTimer=useRef<number|undefined>(undefined);
  const clearPendingBid=useCallback(()=>{
    window.clearTimeout(bidTimer.current);
    pendingBid.current=null;
    setPendingLot(null);
  },[]);
  const [isSeatAvailable, setIsSeatAvailable] = useState<boolean>(false);
  const [crossAuctionAlert, setCrossAuctionAlert] = useState<CrossAuctionAlertNotice | null>(null);

  // Stepper input amounts per lot
  const [bidInputs, setBidInputs] = useState<{ [lotId: string]: NumericDraft }>({});
  // Self-outbid confirmation warning per lot
  const [selfOutbidConfirmLotId, setSelfOutbidConfirmLotId] = useState<string | null>(null);
  // Toasts
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const socketRef = useRef<Socket | null>(null);
  const myVendorIdRef = useRef<string>('');
  const currentStatusRef = useRef<'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled'>('scheduled');

  useEffect(() => {
    myVendorIdRef.current = myVendorId;
  }, [myVendorId]);

  useEffect(() => {
    currentStatusRef.current = currentStatus;
  }, [currentStatus]);

  const addToast = useCallback((message: string, type: 'success' | 'warning' | 'error' | 'info' = 'info') => {
    const id = `toast_${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Helper to compute next maximum allowed bid
  const getNextMaxBid = useCallback((lot: LotItem): number => {
    if (lot.current_lowest_bid && lot.current_lowest_bid > 0) {
      return lot.current_lowest_bid - (lot.bid_decrement || 10);
    }
    return lot.start_price;
  }, []);

  // 1. Initial REST Hydration
  useEffect(() => {
    if (!auctionId) {
      setAuthError('Invalid or missing auction ID in URL.');
      setIsLoading(false);
      return;
    }
    let isMounted = true;
    const fetchInitialData = async () => {
      try {
        setIsLoading(true);
        const roomStateUrl = token
          ? `/api/auctions/${auctionId}/room-state?key=${encodeURIComponent(token)}`
          : `/api/auctions/${auctionId}/room-state`;
        const res = await fetch(roomStateUrl);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Tender room not found or unavailable.');
        }
        if (!isMounted) return;

        setAuction(data.auction);
        setCurrentStatus(data.auction.status);
        currentStatusRef.current = data.auction.status;

        const initialLots: LotItem[] = (data.lots || []).map((l: any) => {
          const myBidsForLot = Array.isArray(data.bids)
            ? data.bids.filter((b: any) => b.lot_id === l.id)
            : [];
          return {
            ...l,
            myLastBid: myBidsForLot.length > 0 ? myBidsForLot[0].amount : null,
          };
        });
        setLots(initialLots);

        // Pre-populate stepper inputs to next valid max bid
        const initialInputs: { [lotId: string]: number } = {};
        initialLots.forEach((l) => {
          initialInputs[l.id] = getNextMaxBid(l);
        });
        setBidInputs(initialInputs);
      } catch (err: any) {
        if (isMounted) setAuthError(err.message || 'Error connecting to room');
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    fetchInitialData();
    return () => {
      isMounted = false;
    };
  }, [auctionId, token, getNextMaxBid]);

  // 2. Establish Real-Time WebSocket Connection
  useEffect(() => {
    if (!auctionId) return;
    if (!token) {
      setAuthError('An authorized Magic Link key is required to participate in this auction.');
      setIsLoading(false);
      return;
    }

    const socket = io();
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_room', { auctionId, token });
    });

    socket.on('connect_error', (err) => {
      console.warn('Socket connection error:', err);
      setIsPrimaryBidder(false);
      setConnection('reconnecting');
      addToast('Live connection failed. Check your network and reconnect before bidding.', 'error');
    });

    socket.on('disconnect', () => {
      setIsPrimaryBidder(false);
      setConnection('reconnecting');
      clearPendingBid();
    });

    socket.on('vendor_session_invalidated',()=>{
      setIsPrimaryBidder(false);
      setAuthError('Your supplier session has ended. Sign in with your current credential to return to this auction.');
    });

    socket.on('disconnect', () => setClockSeconds(null));

    socket.on('room_joined', (data: any) => {
      // Auto-redirect corporate observers to dedicated executive spectator room
      if (data.role === 'customer_observer') {
        window.location.replace(`/observer/${auctionId}?key=${encodeURIComponent(token)}`);
        return;
      }

      setMyCompanyName(data.companyName || 'Approved Supplier');
      setConnection('ready');
      setMyVendorId(data.vendorId || '');
      myVendorIdRef.current = data.vendorId || '';
      if (data.status) {
        currentStatusRef.current = data.status;
        setCurrentStatus(data.status);
      }

      // Concurrency seat evaluation
      if (typeof data.isPrimaryBidder === 'boolean') {
        setIsPrimaryBidder(data.isPrimaryBidder);
      }
      setIsSeatAvailable(data.activeBidderSeatHeld===false && data.isPrimaryBidder===false);

      if (Array.isArray(data.lots) && data.lots.length > 0) {
        setLots((prevLots) => {
          return data.lots.map((serverLot: any) => {
            const existing = prevLots.find((p) => p.id === serverLot.id);
            return {
              ...serverLot,
              myLastBid: existing?.myLastBid || null,
            };
          });
        });

        // Initialize inputs for lots without input
        setBidInputs((prev) => {
          const next = { ...prev };
          data.lots.forEach((l: any) => {
            if (next[l.id] === undefined) {
              next[l.id] = getNextMaxBid(l);
            }
          });
          return next;
        });
      }
    });

    socket.on('clock_tick', (data: { remainingSeconds: number; status: string; scheduledStart?: string }) => {
      setClockSeconds(data.remainingSeconds);
      setClockStart(data.scheduledStart);
      if (data.status === 'cancelled' || data.status === 'ended') setIsPrimaryBidder(false);
      if (data.status && data.status !== currentStatusRef.current) {
        currentStatusRef.current = data.status as any;
        setCurrentStatus(data.status as any);
      }
    });

    socket.on('bid_placed', (data: {
      lotId: string;
      amount: number;
      newMaxAllowedBid: number;
      vendorId?: string;
      vendorCompanyName: string;
      timestamp: string;
    }) => {
      playBidSuccess();

      // Trigger flash animation
      setFlashingLotId(data.lotId);
      setTimeout(() => setFlashingLotId((cur) => (cur === data.lotId ? null : cur)), 1400);

      const isMyBid = Boolean(myVendorIdRef.current && data.vendorId === myVendorIdRef.current);

      if (isMyBid) {
        if (pendingBid.current===data.lotId) clearPendingBid();
        addToast(`✓ Bid placed! You are now the L1 leader at ₹${data.amount.toLocaleString('en-IN')}`, 'success');
        setSelfOutbidConfirmLotId(null);
      }

      setLots((prevLots) =>
        prevLots.map((lot) => {
          if (lot.id === data.lotId) {
            return {
              ...lot,
              current_lowest_bid: data.amount,
              current_l1_vendor_id: data.vendorId || lot.current_l1_vendor_id,
              current_l1_vendor_name: isMyBid ? data.vendorCompanyName : null,
              myLastBid: isMyBid ? data.amount : lot.myLastBid,
            };
          }
          return lot;
        })
      );

      // Clamping stepper input to new maximum allowed bid
      setBidInputs((prev) => {
        if (prev[data.lotId] === '') return prev;
        const currentInput = procurementNumber(prev[data.lotId]);
        const clamped = currentInput > data.newMaxAllowedBid ? data.newMaxAllowedBid : currentInput;
        return {
          ...prev,
          [data.lotId]: clamped > 0 ? clamped : data.newMaxAllowedBid,
        };
      });
    });

    socket.on('outbid_alert', (data: { lotId: string; outbidVendorId: string; newLowestBid: number }) => {
      if (myVendorIdRef.current && data.outbidVendorId && data.outbidVendorId !== myVendorIdRef.current) {
        return;
      }

      playOutbidWarning();
      addToast(
        `⚠️ Warning: You have been OUTBID on Lot #${data.lotId}! New leading price is ₹${data.newLowestBid.toLocaleString('en-IN')}`,
        'warning'
      );
    });

    socket.on('auction_extended', (data?: {manual?: boolean; newEndTime?:string}) => {
      playExtensionAlert();
      setCurrentStatus('extended');
      setExtensionNotice(data?.manual ? '⏱ NexTrade Operations has extended the auction.' : '⚡ Anti-sniping: auction time extended.');
      setTimeout(() => setExtensionNotice(null), 8000);
      addToast(data?.manual ? 'Auction extended by operations.' : 'Anti-sniping extension applied.', 'info');
    });

    socket.on('auction_cancelled', (event?:{reason?:string}) => {
      setIsPrimaryBidder(false);
      currentStatusRef.current = 'cancelled';
      setCurrentStatus('cancelled');
      addToast(event?.reason ? `Auction cancelled: ${event.reason}` : 'Auction cancelled by operations.', 'warning');
    });

    socket.on('auction_ended', () => {
      setIsPrimaryBidder(false);
      currentStatusRef.current = 'ended';
      setCurrentStatus('ended');
      addToast('The bidding window has concluded. Final L1 prices are locked.', 'info');
    });

    // Seat Concurrency Listeners
    socket.on('bidding_seat_available', (event:{auctionId:string}) => {
      if (event.auctionId!==auctionId) return;
      setIsSeatAvailable(true);
      addToast('💡 The active bidding seat for your company is now available.', 'info');
    });

    socket.on('bidding_seat_occupied', (event:{auctionId:string}) => {
      if (event.auctionId!==auctionId) return;
      setIsSeatAvailable(false);
    });

    socket.on('seat_claimed_success', () => {
      setIsPrimaryBidder(true);
      setIsSeatAvailable(false);
      addToast('👑 You have claimed the primary bidding seat for this tender.', 'success');
    });

    socket.on('seat_relinquished', () => {
      setIsPrimaryBidder(false);
      setIsSeatAvailable(false);
      addToast('You have relinquished bidding controls to your team.', 'info');
    });

    // Smart Presence-Aware Cross-Auction Alerts (Unattended Tenders)
    socket.on('cross_auction_unattended_alert', (data: any) => {
      playOutbidWarning();
      setCrossAuctionAlert({
        auctionId: data.auctionId,
        auctionTitle: data.auctionTitle || data.auctionId,
        message: data.message,
      });
    });

    socket.on('error_message', (err: { code: string; message: string }) => {
      clearPendingBid();
      if (['AUTH_EXPIRED','LOGIN_REQUIRED','ACCESS_REVOKED','INVITE_REVOKED','KYC_REQUIRED','ACCOUNT_SUSPENDED','UNAUTHORIZED','INVALID_TOKEN','ONBOARDING_REQUIRED','NOT_PRIMARY_BIDDER','REVOKED_TOKEN','EXPIRED_TOKEN'].includes(err.code)) setIsPrimaryBidder(false);
      addToast(err.message || 'Operation failed', 'error');
    });

    return () => {
      window.clearTimeout(bidTimer.current);
      socket.disconnect();
    };
  }, [auctionId, token, getNextMaxBid, playBidSuccess, playOutbidWarning, playExtensionAlert, addToast,clearPendingBid]);

  // Stepper input actions
  const handleInputChange = (lotId: string, value: string) => {
    setBidInputs(prev => ({ ...prev, [lotId]: value }));
  };

  const handleStepDecrement = (lot: LotItem) => {
    const maxBid = getNextMaxBid(lot);
    const currentVal = procurementNumber(bidInputs[lot.id]) || maxBid;
    const nextVal = currentVal - lot.bid_decrement;
    if (nextVal > 0) {
      setBidInputs((prev) => ({ ...prev, [lot.id]: nextVal }));
    }
  };

  const handleStepIncrement = (lot: LotItem) => {
    const maxBid = getNextMaxBid(lot);
    const currentVal = procurementNumber(bidInputs[lot.id]) || maxBid;
    const nextVal = currentVal + lot.bid_decrement;
    if (nextVal <= maxBid) {
      setBidInputs((prev) => ({ ...prev, [lot.id]: nextVal }));
    } else {
      addToast(`Cannot increment above the maximum allowed ceiling of ₹${maxBid.toLocaleString('en-IN')}`, 'warning');
    }
  };

  const handleRelinquishSeat = () => {
    if (!socketRef.current) return;
    socketRef.current.emit('relinquish_bidding_seat');
  };

  const handleClaimSeat = () => {
    if (!socketRef.current) return;
    socketRef.current.emit('claim_bidding_seat');
  };

  const sendBid=(lotId:string,amount:number)=>{
    const socket=socketRef.current;
    if (!socket?.connected||connection!=='ready'||pendingBid.current) return;
    pendingBid.current=lotId;
    setPendingLot(lotId);
    bidTimer.current=window.setTimeout(()=>{
      clearPendingBid();
      addToast('Bid confirmation did not arrive. Check your recorded bid before trying again.','warning');
    },8000);
    socket.emit('submit_bid',{lotId,amount});
  };

  const handleQuickBid = (lot: LotItem) => {
    if (!isPrimaryBidder) {
      addToast('Your terminal is in Read-Only Mirror mode. A teammate holds the active bidding seat.', 'warning');
      return;
    }

    const targetAmount = getNextMaxBid(lot);
    if (!targetAmount || targetAmount <= 0) return;

    // Check if self-outbid strictly by vendorId
    if (myVendorId && lot.current_l1_vendor_id === myVendorId && selfOutbidConfirmLotId !== lot.id) {
      setSelfOutbidConfirmLotId(lot.id);
      addToast(`You are already the leading L1 bidder at ₹${lot.current_lowest_bid?.toLocaleString('en-IN')}. Click "Confirm Bid" to lower your price.`, 'warning');
      return;
    }

    sendBid(lot.id,targetAmount);
  };

  const handleSubmitCustomBid = (lot: LotItem) => {
    if (!isPrimaryBidder) {
      addToast('Your terminal is in Read-Only Mirror mode. A teammate holds the active bidding seat.', 'warning');
      return;
    }

    const maxBid = getNextMaxBid(lot);
    const amount = procurementNumber(bidInputs[lot.id] ?? maxBid);

    if (!(amount > 0)) {
      addToast('Please enter a valid bid amount greater than zero.', 'error');
      return;
    }

    if (amount > maxBid) {
      addToast(`Bid exceeds maximum allowed bid of ₹${maxBid.toLocaleString('en-IN')}.`, 'error');
      return;
    }

    // Check self-outbid strictly by vendorId
    if (myVendorId && lot.current_l1_vendor_id === myVendorId && selfOutbidConfirmLotId !== lot.id) {
      setSelfOutbidConfirmLotId(lot.id);
      addToast(`You are already L1. Click "Confirm Bid" if you wish to voluntarily reduce your price.`, 'warning');
      return;
    }

    sendBid(lot.id,amount);
  };

  // Filter lots by search query
  const displayedLots = useMemo(() => {
    if (!lotSearch.trim()) return lots;
    const q = lotSearch.toLowerCase().trim();
    return lots.filter((l) => {
      return (
        l.product_name.toLowerCase().includes(q) ||
        (l.category && l.category.toLowerCase().includes(q)) ||
        l.id.toLowerCase().includes(q)
      );
    });
  }, [lots, lotSearch]);

  const isLive = currentStatus === 'live' || currentStatus === 'extended';
  const isScheduled = currentStatus === 'scheduled';
  const isEnded = currentStatus === 'ended';
  const auctionTerms = <>
      {auction && <section id="vendor-auction-terms" className="bg-surface rounded-2xl border border-slate-300 p-5 space-y-3 text-slate-700" aria-label="Tender contract terms">
        <h3 className="font-bold text-ink text-sm">📋 Procurement Specifications & Commercial Conditions</h3>
        <p className="text-[11px] text-slate-600">Read these terms before submitting a binding bid. Contact the buyer if clarification is required.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {([['Delivery / Facility',auction.delivery_location],['Payment Terms',auction.payment_terms],
            ['Delivery Conditions',auction.delivery_timeline],['Required Compliance',auction.compliance_requirements],
            ['Special Instructions',auction.special_instructions]] as [string,string|undefined][]).map(([label,value]) =>
            <div key={label} className="bg-secondary p-3 rounded-xl">
              <strong className="block text-blue-700 mb-1">{label}</strong>
              <p className="whitespace-pre-wrap break-words">{value || 'Not specified by the buyer'}</p>
            </div>)}
        </div>
      </section>}

      {lots.some(l => l.specifications) && <section className="bg-surface rounded-2xl border border-slate-300 p-5 space-y-3 text-xs text-slate-700">
        <h3 className="text-ink font-bold text-sm">Detailed Product Specifications</h3>
        {lots.filter(l => l.specifications).map(l => <div key={l.id} className="border-b border-slate-300 pb-2">
          <strong className="block text-blue-700">Lot {l.lot_number}: {l.product_name}</strong>
          <p className="whitespace-pre-wrap break-words">{l.specifications}</p>
        </div>)}
      </section>}
  </>;

  if (authError) {
    return (
      <div className="min-h-screen bg-app text-slate-700 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-surface p-8 rounded-2xl border border-slate-300 text-center space-y-4 shadow-2xl">
          <div className="text-red-700 text-4xl">🔒</div>
          <h1 className="text-xl font-bold text-ink">Access Denied</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{authError}</p>
          <div className="pt-2">
            <a
              href={'/vendor/login?next='+encodeURIComponent('/live-auction/'+auctionId)}
              className="inline-block bg-blue-600 hover:bg-blue-500 text-white font-bold px-4 py-2 rounded-xl text-xs transition-colors shadow-md shadow-blue-600/30"
            >
              Supplier Portal Sign In
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-app text-slate-700 flex flex-col font-sans">
      {/* 1. TOP HEADER & TELEMETRY BAR */}
      <header className="bg-navy border-b border-slate-800 sticky top-0 z-40 shadow-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark fallback="🏭"/>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm tracking-tight text-white">NexTrade</span>
                <span className="text-[10px] bg-blue-900/60 text-blue-300 font-bold px-2 py-0.5 rounded border border-blue-700/60 font-mono">
                  SUPPLIER TERMINAL
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                Tender Event: <strong className="text-white">{auction?.title || auctionId}</strong>
                <span className="text-slate-400 ml-1.5 font-mono">({auctionId})</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-end">
            {/* Status Badge */}
            <span
              className={`text-xs font-bold px-3 py-1.5 rounded-xl border uppercase font-mono tracking-wider ${
                currentStatus === 'live'
                  ? 'bg-red-600 text-white border-red-500 animate-pulse'
                  : currentStatus === 'extended'
                  ? 'bg-amber-500 text-amber-950 border-amber-400 animate-pulse'
                  : currentStatus === 'ended'
                  ? 'bg-slate-800 text-slate-300 border-slate-700'
                  : 'bg-blue-950 text-blue-300 border-blue-700'
              }`}
            >
              {currentStatus === 'cancelled' ? '● CANCELLED' : isEnded ? '● CONCLUDED' : isLive ? '● LIVE BIDDING' : '⏳ UPCOMING'}
            </span>

            <AuctionCountdown status={currentStatus} seconds={clockSeconds} scheduledStart={clockStart ?? auction?.scheduled_start} />

            {/* Link to Supplier Hub */}
            <a
              href="/vendor/dashboard"
              className="bg-blue-600/20 hover:bg-blue-600/40 text-blue-300 border border-blue-500/30 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 shadow-xs"
              title="Return to Supplier Procurement Hub"
            >
              <span>🏢</span>
              <span className="hidden sm:inline">Supplier Hub</span>
            </a>

            {/* Audio Toggle */}
            <button
              type="button"
              onClick={toggleMute}
              title={isMuted ? 'Unmute Audio Chimes' : 'Mute Audio Chimes'}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 p-2 rounded-xl text-sm transition-colors border border-slate-700 cursor-pointer shadow-xs"
            >
              {isMuted ? '🔇' : '🔊'}
            </button>
          </div>
        </div>

        {/* SUBHEADER: VENDOR PROFILE INFO & CONCURRENCY SEAT CONTROLS */}
        <div className="bg-[#171a2b] border-t border-slate-800/80 px-4 sm:px-6 lg:px-8 py-2 text-xs text-slate-300 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-400">Company:</span>
            <strong className="text-white font-bold">{myCompanyName || 'Approved Supplier'}</strong>

            {/* Concurrency Seat Status Indicator */}
            {connection!=='ready'?<span role="status" className="rounded bg-amber-950 px-2 py-1 text-xs text-amber-100">
              {connection==='connecting'?'Connecting to auction':'Reconnecting · bidding paused'}
            </span>:isPrimaryBidder ? (
              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-2 py-0.5 rounded border border-emerald-500/40 flex items-center gap-1">
                <span>👑</span> Active Bidder Seat
              </span>
            ) : (
              <span className="text-[10px] bg-amber-500/20 text-amber-300 font-bold px-2 py-0.5 rounded border border-amber-500/40 flex items-center gap-1">
                <span>👀</span> Read-Only Mirror
              </span>
            )}

            {/* Concurrency Action: Relinquish / Claim Seat */}
            {isPrimaryBidder ? (
              <button
                type="button"
                onClick={handleRelinquishSeat}
                title="Allow a waiting colleague to take over active bidding"
                className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer ml-1"
              >
                Relinquish Seat
              </button>
            ) : isSeatAvailable ? (
              <button
                type="button"
                onClick={handleClaimSeat}
                className="text-[10px] bg-blue-600 hover:bg-blue-500 text-white font-bold px-2 py-0.5 rounded transition-colors cursor-pointer shadow-xs ml-1"
              >
                Claim Bidding Seat
              </button>
            ) : null}
          </div>

          <div className="text-[11px] text-slate-400">
            Buyer: <strong className="text-slate-200">{auction?.customer_name || 'Direct Enterprise Client'}</strong>
            {auction?.delivery_location && <span> • Plant: {auction.delivery_location}</span>}
          </div>
        </div>
      </header>

      {/* URGENT UNATTENDED TENDER BANNER (CROSS-AUCTION PRESENCE ROUTING) */}
      {crossAuctionAlert && (
        <aside aria-label="Urgent Tender Notification" className="bg-red-600 text-white px-4 py-2.5 shadow-lg flex items-center justify-between text-xs animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <span className="animate-bounce">🚨</span>
            <span><strong>UNATTENDED TENDER ALERT:</strong> {crossAuctionAlert.message}</span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/live-auction/${crossAuctionAlert.auctionId}`}
              className="bg-white text-red-700 font-bold px-2.5 py-1 rounded text-xs hover:bg-slate-100 transition-colors shadow-xs"
            >
              Jump to Auction
            </a>
            <button
              type="button"
              onClick={() => setCrossAuctionAlert(null)}
              className="text-white hover:text-red-200 font-bold px-1 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </aside>
      )}

      {/* READ-ONLY MIRROR WARNING BANNER (WHEN COLLEAGUE HOLDS SEAT) */}
      {!isPrimaryBidder && (
        <aside aria-label="Mirror Mode Notification" className="bg-amber-950/80 border-b border-amber-700/60 text-amber-200 px-4 py-2.5 text-center text-xs flex items-center justify-center gap-2">
          <span>👀</span>
          <span>
            <strong>Read-Only Mirror Mode:</strong> {isSeatAvailable
              ? 'The bidding seat is available to claim.'
              : 'The bidding seat is in use or reserved for a reconnecting session.'}
          </span>
          {isSeatAvailable && (
            <button
              type="button"
              onClick={handleClaimSeat}
              className="ml-2 bg-amber-500 hover:bg-amber-400 text-amber-950 font-bold px-2.5 py-0.5 rounded text-[11px] transition-colors cursor-pointer shadow-xs"
            >
              Claim Seat Now
            </button>
          )}
        </aside>
      )}

      {/* Dynamic Anti-Sniping Alert Banner */}
      {extensionNotice && (
        <aside aria-label="Anti-Sniping Notification" className="bg-amber-500 text-amber-950 font-bold px-4 py-2.5 text-center text-xs shadow-inner animate-in fade-in duration-200 flex items-center justify-center gap-2">
          <span>⚡</span>
          <span>{extensionNotice}</span>
        </aside>
      )}

      {/* 2. BODY CONTENT: WAITING ROOM VS LIVE BIDDING VS CONCLUDED */}
      <main className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8 space-y-6 flex-1 w-full">
        {/* A. PRE-AUCTION WAITING ROOM SCREEN */}
        {isScheduled && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs text-center space-y-4">
              <span className="text-4xl block">⏳</span>
              <h2 className="text-lg font-bold text-slate-900">Pre-Auction Waiting Room</h2>
              <p className="text-xs text-slate-600 max-w-lg mx-auto">
                This reverse e-auction has not started yet. Please review the procurement lots and specifications below. Bidding controls activate when the auction server opens bidding.
              </p>
              <p className="font-semibold text-blue-900">Scheduled start · {tenderTimeLabel(clockStart ?? auction?.scheduled_start)}</p>
            </div>
          </div>
        )}

        {currentStatus === 'cancelled' && <section className="rounded-xl border border-amber-400 bg-amber-950 p-6 text-amber-100">
          <h2 className="font-bold">Auction cancelled by operations</h2>
          <p className="text-xs mt-2">No further bids are accepted. No winner or purchase order is implied. Contact the buyer for more information.</p>
          <a href={`/api/vendor/reports/${encodeURIComponent(auctionId)}`} download className="inline-block mt-3 underline">Download Cancellation Notice (PDF)</a>
        </section>}

        {/* B. POST-AUCTION SETTLEMENT SUMMARY SCREEN */}
        {isEnded && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs text-center space-y-3">
              <span className="text-4xl block">🏁</span>
              <h2 className="text-lg font-bold text-slate-900">Reverse Auction Concluded</h2>
              <p className="text-xs text-slate-600 max-w-lg mx-auto">
                Official bidding window has closed. All final L1 prices are locked for procurement verification and formal PO dispatch.
              </p>
              <div className="pt-2 flex items-center justify-center gap-3">
                <a
                  href={`/api/vendor/reports/${encodeURIComponent(auctionId)}`}
                  download
                  className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white font-bold px-4 py-2 rounded-xl text-xs shadow-md shadow-blue-600/20 transition-colors"
                >
                  <span>📄</span>
                  <span>Download Supplier Certificate (PDF)</span>
                </a>
              </div>
            </div>
          </div>
        )}

        {!isLive&&auctionTerms}
        {isLive&&auction&&<a href="#vendor-auction-terms" className="inline-block text-sm font-semibold text-blue-700 underline">Procurement specifications and terms</a>}

        {/* C. LOTS LISTING & INTERACTIVE STEPPERS */}
        {isLoading ? (
          <div className="text-center py-12 space-y-2">
            <span className="inline-block animate-spin text-2xl">🔄</span>
            <p className="text-xs text-slate-600">Loading tender lots...</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                  <span>📦</span>
                  <span>Procurement Lots ({displayedLots.length})</span>
                </h3>
                <p className="text-[11px] text-slate-600">
                  Follow the shown minimum decrement and tender contract terms.
                  {' '}<a href="/vendor/help?topic=bid" className="font-semibold text-blue-800 underline underline-offset-2">Bidding help</a>
                </p>
              </div>

              {/* Lot Search Bar */}
              <div className="w-full sm:w-72">
                <SearchBar
                  value={lotSearch}
                  onChange={setLotSearch}
                  placeholder="Filter lots by name or category..."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {displayedLots.length === 0 ? (
                <div className="bg-surface border border-slate-300 rounded-2xl p-8 text-center text-xs text-slate-600">
                  No procurement lots match your search query.
                </div>
              ) : (
                displayedLots.map((lot) => {
                  const maxBid = getNextMaxBid(lot);
                  const currentInput = bidInputs[lot.id] ?? maxBid;
                  const enteredAmount = procurementNumber(currentInput);
                  const isMyL1 = Boolean(myVendorId && lot.current_l1_vendor_id === myVendorId);
                  const wasOutbid = lot.myLastBid && !isMyL1;
                  const isFlashing = flashingLotId === lot.id;

                  return (
                    <div
                      key={lot.id}
                      className={`bg-white rounded-2xl border transition-all p-5 shadow-xs text-slate-800 space-y-4 ${
                        isMyL1
                          ? 'border-emerald-500/80 ring-2 ring-emerald-500/20'
                          : wasOutbid
                          ? 'border-amber-400 ring-2 ring-amber-400/20'
                          : 'border-slate-200'
                      }`}
                    >
                      {/* Lot Header */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2.5">
                          <span className="bg-slate-900 text-white font-mono text-xs font-black px-2.5 py-1 rounded-xl">
                            Lot #{lot.lot_number}
                          </span>
                          <div>
                            <h4 className="font-bold text-sm text-slate-900">{lot.product_name}</h4>
                            <span className="text-[11px] text-slate-600">
                              Volume: <strong className="text-slate-800">{lot.quantity.toLocaleString('en-IN')} {lot.uom}</strong>
                              {lot.category && <span> • Category: {lot.category}</span>}
                            </span>
                          </div>
                        </div>

                        {/* Leading L1 Status Badge */}
                        <div className="flex items-center gap-2">
                          {isMyL1 ? (
                            <span className="inline-flex items-center gap-1.5 bg-emerald-600 text-white font-bold text-xs px-3.5 py-1.5 rounded-xl shadow-2xs font-mono">
                              <span>👑</span> YOU ARE L1 LEADER ({`₹${lot.current_lowest_bid?.toLocaleString('en-IN')}`})
                            </span>
                          ) : wasOutbid ? (
                            <span className="inline-flex items-center gap-1.5 bg-amber-500 text-amber-950 font-black text-xs px-3.5 py-1.5 rounded-xl shadow-2xs font-mono">
                              <span>⚠️</span> OUTBID! (L1 is ₹{lot.current_lowest_bid?.toLocaleString('en-IN')})
                            </span>
                          ) : lot.current_lowest_bid ? (
                            <span className="inline-flex items-center gap-1.5 bg-secondary text-slate-700 font-bold text-xs px-3.5 py-1.5 rounded-xl font-mono">
                              <span>●</span> Active Lead: ₹{lot.current_lowest_bid.toLocaleString('en-IN')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 bg-blue-50 text-blue-700 border border-blue-200 font-bold text-xs px-3.5 py-1.5 rounded-xl font-mono">
                              <span>●</span> Awaiting Initial Bid
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Economics & Stepper Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-center bg-slate-50 p-4 rounded-xl border border-slate-100 text-xs">
                        {/* Column 1: Opening Ceiling & Decrement (Reserve Ceiling strictly confidential) */}
                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-600 block font-mono">
                            Opening Price & Step
                          </span>
                          <strong className="text-slate-800 text-xs block">
                            Start: ₹{(lot.start_price ?? 0).toLocaleString('en-IN')} / {lot.uom}
                          </strong>
                          <span className="text-[11px] text-slate-600 font-mono">
                            Min Step: ₹{lot.bid_decrement}
                          </span>
                        </div>

                        {/* Column 2: Current Lowest L1 Price */}
                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-600 block font-mono">
                            Current Lowest (L1)
                          </span>
                          <span
                            className={`font-mono font-bold text-sm px-3 py-1 rounded-xl inline-block transition-all ${
                              lot.current_lowest_bid
                                ? `bg-navy text-white shadow-2xs ${isFlashing ? 'flash-bid ring-4 ring-emerald-400' : ''}`
                                : 'text-slate-600 bg-slate-200/60'
                            }`}
                          >
                            {lot.current_lowest_bid ? `₹${lot.current_lowest_bid.toLocaleString('en-IN')}` : 'No Bids Yet'}
                          </span>
                          {lot.current_lowest_bid && (
                            <span className="text-[10px] text-slate-600 block mt-1 truncate">
                              Leader: {isMyL1 ? `${myCompanyName} (You)` : 'Confidential L1 Bidder'}
                            </span>
                          )}
                        </div>

                        {/* Column 3: Interactive Stepper (Active only when Live & Primary Bidder) */}
                        <div className="sm:col-span-2">
                          {isLive ? (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-blue-700 font-mono">
                                  ↓ Max Allowed: ₹{maxBid.toLocaleString('en-IN')}
                                </span>
                                {lot.myLastBid && (
                                  <span className="text-[10px] font-mono text-slate-600">
                                    Your Last: ₹{lot.myLastBid.toLocaleString('en-IN')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                {/* Stepper Controls */}
                                <div className="flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white shadow-2xs">
                                  <button
                                    type="button"
                                    onClick={() => handleStepDecrement(lot)}
                                    disabled={!isPrimaryBidder}
                                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 font-bold text-slate-800 text-sm select-none cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    title={`Decrease bid by ₹${lot.bid_decrement}`}
                                  >
                                    −
                                  </button>
                                  <ProcurementNumberInput
                                    step="any"
                                    aria-label={`Bid amount for ${lot.product_name}`}
                                    value={currentInput}
                                    max={maxBid}
                                    disabled={!isPrimaryBidder}
                                    onValueChange={value => handleInputChange(lot.id, value)}
                                    className="w-28 text-center py-2 text-xs font-mono font-bold text-slate-900 outline-none disabled:bg-slate-100 disabled:text-slate-600"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleStepIncrement(lot)}
                                    disabled={!isPrimaryBidder || enteredAmount >= maxBid}
                                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 font-bold text-slate-800 text-sm select-none cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    title={`Increase bid by ₹${lot.bid_decrement}`}
                                  >
                                    +
                                  </button>
                                </div>

                                {/* 1-Click Quick Bid */}
                                <button
                                  type="button"
                                  onClick={() => handleQuickBid(lot)}
                                  disabled={!isPrimaryBidder||pendingLot!==null||connection!=='ready'}
                                  className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-xl border border-blue-200 shadow-2xs transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1 font-mono disabled:opacity-40 disabled:cursor-not-allowed"
                                  title={!isPrimaryBidder ? 'Teammate holds active bidding seat' : `Immediately place lead bid at ₹${maxBid.toLocaleString('en-IN')}`}
                                >
                                  <span>⚡ Quick Bid:</span>
                                  <span>₹{maxBid.toLocaleString('en-IN')}</span>
                                </button>

                                {/* Submit Custom Bid */}
                                <button
                                  type="button"
                                  onClick={() => handleSubmitCustomBid(lot)}
                                  disabled={!isPrimaryBidder || pendingLot!==null || connection!=='ready' || !(enteredAmount > 0) || enteredAmount > maxBid}
                                  className="px-4 py-2 bg-navy hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-2xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ml-auto"
                                >
                                  {pendingLot===lot.id?'Submitting bid…':selfOutbidConfirmLotId === lot.id ? 'Confirm Lower Bid' : 'Submit Bid'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="text-center py-2 text-slate-600 font-medium">
                              {isEnded ? (
                                <span className="font-bold text-slate-700 font-mono">
                                  {isMyL1 ? 'L1 Bidder: Subject to Buyer Award' : 'Bidding Closed'}
                                </span>
                              ) : (
                                'Bidding controls will activate when tender is Live.'
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
        {isLive&&auctionTerms}
      </main>

      {/* 3. FLOATING TOAST NOTICES */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto px-4 py-3 rounded-2xl shadow-xl text-xs font-semibold flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-200 border ${
              toast.type === 'success'
                ? 'bg-emerald-950 text-emerald-200 border-emerald-700'
                : toast.type === 'warning'
                ? 'bg-amber-950 text-amber-200 border-amber-700'
                : toast.type === 'error'
                ? 'bg-red-950 text-red-800 border-red-700'
                : 'bg-surface text-slate-700 border-slate-300'
            }`}
          >
            <span>
              {toast.type === 'success' ? '✓' : toast.type === 'warning' ? '⚠️' : toast.type === 'error' ? '✕' : 'ℹ'}
            </span>
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
