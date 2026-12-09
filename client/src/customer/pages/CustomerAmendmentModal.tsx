import React, { useId, useState } from 'react';
import { Auction, Facility } from '../../types/procurement';

interface Props {
  auction: Auction;
  facilities: Facility[];
  onClose: () => void;
  onSuccess: () => void;
}

export const CustomerAmendmentModal: React.FC<Props> = ({ auction, facilities, onClose, onSuccess }) => {
  const id=useId();
  const field='block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500';
  const [amendmentType, setAmendmentType] = useState<'reschedule' | 'quantity_ceiling' | 'delivery_terms' | 'comprehensive'>('reschedule');
  const [reason, setReason] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newDuration, setNewDuration] = useState(auction.duration_minutes == null ? '' : String(auction.duration_minutes));
  const [facilitySelect, setFacilitySelect] = useState('current');
  const [customLocation, setCustomLocation] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState(auction.special_instructions || '');
  const [lotUpdates, setLotUpdates] = useState<{ [id: string]: { quantity?: number; reserve_price?: number } }>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLotChange = (lotId: string, field: 'quantity' | 'reserve_price', val: number) => {
    setLotUpdates((prev) => ({
      ...prev,
      [lotId]: {
        ...(prev[lotId] || {}),
        [field]: val,
      },
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('Please provide a business justification for this amendment request.');
      return;
    }

    const details: any = {};
    const includeReschedule = amendmentType === 'reschedule' || amendmentType === 'comprehensive';
    const includeQuantity = amendmentType === 'quantity_ceiling' || amendmentType === 'comprehensive';
    const includeDelivery = amendmentType === 'delivery_terms' || amendmentType === 'comprehensive';

    if (includeReschedule) {
      if (newStart) {
        const proposedStart = new Date(newStart);
        if (!Number.isFinite(proposedStart.getTime()) || proposedStart.getTime() <= Date.now()) {
          setError('Choose a proposed start date and time in the future.');
          return;
        }
        details.new_scheduled_start = proposedStart.toISOString();
      }
      if (newDuration !== '') {
        const minutes = Number(newDuration);
        if (!Number.isFinite(minutes) || minutes <= 0) {
          setError('Enter a positive duration, or leave it blank to keep the current duration.');
          return;
        }
        details.duration_minutes = minutes;
      }
    }

    if (includeQuantity) {
      const lotsPayload: any[] = [];
      (auction.lots || []).forEach((lot) => {
        if (!lot.id) return;
        const u = lotUpdates[lot.id];
        if (u && (u.quantity != null || u.reserve_price != null)) {
          lotsPayload.push({
            id: lot.id,
            quantity: u.quantity != null ? u.quantity : lot.quantity,
            reserve_price: u.reserve_price != null ? u.reserve_price : lot.reserve_price,
          });
        }
      });
      if (lotsPayload.length > 0) details.lots = lotsPayload;
    }

    if (includeDelivery) {
      if (facilitySelect === 'custom') {
        details.delivery_location = customLocation.trim();
      } else if (facilitySelect && facilitySelect !== 'current') {
        details.delivery_location = facilitySelect;
      }
      details.special_instructions = specialInstructions.trim();
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/customer/auctions/${auction.id}/amendments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amendment_type: amendmentType,
          details,
          reason: reason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit amendment request');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const isReschedule = amendmentType === 'reschedule' || amendmentType === 'comprehensive';
  const isQuantity = amendmentType === 'quantity_ceiling' || amendmentType === 'comprehensive';
  const isDelivery = amendmentType === 'delivery_terms' || amendmentType === 'comprehensive';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-sm shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <span className="break-all font-mono text-xs font-bold text-blue-700">{auction.id}</span>
            <h3 id={`${id}-title`} className="font-bold text-slate-900">Request Tender Parameter Amendment</h3>
          </div>
          <button
            type="button"
            aria-label="Close amendment request"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 font-bold p-1 text-base rounded hover:bg-slate-200 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-800">
              {error}
            </div>
          )}

          <div className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-blue-950">
            <p className="text-xs leading-relaxed">
              NexTrade Operations reviews your request. After approval, authorized vendors receive the updated terms and link reminders.
            </p>
          </div>

          <div>
            <label htmlFor={`${id}-category`} className="mb-1 block font-semibold text-slate-800">Amendment category</label>
            <select
              id={`${id}-category`}
              value={amendmentType}
              onChange={(e) => setAmendmentType(e.target.value as any)}
              className={field}
            >
              <option value="reschedule">Reschedule Date & Auction Duration</option>
              <option value="quantity_ceiling">Quantity & Reserve Price Ceilings</option>
              <option value="delivery_terms">Delivery Site & Special Commercial Terms</option>
              <option value="comprehensive">Comprehensive Revision (All Parameters)</option>
            </select>
          </div>

          {/* Section: Reschedule */}
          {isReschedule && (
            <fieldset className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
              <legend className="px-1 font-bold text-slate-900">Proposed schedule</legend>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor={`${id}-start`} className="mb-1 block text-xs font-semibold text-slate-700">Proposed start date and time</label>
                  <input
                    id={`${id}-start`}
                    type="datetime-local"
                    value={newStart}
                    onChange={(e) => setNewStart(e.target.value)}
                    className={field}
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor={`${id}-duration`} className="mb-1 block text-xs font-semibold text-slate-700">Duration (minutes)</label>
                  <input
                    id={`${id}-duration`}
                    type="number"
                    min="15"
                    max="240"
                    placeholder="Keep current duration"
                    value={newDuration}
                    onChange={(e) => setNewDuration(e.target.value)}
                    className={`${field} tabular-nums`}
                  />
                </div>
              </div>
            </fieldset>
          )}

          {/* Section: Quantities & Ceilings */}
          {isQuantity && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <h4 className="font-bold text-slate-800">2. Adjust Lots & Reserve Ceilings</h4>
              <div className="overflow-x-auto border border-slate-200 rounded-lg bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 font-bold text-slate-700 border-b">
                    <tr>
                      <th className="p-2">Item</th>
                      <th className="p-2">Current Qty</th>
                      <th className="p-2">New Qty</th>
                      <th className="p-2">Current Reserve</th>
                      <th className="p-2">New Reserve (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(auction.lots || []).map((l, idx) => (
                      <tr key={l.id || idx}>
                        <td className="p-2 font-medium">{l.product_name}</td>
                        <td className="p-2 text-slate-500">{l.quantity} {l.uom}</td>
                        <td className="p-2">
                          <input
                            type="number"
                            placeholder={String(l.quantity)}
                            onChange={(e) => l.id && handleLotChange(l.id, 'quantity', Number(e.target.value))}
                            className="w-20 border border-slate-300 p-1 rounded font-mono"
                          />
                        </td>
                        <td className="p-2 text-slate-500 font-mono">₹{l.reserve_price}</td>
                        <td className="p-2">
                          <input
                            type="number"
                            placeholder={String(l.reserve_price)}
                            onChange={(e) => l.id && handleLotChange(l.id, 'reserve_price', Number(e.target.value))}
                            className="w-24 border border-slate-300 p-1 rounded font-mono font-bold"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Section: Delivery Terms */}
          {isDelivery && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <h4 className="font-bold text-slate-800">3. Delivery Destination & Terms</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-600 block mb-1">Select Delivery Facility</label>
                  <select
                    value={facilitySelect}
                    onChange={(e) => setFacilitySelect(e.target.value)}
                    className="w-full border border-slate-300 p-2 rounded-lg bg-white"
                  >
                    <option value="current">Keep Current ({auction.delivery_location || 'Corporate Site'})</option>
                    {facilities.map((f) => (
                      <option key={f.id} value={`${f.facility_name}, ${f.city} (${f.state})`}>
                        {f.facility_name} — {f.city}
                      </option>
                    ))}
                    <option value="custom">Enter Custom Delivery Site...</option>
                  </select>
                </div>
                {facilitySelect === 'custom' && (
                  <div>
                    <label className="font-semibold text-slate-600 block mb-1">Custom Delivery Location</label>
                    <input
                      type="text"
                      placeholder="e.g. Warehouse 4, Manesar"
                      value={customLocation}
                      onChange={(e) => setCustomLocation(e.target.value)}
                      className="w-full border border-slate-300 p-2 rounded-lg"
                    />
                  </div>
                )}
              </div>
              <div>
                <label className="font-semibold text-slate-600 block mb-1">Updated Instructions / Commercial Terms</label>
                <input
                  type="text"
                  placeholder="e.g. 100% within 15 days of dispatch"
                  value={specialInstructions}
                  onChange={(e) => setSpecialInstructions(e.target.value)}
                  className="w-full border border-slate-300 p-2 rounded-lg"
                />
              </div>
            </div>
          )}

          {/* Business Justification */}
          <div>
            <label htmlFor={`${id}-reason`} className="mb-1 block font-semibold text-slate-800">Business justification (required)</label>
            <textarea
              id={`${id}-reason`}
              required
              rows={3}
              placeholder="Provide context for NexTrade Desk (e.g. Supplier request for delayed delivery, demand surge requiring higher quantity)..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={`${field} resize-y`}
            ></textarea>
          </div>
          </div>

          {/* Footer Actions */}
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-800 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-5 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Amendment Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

