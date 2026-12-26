import crypto from 'node:crypto';
import fs from 'node:fs';
import argon2 from 'argon2';
import mysql from 'mysql2/promise';

export interface AdminUser {
  id: string;
  phone: string;
  email: string;
  role: 'Admin' | 'User';
  account_status: 'Active' | 'Inactive' | 'Suspended';
  must_change_password: number;
}

let pool: mysql.Pool | null = null;

function getPool(): mysql.Pool {
  if (pool) return pool;
  const host = process.env['DB_HOST']?.trim();
  const user = process.env['DB_USER']?.trim();
  const password = process.env['DB_PASSWORD'];
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  if (!host || !user || !password) {
    throw new Error('Configure DB_HOST, DB_USER and DB_PASSWORD in Vercel environment variables.');
  }
  if (!/^[A-Za-z0-9_]+$/.test(database)) {
    throw new Error('DB_NAME contains unsupported characters.');
  }

  const caSetting = process.env['DB_SSL_CA']?.trim();
  let ssl: import('node:tls').ConnectionOptions = { rejectUnauthorized: true };
  if (caSetting) {
    // Vercel users may provide the PEM file path, the complete PEM certificate,
    // or only the base64 certificate body copied from between its boundary lines.
    let ca: string;
    if (caSetting.includes('-----BEGIN CERTIFICATE-----')) {
      ca = caSetting;
    } else if (fs.existsSync(caSetting)) {
      ca = fs.readFileSync(caSetting, 'utf8');
    } else {
      const body = caSetting.replace(/\s+/g, '');
      ca = `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`;
    }
    ssl = { ca, rejectUnauthorized: true };
  }

  pool = mysql.createPool({
    host,
    port: Number(process.env['DB_PORT'] || 4000),
    user,
    password,
    database,
    ssl,
    waitForConnections: true,
    connectionLimit: 4,
    queueLimit: 0,
    enableKeepAlive: true,
  });
  return pool;
}

const COOKIE_NAME = 'soundbox_admin_session';
const SESSION_SECONDS = 8 * 60 * 60;

function sessionSecret(): Buffer {
  const value = process.env['SESSION_SECRET']?.trim();
  if (!value || value.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  return Buffer.from(value, 'utf8');
}

function signature(payload: string): string {
  return crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
}

export function createAdminSession(userId: string): string {
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
  })).toString('base64url');
  return payload + '.' + signature(payload);
}

export function readAdminSession(token: string | undefined): string | null {
  if (!token) return null;
  try {
    const [payload, supplied] = token.split('.');
    if (!payload || !supplied) return null;
    const expected = Buffer.from(signature(payload));
    const actual = Buffer.from(supplied);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    if (!data.sub || !data.exp || data.exp <= Math.floor(Date.now() / 1000)) return null;
    return data.sub;
  } catch {
    return null;
  }
}

export function adminCookieName(): string {
  return COOKIE_NAME;
}

export function adminSessionMaxAge(): number {
  return SESSION_SECONDS;
}

export async function diagnoseAdminDatabase(): Promise<{
  environment: { host: boolean; user: boolean; password: boolean; database: string; sslCa: boolean; sessionSecret: boolean };
  connection: 'ok' | 'failed';
  schema: 'ok' | 'missing_table' | 'missing_columns' | 'not_checked';
  issue?: string;
}> {
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  const environment = {
    host: Boolean(process.env['DB_HOST']?.trim()),
    user: Boolean(process.env['DB_USER']?.trim()),
    password: Boolean(process.env['DB_PASSWORD']),
    database,
    sslCa: Boolean(process.env['DB_SSL_CA']?.trim()),
    sessionSecret: Boolean(process.env['SESSION_SECRET']?.trim() && (process.env['SESSION_SECRET']?.trim().length || 0) >= 32),
  };
  if (!environment.host || !environment.user || !environment.password) {
    return { environment, connection: 'failed', schema: 'not_checked', issue: 'missing_connection_environment' };
  }
  try {
    const db = getPool();
    await db.query('SELECT 1');
    let columns: string[];
    try {
      const [rows] = await db.query(`SHOW COLUMNS FROM \`${database}\`.\`users\``);
      columns = (rows as Array<{ Field: string }>).map((row) => row.Field);
    } catch (error: any) {
      const code = String(error?.code || '');
      return { environment, connection: 'ok', schema: 'missing_table', issue: code === 'ER_NO_SUCH_TABLE' ? 'users_table_not_found' : 'schema_query_failed' };
    }
    const required = ['id', 'phone', 'email', 'password_hash', 'role', 'account_status', 'must_change_password', 'updated_at', 'last_login_at'];
    const missing = required.filter((column) => !columns.includes(column));
    return missing.length
      ? { environment, connection: 'ok', schema: 'missing_columns', issue: `missing_columns:${missing.join(',')}` }
      : { environment, connection: 'ok', schema: 'ok', ...(environment.sessionSecret ? {} : { issue: 'session_secret_missing_or_too_short' }) };
  } catch (error: any) {
    const code = String(error?.code || '');
    let issue = 'database_connection_failed';
    if (code === 'ER_ACCESS_DENIED_ERROR') issue = 'database_access_denied';
    else if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') issue = 'database_host_unreachable';
    else if (code === 'ETIMEDOUT' || code === 'ECONNREFUSED') issue = 'database_connection_timeout_or_refused';
    else if (/CERT|SSL|TLS/i.test(code + ' ' + String(error?.message || ''))) issue = 'database_tls_certificate_error';
    const rawMessage = String(error?.message || error || 'Unknown database connection error');
    // Return only the driver error code and a short message. Never include
    // connection options, passwords, or certificate contents in diagnostics.
    const safeMessage = rawMessage
      .replace(/password\\s*[:=]\\s*[^\\s,;]+/gi, 'password=[redacted]')
      .replace(/(using password:)\\s*(yes|no)/gi, '$1 [redacted]')
      .slice(0, 180);
    return {
      environment,
      connection: 'failed',
      schema: 'not_checked',
      issue,
      errorCode: code || 'NO_DRIVER_CODE',
      errorName: String(error?.name || 'Error').slice(0, 60),
      errorMessage: safeMessage,
    };
  }
}



