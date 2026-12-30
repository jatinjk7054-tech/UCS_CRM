import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** backend/ — the main UCS CRM backend root. */
export const BACKEND_ROOT = path.resolve(__dirname, '../..');
export const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

// Runtime files (Baileys auth JSON + media) deliberately live OUTSIDE backend/:
// nodemon watches .json files under its cwd and would otherwise restart the
// backend every time Baileys writes a pre-key during QR pairing, killing the
// handshake mid-scan.
const dataDir = process.env.WA_EMP_DATA_DIR
  ? path.resolve(BACKEND_ROOT, process.env.WA_EMP_DATA_DIR)
  : path.resolve(BACKEND_ROOT, '../others/wa_emp/data');

/**
 * WaEmp signs its own session tokens with a secret derived from (but never equal
 * to) the main CRM JWT secret. A WaEmp "admin" token therefore can never be
 * replayed against the CRM API, and CRM tokens cannot open WaEmp.
 */
const baseSecret = process.env.JWT_SECRET || 'wa-emp-local-development-fallback';
const tokenSecret = process.env.WA_EMP_JWT_SECRET
  || crypto.createHmac('sha256', baseSecret).update('wa-emp-workspace-token-v1').digest('hex');

export const config = {
  dataDir,
  accountsDir: path.join(dataDir, 'accounts'),
  legacyAuthDir: path.join(dataDir, 'baileys_auth'),
  mediaDir: path.join(dataDir, 'media'),
  jwtSecret: tokenSecret,
  jwtExpiresIn: process.env.WA_EMP_JWT_EXPIRES_IN || '12h',
  adminEmail: String(process.env.WA_EMP_ADMIN_EMAIL || 'admin@waemp.local').trim().toLowerCase(),
  adminPassword: process.env.WA_EMP_ADMIN_PASSWORD || 'Admin@12345',
  adminName: process.env.WA_EMP_ADMIN_NAME || 'Workspace Admin',
  usingDefaultAdminPassword: !process.env.WA_EMP_ADMIN_PASSWORD,
  // Password assigned to employees picked from the employee database.
  defaultEmployeePassword: process.env.WA_EMP_DEFAULT_EMPLOYEE_PASSWORD || '123456',
  maxUploadBytes: Number(process.env.WA_EMP_MAX_UPLOAD_MB || 100) * 1024 * 1024,
  socketPath: '/wa-emp-socket',
  publicBase: '/wa-emp',
};

/** Each linked WhatsApp number gets its own folder under data/accounts/<id>/. */
export function accountAuthDir(accountId) {
  const safe = String(accountId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safe) throw new Error('Invalid account id');
  return path.join(config.accountsDir, safe, 'baileys_auth');
}
