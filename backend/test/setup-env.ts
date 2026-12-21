import path from 'node:path';
import { config } from 'dotenv';
import { assertDbTestAllowed } from './helpers/db-guard';

config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
assertDbTestAllowed(process.env);
