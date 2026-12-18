import { PICKED_LOCALE_KEY } from './ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { canDoAny, hasFlag, scopeOf, type AccessContext, type Action, type ObjectKey, type PermissionFlag, type Scope } from '@realvilla/shared';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { useI18n } from './i18n';
import type { Me } from './types';

interface Session {
  me: Me | null;
  loading: boolean;
  refresh: () => Promise<void>;
  can: (object: ObjectKey, action: Action) => boolean;
  flag: (flag: PermissionFlag) => boolean;
  /** How far an action reaches for this role: all, assigned, own or none. */
  scope: (object: ObjectKey, action: Action) => Scope;
}

const Ctx = createContext<Session | null>(null);

export const ME_KEY = ['me'];

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { setLocale, locale } = useI18n();
  const q = useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      try {
        return await api.get<Me>('/auth/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
  const me = q.data ?? null;
  useEffect(() => {
    if (!me) return;
    const picked = sessionStorage.getItem(PICKED_LOCALE_KEY);
    sessionStorage.removeItem(PICKED_LOCALE_KEY);
    if (me.user.locale === locale) return;
    if (picked === locale) {
      // The language picked on the sign-in page wins and is saved to the account, so both stay the same.
      void api.patch('/me', { locale }).then(() => qc.invalidateQueries({ queryKey: ME_KEY }), () => undefined);
      return;
    }
    setLocale(me.user.locale);
    // Only follow the user's saved language when they sign in or change it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.user.locale]);

  const ctx = (): AccessContext | null =>
    me ? { userId: me.user.id, role: me.role as AccessContext['role'], agencyVisibility: me.agency.colleagueVisibility } : null;

  const value: Session = {
    me,
    loading: q.isLoading,
    refresh: async () => {
      await qc.invalidateQueries({ queryKey: ME_KEY });
    },
    can: (object, action) => {
      const c = ctx();
      return !!c && canDoAny(c, object, action);
    },
    flag: (f) => {
      const c = ctx();
      return !!c && hasFlag(c, f);
    },
    scope: (object, action) => {
      const c = ctx();
      return c ? scopeOf(c, object, action) : 'none';
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('SessionProvider missing');
  return v;
}
