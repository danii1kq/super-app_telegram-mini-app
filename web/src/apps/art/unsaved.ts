import { createContext, useContext, useEffect, type Dispatch, type SetStateAction } from 'react';

export const ArtDirtyContext = createContext<Dispatch<SetStateAction<boolean>>>(() => {});
export function useArtUnsaved(dirty: boolean) {
  const setDirty = useContext(ArtDirtyContext);
  useEffect(() => { setDirty(dirty); return () => setDirty(false); }, [dirty, setDirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}
