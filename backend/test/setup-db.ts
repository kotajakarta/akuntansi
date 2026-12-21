import { Client } from 'pg';
import { assertNotProductionDb } from './helpers/db-guard';

beforeAll(async () => {
  await assertNotProductionDb(async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      const result = await client.query<{ environment: string }>(
        'SELECT "environment"::text AS environment FROM "company_settings" WHERE "id" = 1',
      );
      return result.rows[0]?.environment ?? null;
    } finally {
      await client.end();
    }
  });
});
