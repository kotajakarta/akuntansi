import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { KeyRound, Pencil, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { ActiveBadge, FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { ROLES, type Role } from '@/lib/permissions';

type UserRow = {
  id: string;
  username: string;
  email: string;
  fullName: string;
  roles: Role[];
  isActive: boolean;
  lastLoginAt: string | null;
};

const createUserSchema = z.object({
  username: z.string().trim().min(3, vmsg('Minimal 3 karakter', 'At least 3 characters')).max(50),
  email: z.string().trim().email(vmsg('Email tidak valid', 'Invalid email')).max(150),
  fullName: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(150),
  password: z.string().min(12, vmsg('Password minimal 12 karakter', 'Password must be at least 12 characters')).max(200),
  roles: z.array(z.enum(ROLES)).min(1, vmsg('Pilih minimal satu peran', 'Select at least one role')),
});

const editUserSchema = z.object({
  email: z.string().trim().email(vmsg('Email tidak valid', 'Invalid email')).max(150),
  fullName: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(150),
  roles: z.array(z.enum(ROLES)).min(1, vmsg('Pilih minimal satu peran', 'Select at least one role')),
  isActive: z.boolean(),
});

const resetPassSchema = z.object({
  newPassword: z.string().min(12, vmsg('Password minimal 12 karakter', 'Password must be at least 12 characters')).max(200),
});

type CreateUserForm = z.infer<typeof createUserSchema>;
type EditUserForm = z.infer<typeof editUserSchema>;
type ResetPassForm = z.infer<typeof resetPassSchema>;

export default function UsersPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'createdAt', sortOrder: 'desc' });
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);

  const roleFilter = lp.get('role');
  const isActiveFilter = lp.get('isActive');

  const listQuery = useQuery({
    queryKey: ['users', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, roleFilter, isActiveFilter],
    queryFn: ({ signal }) =>
      apiList<UserRow>(
        '/users',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortBy: lp.sortBy || 'createdAt',
          sortOrder: lp.sortOrder,
          role: roleFilter || undefined,
          isActive: isActiveFilter === 'true' ? true : isActiveFilter === 'false' ? false : undefined,
        },
        signal,
      ),
  });

  const createForm = useForm<CreateUserForm>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { username: '', email: '', fullName: '', password: '', roles: ['SALES'] },
  });

  const editForm = useForm<EditUserForm>({
    resolver: zodResolver(editUserSchema),
    defaultValues: { email: '', fullName: '', roles: ['SALES'], isActive: true },
  });

  const resetForm = useForm<ResetPassForm>({
    resolver: zodResolver(resetPassSchema),
    defaultValues: { newPassword: '' },
  });

  const createMutation = useMutation({
    mutationFn: (v: CreateUserForm) => apiPost<UserRow>('/users', v),
    onSuccess: () => {
      toast.success(bi('Pengguna baru dibuat', 'New user created'));
      void qc.invalidateQueries({ queryKey: ['users'] });
      setCreateOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat pengguna', 'Failed to create user')),
  });

  const editMutation = useMutation({
    mutationFn: (v: EditUserForm) => apiPatch<UserRow>(`/users/${editing!.id}`, v),
    onSuccess: () => {
      toast.success(bi('Data pengguna diperbarui', 'User updated'));
      void qc.invalidateQueries({ queryKey: ['users'] });
      setEditing(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memperbarui pengguna', 'Failed to update user')),
  });

  const resetMutation = useMutation({
    mutationFn: (v: ResetPassForm) => apiPost(`/users/${resetTarget!.id}/reset-password`, v),
    onSuccess: () => {
      toast.success(bi('Password pengguna berhasil direset', 'User password reset successfully'));
      setResetTarget(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal mereset password', 'Failed to reset password')),
  });

  const toggleRole = (current: Role[], role: Role, setter: (next: Role[]) => void): void => {
    setter(current.includes(role) ? current.filter((r) => r !== role) : [...current, role]);
  };

  const columns: ColumnDef<UserRow, unknown>[] = [
    {
      accessorKey: 'username',
      header: 'Username',
      meta: { sortKey: 'username' },
      cell: ({ row }) => (
        <div>
          <p className="font-mono text-xs font-medium text-fg">{row.original.username}</p>
          <p className="text-xs text-fg-muted">{row.original.email}</p>
        </div>
      ),
    },
    { accessorKey: 'fullName', header: bi('Nama Lengkap', 'Full Name'), meta: { sortKey: 'fullName' } },
    {
      id: 'roles',
      header: bi('Peran', 'Roles'),
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.map((r) => (
            <Badge key={r} variant="primary">{t(`role.${r}`)}</Badge>
          ))}
        </div>
      ),
    },
    {
      id: 'lastLogin',
      header: bi('Login Terakhir', 'Last Login'),
      meta: { sortKey: 'lastLoginAt' },
      cell: ({ row }) => <span className="text-xs text-fg-muted">{formatDateTime(row.original.lastLoginAt)}</span>,
    },
    { id: 'status', header: t('common.status'), cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="users.manage">
          <div className="inline-flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setResetTarget(row.original);
                resetForm.reset({ newPassword: '' });
              }}
              aria-label={`Reset password ${row.original.username}`}
              title="Reset Password"
              className="h-8 w-8"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(row.original);
                editForm.reset({
                  email: row.original.email,
                  fullName: row.original.fullName,
                  roles: row.original.roles,
                  isActive: row.original.isActive,
                });
              }}
              aria-label={`Edit ${row.original.username}`}
              className="h-8 w-8"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  const createRoles = createForm.watch('roles');
  const editRoles = editForm.watch('roles');

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('settings.users.title')}
        description={t('settings.users.desc')}
        actions={
          <PermissionGate permission="users.manage">
            <Button
              onClick={() => {
                createForm.reset({ username: '', email: '', fullName: '', password: '', roles: ['SALES'] });
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('settings.users.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari username, email, atau nama...', 'Search username, email, or name...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter peran', 'Role filter')} value={roleFilter} onChange={(e) => lp.setParam('role', e.target.value)} className="w-40">
          <option value="">{bi('Semua Peran', 'All Roles')}</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>{t(`role.${r}`)}</option>
          ))}
        </Select>
        <Select aria-label={bi('Filter status', 'Status filter')} value={isActiveFilter} onChange={(e) => lp.setParam('isActive', e.target.value)} className="w-36">
          <option value="">{t('common.allStatus')}</option>
          <option value="true">{t('common.active')}</option>
          <option value="false">{t('common.inactive')}</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label={t('settings.users.title')}
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        meta={listQuery.data?.meta}
        onPageChange={lp.setPage}
        sortBy={lp.sortBy}
        sortOrder={lp.sortOrder}
        onSortChange={lp.toggleSort}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
      />

      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('settings.users.add')}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" form="create-user-form" loading={createMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="create-user-form" onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="u-user" label="Username" required error={createForm.formState.errors.username?.message}>
              <Input id="u-user" autoComplete="off" spellCheck={false} {...createForm.register('username')} />
            </FormField>
            <FormField id="u-email" label="Email" required error={createForm.formState.errors.email?.message}>
              <Input id="u-email" type="email" {...createForm.register('email')} />
            </FormField>
          </div>
          <FormField id="u-name" label={bi('Nama Lengkap', 'Full Name')} required error={createForm.formState.errors.fullName?.message}>
            <Input id="u-name" {...createForm.register('fullName')} />
          </FormField>
          <FormField id="u-pass" label={bi('Password Awal', 'Initial Password')} required hint={bi('Minimal 12 karakter.', 'Minimum 12 characters.')} error={createForm.formState.errors.password?.message}>
            <Input id="u-pass" type="password" autoComplete="new-password" {...createForm.register('password')} />
          </FormField>
          <FormField id="u-roles" label={bi('Peran (multi-pilih)', 'Roles (multi-select)')} required error={createForm.formState.errors.roles?.message}>
            <div className="grid grid-cols-2 gap-2 pt-1">
              {ROLES.map((role) => (
                <label key={role} className="flex items-center gap-2 text-sm text-fg">
                  <Checkbox
                    checked={createRoles.includes(role)}
                    onChange={() => toggleRole(createRoles, role, (next) => createForm.setValue('roles', next, { shouldValidate: true }))}
                  />
                  {t(`role.${role}`)}
                </label>
              ))}
            </div>
          </FormField>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`${bi('Edit Pengguna', 'Edit User')}: ${editing?.username ?? ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button type="submit" form="edit-user-form" loading={editMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="edit-user-form" onSubmit={editForm.handleSubmit((v) => editMutation.mutate(v))} className="space-y-4">
          <FormField id="eu-email" label="Email" required error={editForm.formState.errors.email?.message}>
            <Input id="eu-email" type="email" {...editForm.register('email')} />
          </FormField>
          <FormField id="eu-name" label={bi('Nama Lengkap', 'Full Name')} required error={editForm.formState.errors.fullName?.message}>
            <Input id="eu-name" {...editForm.register('fullName')} />
          </FormField>
          <FormField id="eu-roles" label={bi('Peran', 'Roles')} required error={editForm.formState.errors.roles?.message}>
            <div className="grid grid-cols-2 gap-2 pt-1">
              {ROLES.map((role) => (
                <label key={role} className="flex items-center gap-2 text-sm text-fg">
                  <Checkbox
                    checked={editRoles.includes(role)}
                    onChange={() => toggleRole(editRoles, role, (next) => editForm.setValue('roles', next, { shouldValidate: true }))}
                  />
                  {t(`role.${role}`)}
                </label>
              ))}
            </div>
          </FormField>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...editForm.register('isActive')} />
            {t('common.active')}
          </label>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password: ${resetTarget?.username ?? ''}`}
        description={bi('Semua sesi aktif pengguna ini akan dicabut setelah password direset.', 'All active sessions for this user will be revoked after password reset.')}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setResetTarget(null)}>{t('common.cancel')}</Button>
            <Button type="submit" form="reset-pass-form" loading={resetMutation.isPending}>Reset Password</Button>
          </>
        }
      >
        <form id="reset-pass-form" onSubmit={resetForm.handleSubmit((v) => resetMutation.mutate(v))} className="space-y-4">
          <FormField id="rp-pass" label={bi('Password Baru', 'New Password')} required hint={bi('Minimal 12 karakter.', 'Minimum 12 characters.')} error={resetForm.formState.errors.newPassword?.message}>
            <Input id="rp-pass" type="password" autoComplete="new-password" {...resetForm.register('newPassword')} />
          </FormField>
        </form>
      </ModalDialog>
    </div>
  );
}