export async function createInitialAdmin(input: { phone: string; email: string; password: string }): Promise<AdminUser> {
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
  const connection = await getPool().getConnection();
  const lockName = 'soundbox_initial_admin_setup';
  try {
    const [lockRows] = await connection.query('SELECT GET_LOCK(?, 10) AS acquired', [lockName]);
    if ((lockRows as Array<{ acquired: number | null }>)[0]?.acquired !== 1) throw new Error('Admin setup is busy. Please try again.');
    const [existing] = await connection.execute(
      `SELECT id FROM \u0060${database}\u0060.\u0060users\u0060 WHERE role = 'Admin' LIMIT 1`,
    );
    if ((existing as Array<{ id: string }>).length) throw new Error('An Admin account has already been created.');
    const id = crypto.randomUUID();
    await connection.execute(
      `INSERT INTO \u0060${database}\u0060.\u0060users\u0060
       (id, phone, email, password_hash, role, account_status, must_change_password, updated_at)
       VALUES (?, ?, ?, ?, 'Admin', 'Active', 1, CURRENT_TIMESTAMP(3))`,
      [id, input.phone, input.email, passwordHash],
    );
    return { id, phone: input.phone, email: input.email, role: 'Admin', account_status: 'Active', must_change_password: 1 };
  } finally {
    try { await connection.query('SELECT RELEASE_LOCK(?)', [lockName]); } catch { /* connection cleanup below */ }
    connection.release();
  }
}

export async function hasAdminAccount(): Promise<boolean> {
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
  const [rows] = await getPool().execute(
    `SELECT id FROM \u0060${database}\u0060.\u0060users\u0060 WHERE role = 'Admin' LIMIT 1`,
  );
  return (rows as Array<{ id: string }>).length > 0;
}

export async function authenticateAdmin(identifier: string, password: string): Promise<AdminUser | null> {
  const db = getPool();
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
  const [rows] = await db.execute(
    `SELECT id, phone, email, password_hash, role, account_status, must_change_password
     FROM \`${database}\`.\`users\`
     WHERE phone = ? OR email = ? LIMIT 1`,
    [identifier, identifier],
  );
  const user = (rows as Array<AdminUser & { password_hash: string }>)[0];
  if (!user || user.role !== 'Admin' || user.account_status !== 'Active') return null;
  const valid = await argon2.verify(user.password_hash, password);
  if (!valid) return null;
  const { password_hash: _passwordHash, ...safeUser } = user as AdminUser & { password_hash: string };
  return safeUser;
}

export async function getAdminById(userId: string): Promise<AdminUser | null> {
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
  const [rows] = await getPool().execute(
    `SELECT id, phone, email, role, account_status, must_change_password
     FROM \`${database}\`.\`users\` WHERE id = ? LIMIT 1`,
    [userId],
  );
  const user = (rows as AdminUser[])[0];
  return user && user.role === 'Admin' && user.account_status === 'Active' ? user : null;
}

export async function updateAdminPassword(userId: string, password: string): Promise<void> {
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await getPool().execute(
    `UPDATE \`${database}\`.\`users\`
     SET password_hash = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP(3)
     WHERE id = ? AND role = 'Admin' AND account_status = 'Active'`,
    [passwordHash, userId],
  );
}

export async function recordAdminLogin(userId: string): Promise<void> {
  const database = process.env['DB_NAME']?.trim() || 'SoundBox';
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
  await getPool().execute(
    `UPDATE \`${database}\`.\`users\` SET last_login_at = CURRENT_TIMESTAMP(3) WHERE id = ?`,
    [userId],
  );
}



