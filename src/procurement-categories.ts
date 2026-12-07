/** Shared public default categories. Customer custom options remain organization-private in SQLite. */
export const STANDARD_PROCUREMENT_CATEGORIES = [
  'Packaging & Pallets', 'Petrochemicals & Solvents', 'Raw Materials & Minerals',
  'Metals & Disposal Scrap', 'Freight & Logistics', 'General Enterprise Procurement',
  'Electrical Equipment', 'Mechanical Components', 'Civil & Construction Materials',
  'Industrial Machinery', 'Fuel & Energy', 'IT Hardware & Networking',
  'Safety & PPE', 'Maintenance & MRO', 'Laboratory & Testing Materials',
  'Chemical & Process Consumables', 'Industrial Services', 'Office & Facilities Supplies',
  'Transport & Warehousing', 'Other Industrial Procurement',
] as const;
