import { create } from 'zustand';
import type { Role } from '@/lib/permissions';

export type AuthUser = {
  id: string;
  username: string;
  fullName: string;
  roles: Role[];
};

type AuthState = {
  /** Access token hanya disimpan di memori — tidak pernah di localStorage/sessionStorage. */
  accessToken: string | null;
  user: AuthUser | null;
  hydrated: boolean;
  setSession: (accessToken: string, user: AuthUser) => void;
  clearSession: () => void;
  setHydrated: (hydrated: boolean) => void;
};

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  hydrated: false,
  setSession: (accessToken, user) => set({ accessToken, user, hydrated: true }),
  clearSession: () => set({ accessToken: null, user: null, hydrated: true }),
  setHydrated: (hydrated) => set({ hydrated }),
}));
