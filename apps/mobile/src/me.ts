import { createContext, useContext } from 'react';

export const MeContext = createContext<{ me: any; reload: () => Promise<void>; offline: boolean }>({ me: null, reload: async () => {}, offline: false });
export const useMe = () => useContext(MeContext);
