'use client';

import React, { createContext, useContext, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthUser } from '@/lib/api';

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  setSession: (user: AuthUser | null, token: string | null) => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  accessToken: null,
  setSession: () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: process.env.NODE_ENV === 'test' ? false : 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const setSession = (nextUser: AuthUser | null, nextToken: string | null) => {
    setUser(nextUser);
    setAccessToken(nextToken);
  };

  return (
    <AuthContext.Provider value={{ user, accessToken, setSession }}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </AuthContext.Provider>
  );
}
