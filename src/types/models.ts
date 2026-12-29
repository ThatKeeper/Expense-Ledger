/** Formas de los datos que devuelve el núcleo. Importes en unidades menores enteras. */
export type FlowType = "income" | "expense" | "transfer";
export type Frequency = "weekly" | "semimonthly" | "monthly" | "quarterly" | "semiannual" | "annual" | "custom";
export type Unit = "day" | "week" | "month" | "year";

export interface Total {
  minor: number;
  missing: string[];
}
export interface NotificationPrefs {
  enabled: boolean;
  desktop: boolean;
  subscriptions: boolean;
  budgets: boolean;
  goals: boolean;
  recurring: boolean;
  events: boolean;
  days_before: number;
}
export interface Settings {
  primary_currency: string;
  secondary_currency: string | null;
  theme: "midnight" | "charcoal" | "light";
  date_format: "dd/mm/yyyy" | "mm/dd/yyyy" | "yyyy-mm-dd" | "d mmm yyyy";
  number_format: "comma" | "point";
  week_start: "monday" | "sunday";
  section_names: "en" | "es";
  default_period: "day" | "week" | "month" | "year";
  default_account_id: string | null;
  is_compact: boolean;
  is_animated: boolean;
  is_sidebar_collapsed: boolean;
  backup_dir: string | null;
  notifications: NotificationPrefs;
}
export interface Currency {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  is_active: boolean;
  is_used: boolean;
}
export interface Rate {
  id: string;
  base_currency: string;
  quote_currency: string;
  rate: string;
  effective_date: string;
}
export interface Account {
  id: string;
  name: string;
  type: "cash" | "bank" | "card" | "savings" | "other";
  custom_type: string | null;
  currency: string;
  initial_balance_minor: number;
  balance_minor: number;
  scheduled_minor: number;
  converted_minor: number | null;
  transaction_count: number;
  color: string;
  icon: string;
  is_active: boolean;
}
export interface Category {
  id: string;
  name: string;
  kind: "income" | "expense";
  color: string;
  icon: string;
  use_count: number;
}
export interface Transaction {
  id: string;
  type: FlowType;
  description: string;
  amount_minor: number;
  currency: string;
  converted_minor: number | null;
  account_id: string;
  account_name: string;
  account_color: string;
  to_account_id: string | null;
  to_account_name: string | null;
  to_amount_minor: number | null;
  to_currency: string | null;
  original_amount_minor: number | null;
  original_currency: string | null;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  category_icon: string | null;
  date: string;
  payment_method: string;
  notes: string | null;
  source: "manual" | "subscription" | "recurring" | "import";
  subscription_id: string | null;
  subscription_name: string | null;
  payment_id: string | null;
  payment_due_date: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}
