import { useContext } from 'react';
import { ModeContext, type ModeValue } from '@/lib/mode-context';

/** Test/live toggle. Live is only usable when the workspace has `live_enabled`. */
export function useMode(liveEnabled: boolean): ModeValue {
  const value = useContext(ModeContext);
  if (!value) throw new Error('useMode must be used inside <ModeProvider>');
  return liveEnabled ? value : { ...value, mode: 'test' };
}
