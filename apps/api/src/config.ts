import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

export const ROOT = resolve(import.meta.dirname, '../../..');
const envFile = resolve(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile); // real environment variables win

const schema = z.object({
  APP_ENV: z.enum(['development', 'demo', 'test', 'production']).default('production'),
  DATABASE_URL: z.string().min(1),
  APP_SECRET: z.string().regex(/^[0-9a-f]{64}$/, 'must be 32 bytes in hex'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().default(4000),
  /** One process uses one processor core. */
  API_PROCESSES: z.coerce.number().int().min(1).max(64).default(1),
  /** Which web servers in front may tell the API the visitor's address. */
  TRUST_PROXY: z.string().default('loopback'),
  WEB_ORIGIN: z.url().default('http://localhost:3000'),
  STORAGE_DRIVER: z.enum(['local']).default('local'),
  STORAGE_DIR: z.string().default('.data/files'),
  MAIL_DRIVER: z.enum(['capture', 'smtp']).default('capture'),
  MAIL_DIR: z.string().default('.data/mail'),
  MAIL_FROM: z.string().default('LearnHub <info.learnhub@gmail.com>'),
  SMTP_URL: z.string().optional(),
  /** Bank account that receives school fees. Kept out of the code; the Main Administrator can change it in Settings. */
  PAYMENT_BANK: z.string().default(''),
  PAYMENT_ACCOUNT: z.string().default(''),
  PAYMENT_NAME: z.string().default(''),
  RUN_WORKER: z.enum(['true', 'false']).default('true'),
});

export const config = schema.parse(process.env);
export const isProduction = config.APP_ENV === 'production';

if (isProduction && config.MAIL_DRIVER !== 'smtp') throw new Error('Production needs MAIL_DRIVER=smtp');
if (isProduction && !config.WEB_ORIGIN.startsWith('https://')) throw new Error('Production needs an https WEB_ORIGIN');
