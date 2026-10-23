import { useMemo, useState, type ReactNode } from 'react';
import { ModeContext, type Mode, type ModeValue } from './mode-context';

const STORAGE_KEY = 'maskline.mode';

function readStoredMode(): Mode {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'live' ? 'live' : 'test';
  } catch {
    return 'test';
  }
}

export function ModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<Mode>(readStoredMode);
  const value = useMemo<ModeValue>(
    () => ({
      mode,
      setMode: (next) => {
        setModeState(next);
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Storage can be unavailable (private mode); the toggle still works in memory.
        }
      },
    }),
    [mode],
  );
  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;
}
