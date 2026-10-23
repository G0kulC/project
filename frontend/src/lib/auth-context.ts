import { createContext } from 'react';
import type { Session, Tenant, User } from '@/api/types';

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; user: User; tenant: Tenant };

export interface AuthValue {
  state: AuthState;
  /** Store a session returned by signup / login / refresh. */
  establish: (session: Session) => void;
  /** Re-read the current user and workspace (after 2FA or rename changes). */
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthValue | null>(null);