export async function createUserAccount(input: { phone: string; email: string; password: string; mustChangePassword?: boolean }): Promise<AdminUser> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
 const id = crypto.randomUUID();
 await getPool().execute("INSERT INTO \`" + database + "\`.\`users\` (id, phone, email, password_hash, role, account_status, must_change_password, updated_at) VALUES (?, ?, ?, ?, 'User', 'Active', ?, CURRENT_TIMESTAMP(3))", [id, input.phone, input.email, passwordHash, input.mustChangePassword === false ? 0 : 1]);
 return { id, phone: input.phone, email: input.email, role: 'User', account_status: 'Active', must_change_password: input.mustChangePassword === false ? 0 : 1 };
}
export async function resetGuestUserPassword(password: string): Promise<void> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const [rows] = await getPool().execute("SELECT id FROM `" + database + "`.`users` WHERE phone = ? AND email = ? AND role = 'User' AND account_status = 'Active' LIMIT 1", ['9999999999', 'xxx@gmail.com']);
 const guest = (rows as Array<{id:string}>)[0];
 if (!guest) throw new Error('Active guest account not found. Create or activate the guest account first.');
 if (password.length < 12 || password.length > 128) throw new Error('Guest password must be 12–128 characters.');
 const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
 await getPool().execute("UPDATE `" + database + "`.`users` SET password_hash = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND role = 'User' AND account_status = 'Active'", [passwordHash, guest.id]);
}
export async function authenticateUser(identifier: string, password: string): Promise<AdminUser | null> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const [rows] = await getPool().execute("SELECT id, phone, email, password_hash, role, account_status, must_change_password FROM \`" + database + "\`.\`users\` WHERE (phone = ? OR email = ?) AND role = 'User' LIMIT 1", [identifier, identifier]);
 const user = (rows as Array<AdminUser & { password_hash: string }>)[0];
 if (!user || user.account_status !== 'Active' || !(await argon2.verify(user.password_hash, password))) return null;
 const { password_hash: _passwordHash, ...safeUser } = user;
 return safeUser;
}
export async function getUserById(userId: string): Promise<AdminUser | null> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const [rows] = await getPool().execute("SELECT id, phone, email, role, account_status, must_change_password FROM \`" + database + "\`.\`users\` WHERE id = ? AND role = 'User' LIMIT 1", [userId]);
 const user = (rows as AdminUser[])[0];
 return user && user.account_status === 'Active' ? user : null;
}
export async function getUserStats(): Promise<{ totalUsers: number; activeUsers: number; inactiveUsers: number; mostRecentLogin: string | null }> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const [rows] = await getPool().execute(
  `SELECT COUNT(*) AS total_users, SUM(account_status = 'Active') AS active_users, SUM(account_status <> 'Active') AS inactive_users, MAX(last_login_at) AS most_recent_login FROM \`${database}\`.\`users\` WHERE role = 'User'`
 );
 const row = (rows as Array<{total_users:number;active_users:number|null;inactive_users:number|null;most_recent_login:Date|string|null}>)[0];
 return { totalUsers:Number(row?.total_users||0), activeUsers:Number(row?.active_users||0), inactiveUsers:Number(row?.inactive_users||0), mostRecentLogin:row?.most_recent_login ? new Date(row.most_recent_login).toISOString() : null };
}

export async function listUsers(): Promise<Array<Pick<AdminUser, 'id' | 'phone' | 'email' | 'account_status' | 'must_change_password'>>> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const [rows] = await getPool().execute("SELECT id, phone, email, account_status, must_change_password FROM \`" + database + "\`.\`users\` WHERE role = 'User' ORDER BY updated_at DESC");
 return rows as Array<Pick<AdminUser, 'id' | 'phone' | 'email' | 'account_status' | 'must_change_password'>>;
}
export async function setUserStatus(userId: string, status: 'Active' | 'Inactive'): Promise<boolean> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const [result] = await getPool().execute("UPDATE \`" + database + "\`.\`users\` SET account_status = ?, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND role = 'User'", [status, userId]);
 return Number((result as mysql.ResultSetHeader).affectedRows) > 0;
}
export async function deleteUser(userId: string): Promise<boolean> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const [result] = await getPool().execute("DELETE FROM \`" + database + "\`.\`users\` WHERE id = ? AND role = 'User'", [userId]);
 return Number((result as mysql.ResultSetHeader).affectedRows) > 0;
}
export async function updateUserPassword(userId: string, password: string): Promise<void> {
 const database = process.env['DB_NAME']?.trim() || 'SoundBox';
 if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME contains unsupported characters.');
 const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
 await getPool().execute("UPDATE \`" + database + "\`.\`users\` SET password_hash = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND role = 'User' AND account_status = 'Active'", [passwordHash, userId]);
}
