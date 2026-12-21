import type { Role } from '../../generated/prisma/enums';

export type UserView = {
  id: string;
  username: string;
  email: string;
  fullName: string;
  roles: Role[];
  isActive: boolean;
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Kolom yang aman dikirim ke klien (tanpa passwordHash). */
export const USER_VIEW_SELECT = {
  id: true,
  username: true,
  email: true,
  fullName: true,
  roles: true,
  isActive: true,
  lastLoginAt: true,
  lockedUntil: true,
  createdAt: true,
  updatedAt: true,
} as const;
