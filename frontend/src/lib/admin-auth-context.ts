import { createContext } from 'react';
import type { Admin, AdminSession } from '@/api/types';

export type AdminAuthState =
  { status: 'loading' } | { status: 'anonymous' } | { status: 'authenticated'; admin: Admin };

export interface AdminAuthValue {
  state: AdminAuthState;
  establish: (session: AdminSession) => void;
  signOut: () => Promise<void>;
}

export const AdminAuthContext = createContext<AdminAuthValue | null>(null);
