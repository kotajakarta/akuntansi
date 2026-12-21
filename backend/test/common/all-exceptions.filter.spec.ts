import { ArgumentsHost, BadRequestException, NotFoundException } from '@nestjs/common';
import { AllExceptionsFilter } from '../../src/common/http/all-exceptions.filter';

type Captured = { status: number; body: Record<string, unknown> };

function hostCapturing(captured: Captured): ArgumentsHost {
  const response = {
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: Record<string, unknown>) {
      captured.body = body;
      return this;
    },
  };
  return {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ method: 'GET', url: '/x' }) }),
  } as unknown as ArgumentsHost;
}

function run(filter: AllExceptionsFilter, error: unknown): Captured {
  const captured: Captured = { status: 0, body: {} };
  filter.catch(error, hostCapturing(captured));
  return captured;
}

describe('AllExceptionsFilter', () => {
  it('500 di production berpesan generik tanpa stack', () => {
    const result = run(new AllExceptionsFilter(true), new Error('relation "users" bocor di /srv/app'));
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ success: false, message: 'Terjadi kesalahan pada server', data: null, meta: null });
  });

  it('500 di development memuat pesan error', () => {
    const result = run(new AllExceptionsFilter(false), new Error('detail debug'));
    expect(result.body.message).toBe('detail debug');
  });

  it('HttpException dipertahankan', () => {
    const result = run(new AllExceptionsFilter(true), new NotFoundException('Produk tidak ditemukan'));
    expect(result.status).toBe(404);
    expect(result.body).toEqual({ success: false, message: 'Produk tidak ditemukan', data: null, meta: null });
  });

  it('error validasi menyertakan errors per field', () => {
    const error = new BadRequestException({
      message: 'Validasi gagal',
      errors: [{ field: 'username', messages: ['username wajib diisi'] }],
    });
    const result = run(new AllExceptionsFilter(true), error);
    expect(result.status).toBe(400);
    expect(result.body).toEqual({
      success: false,
      message: 'Validasi gagal',
      data: null,
      meta: null,
      errors: [{ field: 'username', messages: ['username wajib diisi'] }],
    });
  });
});
