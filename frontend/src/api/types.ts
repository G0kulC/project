export type Role = 'owner' | 'admin' | 'developer' | 'viewer';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  totp_enabled: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: 'active' | 'suspended';
  kyc_status: 'pending' | 'approved' | 'rejected';
  live_enabled: boolean;
  created_at: string;
}

export interface Me {
  user: User;
  tenant: Tenant;
}

export interface Session extends Me {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
}

export interface MfaRequired {
  mfa_required: true;
  mfa_token: string;
}

export interface TotpSetup {
  secret: string;
  otpauth_uri: string;
}

// --- Platform super admin ---------------------------------------------------

export interface Admin {
  id: string;
  email: string;
  name: string;
  last_login_at: string | null;
}

export interface AdminSession {
  access_token: string;
  token_type: 'bearer';
  expires_in: number;
  admin: Admin;
}

export interface PlatformStats {
  tenants: number;
  active_tenants: number;
  suspended_tenants: number;
  kyc_pending: number;
  live_tenants: number;
  users: number;
}

export interface TenantAdmin extends Tenant {
  user_count: number;
  updated_at: string | null;
}

export interface AuditEntry {
  id: string;
  actor_type: string;
  action: string;
  details: {
    admin_email?: string;
    changes?: Record<string, { from: unknown; to: unknown }>;
  };
  ip: string | null;
  created_at: string;
}

export interface TenantDetail {
  tenant: TenantAdmin;
  users: User[];
  audit: AuditEntry[];
}

export type TenantPatch = Partial<Pick<Tenant, 'status' | 'kyc_status' | 'live_enabled' | 'plan'>>;

export interface PlatformUser extends User {
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
}

// --- Bookings (masked sessions) ----------------------------------------------

export type BookingRole = 'customer' | 'driver';

export interface Booking {
  id: string;
  booking_ref: string | null;
  status: 'active' | 'closed' | 'expired';
  masked_number: string;
  participants: { role: BookingRole; phone_last4: string }[];
  expires_at: string;
  created_at: string;
  closed_at: string | null;
}

export interface SimulatedCall {
  connected: boolean;
  caller_role: BookingRole;
  callee_role: BookingRole | null;
  masked_number: string;
  callee_last4: string | null;
  message: string;
}

export interface VirtualNumber {
  id: string;
  e164: string;
  provider: string;
  label: string | null;
  status: 'active' | 'disabled';
  created_at: string;
}
