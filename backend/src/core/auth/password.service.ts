import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

@Injectable()
export class PasswordService {
  private dummyHash: Promise<string> | null = null;

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      // Hash rusak/format tak dikenal diperlakukan sebagai password salah.
      return false;
    }
  }

  /** Menyamakan waktu respons untuk user yang tidak ada / terkunci (anti enumerasi). */
  async verifyDummy(plain: string): Promise<void> {
    this.dummyHash ??= argon2.hash('dummy-password-for-timing', { type: argon2.argon2id });
    await this.verify(await this.dummyHash, plain);
  }
}
