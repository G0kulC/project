import { createContext } from 'react';

export type Mode = 'test' | 'live';

export interface ModeValue {
  mode: Mode;
  setMode: (mode: Mode) => void;
}

export const ModeContext = createContext<ModeValue | null>(null);
