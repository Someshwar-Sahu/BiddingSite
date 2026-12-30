import { ProcurementNumberInput } from '../../components/ProcurementNumberInput';
import {AuctionTypeField} from '../../components/AuctionTypeField';
import { lotInputError, submissionLot, procurementNumber, type LotDraft } from '../../types/procurement-numbers';
import { IstScheduleInput } from '../../components/IstScheduleInput';
import React, { useEffect, useState } from 'react';
import { TenderRequest, Lot } from '../../types/procurement';
import { ConfirmModal } from '../../components/ConfirmModal';
import { tenderStartInput, tenderStartIso, tenderTimeLabel } from '../../types/tender-schedule';

interface Props {
  requestId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export const ReviewRequestModal: React.FC<Props> = ({ requestId, onClose, onSuccess }) => {
  const [request, setRequest] = useState<TenderRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasEdited, setHasEdited] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showDeclineModal, setShowDeclineModal] = useState(false);
  const [showConvert,setShowConvert]=useState(false);
  const [notice,setNotice]=useState('');
  const [loadVersion,setLoadVersion]=useState(0);
  const [stale,setStale]=useState(false);
  const [now,setNow]=useState(Date.now);
  const [declineReason, setDeclineReason] = useState('Declined by NexTrade Operations Desk');

  const [lots, setLots] = useState<LotDraft[]>([]);
  const [auctionType,setAuctionType] = useState<'reverse'|'forward'>('reverse');
  const sale = auctionType === 'forward';
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [duration, setDuration] = useState('');
  const [startInput,setStartInput]=useState('');
  const [terms, setTerms] = useState('');
  const [extraTerms,setExtraTerms]=useState({payment_terms:'',delivery_timeline:'',compliance_requirements:'',special_instructions:''});
  const termsLabels={payment_terms:'Payment terms',delivery_timeline:'Delivery timeline',compliance_requirements:'Compliance requirements',special_instructions:'Special instructions'};

  function hydrate(r:TenderRequest) {
    setRequest(r); setAuctionType(r.auction_type);
    setTitle(r.title||'');setCategory(r.category??'');setDeliveryLocation(r.delivery_location??'');
    setStartInput(tenderStartInput(r.target_date));setDuration(String(r.duration_minutes??''));
    setTerms(r.special_terms??'');setLots((r.lots || []).map((lot: Lot) => ({...lot, bid_decrement: lot.bid_decrement ?? 5})));
    setExtraTerms({
      payment_terms:r.payment_terms??'',delivery_timeline:r.delivery_timeline??'',
      compliance_requirements:r.compliance_requirements??'',
      special_instructions:r.instructions_explicit?r.special_instructions??'':r.special_instructions||r.special_terms||'Standard Procurement Settlement',
    });
    setHasEdited(false);setStale(false);setNow(Date.now());
  }

  useEffect(() => {
    const controller=new AbortController();
    setLoading(true);setErrorMessage(null);setNotice('');
    fetch(`/api/admin/tender-requests/${encodeURIComponent(requestId)}`,{signal:controller.signal})
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to load tender request details.');
        return data;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        hydrate(data.request);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(err.message || 'Unable to fetch tender request.');
        setLoading(false);
      });
    return ()=>controller.abort();
  }, [requestId,loadVersion]);

  const savedStart=tenderStartIso(tenderStartInput(request?.target_date));
  useEffect(()=>{
    if(!savedStart) return;
    const target=Date.parse(savedStart);
    if(!Number.isFinite(target)) return;
    let timer=0;
    function checkExpiry(){
      window.clearTimeout(timer);
      const current=Date.now();
      if(current>=target) setNow(current);
      else timer=window.setTimeout(checkExpiry,Math.min(target-current,2147483647));
    }
    checkExpiry();
    document.addEventListener('visibilitychange',checkExpiry);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',checkExpiry);
    };
  },[savedStart]);

  // Keyboard Esc listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showDeclineModal && !showConvert && !saving) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, showDeclineModal,showConvert,saving]);

  const handleLotChange = (index: number, field: keyof Lot, value: any) => {
    setHasEdited(true);
    setLots((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleAddLot = () => {
    setHasEdited(true);
    setLots((prev) => [
      ...prev,
      {
        product_name: 'New Procurement Item',
        quantity: 100,
        uom: 'Nos',
        reserve_price: 1000,
        start_price: 1000,
        bid_decrement: 10,
      },
    ]);
  };

  const handleRemoveLot = (idx: number) => {
    setHasEdited(true);
    setLots((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveUpdates = async () => {
    if (!request || stale || saving) return;
    if (!startInput || !duration.trim()) {
      setErrorMessage('Enter an auction start and duration before saving.');
      return;
    }
    if (lots.length === 0) {
      setErrorMessage('Please define at least one procurement lot.');
      return;
    }
    const start = tenderStartIso(startInput);
    const minutes = procurementNumber(duration);
    if (!start || !(minutes >= 0.001)) {
      setErrorMessage(!start ? 'Enter a valid auction start in IST.' : 'Enter a positive duration of at least 0.001 minutes.');
      return;
    }
    for (const [index, lot] of lots.entries()) {
      const error = lotInputError(lot, index,false,sale);
      if (error) { setErrorMessage(error); return; }
    }
    setSaving(true);
    setErrorMessage(null);
    setNotice('');
    try {
      const res = await fetch(`/api/admin/tender-requests/${encodeURIComponent(requestId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          specification_version:request.specification_version,
          title,
          category,
          target_date:start,
          duration_minutes: minutes,
          delivery_location: deliveryLocation,
          special_terms: terms,
          ...extraTerms,
          auction_type: auctionType, lots: lots.map(submissionLot),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status===409) setStale(true);
      if (!res.ok) throw new Error(data.error || 'Failed to save specifications');
      hydrate(data.request);setNotice(data.message);
      onSuccess();
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setSaving(false);
    }
  };

  const workflow=request?.workflow;
  const expired=workflow?.schedule_state==='expired' || (savedStart!==undefined && Date.parse(savedStart)<=now);
  const conversionBlock=stale?'Reload the current revision before converting.':
    hasEdited?'Save specification changes before converting.':
    expired?'The approved start time has passed. Set a revised future schedule.':workflow?.conversion_block;
  const pending=request?.status==='pending_review' && !request.converted_auction_id;

  const handleReviewAction = async (action:'review'|'convert') => {
    if (!request || saving || stale || hasEdited) return;
    setSaving(true);
    setErrorMessage(null);
    setNotice('');
    try {
      const res = await fetch(`/api/admin/tender-requests/${encodeURIComponent(requestId)}/${action}`,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({auction_type:request.auction_type,specification_version:request.specification_version}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status===409 && /reload|changed/i.test(data.error??'')) setStale(true);
      if (!res.ok) throw new Error(data.error || 'Unable to complete this tender action.');
      onSuccess();
      if (action==='convert') onClose();
      else {hydrate(data.request);setNotice(data.message);}
    } catch (err: any) { setErrorMessage(err.message); }
    finally { setSaving(false);setShowConvert(false); }
  };

  const executeDecline = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/tender-requests/${requestId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: declineReason }),
      });
      if (!res.ok) throw new Error('Failed to decline request');
      setShowDeclineModal(false);
      onSuccess();
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-40 animate-fadeIn">
        <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 text-xs overflow-hidden">
          {/* Header */}
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-blue-600">{request?.request_number || requestId}</span>
                <span className="text-slate-400">•</span>
                <span className="font-semibold text-slate-700">{request?.company_name}</span>
              </div>
              <h2 className="text-sm font-bold text-slate-900">Desk Tender Intake Review & Operational Setup</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 font-bold p-1 text-base rounded-md hover:bg-slate-200 cursor-pointer"
            >
              ✕
            </button>
          </div>

          {/* Content */}
          <div className="p-5 overflow-y-auto space-y-4 flex-1">
            {errorMessage && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl flex items-center gap-2">
                <span>⚠️</span>
                <span className="font-semibold">{errorMessage}</span>
              </div>
            )}

            {loading ? (
              <div className="p-8 text-center text-slate-400">Loading tender intake details...</div>
            ) : request ? (
              <>

                <section aria-label="Tender workflow" className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs font-bold text-slate-900">Specification revision {request.specification_version}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <span className={`rounded-full px-2 py-1 font-semibold ${workflow?.buyer_approved?'bg-emerald-100 text-emerald-900':'bg-amber-100 text-amber-900'}`}>{workflow?.buyer_approved?'Customer specifications approved':'Customer approval required'}</span>
                    <span className={`rounded-full px-2 py-1 font-semibold ${workflow?.admin_reviewed?'bg-emerald-100 text-emerald-900':'bg-blue-100 text-blue-900'}`}>{workflow?.admin_reviewed?'Admin review complete':'Admin review pending'}</span>
                  </div>
                  <p className="mt-2 text-slate-700">{conversionBlock || 'Eligible to convert to a scheduled auction.'}</p>
                  {notice && <p role="status" className="mt-2 rounded-lg bg-emerald-50 p-2 text-emerald-900">{notice}</p>}
                  {(!hasEdited || stale) && <button type="button" disabled={saving} className="mt-2 font-bold text-blue-800 underline" onClick={()=>setLoadVersion(v=>v+1)}>Reload latest revision</button>}
                </section>

                {/* Form Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <AuctionTypeField value={auctionType} onChange={value=>{setAuctionType(value);setHasEdited(true);}} locked={!pending}/>
                    <label className="font-bold text-slate-700 block mb-1">Tender Title</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => { setHasEdited(true); setTitle(e.target.value); }}
                      className="w-full border border-slate-300 p-2 rounded-lg font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Procurement Category</label>
                    <input
                      type="text"
                      value={category}
                      onChange={(e) => { setHasEdited(true); setCategory(e.target.value); }}
                      className="w-full border border-slate-300 p-2 rounded-lg"
                    />
                  </div>
                </div>

                <fieldset className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2" disabled={!pending || saving}>
                    <legend className="px-1 font-bold text-slate-900">Auction schedule</legend>
                    <IstScheduleInput label="Auction start (IST)" value={startInput}
                      onChange={value=>{setHasEdited(true);setStartInput(value);}} />
                    <label className="font-bold text-slate-700">Duration (Minutes)
                    <ProcurementNumberInput
                      min="0.001"
                      step="any"
                      value={duration}
                      onValueChange={value => { setHasEdited(true); setDuration(value); }}
                      className="mt-1 block w-full rounded-lg border border-slate-300 p-2 font-mono"
                    />
                    </label>
                    <p className="text-slate-700 sm:col-span-2">
                      {workflow?.buyer_approved?'Customer-approved schedule':'Saved proposal'} · {tenderTimeLabel(request.target_date)} to {tenderTimeLabel(workflow?.approved_end)}
                    </p>
                  </fieldset>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Target Delivery Facility</label>
                    <input
                      type="text"
                      value={deliveryLocation}
                      onChange={(e) => { setHasEdited(true); setDeliveryLocation(e.target.value); }}
                      className="w-full border border-slate-300 p-2 rounded-lg"
                    />
                  </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Commercial Instructions / Terms</label>
                  <input
                    type="text"
                    value={terms}
                    onChange={(e) => { setHasEdited(true); setTerms(e.target.value); }}
                    className="w-full border border-slate-300 p-2 rounded-lg"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {Object.entries(termsLabels).map(([key,label])=>{
                    const field=key as keyof typeof extraTerms;
                    return <label key={key} className="block font-bold text-slate-700">{label}
                      <textarea className="mt-1 block w-full rounded-lg border border-slate-300 p-2 font-normal" rows={2}
                        value={extraTerms[field]} onChange={e=>{setHasEdited(true);setExtraTerms(current=>({...current,[field]:e.target.value}));}}/>
                    </label>;
                  })}
                </div>

                {/* Lots Editor */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-slate-800">Lots & Reserve Prices</h3>
                    <button
                      type="button"
                      onClick={handleAddLot}
                      className="text-blue-600 hover:text-blue-800 font-bold text-xs flex items-center gap-1 cursor-pointer"
                    >
                      <span>+</span> Add Another Lot
                    </button>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                        <tr>
                          <th className="p-2">#</th>
                          <th className="p-2">Product Description *</th>
                          <th className="p-2">Specifications</th>
                          <th className="p-2">Quantity *</th>
                          <th className="p-2">UOM</th>
                          <th className="p-2 font-mono">Reserve Price (₹) *</th>
                          <th className="p-2 font-mono">Starting price (₹)</th>
                          <th className="p-2 font-mono">{sale?'Min Increment':'Min Decrement'} (₹)</th>
                          <th className="p-2 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {lots.map((l, idx) => (
                          <tr key={idx} className="hover:bg-slate-50">
                            <td className="p-2 font-mono text-slate-400">{idx + 1}</td>
                            <td className="p-2">
                              <input
                                type="text"
                                aria-label={`Lot ${idx+1} product`}
                                value={l.product_name}
                                onChange={(e) => handleLotChange(idx, 'product_name', e.target.value)}
                                className="w-full border border-slate-300 p-1 rounded font-semibold"
                              />
                            </td>
                            <td className="p-2">
                              <textarea aria-label={`Lot ${idx+1} specifications`} rows={2} value={l.specifications??''}
                                onChange={e=>handleLotChange(idx,'specifications',e.target.value)}
                                className="min-w-32 rounded border border-slate-300 p-1"/>
                            </td>
                            <td className="p-2">
                              <ProcurementNumberInput step="any"
                                value={l.quantity}
                                onValueChange={value => handleLotChange(idx, 'quantity', value)}
                                className="w-20 border border-slate-300 p-1 rounded font-mono font-bold"
                              />
                            </td>
                            <td className="p-2">
                              <select
                                value={l.uom || 'Nos'}
                                onChange={(e) => handleLotChange(idx, 'uom', e.target.value)}
                                className="border border-slate-300 p-1 rounded"
                              >
                                <option value="Nos">Nos</option>
                                <option value="MT">MT</option>
                                <option value="KG">KG</option>
                                <option value="Ltr">Ltr</option>
                                <option value="Lots">Lots</option>
                              </select>
                            </td>
                            <td className="p-2">
                              <ProcurementNumberInput step="any"
                                value={l.reserve_price}
                                onValueChange={value => handleLotChange(idx, 'reserve_price', value)}
                                className="w-24 border border-slate-300 p-1 rounded font-mono font-bold"
                              />
                            </td>
                            <td className="p-2">
                              <ProcurementNumberInput step="any"
                                aria-label={`Lot ${idx+1} starting price`}
                                value={l.start_price??''}
                                onValueChange={value=>handleLotChange(idx,'start_price',value)}
                                className="w-24 rounded border border-slate-300 p-1 font-mono"
                              />
                            </td>
                            <td className="p-2">
                              <ProcurementNumberInput step="any"
                                value={l.bid_decrement}
                                onValueChange={value => handleLotChange(idx, 'bid_decrement', value)}
                                className="w-20 border border-slate-300 p-1 rounded font-mono"
                              />
                            </td>
                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveLot(idx)}
                                className="text-red-500 hover:text-red-700 font-bold px-1.5 py-0.5 rounded hover:bg-red-50 cursor-pointer"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : null}
          </div>


          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={onClose} className="rounded-lg bg-slate-200 px-4 py-2 font-bold text-slate-700 hover:bg-slate-300">Close</button>
              <button type="button" disabled={saving || !pending} onClick={()=>setShowDeclineModal(true)} className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 font-bold text-red-800 disabled:opacity-50">Decline / Dismiss</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={saving || stale || !pending} onClick={()=>void handleSaveUpdates()} className="rounded-lg bg-slate-800 px-4 py-2 font-bold text-white disabled:opacity-50">Save Updates</button>
              <button type="button" disabled={saving || stale || !pending || hasEdited || workflow?.admin_reviewed || workflow?.schedule_state==='invalid'}
                onClick={()=>void handleReviewAction('review')} className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 font-bold text-blue-900 disabled:opacity-50">Complete Admin Review</button>
              <button type="button" disabled={saving || !pending || !workflow || !!conversionBlock} onClick={()=>setShowConvert(true)}
                className="rounded-lg bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-50">Convert to Scheduled Auction</button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal isOpen={showConvert} title="Convert to Scheduled Auction" variant="success"
        message={`Convert ${request?.auction_type==='forward'?'Sale':'Purchase'} specification revision ${request?.specification_version??''} and issue invitations for the approved start at ${tenderTimeLabel(request?.target_date)}?`}
        confirmText="Confirm Scheduled Conversion" isLoading={saving}
        onConfirm={()=>void handleReviewAction('convert')} onCancel={()=>setShowConvert(false)}/>

      {/* Decline Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeclineModal}
        variant="danger"
        title="Decline / Dismiss Tender Request"
        message={`Are you sure you want to decline this request (${request?.request_number || requestId})? It will be removed from your active review queue.`}
        confirmText="Decline Request"
        cancelText="Keep"
        isLoading={saving}
        onConfirm={executeDecline}
        onCancel={() => setShowDeclineModal(false)}
      />

    </>
  );
};