export interface TransactionPage {
  items: Transaction[];
  count: number;
  page_size: number;
  currency: string;
  income: Total;
  expense: Total;
}
export type WeekendRule = "none" | "before" | "after";
interface Scheduled {
  frequency: Frequency;
  interval_count: number;
  interval_unit: Unit;
}
export interface RecurringRule extends Scheduled {
  id: string;
  type: FlowType;
  description: string;
  amount_minor: number;
  currency: string;
  account_id: string;
  account_name: string;
  to_account_id: string | null;
  to_account_name: string | null;
  to_amount_minor: number | null;
  to_currency: string | null;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  category_icon: string | null;
  payment_method: string | null;
  notes: string | null;
  next_date: string;
  /** Días del mes elegidos, «15,31»; el 31 es el último día. */
  pay_days: string | null;
  weekend_rule: WeekendRule;
  end_date: string | null;
  is_auto: boolean;
  is_due: boolean;
  status: "active" | "paused" | "finished";
}
export type SubscriptionStatus = "active" | "paused" | "cancelled" | "expired";
export interface Subscription extends Scheduled {
  id: string;
  name: string;
  description: string | null;
  provider: string | null;
  price_minor: number;
  currency: string;
  start_date: string;
  next_due_date: string;
  category_id: string | null;
  category_name: string | null;
  account_id: string;
  account_name: string;
  account_currency: string;
  status: Exclude<SubscriptionStatus, "expired">;
  effective_status: SubscriptionStatus;
  notes: string | null;
  url: string | null;
  color: string;
  icon: string;
  payment_count: number;
  last_paid: string | null;
  pending_cycles: number;
  monthly_minor: number;
  annual_minor: number;
  monthly_converted_minor: number | null;
  annual_converted_minor: number | null;
  payments?: Payment[];
}
export interface Payment {
  id: string;
  subscription_id: string;
  subscription_name: string;
  color: string;
  icon: string;
  due_date: string;
  paid_date: string | null;
  amount_minor: number;
  currency: string;
  account_id: string | null;
  account_name: string | null;
  account_currency: string | null;
  account_amount_minor: number | null;
  status: "completed" | "skipped" | "voided";
  transaction_id: string | null;
  notes: string | null;
}
export interface Slice {
  id: string | null;
  name: string;
  color: string;
  icon?: string;
  minor: number;
  count?: number;
  percent?: number;
}
export interface SubscriptionsDashboard {
  currency: string;
  active_count: number;
  paused_count: number;
  monthly: Total;
  annual: Total;
  pending_count: number;
  expired: Subscription[];
  upcoming: Subscription[];
  by_category: Slice[];
  top: Slice[];
  history: { month: string; minor: number }[];
  recent: Payment[];
  paid: Total;
  paid_previous: Total;
}
export interface Budget {
  id: string;
  category_id: string;
  category_name: string;
  category_color: string;
  category_icon: string;
  period: "weekly" | "monthly" | "yearly" | "custom";
  amount_minor: number;
  currency: string;
  start_date: string | null;
  end_date: string | null;
  alert_threshold: number;
  is_alert: boolean;
  window_from: string;
  window_to: string;
  spent_minor: number;
  remaining_minor: number;
  percent: number;
  state: "ok" | "warning" | "over";
  missing: string[];
}
export interface Contribution {
  id: string;
  kind: "deposit" | "withdrawal";
  amount_minor: number;
  date: string;
  notes: string | null;
}
export interface Goal {
  id: string;
  name: string;
  description: string | null;
  target_minor: number;
  saved_minor: number;
  percent: number;
  is_reached: boolean;
  is_archived: boolean;
  currency: string;
  deadline: string | null;
  color: string;
  icon: string;
  contributions?: Contribution[];
}
export interface CalendarItem {
  date: string;
  kind: "subscription" | "payment" | "recurring" | "goal" | "event";
  status: "overdue" | "pending" | "upcoming" | "paused" | "completed" | "skipped";
  title: string;
  amount_minor: number | null;
  currency: string | null;
  ref_id: string;
  color?: string;
  icon?: string;
  flow?: FlowType;
  notes?: string | null;
  is_done?: boolean;
  is_actionable: boolean;
}
export interface Notice {
  key: string;
  level: "critical" | "warning" | "good" | "info";
  date: string;
  title: string;
  body: string;
  route: string;
  is_read: boolean;
}
export interface SeriesPoint {
  from: string;
  to: string;
  income: number;
  expense: number;
  balance: number | null;
}
interface FlowSummary {
  income: Total;
  expense: Total;
  net: Total;
}
export interface Overview {
  currency: string;
  previous_from: string;
  previous_to: string;
  balance: { total: Total; secondary: { currency: string; total: Total } | null; by_currency: { currency: string; minor: number }[] };
  current: FlowSummary;
  previous: FlowSummary;
  by_category: Slice[];
  series: { unit: "day" | "month" | "year"; points: SeriesPoint[] };
  recent: Transaction[];
  upcoming: CalendarItem[];
  budgets: Budget[];
}
export interface CategoryStats {
  currency: string;
  total: Total;
  count: number;
  average_minor: number;
  max_minor: number;
  series: { month: string; minor: number }[];
}
export type Cell =
  | { t: "text"; v: string }
  | { t: "date"; v: string }
  | { t: "int"; v: number }
  | { t: "percent"; v: number }
  | { t: "money"; v: { minor: number; currency: string } }
  | { t: "empty" };
export interface Report {
  kind: string;
  title: string;
  from: string;
  to: string;
  currency: string;
  kpis: { label: string; value: Cell }[];
  series: { shape: "bars" | "line" | "ranking"; keys: { label: string; tone: "income" | "expense" | "info" }[]; labels: string[]; values: number[][] } | null;
  tables: { title: string; columns: string[]; rows: Cell[][] }[];
  notes: string[];
}
export interface Backup {
  name: string;
  size: number;
  created_at: string;
  is_auto: boolean;
}
export interface AppInfo {
  version: string;
  schema_version: number;
  data_dir: string;
  backup_dir: string;
  today: string;
}
export interface SearchHit {
  kind: "transaction" | "subscription" | "account" | "category" | "goal" | "event";
  id: string;
  title: string;
  subtitle: string | null;
  date: string | null;
  amount_minor: number | null;
  currency: string | null;
  flow: FlowType | null;
}
export interface DemoStatus {
  is_loaded: boolean;
  can_load: boolean;
  added_transactions: number;
}
export type SyncChoice = "merge" | "keep_local" | "keep_remote";
export interface SyncStatus {
  is_connected: boolean;
  repo: string;
  device: string;
  auto: boolean;
  last_sync: string | null;
  last_error: string | null;
}
interface SyncSummary {
  accounts: number;
  transactions: number;
  subscriptions: number;
}
export type SyncResult =
  | { state: "synced"; received: number; sent: number; conflicts: number; duplicates: number }
  | { state: "choose"; local: SyncSummary; remote: SyncSummary };
