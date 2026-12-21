import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { config as loadEnv } from 'dotenv';
import { PrismaClient } from '../src/generated/prisma/client';
import { readSeedAdminEnv, runSeed } from './seed-runner';

loadEnv({ path: path.resolve(__dirname, '../../.env'), quiet: true });

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL belum diisi');
  }
  const admin = readSeedAdminEnv(process.env);
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const summary = await prisma.$transaction((tx) => runSeed(tx, admin, new Date()), { timeout: 60_000 });
    // Ringkasan hanya berisi jumlah baris; tidak ada password/hash.
    console.log('Seed selesai:', summary);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Seed gagal:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
