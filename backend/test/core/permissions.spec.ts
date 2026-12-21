import { Role } from '../../src/generated/prisma/enums';
import { PERMISSIONS, permissionsOf, ROLE_PERMISSIONS } from '../../src/core/auth/permissions';

describe('permissions', () => {
  it('SUPER_ADMIN memiliki semua permission', () => {
    expect([...permissionsOf(['SUPER_ADMIN'])].sort()).toEqual([...PERMISSIONS].sort());
  });

  it('MANAGER tidak punya users.manage / settings.manage', () => {
    const perms = permissionsOf(['MANAGER']);
    expect(perms.has('users.read')).toBe(true);
    expect(perms.has('audit.read')).toBe(true);
    expect(perms.has('users.manage')).toBe(false);
    expect(perms.has('settings.manage')).toBe(false);
  });

  it('role operasional tidak bisa mengelola user atau pengaturan', () => {
    for (const role of ['PURCHASING', 'WAREHOUSE', 'SALES', 'FINANCE'] as const) {
      const perms = permissionsOf([role]);
      expect(perms.has('settings.read')).toBe(true);
      expect(perms.has('master.read')).toBe(true);
      expect(perms.has('inventory.read')).toBe(true);
      expect(perms.has('users.manage')).toBe(false);
      expect(perms.has('settings.manage')).toBe(false);
      expect(perms.has('master.manage')).toBe(false);
    }
  });

  it('WAREHOUSE boleh adjust/transfer tapi tidak approve', () => {
    const perms = permissionsOf(['WAREHOUSE']);
    expect(perms.has('inventory.adjust')).toBe(true);
    expect(perms.has('inventory.transfer')).toBe(true);
    expect(perms.has('inventory.approve')).toBe(false);
  });

  it('SALES tidak boleh mengubah termin/limit customer, FINANCE boleh', () => {
    expect(permissionsOf(['SALES']).has('customers.manage')).toBe(true);
    expect(permissionsOf(['SALES']).has('customers.terms')).toBe(false);
    expect(permissionsOf(['FINANCE']).has('customers.terms')).toBe(true);
  });

  it('PURCHASING mengelola produk & supplier, bukan customer/daftar harga', () => {
    const perms = permissionsOf(['PURCHASING']);
    expect(perms.has('products.manage')).toBe(true);
    expect(perms.has('suppliers.manage')).toBe(true);
    expect(perms.has('customers.manage')).toBe(false);
    expect(perms.has('pricelists.manage')).toBe(false);
  });

  it('MANAGER memegang semua permission master & inventory', () => {
    const perms = permissionsOf(['MANAGER']);
    for (const p of ['master.manage', 'pricelists.manage', 'customers.terms', 'inventory.approve'] as const) {
      expect(perms.has(p)).toBe(true);
    }
  });

  it('gabungan role menggabungkan permission', () => {
    expect(permissionsOf(['SALES', 'MANAGER']).has('audit.read')).toBe(true);
  });

  it('setiap Role terdefinisi', () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual(Object.values(Role).sort());
  });

  it('WAREHOUSE boleh terima barang & kirim, tidak boleh buat PO/SO', () => {
    const perms = permissionsOf(['WAREHOUSE']);
    expect(perms.has('purchasing.receive')).toBe(true);
    expect(perms.has('sales.deliver')).toBe(true);
    expect(perms.has('sales.return')).toBe(true);
    expect(perms.has('purchasing.manage')).toBe(false);
    expect(perms.has('sales.manage')).toBe(false);
  });

  it('SALES tidak boleh override harga, approve PO, atau bayar', () => {
    const perms = permissionsOf(['SALES']);
    expect(perms.has('sales.manage')).toBe(true);
    expect(perms.has('sales.invoice')).toBe(true);
    expect(perms.has('sales.return')).toBe(true);
    expect(perms.has('sales.price_override')).toBe(false);
    expect(perms.has('purchasing.approve')).toBe(false);
    expect(perms.has('finance.payment')).toBe(false);
  });

  it('FINANCE boleh tagihan supplier & pembayaran, tidak boleh buat PO', () => {
    const perms = permissionsOf(['FINANCE']);
    expect(perms.has('purchasing.bill')).toBe(true);
    expect(perms.has('sales.invoice')).toBe(true);
    expect(perms.has('finance.read')).toBe(true);
    expect(perms.has('finance.payment')).toBe(true);
    expect(perms.has('finance.cashbank')).toBe(true);
    expect(perms.has('purchasing.manage')).toBe(false);
  });

  it('hanya FINANCE (dan MANAGER/SUPER_ADMIN) yang boleh mengelola COA', () => {
    expect(permissionsOf(['FINANCE']).has('finance.coa')).toBe(true);
    expect(permissionsOf(['MANAGER']).has('finance.coa')).toBe(true);
    for (const role of ['SALES', 'PURCHASING', 'WAREHOUSE'] as const) {
      expect(permissionsOf([role]).has('finance.coa')).toBe(false);
    }
  });
});
