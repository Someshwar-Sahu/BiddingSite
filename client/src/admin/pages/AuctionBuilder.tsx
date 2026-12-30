import { ResponsibilityPicker,useResponsibilityCandidates } from './ResponsibilityControls';
import { ProcurementNumberInput } from '../../components/ProcurementNumberInput';
import {AuctionTypeField} from '../../components/AuctionTypeField';
import { lotInputError, submissionLot, procurementNumber, type NumericDraft } from '../../types/procurement-numbers';
import { tenderTimeLabel, tenderStartInput, tenderStartIso } from '../../types/tender-schedule';
import { IstScheduleInput } from '../../components/IstScheduleInput';
import React, { useEffect, useState, useMemo } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { SearchInput } from '../../components/SearchInput';
import { CompanyPicker, read, errorMessage, type Company } from './CompanyPeople';

interface LotItem {
  product_name: string;
  category: string;
  quantity: NumericDraft;
  uom: string;
  start_price: NumericDraft;
  reserve_price: NumericDraft;
  bid_decrement: NumericDraft;
  specifications?: string;
}

interface AssignedVendor {
  vendor_id?: string;
  company_name: string;
  contact_person?: string;
  email: string;
  phone?: string;
  gstin?: string;
  is_pool?: boolean;
}

interface PoolVendor {
  id: string;
  company_name: string;
  contact_person?: string;
  email: string;
  phone?: string;
  gstin?: string;
  status?: string;
}

export const AuctionBuilder: React.FC = () => {
  const [searchParams] = useSearchParams();
  const auctionIdParam = searchParams.get('id');
  const repeat=searchParams.get('repeat');
  const source=searchParams.get('source');
  return <AuctionBuilderForm key={searchParams.toString()} auctionIdParam={auctionIdParam} repeat={repeat} source={source}/>;
};

