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
