import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

interface Level3Entry {
  id: string;
  onClose: () => void;
}

interface NavigationBackContextValue {
  hasLevel3Detail: boolean;
  registerLevel3: (id: string, onClose: () => void) => () => void;
  closeTopLevel3: () => boolean;
}

const NavigationBackContext = createContext<NavigationBackContextValue>({
  hasLevel3Detail: false,
  registerLevel3: () => () => {},
  closeTopLevel3: () => false,
});

export const NavigationBackProvider: React.FC<{
  externalModalOpen?: boolean;
  onCloseExternalModal?: () => void;
  children: React.ReactNode;
}> = ({ externalModalOpen = false, onCloseExternalModal, children }) => {
  const [entries, setEntries] = useState<Level3Entry[]>([]);
  const entriesRef = useRef<Level3Entry[]>([]);
  entriesRef.current = entries;

  const externalOpenRef = useRef(externalModalOpen);
  externalOpenRef.current = externalModalOpen;
  const externalCloseRef = useRef(onCloseExternalModal);
  externalCloseRef.current = onCloseExternalModal;

  const registerLevel3 = useCallback((id: string, onClose: () => void) => {
    setEntries((prev) => {
      const filtered = prev.filter((item) => item.id !== id);
      return [...filtered, { id, onClose }];
    });
    return () => {
      setEntries((prev) => prev.filter((item) => item.id !== id));
    };
  }, []);

  const closeTopLevel3 = useCallback(() => {
    const current = entriesRef.current;
    if (current.length > 0) {
      const top = current[current.length - 1];
      top.onClose();
      return true;
    }
    if (externalOpenRef.current && externalCloseRef.current) {
      externalCloseRef.current();
      return true;
    }
    return false;
  }, []);

  const hasLevel3Detail = entries.length > 0 || externalModalOpen;

  const value = useMemo<NavigationBackContextValue>(
    () => ({
      hasLevel3Detail,
      registerLevel3,
      closeTopLevel3,
    }),
    [hasLevel3Detail, registerLevel3, closeTopLevel3]
  );

  return (
    <NavigationBackContext.Provider value={value}>
      {children}
    </NavigationBackContext.Provider>
  );
};

export function useNavigationBack(): NavigationBackContextValue {
  return useContext(NavigationBackContext);
}

export function useRegisterLevel3Back(
  active: boolean,
  id: string,
  onClose: () => void
): void {
  const { registerLevel3 } = useNavigationBack();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    return registerLevel3(id, () => onCloseRef.current());
  }, [active, id, registerLevel3]);
}
