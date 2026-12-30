import { ProcurementNumberInput } from '../components/ProcurementNumberInput';
import { procurementNumber, type NumericDraft } from '../types/procurement-numbers';
import { AuctionCountdown } from '../components/AuctionCountdown';
import {localDeadline} from '../types/room-clock';
import { tenderTimeLabel } from '../types/tender-schedule';
import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { useVendorAudio } from './useVendorAudio';
import { SearchBar } from '../components/SearchBar';

import {AuctionBadge} from '../components/AuctionType';
import {allowed,nextBidLimit,stepAmount,type LiveLot} from '../types/live-bidding';

interface LotItem extends LiveLot {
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
  myRank?:number|null;
  rankOnly?:boolean;
}

interface AuctionData {
  auction_type: 'reverse'|'forward';
  id: string;
  title: string;
  customer_name?: string;
  customer_gstin?: string;
  status: 'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled';
  scheduled_start: string;
  reschedule_required?:number;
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
  const sale=auction?.auction_type==='forward';
  const rankPrefix=sale?'H':'L';
  const [lots, setLots] = useState<LotItem[]>([]);
  const [myCompanyName, setMyCompanyName] = useState<string>('');
  const [myVendorId, setMyVendorId] = useState<string>('');
  const [currentStatus, setCurrentStatus] = useState<'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled'>('scheduled');
  const [deadline, setDeadline] = useState<number | null>(null);
  const [clockStart, setClockStart] = useState<string>();
  const [flashingLotId, setFlashingLotId] = useState<string | null>(null);
  const [extensionNotice, setExtensionNotice] = useState<string | null>(null);
  const [lotSearch, setLotSearch] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Concurrency & Seat Locking States
  const [isPrimaryBidder, setIsPrimaryBidder] = useState<boolean>(false);
  const [revision,setRevision]=useState(0);
  const canBid=isPrimaryBidder && !isLoading && deadline!==null && !authError;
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

  const getBidLimit = nextBidLimit;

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

        setClockStart(data.auction.scheduled_start);
        setAuthError(null);
        setAuction(data.auction);
        setCurrentStatus(data.auction.status);
        currentStatusRef.current = data.auction.status;

        const initialLots: LotItem[] = (data.lots || []).map((l: any) => {
          const myBidsForLot = Array.isArray(data.bids)
            ? data.bids.filter((b: any) => b.lot_id === l.id)
            : [];
          return {
            ...l,
            myLastBid: l.myLastBid ?? (myBidsForLot.length > 0 ? myBidsForLot[0].amount : null),
          };
        });
        setLots(initialLots);

        // Pre-populate stepper inputs to next valid bid
        const initialInputs: { [lotId: string]: number } = {};
        initialLots.forEach((l) => {
          initialInputs[l.id] = getBidLimit(l);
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
  }, [auctionId, revision, token, getBidLimit]);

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

    socket.on('connect_error', (err) => {
      console.warn('Socket connection error:', err);
      setIsPrimaryBidder(false);
      addToast('Live connection failed. Check your network and reconnect before bidding.', 'error');
    });

    socket.on('disconnect', () => {
      setIsPrimaryBidder(false);
    });

    socket.on('disconnect', () => setDeadline(null));

    socket.on('room_joined', (data: any) => {
      setDeadline(localDeadline(data.clock));
      setClockStart(data.clock?.scheduledStart);
      // Auto-redirect corporate observers to dedicated executive spectator room
      if (data.role === 'customer_observer') {
        window.location.replace(`/observer/${auctionId}?key=${encodeURIComponent(token)}`);
        return;
      }

      setMyCompanyName(data.companyName || 'Approved Bidder');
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
      if (data.activeBidderSeatHeld === true && !data.isPrimaryBidder) {
        setIsSeatAvailable(false);
      }

      if (Array.isArray(data.lots) && data.lots.length > 0) {
        setLots((prevLots) => {
          return data.lots.map((serverLot: any) => {
            const existing = prevLots.find((p) => p.id === serverLot.id);
            return {
              ...serverLot,
              myLastBid: serverLot.myLastBid ?? existing?.myLastBid ?? null,
            };
          });
        });

        // Initialize inputs for lots without input
        setBidInputs((prev) => {
          const next = { ...prev };
          data.lots.forEach((l: any) => {
            if (next[l.id] !== '' && !allowed(l.auction_type,procurementNumber(next[l.id]),getBidLimit(l))) {
              next[l.id] = getBidLimit(l);
            }
          });
          return next;
        });
      }
    });