function AuctionBuilderForm({auctionIdParam,repeat,source}:{auctionIdParam:string|null;repeat:string|null;source:string|null}) {
  const [requestKey]=useState(()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''));
  const [reviewed,setReviewed]=useState(false);
  const [original,setOriginal]=useState<{title:string;start:string;status:string;excluded:number;lots: {product_name:string;start_price:number;reserve_price:number;current_lowest_bid:number|null}[]}>();
  const copying=repeat!==null || source!==null;
  const copyLabel=repeat==='duplicate'?'Duplicate':'Re-auction';
  const navigate = useNavigate();
  const isEditing = Boolean(auctionIdParam);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [alert, setAlert] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Form Fields
  const [auctionId, setAuctionId] = useState('');
  const [customerOrgId, setCustomerOrgId] = useState('');
  const [responsible,setResponsible]=useState('');
  const responsibility=useResponsibilityCandidates(isEditing?'':customerOrgId);
  const [auctionType,setAuctionType] = useState<'reverse'|'forward'>('reverse');
  const sale = auctionType === 'forward';
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Packaging & Pallets');
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [deliveryTimeline, setDeliveryTimeline] = useState('');
  const [complianceRequirements, setComplianceRequirements] = useState('');
  const [buyerCategories, setBuyerCategories] = useState<string[]>([]);
  const [buyerFacilities, setBuyerFacilities] = useState<{id:string; facility_name:string; city:string; state:string; address?:string}[]>([]);
  const [scheduledStart, setScheduledStart] = useState(() => isEditing || copying ? '' : tenderStartInput(new Date(Date.now() + 3600_000).toISOString()).slice(0, 16));
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [antiSnipingMinutes, setAntiSnipingMinutes] = useState('2');
  const [maxBufferMinutes, setMaxBufferMinutes] = useState('30');
  const [editVersion,setEditVersion]=useState<number>();
  const [visibility,setVisibility]=useState('price_rank');
  const [missed,setMissed]=useState(false);
  const [history,setHistory]=useState<Array<{id:number;kind:string;previous_start:string;new_start:string;created_at:string}>>([]);
  const [isAuctionLocked, setIsAuctionLocked] = useState(false);
  const [lockStatus, setLockStatus] = useState<string | null>(null);

  // Dynamic Lots
  const [lots, setLots] = useState<LotItem[]>([
    {
      product_name: '',
      category: '',
      quantity: '',
      uom: 'MT',
      start_price: '',
      reserve_price: '',
      bid_decrement: '',
    },
  ]);

  // Assigned Vendors
  const [assignedVendors, setAssignedVendors] = useState<AssignedVendor[]>([]);

  // Vendor Pool Modal State
  const [isPoolModalOpen, setIsPoolModalOpen] = useState(false);
  const [pool, setPool] = useState<{companyId:string; vendors:PoolVendor[]; error:string} | null>(null);
  const [poolAttempt, setPoolAttempt] = useState(0);
  const currentPool = pool?.companyId === customerOrgId ? pool : null;
  const companyPool = currentPool?.vendors ?? [];
  const poolLoading = Boolean(customerOrgId && !currentPool);
  const [masterLoading, setMasterLoading] = useState(false);
  const [masterError, setMasterError] = useState('');
  const [masterApprovedVendors, setMasterApprovedVendors] = useState<PoolVendor[]>([]);
  const [selectedPoolVendorIds, setSelectedPoolVendorIds] = useState<Set<string>>(new Set());
  const [poolVendorSearch, setPoolVendorSearch] = useState('');

  const showAlert = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setAlert({ message, type });
    setTimeout(() => {
      setAlert(null);
    }, 4500);
  };

  useEffect(() => {
    if (!customerOrgId) return;
    const controller = new AbortController();
    read<PoolVendor[]>(`/api/admin/companies/${encodeURIComponent(customerOrgId)}/vendors`, {signal: controller.signal})
      .then(vendors => { if (!controller.signal.aborted) setPool({companyId: customerOrgId, vendors, error: ''}); })
      .catch(error => { if (!controller.signal.aborted) setPool({companyId: customerOrgId, vendors: [], error: errorMessage(error)}); });
    return () => controller.abort();
  }, [customerOrgId, poolAttempt]);

  useEffect(() => {
    if (!isPoolModalOpen || !customerOrgId) return;
    const controller = new AbortController();
    setMasterLoading(true);
    setMasterError('');
    setMasterApprovedVendors([]);
    read<{vendors:PoolVendor[]}>('/api/admin/overview', {signal: controller.signal})
      .then(data => { if (!controller.signal.aborted) setMasterApprovedVendors(data.vendors.filter(vendor => vendor.status === 'approved')); })
      .catch(error => { if (!controller.signal.aborted) setMasterError(errorMessage(error)); })
      .finally(() => { if (!controller.signal.aborted) setMasterLoading(false); });
    return () => controller.abort();
  }, [isPoolModalOpen, customerOrgId]);

  // Client-specific addresses and categories are requested only for the selected buyer.
  useEffect(() => {
    if (!customerOrgId) {setBuyerCategories([]); setBuyerFacilities([]); return;}
    let active = true;
    fetch(`/api/admin/companies/${encodeURIComponent(customerOrgId)}/master-data`)
      .then(async r => r.ok ? r.json() : null)
      .then(data => {
        if (!active) return;
        setBuyerCategories(data?.categories || []);
        setBuyerFacilities(data?.facilities || []);
      }).catch(() => {if(active){setBuyerCategories([]); setBuyerFacilities([]);}});
    return () => {active = false;};
  }, [customerOrgId]);

  // Initial Load
  useEffect(() => {
    const controller = new AbortController();
    const init = async () => {
      setIsLoading(true);
      try {
        // 1. Fetch companies
        const comps = await read<Company[]>('/api/admin/companies', {signal: controller.signal});
        if (controller.signal.aborted) return;
        setCompanies(comps);

        const origin=copying?source:auctionIdParam;
        if(copying && (isEditing || !source || !['duplicate','reauction'].includes(repeat??''))) throw Error('Invalid repeat link.');
        if (origin) {
          const aucRes = await fetch(`/api/admin/auctions/${encodeURIComponent(origin)}`, {signal: controller.signal});
          if (!aucRes.ok) throw new Error('Auction not found');
          const data = await aucRes.json();
          if (controller.signal.aborted) return;
          const { auction, lots: fetchedLots, assignedVendors: fetchedVendors } = data;

          const eligible=(v:any)=>v.vendor_status==='approved' && v.pin_ready && !v.approval_revoked;
          if(copying){
            if(auction.status!=='ended' && !(repeat==='reauction'&&auction.status==='cancelled')) throw Error('The source auction is unavailable for this action.');
            setOriginal({title:auction.title,start:tenderStartInput(auction.scheduled_start),status:auction.status,
              excluded:fetchedVendors.filter((v:any)=>!eligible(v)).length,lots:fetchedLots});
          }else{
            setAuctionId(auction.id);
            setEditVersion(auction.edit_version);
            setMissed(auction.status==='scheduled' && !!auction.reschedule_required);
            setHistory(data.history ?? []);
          }
          setVisibility(auction.bid_visibility || 'price_rank');
          setCustomerOrgId(auction.customer_org_id);
          setAuctionType(auction.auction_type);
          setTitle(auction.title || '');
          setCategory(auction.category || 'General Enterprise Procurement');
          setDeliveryLocation(auction.delivery_location || '');
          setSpecialInstructions(auction.special_instructions || '');
          setPaymentTerms(auction.payment_terms || '');
          setDeliveryTimeline(auction.delivery_timeline || '');
          setComplianceRequirements(auction.compliance_requirements || '');

          setScheduledStart(copying?'':tenderStartInput(auction.scheduled_start));

          setDurationMinutes(String(auction.duration_minutes ?? ''));
          setAntiSnipingMinutes(String(auction.anti_sniping_minutes ?? ''));
          setMaxBufferMinutes(String(auction.max_buffer_minutes ?? ''));

          if (Array.isArray(fetchedLots) && fetchedLots.length > 0) {
            setLots(
              fetchedLots.map((l: any) => ({
                product_name: l.product_name,
                category: l.category || 'Standard',
                quantity: l.quantity,
                uom: l.uom || 'MT',
                start_price: l.start_price,
                reserve_price: l.reserve_price,
                bid_decrement: l.bid_decrement,
                specifications: l.specifications || '',
              }))
            );
          }

          if (Array.isArray(fetchedVendors)) {
            setAssignedVendors(
              fetchedVendors.filter((v: any) => v.role === 'vendor' && v.vendor_id && (!copying||eligible(v))).map((v: any) => ({
                vendor_id: v.vendor_id || v.id,
                company_name: v.company_name || 'Authorized Bidder',
                contact_person: v.contact_person || 'Representative',
                email: v.email || '',
                phone: v.phone || '',
                gstin: v.gstin || '',
                is_pool: true,
              }))
            );
          }

          // Check lock
          if (!copying && (auction.status === 'live' || auction.status === 'extended' || auction.status === 'ended' || auction.status === 'cancelled')) {
            setIsAuctionLocked(true);
            setLockStatus(auction.status);
          }
        }
      } catch (err: any) {
        if (!controller.signal.aborted) showAlert(err.message, 'error');
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };

    init();
    return () => controller.abort();
  }, [isEditing, auctionIdParam,copying,repeat,source]);

  // Handle client change in create mode
  const handleClientChange = (newOrgId: string) => {
    if (isEditing || isAuctionLocked || newOrgId === customerOrgId) return;
    setCustomerOrgId(newOrgId);
    setResponsible('');
    setPool(null);
    setAssignedVendors([]);
    setSelectedPoolVendorIds(new Set());
    setPoolVendorSearch('');
    setIsPoolModalOpen(false);
    setBuyerCategories([]);
    setBuyerFacilities([]);
    setDeliveryLocation('');
  };

  // Lots Helpers
  const handleAddLot = () => {
    setLots((prev) => [
      ...prev,
      {
        product_name: '',
        category: '',
        quantity: '',
        uom: 'MT',
        start_price: '',
        reserve_price: '',
        bid_decrement: '',
      },
    ]);
  };

  const handleRemoveLot = (index: number) => {
    if (lots.length <= 1) {
      showAlert('An auction must have at least one procurement lot.', 'error');
      return;
    }
    setLots((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateLot = (index: number, field: keyof LotItem, value: any) => {
    setLots((prev) =>
      prev.map((lot, i) => (i === index ? { ...lot, [field]: value } : lot))
    );
  };

  // Assigned Vendors Helpers
  const handleAddCustomVendor = () => {
    setAssignedVendors((prev) => [
      ...prev,
      {
        company_name: '',
        contact_person: '',
        email: '',
        phone: '',
        gstin: '',
        is_pool: false,
      },
    ]);
  };

  const handleRemoveVendor = (index: number) => {
    setAssignedVendors((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateVendor = (index: number, field: keyof AssignedVendor, value: string) => {
    setAssignedVendors((prev) =>
      prev.map((v, i) => (i === index ? { ...v, [field]: value } : v))
    );
  };

  // Pool Selection Modal Helpers
  const handleOpenPoolModal = () => {
    if (!customerOrgId) return;
    setSelectedPoolVendorIds(new Set());
    setPoolVendorSearch('');
    setIsPoolModalOpen(true);
  };

  const handleToggleSelectVendor = (vendorId: string) => {
    setSelectedPoolVendorIds((prev) => {
      const next = new Set(prev);
      if (next.has(vendorId)) next.delete(vendorId);
      else next.add(vendorId);
      return next;
    });
  };

  const handleConfirmPoolModal = () => {
    const existingEmails = new Set(
      assignedVendors
        .map((v) => (v.email ? v.email.toLowerCase().trim() : ''))
        .filter(Boolean)
    );
    const existingVendorIds = new Set(assignedVendors.map((v) => v.vendor_id).filter(Boolean));
    const allCandidates = [...companyPool, ...masterApprovedVendors];
    const newlyAdded: AssignedVendor[] = [];

    for (const vId of selectedPoolVendorIds) {
      const vendor = allCandidates.find((c) => c.id === vId);
      const vEmail = vendor?.email ? vendor.email.toLowerCase().trim() : '';
      const isAlreadyAdded = (vEmail && existingEmails.has(vEmail)) || (vendor && existingVendorIds.has(vendor.id));
      if (vendor && !isAlreadyAdded) {
        newlyAdded.push({
          vendor_id: vendor.id,
          company_name: vendor.company_name || 'Authorized Bidder',
          contact_person: vendor.contact_person || 'Representative',
          email: vendor.email || '',
          phone: vendor.phone || '',
          is_pool: true,
        });

      }
    }

    setAssignedVendors((prev) => [...prev, ...newlyAdded]);
    showAlert(`${newlyAdded.length} bidder(s) added to tender!`, 'success');
    setIsPoolModalOpen(false);
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isSubmitting) return;
    if(copying && (!original || !reviewed)) return showAlert('Review the original auction, prices and eligible bidders first.', 'error');
    if (!title.trim() || !customerOrgId || (isEditing && !auctionId)) {
      showAlert('Select a corporate client and enter a tender title.', 'error');
      return;
    }

    if (!isEditing && !responsibility.employees.some(employee=>employee.id===responsible)) {
      showAlert('Select the employee responsible for this auction.', 'error');
      return;
    }

    if (lots.length === 0) {
      showAlert('Please add at least one procurement lot.', 'error');
      return;
    }

    for (let i = 0; i < lots.length; i++) {
      const l = lots[i];
      if (!l.product_name.trim()) {
        showAlert(`Lot ${i + 1}: enter a product name.`, 'error');
        return;
      }
      const error = lotInputError(l, i, true,sale);
      if (error) { showAlert(error, 'error'); return; }
    }

    const duration = procurementNumber(durationMinutes);
    const trigger = procurementNumber(antiSnipingMinutes);
    const buffer = procurementNumber(maxBufferMinutes);
    if (!Number.isInteger(duration) || duration < 5) {
      showAlert('Enter a whole-number duration of at least 5 minutes.', 'error');
      return;
    }
    if (!Number.isInteger(trigger) || trigger < 1 || trigger > 10) {
      showAlert('Enter a whole-number anti-sniping trigger between 1 and 10 minutes.', 'error');
      return;
    }
    if (!Number.isInteger(buffer) || buffer < 5) {
      showAlert('Enter a whole-number hard stop buffer of at least 5 minutes.', 'error');
      return;
    }

    const scheduledInstant = tenderStartIso(scheduledStart);
    if (!scheduledInstant) {
      showAlert('Enter a valid scheduled start time in IST.', 'error');
      return;
    }

    // Filter valid vendors
    const validVendors = assignedVendors
      .filter((v) => v.company_name.trim() || v.email.trim() || (v.phone && v.phone.trim()))
      .map((v) => ({
        vendor_id: v.vendor_id || undefined,
        company_name: v.company_name.trim(),
        contact_person: v.contact_person?.trim() || 'Representative',
        email: v.email.trim(),
        phone: v.phone?.trim() || '',
        gstin: v.gstin?.trim() || undefined,
      }));

    const payload = {
      title: title.trim(),
      ...(copying?{repeat:{source,kind:repeat,key:requestKey,reviewed}}:{}),
      customer_org_id: customerOrgId,
      ...(!isEditing?{responsible_user_id:responsible}:{}),
      bid_visibility:visibility,
      scheduled_start: scheduledInstant,
      duration_minutes: duration,
      anti_sniping_minutes: trigger,
      max_buffer_minutes: buffer,
      category,
      delivery_location: deliveryLocation.trim(),
      special_instructions: specialInstructions.trim(),
      payment_terms: paymentTerms.trim(),
      delivery_timeline: deliveryTimeline.trim(),
      compliance_requirements: complianceRequirements.trim(),
      auction_type: auctionType, lots: lots.map(submissionLot),
      customerVendors: validVendors,
      edit_version:editVersion,
    };

    setIsSubmitting(true);
    const url = isEditing ? `/api/admin/auctions/${encodeURIComponent(auctionId)}` : '/api/admin/auctions';
    const method = isEditing ? 'PUT' : 'POST';

    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save tender');

      showAlert(`Auction ${isEditing ? auctionId : data.auctionId} ${isEditing ? 'updated' : 'published'} successfully!`, 'success');
      setTimeout(() => {
        navigate(copying?'/admin/auctions?tab=scheduled':'/admin/auctions');
      }, 1000);
    } catch (err: any) {
      showAlert(err.message, 'error');
      setIsSubmitting(false);
    }
  };

  const poolIds = new Set(companyPool.map((v) => v.id));
  const otherMasterVendors = masterApprovedVendors.filter((mv) => !poolIds.has(mv.id));
  const assignedEmails = new Set(
    assignedVendors
      .map((av) => (av.email ? av.email.toLowerCase().trim() : ''))
      .filter(Boolean)
  );
  const assignedVendorIds = new Set(assignedVendors.map((av) => av.vendor_id).filter(Boolean));

  const filteredCompanyPool = useMemo(() => {
    if (!poolVendorSearch.trim()) return companyPool;
    const q = poolVendorSearch.toLowerCase().trim();
    return companyPool.filter(
      (v) =>
        (v.company_name && v.company_name.toLowerCase().includes(q)) ||
        (v.contact_person && v.contact_person.toLowerCase().includes(q)) ||
        (v.email && v.email.toLowerCase().includes(q)) ||
        (v.phone && v.phone.includes(q)) ||
        (v.gstin && v.gstin.toLowerCase().includes(q))
    );
  }, [companyPool, poolVendorSearch]);

  const filteredOtherMasterVendors = useMemo(() => {
    if (!poolVendorSearch.trim()) return otherMasterVendors;
    const q = poolVendorSearch.toLowerCase().trim();
    return otherMasterVendors.filter(
      (v) =>
        (v.company_name && v.company_name.toLowerCase().includes(q)) ||
        (v.contact_person && v.contact_person.toLowerCase().includes(q)) ||
        (v.email && v.email.toLowerCase().includes(q)) ||
        (v.phone && v.phone.includes(q)) ||
        (v.gstin && v.gstin.toLowerCase().includes(q))
    );
  }, [otherMasterVendors, poolVendorSearch]);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* ALERT BANNER */}
      {alert && (
        <div role={alert.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between shadow-xs transition-all ${
            alert.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
              : alert.type === 'error'
              ? 'bg-red-50 text-red-800 border border-red-200'
              : 'bg-blue-50 text-blue-800 border border-blue-200'
          }`}
        >
          <span>{alert.message}</span>
          <button type="button" onClick={() => setAlert(null)} className="text-slate-400 hover:text-slate-700 ml-4">
            ✕
          </button>
        </div>
      )}

      {/* LIVE OR ENDED LOCK BANNER */}
      {isAuctionLocked && (
        <div className="p-4 rounded-2xl text-xs flex items-center gap-3 bg-red-50 border border-red-200 text-red-900 shadow-2xs">
          <span className="text-2xl">🔒</span>
          <div>
            <strong className="block text-sm font-bold">
              {lockStatus === 'live' || lockStatus === 'extended'
                ? 'Auction is currently LIVE'
                : 'Auction has Concluded'}{' '}
              — Specifications Locked
            </strong>
            <p className="text-[11px] text-red-700 mt-0.5">
              Lots, reserve prices, bid steps, and commercial rules cannot be modified while bidding is{' '}
              {lockStatus === 'live' || lockStatus === 'extended' ? 'active' : 'concluded'}. Bidding records are immutable.
            </p>
          </div>
        </div>
      )}

      {/* FORM CARD */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 sm:p-8 space-y-6">
        {/* HEADER & MODE BADGE */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              {copying ? copyLabel+' · '+source : isEditing ? `Edit ${sale?'Sale':'Purchase'} Auction: ${auctionId}` : 'Configure Auction'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Define lots, set the schedule and invite bidders.
            </p>
          </div>

          <span
            className={`text-xs font-bold px-3 py-1 rounded-full self-start sm:self-center font-mono ${
              isAuctionLocked
                ? 'bg-red-100 text-red-800'
                : isEditing
                ? 'bg-amber-100 text-amber-800'
                : 'bg-blue-100 text-blue-800'
            }`}
          >
            {isAuctionLocked ? `● ${lockStatus?.toUpperCase()} (Locked)` : isEditing ? 'Editing Tender' : 'New Tender'}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 text-xs">
        {copying && original && <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm space-y-3">
          <h2 className="font-bold">Original and new auction</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><strong>{source} · {original.status}</strong><p>{original.title} · {original.start.replace('T',' ')} IST</p></div>
            <div><strong>{copyLabel} · New reference on publication</strong><p>{title} · {scheduledStart?scheduledStart.replace('T',' ')+' IST':'Choose a new start'}</p></div>
          </div>
          <details><summary className="cursor-pointer font-semibold">Original prices by lot</summary>
          {original.lots.map((lot,i)=><p key={i}>{i+1}. {lot.product_name} · Start ₹{lot.start_price} · Reserve ₹{lot.reserve_price} · {sale?'Highest':'Lowest'} recorded {lot.current_lowest_bid==null?'—':'₹'+lot.current_lowest_bid}</p>)}</details>
          <p>{original.excluded} ineligible bidders excluded. Choose a responsible employee and check bidder eligibility. Bids, attendance and approvals stay with the original.</p>
        </section>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <AuctionTypeField value={auctionType} onChange={setAuctionType} locked={!!(isEditing || copying || isLoading || isAuctionLocked)}/>
            <CompanyPicker directory={{companies,suggestions:[]}} value={customerOrgId}
              label={sale?'Corporate Client (Seller)':'Corporate Client (Buyer)'} required allowClear={!isEditing && !copying} disabled={isLoading || copying || isEditing || isAuctionLocked}
              onChange={handleClientChange}/>
            {!isEditing && <div className="min-w-0">
              <ResponsibilityPicker key={customerOrgId} employees={responsibility.employees} value={responsible}
                onChange={setResponsible} disabled={!customerOrgId} loading={responsibility.loading}/>
              {responsibility.error && <p role="alert" className="mt-1 text-red-800">{responsibility.error} <button type="button" className="font-bold underline" onClick={responsibility.retry}>Retry</button></p>}
            </div>}
          </div>
          {!isEditing && <p className="text-sm text-slate-600">A unique auction reference will be assigned automatically upon creation.</p>}

          {/* 2. EVENT TITLE & CATEGORY */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="builder-title" className="mb-1 block text-sm font-semibold text-slate-800">Procurement Event Title *</label>
              <input
                id="builder-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isAuctionLocked}
                placeholder="e.g. Q4 Bulk Steam Coal & Non-PCB Pallets Tender"
                className="h-12 w-full rounded-xl border border-slate-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
              />
            </div>

            <div>
              <label htmlFor="builder-category" className="mb-1 block text-sm font-semibold text-slate-800">Procurement Category</label>
              <select
                id="builder-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={isAuctionLocked}
                className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
              >
                {[...new Set([category, ...buyerCategories])].filter(Boolean).map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          {/* 2B. DELIVERY LOCATION & COMMERCIAL TERMS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-bold text-slate-700 block mb-1">Target Delivery Facility / Plant</label>
              <datalist id="buyer-delivery-facilities">
                {buyerFacilities.map(f => (
                  <option key={f.id} value={[f.facility_name, f.address, f.city, f.state].filter(Boolean).join(', ')} />
                ))}
              </datalist>
              <input
                type="text"
                value={deliveryLocation}
                list="buyer-delivery-facilities"
                onChange={(e) => setDeliveryLocation(e.target.value)}
                disabled={isAuctionLocked}
                placeholder="e.g. Bhiwadi Packaging Hub, Bhiwadi (Rajasthan)"
                className="w-full border border-slate-300 p-2.5 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Commercial Instructions / Payment Terms</label>
              <input
                type="text"
                value={specialInstructions}
                onChange={(e) => setSpecialInstructions(e.target.value)}
                disabled={isAuctionLocked}
                placeholder="e.g. 100% within 30 days post-inspection"
                className="w-full border border-slate-300 p-2.5 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
              />
            </div>
          </div>

          {/* 3. TIMING & RULES */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(3,minmax(0,1fr))] gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
            <div>
              {missed && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">The previous start was missed. Choose a future start to keep this reference and reopen the schedule.</p>}
              <IstScheduleInput label="Scheduled Start Time (IST)" value={scheduledStart} onChange={setScheduledStart} disabled={isAuctionLocked} />
              <label className="block text-sm font-semibold">Bidder bidding view
                <select className="mt-1 block w-full rounded-lg border bg-white p-3" value={visibility} disabled={isAuctionLocked} onChange={e=>setVisibility(e.target.value)}>
                  <option value="price_rank">Price and Rank</option><option value="rank_only">Rank Only</option>
                </select>
                <span className="mt-1 block text-xs font-normal">{visibility==='rank_only'?'Bidders improve their own bid. Earlier bids win ties. Competing prices are hidden.':sale?'Buyers must beat the highest offer by at least the increment.':'Bidders must beat the lowest offer by at least the decrement.'} Locked at start.</span>
              </label>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Duration (Minutes)</label>
              <ProcurementNumberInput
                min="5"
                required
                aria-label="Duration (Minutes)"
                value={durationMinutes}
                onValueChange={setDurationMinutes}
                disabled={isAuctionLocked}
                className="w-full border border-slate-300 p-2 rounded-xl bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Anti-Sniping Trigger (Min)</label>
              <ProcurementNumberInput
                min="1"
                max="10"
                required
                aria-label="Anti-Sniping Trigger (Min)"
                value={antiSnipingMinutes}
                onValueChange={setAntiSnipingMinutes}
                disabled={isAuctionLocked}
                className="w-full border border-slate-300 p-2 rounded-xl bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">Hard Stop Buffer (Min)</label>
              <ProcurementNumberInput
                min="5"
                required
                aria-label="Hard Stop Buffer (Min)"
                value={maxBufferMinutes}
                onValueChange={setMaxBufferMinutes}
                disabled={isAuctionLocked}
                className="w-full border border-slate-300 p-2 rounded-xl bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
              />
            </div>
          </div>

          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="Auction commercial conditions">
            <div><label className="font-bold text-slate-700 block mb-1">Payment Terms</label>
              <textarea rows={3} value={paymentTerms} disabled={isAuctionLocked} onChange={e => setPaymentTerms(e.target.value)} className="w-full border border-slate-300 p-2 rounded-xl" placeholder="e.g. Net 30 after material acceptance" /></div>
            <div><label className="font-bold text-slate-700 block mb-1">Delivery Conditions / Timeline</label>
              <textarea rows={3} value={deliveryTimeline} disabled={isAuctionLocked} onChange={e => setDeliveryTimeline(e.target.value)} className="w-full border border-slate-300 p-2 rounded-xl" placeholder="e.g. DDP plant within 14 days" /></div>
            <div><label className="font-bold text-slate-700 block mb-1">Required Compliance / Certifications</label>
              <textarea rows={3} value={complianceRequirements} disabled={isAuctionLocked} onChange={e => setComplianceRequirements(e.target.value)} className="w-full border border-slate-300 p-2 rounded-xl" placeholder="e.g. COA, MTC, ISO documentation" /></div>
          </section>

          {/* 4. MULTI-LOT DYNAMIC BUILDER */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <div>
                <h2 className="font-bold text-slate-900 text-sm">Procurement Lots ({lots.length})</h2>
                <p className="text-[11px] text-slate-500">Each lot runs concurrently with its own starting price, reserve and bid step.</p>
              </div>

              {!isAuctionLocked && (
                <button
                  type="button"
                  onClick={handleAddLot}
                  className="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-3 py-1.5 rounded-xl border border-blue-200 transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <span>+</span> Add Lot
                </button>
              )}
            </div>

            <div className="space-y-3">
              {lots.map((lot, idx) => (
                <div key={idx} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                    <span className="font-bold text-slate-800 text-xs uppercase tracking-wider font-mono">
                      Lot #{idx + 1}
                    </span>
                    {!isAuctionLocked && lots.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLot(idx)}
                        className="text-red-500 hover:text-red-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                      >
                        ✕ Remove Lot
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Product / Item Description *</label>
                      <input
                        type="text"
                        required
                        disabled={isAuctionLocked}
                        value={lot.product_name}
                        onChange={(e) => handleUpdateLot(idx, 'product_name', e.target.value)}
                        placeholder="e.g. Imported Indonesian Steam Coal (5000 GAR)"
                        className="w-full border border-slate-300 p-2 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Category</label>
                      <input
                        type="text"
                        disabled={isAuctionLocked}
                        value={lot.category}
                        onChange={(e) => handleUpdateLot(idx, 'category', e.target.value)}
                        placeholder="e.g. Raw Material"
                        className="w-full border border-slate-300 p-2 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Detailed Product Specifications (shown to invited bidders)</label>
                    <textarea rows={3} maxLength={10000} value={lot.specifications || ''}
                      disabled={isAuctionLocked} onChange={e => handleUpdateLot(idx, 'specifications', e.target.value)}
                      className="w-full border border-slate-300 p-2 rounded-xl bg-white"
                      placeholder="Grade, technical standards, material composition, tolerances, packaging and inspection criteria" />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Quantity *</label>
                      <ProcurementNumberInput
                        step="any"
                        min="0.01"
                        required
                        disabled={isAuctionLocked}
                        aria-label="Quantity"
                        value={lot.quantity}
                        onValueChange={value => handleUpdateLot(idx, 'quantity', value)}
                        className="w-full border border-slate-300 p-2 rounded-xl bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">UOM (Unit) *</label>
                      <input
                        type="text"
                        required
                        disabled={isAuctionLocked}
                        value={lot.uom}
                        onChange={(e) => handleUpdateLot(idx, 'uom', e.target.value.toUpperCase())}
                        placeholder="MT, Nos, Litres"
                        className="w-full border border-slate-300 p-2 rounded-xl bg-white uppercase font-bold font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">{sale?'Starting Price':'Ceiling Price'} (₹) *</label>
                      <ProcurementNumberInput
                        step="any"
                        min="1"
                        required
                        disabled={isAuctionLocked}
                        aria-label={sale?'Starting Price':'Ceiling Price'}
                        value={lot.start_price}
                        onValueChange={value => handleUpdateLot(idx, 'start_price', value)}
                        className="w-full border border-slate-300 p-2 rounded-xl bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">Reserve Price (₹) *</label>
                      <ProcurementNumberInput
                        step="any"
                        min="1"
                        required
                        disabled={isAuctionLocked}
                        aria-label="Reserve Price"
                        value={lot.reserve_price}
                        onValueChange={value => handleUpdateLot(idx, 'reserve_price', value)}
                        className="w-full border border-slate-300 p-2 rounded-xl bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-0.5">{sale?'Increment Step':'Decrement Step'} (₹) *</label>
                      <ProcurementNumberInput
                        step="any"
                        min="1"
                        required
                        disabled={isAuctionLocked}
                        aria-label={sale?'Increment Step':'Decrement Step'}
                        value={lot.bid_decrement}
                        onValueChange={value => handleUpdateLot(idx, 'bid_decrement', value)}
                        className="w-full border border-slate-300 p-2 rounded-xl bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 5. EXCLUSIVE ASSIGNED VENDORS */}
          <div className="space-y-3 pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 border-b border-slate-200 gap-2">
              <div>
                <h2 className="font-bold text-slate-900 text-sm">Assign Exclusive Bidders (Private Tender)</h2>
                <p className="text-[11px] text-slate-500">Only bidders added below will be authorized to access this room and submit bids.</p>
              </div>

              {!isAuctionLocked && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenPoolModal}
                    disabled={!customerOrgId}
                    className="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-3 py-1.5 rounded-xl border border-blue-200 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span>🏢</span> Pick from Bidder Pool
                  </button>
                  <button
                    type="button"
                    onClick={handleAddCustomVendor}
                    disabled={!customerOrgId}
                    className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold px-3 py-1.5 rounded-xl border border-emerald-200 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span>+</span> Add Custom Bidder
                  </button>
                </div>
              )}
            </div>

            {assignedVendors.length === 0 ? (
              <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                <span className="text-2xl block mb-1">👥</span>
                <p className="text-xs">No bidders assigned yet.</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Click "Pick from Bidder Pool" to authorize bidders, or "+ Add Custom Bidder".
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {assignedVendors.map((v, idx) => (
                  <div key={idx} className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-800 text-xs">Bidder #{idx + 1}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            v.is_pool
                              ? 'bg-blue-100 text-blue-800 border border-blue-200'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {v.is_pool ? 'Pre-Approved Pool' : 'New Custom Bidder'}
                        </span>
                      </div>

                      {!isAuctionLocked && (
                        <button
                          type="button"
                          onClick={() => handleRemoveVendor(idx)}
                          className="text-red-500 hover:text-red-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                        >
                          ✕ Remove
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5 font-bold">Company Name *</label>
                        <input
                          type="text"
                          disabled={isAuctionLocked}
                          value={v.company_name}
                          onChange={(e) => handleUpdateVendor(idx, 'company_name', e.target.value)}
                          placeholder="e.g. Apex Steels Ltd"
                          className="w-full border border-slate-300 p-2 rounded-xl bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5 font-bold">Contact Person</label>
                        <input
                          type="text"
                          disabled={isAuctionLocked}
                          value={v.contact_person || ''}
                          onChange={(e) => handleUpdateVendor(idx, 'contact_person', e.target.value)}
                          placeholder="Representative"
                          className="w-full border border-slate-300 p-2 rounded-xl bg-white text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5 font-bold">Email Address</label>
                        <input
                          type="email"
                          disabled={isAuctionLocked}
                          value={v.email}
                          onChange={(e) => handleUpdateVendor(idx, 'email', e.target.value)}
                          placeholder="bidder@company.com"
                          className="w-full border border-slate-300 p-2 rounded-xl bg-white text-xs text-slate-800 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-slate-500 block mb-0.5 font-bold">Phone (WhatsApp)</label>
                        <input
                          type="text"
                          disabled={isAuctionLocked}
                          value={v.phone || ''}
                          onChange={(e) => handleUpdateVendor(idx, 'phone', e.target.value)}
                          placeholder="9876543210"
                          className="w-full border border-slate-300 p-2 rounded-xl bg-white text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        {copying&&<label className="flex gap-2 items-center text-sm font-semibold"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>I reviewed prices, terms, schedule and bidder eligibility for the new auction.</label>}
          {isEditing && <section className="space-y-2 rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
            {!isAuctionLocked && <p>Assigned bidders receive updates automatically. Removed bidders lose access.</p>}
            {history.length>0 && <details><summary className="cursor-pointer font-bold">Schedule history</summary>
              {history.map(row=><p key={row.id} className="mt-2">{row.kind} · {tenderTimeLabel(row.created_at)} · {tenderTimeLabel(row.previous_start)} → {tenderTimeLabel(row.new_start)}</p>)}
            </details>}
          </section>}

          {/* 7. ACTION BUTTONS */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <Link
              to="/admin/auctions"
              className="px-5 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-600 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </Link>

            <button
              type="submit"
              disabled={isLoading || isAuctionLocked || isSubmitting || (copying && (!original || !reviewed))}
              className={`px-8 py-2.5 rounded-xl font-bold text-sm shadow-xs transition-colors flex items-center gap-2 cursor-pointer ${
                isAuctionLocked
                  ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              }`}
            >
              {isSubmitting ? (
                <span>Saving Tender...</span>
              ) : isAuctionLocked ? (
                <span>🔒 Modifications Locked</span>
              ) : (
                <>
                  <span>💾</span> {copying ? 'Publish '+copyLabel : isEditing ? 'Update Auction' : 'Save & Publish Tender'}
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* POOL & MASTER DIRECTORY PICKER MODAL */}
      {isPoolModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full p-6 space-y-4 max-h-[85vh] flex flex-col animate-in fade-in duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">Select Bidders for Tender</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pick pre-approved bidders or add from the master directory.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPoolModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-lg p-1 rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <SearchInput
              label="Search bidders"
              loading={poolLoading || masterLoading}
              value={poolVendorSearch}
              onChange={setPoolVendorSearch}
              placeholder="Search bidder by company name, contact, email, or GSTIN..."
              className="w-full"
            />

            <div className="space-y-4 text-xs overflow-y-auto flex-1 pr-1">
              {/* 1. Pre-Approved Buyer Pool */}
              <div className="space-y-2">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                  <span className="font-bold text-slate-900 text-xs">
                    🏢 Pre-Approved Buyer Pool ({filteredCompanyPool.length})
                  </span>
                  <span className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-bold">
                    Saved Pool
                  </span>
                </div>

                {poolLoading ? <p role="status">Loading company bidders…</p> : currentPool?.error ?
                  <p role="alert">{currentPool.error} <button type="button" className="font-bold underline" onClick={() => {setPool(null);setPoolAttempt(attempt => attempt + 1);}}>Retry</button></p> :
                  filteredCompanyPool.length === 0 ? (
                  <div className="p-4 text-center text-slate-400 bg-slate-50 rounded-xl text-xs">
                    {poolVendorSearch.trim()
                      ? `No saved pool bidders match "${poolVendorSearch}"`
                      : 'No bidders pre-linked to this buyer yet. Pick from the master directory below!'}
                  </div>
                ) : (
                  filteredCompanyPool.map((cv) => {
                    const cvEmail = cv.email ? cv.email.toLowerCase().trim() : '';
                    const isAlreadyInTender = (cvEmail && assignedEmails.has(cvEmail)) || assignedVendorIds.has(cv.id);
                    const isSelected = selectedPoolVendorIds.has(cv.id);
                    return (
                      <label
                        key={cv.id}
                        className={`flex items-center justify-between p-3 rounded-xl border transition-colors ${
                          isAlreadyInTender
                            ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                            : isSelected
                            ? 'bg-blue-50 border-blue-300'
                            : 'bg-slate-50 hover:bg-slate-100 border-slate-200 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isAlreadyInTender || isSelected}
                            disabled={isAlreadyInTender}
                            onChange={() => handleToggleSelectVendor(cv.id)}
                            className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                          <div>
                            <strong className="text-slate-800 text-xs block">{cv.company_name}</strong>
                            <div className="text-[11px] text-slate-500">
                              {cv.email} {cv.phone ? `| ${cv.phone}` : ''}
                            </div>
                          </div>
                        </div>

                        {isAlreadyInTender ? (
                          <span className="text-[10px] text-slate-400 font-semibold bg-slate-200 px-2 py-0.5 rounded">
                            In Tender
                          </span>
                        ) : (
                          <span className="text-[10px] text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded">
                            Pre-Approved
                          </span>
                        )}
                      </label>
                    );
                  })
                )}
              </div>

              {/* 2. Master Approved Directory Suppliers */}
              {masterLoading && <p role="status">Loading the bidder directory…</p>}
              {masterError && <p role="alert">{masterError} Close and reopen the bidder picker to retry.</p>}
              {filteredOtherMasterVendors.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                    <span className="font-bold text-slate-900 text-xs">
                      🌐 Other Approved Directory Bidders ({filteredOtherMasterVendors.length})
                    </span>
                    <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-bold">
                      Auto-links to Buyer Pool
                    </span>
                  </div>

                  {filteredOtherMasterVendors.map((ov) => {
                    const ovEmail = ov.email ? ov.email.toLowerCase().trim() : '';
                    const isAlreadyInTender = (ovEmail && assignedEmails.has(ovEmail)) || assignedVendorIds.has(ov.id);
                    const isSelected = selectedPoolVendorIds.has(ov.id);
                    return (
                      <label
                        key={ov.id}
                        className={`flex items-center justify-between p-3 rounded-xl border transition-colors ${
                          isAlreadyInTender
                            ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                            : isSelected
                            ? 'bg-blue-50 border-blue-300'
                            : 'bg-slate-50 hover:bg-slate-100 border-slate-200 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isAlreadyInTender || isSelected}
                            disabled={isAlreadyInTender}
                            onChange={() => handleToggleSelectVendor(ov.id)}
                            className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                          <div>
                            <strong className="text-slate-800 text-xs block">{ov.company_name}</strong>
                            <div className="text-[11px] text-slate-500">
                              {ov.email} {ov.phone ? `| ${ov.phone}` : ''}
                            </div>
                          </div>
                        </div>

                        {isAlreadyInTender ? (
                          <span className="text-[10px] text-slate-400 font-semibold bg-slate-200 px-2 py-0.5 rounded">
                            In Tender
                          </span>
                        ) : (
                          <span className="text-[10px] text-blue-700 font-bold bg-blue-100 px-2 py-0.5 rounded">
                            + Link & Add
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPoolModalOpen(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPoolModal}
                disabled={selectedPoolVendorIds.size === 0}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                Add Selected to Tender ({selectedPoolVendorIds.size})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
