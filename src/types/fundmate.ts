export type Language = 'en' | 'bn';

export type MemberRole = 'owner' | 'admin' | 'treasurer' | 'member';
export type AccountType = 'cash' | 'bank' | 'bkash' | 'nagad' | 'rocket';
export type TransactionType = 'deposit' | 'income' | 'expense' | 'transfer';
export type TransactionStatus = 'pending' | 'approved' | 'rejected';
export type RequestStatus = 'pending' | 'approved' | 'rejected';
export type LoanDirection = 'given' | 'taken';
export type LoanStatus = 'active' | 'partially_paid' | 'settled' | 'overdue';

export interface PlatformAdminStatus {
  user_id: string | null;
  is_super_admin: boolean;
  is_primary: boolean;
  role: 'super_admin' | null;
  is_active: boolean;
  granted_at: string | null;
  verified_by: 'rpc' | 'unverified';
  verification_state?: 'loading' | 'verified' | 'error';
  verification_error?: string | null;
}

export type AppTab =
  | 'dashboard'
  | 'accounts'
  | 'transactions'
  | 'businesses'
  | 'savings'
  | 'loans'
  | 'reports'
  | 'members'
  | 'admin'
  | 'notifications'
  | 'profile';

export interface Profile {
  id: string;
  full_name: string | null;
  phone: string | null;
  email?: string | null;
  avatar_url?: string | null;
  preferred_language?: Language | null;
  created_at?: string;
  updated_at?: string;
}

export interface Group {
  id: string;
  name: string;
  description: string | null;
  invite_code: string | null;
  currency: string;
  timezone: string;
  created_by: string;
  created_at: string;
}

export interface GroupMember {
  id: string;
  group_id: string;
  user_id: string;
  role: MemberRole;
  status?: 'active' | 'inactive';
  joined_at: string;
  profile?: Profile | null;
}

export interface GroupJoinRequest {
  id: string;
  group_id: string;
  user_id: string;
  message: string | null;
  status: RequestStatus;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  profile?: Profile | null;
  group?: Pick<Group, 'id' | 'name' | 'invite_code'> | null;
}

export interface Account {
  id: string;
  group_id: string;
  name: string;
  account_type: AccountType;
  account_number?: string | null;
  holder_name?: string | null;
  opening_balance?: number;
  account_number_masked?: string | null;
  institution_name?: string | null;
  balance: number;
  is_active: boolean;
  created_by?: string;
  created_at: string;
}

export interface Transaction {
  id: string;
  group_id: string;
  account_id: string;
  to_account_id?: string | null;
  business_id?: string | null;
  type: TransactionType;
  category: string;
  amount: number;
  description: string | null;
  reference_no?: string | null;
  status: TransactionStatus;
  rejection_reason?: string | null;
  transaction_date: string;
  created_by: string;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at: string;
  account?: Pick<Account, 'id' | 'name' | 'account_type'> | null;
  to_account?: Pick<Account, 'id' | 'name' | 'account_type'> | null;
  creator?: Pick<Profile, 'id' | 'full_name' | 'email'> | null;
  approver?: Pick<Profile, 'id' | 'full_name'> | null;
}

export interface Business {
  id: string;
  group_id: string;
  name: string;
  category: string | null;
  description: string | null;
  capital_allocated: number;
  status: 'active' | 'paused' | 'closed';
  created_by: string;
  created_at: string;
}

export interface BusinessTransaction {
  id: string;
  group_id: string;
  business_id: string;
  account_id?: string | null;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  description: string | null;
  status: TransactionStatus;
  transaction_date: string;
  created_by: string;
  approved_by?: string | null;
  created_at: string;
}

export interface SavingsGoal {
  id: string;
  group_id: string;
  title: string;
  target_amount: number;
  current_amount: number;
  target_date: string | null;
  linked_account_id?: string | null;
  status: 'active' | 'completed' | 'paused';
  created_by: string;
  created_at: string;
}

export interface SavingsContribution {
  id: string;
  goal_id: string;
  group_id: string;
  account_id?: string | null;
  contributor_id?: string;
  amount: number;
  contribution_date?: string | null;
  note?: string | null;
  client_request_id?: string | null;
  created_by: string;
  created_at: string;
}

export interface Loan {
  id: string;
  group_id: string;
  borrower_name: string;
  member_id?: string | null;
  direction: LoanDirection;
  principal_amount: number;
  paid_amount: number;
  due_date: string | null;
  account_id?: string | null;
  status: LoanStatus;
  notes: string | null;
  created_by: string;
  created_at: string;
}

export interface LoanPayment {
  id: string;
  loan_id: string;
  group_id?: string;
  account_id?: string | null;
  amount: number;
  payment_date?: string | null;
  note?: string | null;
  client_request_id?: string | null;
  created_by?: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  group_id?: string | null;
  title: string;
  message: string;
  type: 'approval' | 'member_request' | 'transaction' | 'loan' | 'savings' | 'system';
  is_read: boolean;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  group_id: string | null;
  user_id: string | null;
  action: string;
  details: unknown;
  created_at: string;
}

export interface PlatformOverview {
  total_users: number;
  total_groups: number;
  total_businesses: number;
  total_accounts: number;
  total_transactions: number;
  pending_transactions: number;
  pending_business_transactions: number;
  approved_volume: number;
  total_savings_goals: number;
  total_savings_amount: number;
  total_loans: number;
  active_loans: number;
  total_loan_principal: number;
  total_loan_paid: number;
  total_admins: number;
}

export interface PlatformUserRow {
  user_id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  email_confirmed: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  group_count: number;
  platform_role: string | null;
  is_primary: boolean;
  platform_admin_active: boolean;
}

export interface PlatformGroupRow {
  id: string;
  name: string;
  currency: string;
  created_by: string;
  creator_email: string | null;
  creator_name: string | null;
  created_at: string;
  member_count: number;
  account_count: number;
  tx_count: number;
  pending_tx_count: number;
}

export interface PlatformAccountRow {
  id: string;
  group_id: string;
  group_name: string | null;
  name: string;
  account_type: AccountType;
  holder_name: string | null;
  account_number: string | null;
  opening_balance: number;
  current_balance: number;
  is_active: boolean;
  control_reason: string | null;
  created_at: string;
}

export interface PlatformAdminRow {
  user_id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  is_primary: boolean;
  is_active: boolean;
  note: string | null;
  granted_at: string | null;
}

export interface PlatformFinancialActivity {
  transactions: Array<{
    id: string;
    group_id: string;
    group_name: string | null;
    account_name: string | null;
    type: TransactionType;
    amount: number;
    status: TransactionStatus;
    description: string | null;
    transaction_date: string;
    submitter_name: string | null;
    created_at: string;
  }>;
  business_transactions: Array<{
    id: string;
    group_id: string;
    group_name: string | null;
    business_name: string | null;
    type: 'income' | 'expense';
    amount: number;
    status: TransactionStatus;
    description: string | null;
    transaction_date: string;
    created_at: string;
  }>;
}

export interface PlatformActivityLogs {
  admin_activity_logs: Array<{
    id: string;
    actor_user_id: string | null;
    actor_email: string | null;
    action: string;
    target_type: string;
    target_id: string | null;
    details: unknown;
    created_at: string;
  }>;
  group_audit_logs: Array<{
    id: string;
    group_id: string | null;
    group_name: string | null;
    user_id: string | null;
    action: string;
    details: unknown;
    created_at: string;
  }>;
}