    socket.on('clock_tick', (data: { remainingSeconds: number; status: string; scheduledStart?: string }) => {
      setDeadline(localDeadline(data));
      setClockStart(data.scheduledStart);
      if (data.status === 'cancelled' || data.status === 'ended') setIsPrimaryBidder(false);
      if (data.status && data.status !== currentStatusRef.current) {
        currentStatusRef.current = data.status as any;
        setCurrentStatus(data.status as any);
      }
    });

    socket.on('my_rank',(result:{lotId:string;rank:number;own:number;accepted:boolean;blind:boolean;auction_type:string})=>{
      setLots(items=>items.map(l=>l.id===result.lotId?{...l,myRank:result.rank,myLastBid:result.own,
        current_l1_vendor_id:result.rank===1?myVendorIdRef.current:null}:l));
      if(result.blind && result.accepted){
        setSelfOutbidConfirmLotId(null);
        setBidInputs(prev=>({...prev,[result.lotId]:''}));
        playBidSuccess();
        addToast('Bid accepted. Your rank is '+(result.auction_type==='forward'?'H':'L')+result.rank+'.','success');
      }
    });
    socket.on('bid_placed', (data: {
      lotId: string;
      amount: number;
      nextLimit: number;
      auction_type:'reverse'|'forward';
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
        addToast(`✓ Bid placed! You are now the ${data.auction_type==='forward'?'H1':'L1'} leader at ₹${data.amount.toLocaleString('en-IN')}`, 'success');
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

      // Keep valid custom prices when the limit changes
      setBidInputs((prev) => {
        if (prev[data.lotId] === '') return prev;
        const currentInput = procurementNumber(prev[data.lotId]);
        const clamped = allowed(data.auction_type,currentInput,data.nextLimit) ? currentInput : data.nextLimit;
        return {
          ...prev,
          [data.lotId]: clamped,
        };
      });
    });

    socket.on('outbid_alert', (data: { lotId: string; outbidVendorId: string; newLowestBid?: number; newHighestBid?: number }) => {
      if (myVendorIdRef.current && data.outbidVendorId && data.outbidVendorId !== myVendorIdRef.current) {
        return;
      }

      playOutbidWarning();
      addToast(
        (data.newHighestBid??data.newLowestBid)==null?'Another bidder now leads this lot. Check your rank.':`⚠️ Warning: You have been OUTBID on Lot #${data.lotId}! New leading price is ₹${(data.newHighestBid??data.newLowestBid)!.toLocaleString('en-IN')}`,
        'warning'
      );
    });

    socket.on('auction_extended', (data?: {manual?: boolean; newEndTime?:string; remainingMs?:number}) => {
      setDeadline(localDeadline(data));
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
      addToast('The bidding window has concluded. Final prices are locked.', 'info');
    });

    // Seat Concurrency Listeners
    socket.on('bidding_seat_available', () => {
      setIsSeatAvailable(true);
      addToast('💡 The active bidding seat for your company is now available.', 'info');
    });

    socket.on('bidding_seat_occupied', () => {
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
      if (['AUTH_EXPIRED','LOGIN_REQUIRED','ACCESS_REVOKED','INVITE_REVOKED','KYC_REQUIRED','ACCOUNT_SUSPENDED','UNAUTHORIZED','INVALID_TOKEN','ONBOARDING_REQUIRED','NOT_PRIMARY_BIDDER','REVOKED_TOKEN','EXPIRED_TOKEN'].includes(err.code)) setIsPrimaryBidder(false);
      addToast(err.message || 'Operation failed', 'error');
    });

    return () => {
      socket.disconnect();
    };
  }, [auctionId, token, getBidLimit, playBidSuccess, playOutbidWarning, playExtensionAlert, addToast]);

  // Stepper input actions
  const handleInputChange = (lotId: string, value: string) => {
    setBidInputs(prev => ({ ...prev, [lotId]: value }));
  };

  const handleStep = (lot:LotItem,direction:1|-1) => {
    const current = procurementNumber(bidInputs[lot.id]) || getBidLimit(lot);
    const candidate=stepAmount(lot,current,direction);
    if (candidate!==null) setBidInputs(prev=>({...prev,[lot.id]:candidate}));
    else addToast('That price is outside the allowed bid range.', 'warning');
  };

  const handleRelinquishSeat = () => {
    if (!socketRef.current) return;
    socketRef.current.emit('relinquish_bidding_seat');
  };

  const handleClaimSeat = () => {
    if (!socketRef.current) return;
    socketRef.current.emit('claim_bidding_seat');
  };

  const handleQuickBid = (lot: LotItem) => {
    if (!canBid) {
      addToast('Your terminal is in Read-Only Mirror mode. A teammate holds the active bidding seat.', 'warning');
      return;
    }

    const targetAmount = getBidLimit(lot);
    if (!targetAmount || targetAmount <= 0) return;

    // Check if self-outbid strictly by vendorId
    if (myVendorId && lot.current_l1_vendor_id === myVendorId && selfOutbidConfirmLotId !== lot.id) {
      setSelfOutbidConfirmLotId(lot.id);
      addToast(`You already lead at ₹${lot.myLastBid?.toLocaleString('en-IN')}. Click "Confirm Bid" to ${sale?'raise':'lower'} your price.`, 'warning');
      return;
    }

    if (!socketRef.current) return;
    socketRef.current.emit('submit_bid', { lotId: lot.id, amount: targetAmount });
  };

  const handleSubmitCustomBid = (lot: LotItem) => {
    if (!canBid) {
      addToast('Your terminal is in Read-Only Mirror mode. A teammate holds the active bidding seat.', 'warning');
      return;
    }

    const bidLimit = getBidLimit(lot);
    const amount = procurementNumber(bidInputs[lot.id] ?? bidLimit);

    if (!(amount > 0)) {
      addToast('Please enter a valid bid amount greater than zero.', 'error');
      return;
    }

    if (!allowed(lot.auction_type,amount,bidLimit)) {
      addToast(`${sale?'Bid must be at least':'Bid cannot exceed'} ₹${bidLimit.toLocaleString('en-IN')}.`, 'error');
      return;
    }

    // Check self-outbid strictly by vendorId
    if (myVendorId && lot.current_l1_vendor_id === myVendorId && selfOutbidConfirmLotId !== lot.id) {
      setSelfOutbidConfirmLotId(lot.id);
      addToast(`You already lead. Confirm to improve your own offer.`, 'warning');
      return;
    }

    if (!socketRef.current) return;
    socketRef.current.emit('submit_bid', { lotId: lot.id, amount });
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

  if (authError) {
    return (
      <div className="min-h-screen bg-slate-100 text-slate-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white p-8 rounded-2xl border border-slate-200 text-center space-y-4 shadow-sm">
          <div className="text-red-800 text-4xl">🔒</div>
          <h1 className="text-xl font-bold text-slate-900">Access Denied</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{authError}</p>
          <div className="pt-2">
            <a
              href="/vendor/login"
              className="inline-block bg-blue-600 hover:bg-blue-500 text-white font-bold px-4 py-2 rounded-xl text-xs transition-colors shadow-md shadow-blue-600/30"
            >
              Bidder Portal Sign In
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col font-sans">
      {/* 1. TOP HEADER & TELEMETRY BAR */}
      <header className="bg-slate-900 border-b border-slate-800 sticky top-0 z-40 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-gradient-to-tr from-blue-600 to-indigo-600 w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white shadow-md shadow-blue-500/20 text-base">
              🏭
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm tracking-tight text-white">NexTrade</span>
                <span className="text-[10px] bg-blue-900/60 text-blue-300 font-bold px-2 py-0.5 rounded border border-blue-700/60 font-mono">
                  SUPPLIER TERMINAL
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                <AuctionBadge type={auction?.auction_type}/><strong className="text-white">{auction?.title || auctionId}</strong>
                <span className="text-slate-400 ml-1.5 font-mono">({auctionId})</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-end">
            {/* Status Badge */}
            <span
              className={`text-xs font-bold px-3 py-1.5 rounded-xl border uppercase font-mono tracking-wider ${
                currentStatus === 'live'
                  ? 'bg-red-600 text-white border-red-500'
                  : currentStatus === 'extended'
                  ? 'bg-amber-500 text-amber-950 border-amber-400'
                  : currentStatus === 'ended'
                  ? 'bg-slate-800 text-slate-300 border-slate-700'
                  : 'bg-blue-950 text-blue-300 border-blue-700'
              }`}
            >
              {currentStatus === 'cancelled' ? '● CANCELLED' : isEnded ? '● CONCLUDED' : isLive ? '● LIVE BIDDING' : '⏳ UPCOMING'}
            </span>

            {currentStatus==='scheduled' && auction?.reschedule_required ? <strong role="status" className="rounded-lg bg-amber-100 p-2 text-amber-950">Awaiting a new start time</strong> : <AuctionCountdown status={currentStatus} deadline={deadline} scheduledStart={clockStart ?? auction?.scheduled_start} />}

            {/* Link to Bidder Hub */}
            <a
              href="/vendor/dashboard"
              className="bg-blue-600/20 hover:bg-blue-600/40 text-blue-300 border border-blue-500/30 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 shadow-xs"
              title="Return to Bidder Hub"
            >
              <span>🏢</span>
              <span className="hidden sm:inline">Bidder Hub</span>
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
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-2 text-xs text-slate-700 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-600">Company:</span>
            <strong className="text-slate-900 font-bold">{myCompanyName || 'Approved Bidder'}</strong>

            {/* Concurrency Seat Status Indicator */}
            {isEnded || currentStatus==='cancelled' ? <span>Closed</span> : isPrimaryBidder ? (
              <span className="text-xs bg-emerald-500/20 text-emerald-800 font-bold px-2 py-0.5 rounded border border-emerald-500/40 flex items-center gap-1">
                <span>👑</span> Active Bidder Seat
              </span>
            ) : (
              <span className="text-xs bg-amber-500/20 text-amber-800 font-bold px-2 py-0.5 rounded border border-amber-500/40 flex items-center gap-1">
                <span>👀</span> Read-Only Mirror
              </span>
            )}

            {/* Concurrency Action: Relinquish / Claim Seat */}
            {isEnded || currentStatus==='cancelled' ? null : isPrimaryBidder ? (
              <button
                type="button"
                onClick={handleRelinquishSeat}
                title="Allow a waiting colleague to take over active bidding"
                className="text-xs text-slate-600 hover:text-blue-800 underline cursor-pointer ml-1"
              >
                Relinquish Seat
              </button>
            ) : isSeatAvailable ? (
              <button
                type="button"
                onClick={handleClaimSeat}
                className="text-xs bg-blue-600 hover:bg-blue-500 text-white font-bold px-2 py-0.5 rounded transition-colors cursor-pointer shadow-xs ml-1"
              >
                Claim Bidding Seat
              </button>
            ) : null}
          </div>

          <div className="text-xs text-slate-600">
            {sale?'Seller':'Buyer'}: <strong className="text-slate-900">{auction?.customer_name || 'Direct Enterprise Client'}</strong>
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
      {(isLive || isScheduled) && !isPrimaryBidder && (
        <aside aria-label="Mirror Mode Notification" className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-center text-xs flex items-center justify-center gap-2">
          <span>👀</span>
          <span>
            <strong>Read-Only Mirror Mode:</strong> A colleague holds the active bidding seat for your company. Controls are locked to prevent conflicting submissions.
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
        <p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-900">{lots[0]?.rankOnly
          ? sale?'Rank Only · Start at or above the opening price. Raise your own offer by at least one step. Earlier bids win ties.':'Rank Only · Start at or below the ceiling. Reduce your own bid by at least one step. Earlier bids win ties.'
          : sale?'Price and Rank · Beat the highest offer by at least the increment.':'Price and Rank · Beat the lowest price by at least the decrement.'}</p>
        {/* A. PRE-AUCTION WAITING ROOM SCREEN */}
        {isScheduled && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs text-center space-y-4">
              <span className="text-4xl block">⏳</span>
              <h2 className="text-lg font-bold text-slate-900">Pre-Auction Waiting Room</h2>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                This auction has not started yet. Please review the lots and specifications below. Bidding controls activate when the auction server opens bidding.
              </p>
              {revision>0 && <p role="status" className="rounded-lg bg-blue-50 p-3 font-bold text-blue-950">Auction details refreshed. Review the schedule and lots.</p>}
              <p className="font-semibold text-blue-900">{auction?.reschedule_required?'Awaiting a new start time':'Scheduled start · '+tenderTimeLabel(clockStart ?? auction?.scheduled_start)}</p>
            </div>
          </div>
        )}

        {currentStatus === 'cancelled' && <section className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-950">
          <h2 className="font-bold">Auction cancelled by operations</h2>
          <p className="text-xs mt-2">No further bids are accepted. No winner or purchase order is implied. Contact the {sale?'seller':'buyer'} for more information.</p>
          <p className="mt-3 text-sm">For an official copy, contact NexTrade Operations with the auction reference.</p>
        </section>}

        {/* B. POST-AUCTION SETTLEMENT SUMMARY SCREEN */}
        {isEnded && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs text-center space-y-3">
              <span className="text-4xl block">🏁</span>
              <h2 className="text-lg font-bold text-slate-900">{sale?'Sale':'Purchase'} Auction Concluded</h2>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Bidding has closed. The buyer will decide whether to purchase.
              </p>
              <p className="text-sm text-slate-700">For an official copy, contact NexTrade Operations with the auction reference.</p>
            </div>
          </div>
        )}

        {auction && <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-slate-900" aria-label="Tender contract terms">
          <h3 className="font-bold text-slate-900 text-base">Procurement Specifications & Commercial Conditions</h3>
          <p className="text-xs text-slate-600">Read these terms before submitting a binding bid. Contact the {sale?'seller':'buyer'} if clarification is required.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            {([['Delivery / Facility',auction.delivery_location],['Payment Terms',auction.payment_terms],
              ['Delivery Conditions',auction.delivery_timeline],['Required Compliance',auction.compliance_requirements],
              ['Special Instructions',auction.special_instructions]] as [string,string|undefined][]).map(([label,value]) =>
              <div key={label} className="min-w-0 bg-slate-50 px-4 py-3 rounded-xl sm:last:col-span-2">
                <strong className="block text-slate-600 text-xs mb-1">{label}</strong>
                <p className="whitespace-pre-wrap break-words">{value || 'Not specified'}</p>
              </div>)}
          </div>
        </section>}

        {lots.some(l => l.specifications) && <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 text-xs text-slate-900">
          <h3 className="text-slate-900 font-bold text-sm">Detailed Product Specifications</h3>
          {lots.filter(l => l.specifications).map(l => <div key={l.id} className="border-b border-slate-200 pb-2">
            <strong className="block text-blue-800">Lot {l.lot_number}: {l.product_name}</strong>
            <p className="whitespace-pre-wrap break-words">{l.specifications}</p>
          </div>)}
        </section>}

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
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <span>Procurement Lots ({displayedLots.length})</span>
                </h3>
                <p className="text-xs text-slate-600">
                  {sale?'Strictly increasing':'Strictly decreasing'} bids. Submissions are legally binding under tender contract terms.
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
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                  No procurement lots match your search query.
                </div>
              ) : (
                displayedLots.map((lot) => {
                  const bidLimit = getBidLimit(lot);
                  const currentInput = bidInputs[lot.id] ?? bidLimit;
                  const enteredAmount = procurementNumber(currentInput);
                  const isLeading = Boolean(myVendorId && lot.current_l1_vendor_id === myVendorId);
                  const wasOutbid = lot.myLastBid && !isLeading;
                  const isFlashing = flashingLotId === lot.id;

                  return (
                    <div
                      key={lot.id}
                      className={`bg-white rounded-2xl border transition-all p-5 shadow-xs text-slate-800 space-y-4 ${
                        isLeading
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
                            <span className="text-[11px] text-slate-500">
                              Volume: <strong className="text-slate-800">{lot.quantity.toLocaleString('en-IN')} {lot.uom}</strong>
                              {lot.category && <span> • Category: {lot.category}</span>}
                            </span>
                          </div>
                        </div>

                        {/* Leading L1 Status Badge */}
                        <div className="flex items-center gap-2">
                    {currentStatus==='cancelled' ? <strong>No award</strong> : lot.rankOnly ? <strong className="text-blue-800">{lot.myRank?'Your rank · '+rankPrefix+lot.myRank:'No bid submitted'}</strong> : isLeading ? (
                            <span className="inline-flex items-center gap-1.5 bg-emerald-600 text-white font-bold text-xs px-3.5 py-1.5 rounded-xl shadow-2xs font-mono">
                              <span>👑</span> YOU ARE {rankPrefix}1 LEADER ({`₹${lot.current_lowest_bid?.toLocaleString('en-IN')}`})
                            </span>
                          ) : wasOutbid ? (
                            <span className="inline-flex items-center gap-1.5 bg-amber-500 text-amber-950 font-black text-xs px-3.5 py-1.5 rounded-xl shadow-2xs font-mono">
                              <span>⚠️</span> OUTBID! ({rankPrefix}1 is ₹{lot.current_lowest_bid?.toLocaleString('en-IN')})
                            </span>
                          ) : lot.current_lowest_bid ? (
                            <span className="inline-flex items-center gap-1.5 bg-slate-800 text-slate-200 font-bold text-xs px-3.5 py-1.5 rounded-xl font-mono">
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
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-center bg-slate-50 p-4 rounded-xl border border-slate-100 text-xs">
                        {/* Column 1: Opening Ceiling & Decrement (Reserve Ceiling strictly confidential) */}
                        <div>
                          <span className="text-xs uppercase font-bold text-slate-600 block font-mono">
                            Opening Price & Step
                          </span>
                          <strong className="text-slate-800 text-xs block">
                            Start: ₹{(lot.start_price ?? 0).toLocaleString('en-IN')} / {lot.uom}
                          </strong>
                          <span className="text-[11px] text-slate-500 font-mono">
                            Min Step: ₹{lot.bid_decrement}
                          </span>
                        </div>

                        {/* Column 2: Current Lowest L1 Price */}
                        <div>
                          <span className="text-xs uppercase font-bold text-slate-600 block font-mono">
                      {lot.rankOnly?'Your best bid':sale?'Current Highest (H1)':'Current Lowest (L1)'}
                          </span>
                          <span
                            className={`font-mono font-bold text-sm px-3 py-1 rounded-xl inline-block transition-all ${
                        (lot.rankOnly?lot.myLastBid:lot.current_lowest_bid)
                                ? `bg-[#1e2238] text-white shadow-2xs ${isFlashing ? 'flash-bid ring-4 ring-emerald-400' : ''}`
                                : 'text-slate-600 bg-slate-200/60'
                            }`}
                          >
                      {lot.rankOnly?(lot.myLastBid?'₹'+lot.myLastBid.toLocaleString('en-IN'):'—'):lot.current_lowest_bid?'₹'+lot.current_lowest_bid.toLocaleString('en-IN'):'No Bids Yet'}
                          </span>
                          {currentStatus!=='cancelled' && lot.current_lowest_bid && (
                            <span className="text-xs text-slate-500 block mt-1 truncate">
                              Leader: {isLeading ? `${myCompanyName} (You)` : 'Confidential bidder'}
                            </span>
                          )}
                    {currentStatus!=='cancelled' && <p className="mt-1 font-bold text-blue-800">Your rank · {lot.myRank?rankPrefix+lot.myRank:'—'}</p>}
                        </div>

                        {/* Column 3: Interactive Stepper (Active only when Live & Primary Bidder) */}
                        <div className="sm:col-span-2">
                          {isLive ? (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-blue-700 font-mono">
                                  {sale?'↑ Min Allowed':'↓ Max Allowed'}: ₹{bidLimit.toLocaleString('en-IN')}
                                </span>
                                {lot.myLastBid && (
                                  <span className="text-xs font-mono text-slate-600">
                                    Your Last: ₹{lot.myLastBid.toLocaleString('en-IN')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 flex-wrap lg:flex-nowrap">
                                {/* Stepper Controls */}
                                <div className="flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white shadow-2xs">
                                  <button
                                    type="button"
                                    onClick={() => handleStep(lot,-1)}
                                    disabled={!canBid || (sale && enteredAmount <= bidLimit)}
                                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 font-bold text-slate-800 text-sm select-none cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    title={`Decrease bid by ₹${lot.bid_decrement}`}
                                  >
                                    −
                                  </button>
                                  <ProcurementNumberInput
                                    step="any"
                                    aria-label={`Bid amount for ${lot.product_name}`}
                                    value={currentInput}
                                    max={sale?undefined:bidLimit} min={sale?bidLimit:undefined}
                                    disabled={!canBid}
                                    onValueChange={value => handleInputChange(lot.id, value)}
                                    className="w-28 text-center py-2 text-xs font-mono font-bold text-slate-900 outline-none disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleStep(lot,1)}
                                    disabled={!canBid || (!sale && enteredAmount >= bidLimit)}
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
                                  disabled={!canBid || !(bidLimit > 0)}
                                  className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-xl border border-blue-200 shadow-2xs transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1 font-mono disabled:opacity-40 disabled:cursor-not-allowed"
                                  title={!canBid ? 'Teammate holds active bidding seat' : `Immediately submit bid at ₹${bidLimit.toLocaleString('en-IN')}`}
                                >
                                  <span>⚡ Quick Bid:</span>
                                  <span>₹{bidLimit.toLocaleString('en-IN')}</span>
                                </button>

                                {/* Submit Custom Bid */}
                                <button
                                  type="button"
                                  onClick={() => handleSubmitCustomBid(lot)}
                                  disabled={!canBid || !allowed(lot.auction_type,enteredAmount,bidLimit)}
                                  className="px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs rounded-xl shadow-2xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ml-auto"
                                >
                                  {selfOutbidConfirmLotId === lot.id ? (sale?'Confirm Higher Bid':'Confirm Lower Bid') : 'Submit Bid'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="text-center py-2 text-slate-600 font-medium">
                              {isEnded || currentStatus==='cancelled' ? (
                                <span className="font-bold text-slate-700 font-mono">
                                  {currentStatus==='cancelled' ? 'Cancelled' : isLeading ? (sale?'H1 Bidder · Seller decision pending':'L1 Bidder · Buyer decision pending') : 'Bidding Closed'}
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
      </main>

      {/* 3. FLOATING TOAST NOTICES */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm pointer-events-none">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto px-4 py-3 rounded-2xl shadow-xl text-xs font-semibold flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-200 border ${
              toast.type === 'success'
                ? 'bg-emerald-50 text-emerald-950 border-emerald-300'
                : toast.type === 'warning'
                ? 'bg-amber-50 text-amber-950 border-amber-300'
                : toast.type === 'error'
                ? 'bg-red-50 text-red-950 border-red-300'
                : 'bg-white text-slate-900 border-slate-200'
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
