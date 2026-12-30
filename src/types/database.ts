export type UserRole = "super_admin" | "admin" | "resident";
export type OwnershipMode = "owner_occupied" | "tenant_with_active_owner" | "tenant_only";
export type MemberRole = "owner" | "tenant";

export type MaintenanceStatus =
  | "new"
  | "in_review"
  | "in_progress"
  | "resolved"
  | "cancelled";

export type PaymentStatus = "pending" | "partial" | "paid" | "overdue" | "cancelled";
export type TransactionStatus = "pending" | "approved" | "rejected";

// by_group: solo al emitir (grupos de prorrateo, migration 047); no es modo por defecto del condominio.
export type FeeMode = "flat" | "divide_total" | "by_aliquot" | "by_type" | "manual" | "by_group";
export type InvoiceKind = "monthly" | "extraordinary" | "opening" | "interest";
export type BankAccountKind =
  | "transfer"
  | "mobile_payment"
  | "zelle"
  | "paypal"
  | "binance"
  | "other";

export interface BankAccount {
  id: string;
  label: string;
  kind: BankAccountKind;
  currency: string;
  bank_name: string;
  account_number: string;
  account_type?: "corriente" | "ahorro" | null;
  holder_name: string;
  holder_id?: string;
  extra?: string;
  instructions?: string;
  active: boolean;
  sort_order: number;
}

export interface Organization {
  id: string;
  name: string;
  address: string;
  city: string;
  country: string;
  currency: string;
  timezone: string;
  logo_url: string | null;
  logo_dark_url?: string | null;
  logo_compact_url?: string | null;
  invite_code: string | null;
  is_active: boolean;
  tenant_can_vote: boolean;
  tenant_can_see_delinquents: boolean;
  tenant_can_reserve: boolean;
  fee_mode: FeeMode;
  fee_base_amount: number | null;
  bank_accounts: BankAccount[];
  late_fee_pct: number | null;
  // Contacto y notas para el conserje (migration 042). NULL = sin cargar.
  contact_phone: string | null;
  contact_email: string | null;
  office_hours: string | null;
  concierge_notes: string | null;
  // Fondo de reserva (migration 058). NULL = sin definir.
  reserve_fund_pct?: number | null;
  reserve_fund_acta?: string | null;
  // Fondo de contingencia (migration 070). NULL = sin definir.
  contingency_fund_pct?: number | null;
  contingency_fund_acta?: string | null;
  /** Si los inquilinos ven las consultas y asambleas (migration 069). */
  tenant_can_see_decisions?: boolean;
  /** Quién ve el censo documental (migration 071). */
  censo_visible?: "administracion" | "propio" | "todos";
  created_at: string;
}

export interface FeeTypeAmount {
  id: string;
  organization_id: string;
  unit_type: string;
  amount: number;
  created_at: string;
  updated_at: string;
}

export interface FeeBreakdownItem {
  id: string;
  organization_id: string;
  concept: string;
  amount: number;
  is_active: boolean;
  created_at: string;
}

export interface Unit {
  id: string;
  organization_id: string;
  unit_number: string;
  floor: number | null;
  block: string | null;
  type: string;
  area_sqm: number | null;
  /** NULL = sin configurar. 0 = exenta por decisión. Ver migration 034. */
  aliquot: number | null;
  ownership_mode: OwnershipMode;
  created_at: string;
}

export interface TenantPermissions {
  can_see_fee?: boolean;
  can_pay_fee?: boolean;
}

export interface UnitMember {
  id: string;
  unit_id: string;
  profile_id: string;
  role: MemberRole;
  active: boolean;
  permissions: TenantPermissions;
  joined_at: string;
  removed_at: string | null;
  created_at: string;
}

export interface UnitAccessCode {
  id: string;
  code: string;
  unit_id: string;
  assigned_role: MemberRole;
  created_by: string;
  used_by: string | null;
  used_at: string | null;
  revoked_at: string | null;
  expires_at: string;
  created_at: string;
}

export interface UnitInvitation {
  id: string;
  unit_id: string;
  email: string;
  assigned_role: MemberRole;
  invited_by: string;
  permissions: TenantPermissions;
  accepted_at: string | null;
  accepted_by: string | null;
  expires_at: string;
  created_at: string;
}

export interface AdminInvitation {
  id: string;
  organization_id: string;
  email: string;
  invited_by: string;
  accepted_at: string | null;
  accepted_by: string | null;
  created_at: string;
}

export interface AuthEvent {
  id: string;
  organization_id: string | null;
  actor_id: string | null;
  target_email: string | null;
  event: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  role: UserRole;
  organization_id: string | null;
  /** Condiciones de uso aceptadas (migration 061). */
  terms_version?: string | null;
  terms_accepted_at?: string | null;
  /** Función dentro de la administración (migration 069). Solo con role = admin. */
  admin_funcion?: "administradora" | "junta" | "asistente" | "contador" | null;
  created_at: string;
}

export interface Invoice {
  id: string;
  organization_id: string;
  unit_id: string;
  amount: number;
  currency: string;
  description: string;
  due_date: string;
  status: PaymentStatus;
  kind: InvoiceKind;
  exchange_rate: number | null;
  amount_bs: number | null;
  created_at: string;
  /** Correlativo por condominio (migration 052). null en saldos de apertura. */
  receipt_number?: number | null;
  /** Lo abonado con pagos aprobados; lo mantiene la base. */
  paid_amount?: number;
  /** Parte del monto que va al fondo de reserva (migration 058). */
  reserve_amount?: number;
  /** Parte del monto que va al fondo de contingencia (migration 070). */
  contingency_amount?: number;
}

