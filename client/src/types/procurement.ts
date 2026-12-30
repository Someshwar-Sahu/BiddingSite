export interface Lot {
  id?: string;
  lot_number?: number;
  product_name: string;
  category?: string;
  quantity: number;
  uom: string;
  start_price?: number;
  reserve_price: number;
  bid_decrement: number;
  specifications?: string;
  current_lowest_bid?: number | null;
  current_l1_vendor_id?: string | null;
}

export type AuctionType = 'reverse' | 'forward';

export interface TenderRequest {
  auction_type: AuctionType;
  can_modify?: boolean;
  responsible_name?: string | null;
  id: string;
  request_number: string;
  title: string;
  category: string;
  company_name: string;
  contact_person: string;
  email: string;
  phone: string;
  target_date?: string;
  duration_minutes: number;
  delivery_location: string;
  special_terms: string;
  payment_terms?: string | null;
  delivery_timeline?: string | null;
  compliance_requirements?: string | null;
  special_instructions?: string | null;
  instructions_explicit?: number;
  converted_auction_id?: string | null;
  lots: Lot[];
  suggested_vendors: any[];
  status: 'pending_review' | 'approved' | 'rejected';
  rejection_reason?: string;
  admin_revised?: number;
  admin_revised_at?: string;
  customer_approved?: number;
  customer_approved_at?: string;
  specification_version: number;
  workflow?: {
    buyer_approved: boolean;
    admin_reviewed: boolean;
    schedule_state: 'invalid' | 'expired' | 'future';
    conversion_block: string | null;
    approved_end: string | null;
    changed_fields: string[];
  };
  created_at?: string;
}

export interface Auction {
  auction_type: AuctionType;
  source_id?:string|null;
  repeat_kind?:'duplicate'|'reauction'|null;
  can_amend?: boolean;
  reschedule_required?: number;
  review_interruption?: number;
  responsible_name?: string | null;
  id: string;
  title: string;
  customer_org_id: string;
  customer_name?: string;
  scheduled_start: string;
  scheduled_end: string;
  duration_minutes: number;
  anti_sniping_minutes: number;
  extension_step_minutes: number;
  max_buffer_minutes: number;
  current_end: string;
  status: 'scheduled' | 'live' | 'extended' | 'ended' | 'cancelled';
  category?: string;
  delivery_location?: string;
  special_instructions?: string;
  lot_count?: number;
  lots?: Lot[];
  totalReserve?: number;
  observerUrl?: string;
}

export interface Facility {
  id: string;
  facility_name: string;
  city: string;
  state: string;
  address?: string;
}

export interface Vendor {
  id: string;
  company_name: string;
  contact_person?: string;
  email: string;
  phone?: string;
  status?: string;
  gstin?: string;
  pan?: string;
  assigned_companies?: string;
}

export interface AmendmentChange {
  key: string;
  label: string;
  before: string | number | null;
  proposed: string | number | null;
  kind?: 'time' | 'minutes' | 'money';
}

export interface Amendment {
  auction_type?: AuctionType;
  id: string;
  auction_id: string;
  auction_title?: string;
  customer_org_id: string;
  customer_org_name?: string;
  amendment_type: 'reschedule' | 'quantity_ceiling' | 'delivery_terms' | 'comprehensive' | 'general';
  reason: string;
  status: 'pending_review' | 'approved' | 'rejected';
  admin_notes?: string;
  created_at: string;
  decided_at?: string;
  requested_by_name?: string;
  summary: string[];
  requested_changes: AmendmentChange[];
  applied_changes?: AmendmentChange[] | null;
  has_original: boolean;
  review?: { changes: AmendmentChange[]; live: boolean; token: string | null; blocked: string | null };
}

export interface Organization {
  id: string;
  name: string;
  contact_person?: string;
  gstin?: string;
  email: string;
  phone?: string;
}

export interface NotificationItem {
  id: string;
  recipient_role: 'admin' | 'customer' | 'all';
  recipient_org_id?: string;
  title: string;
  message: string;
  type: string;
  target_url?: string;
  is_read: number;
  created_at: string;
}
