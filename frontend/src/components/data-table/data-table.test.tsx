import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ColumnDef } from '@tanstack/react-table';
import { describe, expect, it, vi } from 'vitest';
import { DataTable } from './data-table';

type Row = { id: string; code: string; name: string };

const columns: ColumnDef<Row>[] = [
  { accessorKey: 'code', header: 'Kode' },
  { accessorKey: 'name', header: 'Nama' },
];

describe('DataTable', () => {
  it('menampilkan skeleton saat loading', () => {
    render(<DataTable columns={columns} data={[]} isLoading label="Daftar Kategori" />);
    expect(screen.getByRole('region', { name: 'Daftar Kategori' })).toBeInTheDocument();
    expect(screen.getAllByTestId('table-skeleton-row').length).toBeGreaterThan(0);
  });

  it('menampilkan empty state standar dan filtered empty dengan tombol reset', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    const { rerender } = render(
      <DataTable columns={columns} data={[]} label="Daftar Kategori" emptyTitle="Belum ada kategori" />,
    );
    expect(screen.getByText('Belum ada kategori')).toBeInTheDocument();

    rerender(
      <DataTable
        columns={columns}
        data={[]}
        label="Daftar Kategori"
        hasActiveFilter
        onResetFilter={onReset}
      />,
    );
    await user.click(screen.getByRole('button', { name: /reset filter/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('menampilkan error state dengan tombol coba lagi', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={[]}
        label="Daftar Kategori"
        error={new Error('Gagal memuat')}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('Gagal memuat')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /coba lagi/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('merender baris data dan pagination server-side', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(
      <DataTable
        columns={columns}
        data={[{ id: '1', code: 'KAT-1', name: 'Elektronik' }]}
        label="Daftar Kategori"
        meta={{ page: 1, limit: 20, total: 40, totalPages: 2 }}
        onPageChange={onPageChange}
      />,
    );
    expect(screen.getByText('KAT-1')).toBeInTheDocument();
    expect(screen.getByText('Elektronik')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /berikutnya/i }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });
});