export interface Transaction {
  id: string;
  invoice_id: string;
  amount: number;
  currency: string;
  payment_method: string;
  reference: string | null;
  receipt_url: string | null;
  paid_by: string | null;
  paid_at: string;
  status: TransactionStatus;
  amount_bs: number | null;
  currency_paid: string;
  payment_group_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface MaintenanceRequest {
  id: string;
  organization_id: string;
  unit_id: string | null;
  common_area_id: string | null;
  reported_by: string;
  title: string;
  description: string;
  category: string;
  priority: "low" | "medium" | "high" | "urgent";
  status: MaintenanceStatus;
  photo_urls: string[];
  assigned_to: string | null;
  resolved_at: string | null;
  created_at: string;
}

export interface CommonArea {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  capacity: number | null;
  rules: string | null;
  is_active: boolean;
  created_at: string;
  // Políticas de uso (migration 026). NULL = sin límite.
  max_reservations_per_week: number | null;
  max_duration_hours: number | null;
  min_advance_hours: number;
  max_advance_days: number | null;
  // Espera entre reservas y grupo compartido (migration 079).
  cooldown_days?: number | null;
  policy_group?: string | null;
}

export type PassStatus = "active" | "used" | "expired" | "cancelled";

// ── Finance (E5) ─────────────────────────────────────────

export interface ExpenseCategory {
  id: string;
  organization_id: string;
  code: string;
  label: string;
  icon: string | null;
  is_system: boolean;
  position: number;
  is_active: boolean;
  created_at: string;
}

/** Cuenta de gasto: el segundo nivel, entre la categoría y la cuenta contable. */
export interface ExpenseAccount {
  id: string;
  organization_id: string;
  category_id: string;
  code: string;
  label: string;
  ledger_code: string | null;
  ledger_name: string | null;
  position: number;
  is_active: boolean;
}

export interface Vendor {
  id: string;
  organization_id: string;
  name: string;
  rif: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  notes: string | null;
  active: boolean;
  created_at: string;
}

export interface ExpenseRecord {
  id: string;
  organization_id: string;
  category_id: string;
  vendor_id: string | null;
  description: string;
  amount: number;
  currency: string;
  receipt_url: string | null;
  expense_date: string;
  recorded_by: string | null;
  voided_at: string | null;
  voided_reason: string | null;
  /** Centro de costo (migration 057). */
  cost_center_id?: string | null;
  /** Pagado con el fondo de reserva, con el acta que lo aprueba (migration 058). */
  paid_from_reserve?: boolean;
  reserve_acta?: string | null;
  /** De cuál fondo, cuando paid_from_reserve (migration 070). */
  fund?: "reserva" | "contingencia";
  /** Cómo entra al libro y cuánto ISLR se retuvo, en la moneda del gasto (migration 066). */
  tipo_contable?: "gasto" | "provision" | "pago_provision" | "entero_retencion";
  retencion_islr?: number;
  created_at: string;
}

export interface CostCenter {
  id: string;
  organization_id: string;
  name: string;
  active: boolean;
  position: number;
  created_at: string;
}

export type BudgetStatus = "draft" | "approved" | "archived";

export interface OrgBudget {
  id: string;
  organization_id: string;
  year: number;
  status: BudgetStatus;
  approved_at: string | null;
  approved_by_decision_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface OrgBudgetItem {
  id: string;
  budget_id: string;
  category_id: string;
  monthly_amount: number;
  monthly_overrides: Record<string, number> | null;
  notes: string | null;
}

// ── Decisions (E3) ─────────────────────────────────────────

export type DecisionKind = "quick_poll" | "formal_assembly";
export type DecisionStatus = "draft" | "open" | "closed" | "cancelled";

export interface Decision {
  id: string;
  organization_id: string;
  created_by: string;
  kind: DecisionKind;
  title: string;
  description: string | null;
  status: DecisionStatus;
  weighted_by_aliquot: boolean;
  quorum_pct: number | null;
  scheduled_at: string | null;
  closes_at: string | null;
  created_at: string;
}

export interface DecisionQuestion {
  id: string;
  decision_id: string;
  question: string;
  options: string[];
  position: number;
}

export interface DecisionResponse {
  id: string;
  question_id: string;
  voter_id: string;
  selected_option: string;
  weight: number;
  created_at: string;
}

export type VisitorKind =
  | "guest"
  | "family"
  | "delivery"
  | "rideshare"
  | "service"
  | "moving"
  | "other";

export interface AccessPass {
  id: string;
  organization_id: string;
  created_by: string;
  visitor_name: string;
  visitor_id_number: string | null;
  qr_code: string;
  unit_id: string | null;
  visitor_kind: VisitorKind;
  vehicle_plate: string | null;
  status: PassStatus;
  valid_from: string;
  valid_until: string;
  used_at: string | null;
  created_at: string;
}

export interface AccessLog {
  id: string;
  pass_id: string;
  scanned_at: string;
  action: "granted" | "denied";
  notes: string | null;
}

export interface Announcement {
  id: string;
  organization_id: string;
  author_id: string;
  title: string;
  content: string;
  priority: "normal" | "important" | "urgent";
  target_audience: "all" | "owners" | "tenants" | "specific_block";
  target_block: string | null;
  photo_urls: string[];
  published_at: string;
  created_at: string;
}
