import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Role, User } from '@analyst/shared';
import { AppError } from '../http/errors.ts';

const SESSION_DAYS = 7;
const DEMO_HOURS = 24;
const SCRYPT: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 32, SCRYPT, (error, key) => (error ? reject(error) : resolve(key))));
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

const UNKNOWN_USER_HASH = `${randomBytes(16).toString('hex')}:${randomBytes(32).toString('hex')}`;

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt!), key!);
}

export interface NewSession {
  token: string;
  expiresAt: string;
  user: User;
}

export class UserStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Everyone who signs up is an analyst. Only an administrator could grant more. */
  async register(name: string, email: string, password: string): Promise<NewSession> {
    const salt = randomBytes(16);
    const passwordHash = `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
    const user: User = { id: randomUUID(), name, email, role: 'analyst' };
    const { changes } = this.db
      .prepare('INSERT INTO users (id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING')
      .run(user.id, name, email, passwordHash, user.role, new Date().toISOString());
    if (changes === 0) throw new AppError('CONFLICT', 'An account with that email already exists. Try signing in.', 409);
    return this.startSession(user, SESSION_DAYS * 24);
  }

  async login(email: string, password: string): Promise<NewSession> {
    const row = this.db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?').get(email);
    // Hash something even for an unknown email, so response time does not reveal which emails exist.
    const valid = await verifyPassword(password, row ? String(row.password_hash) : UNKNOWN_USER_HASH);
    if (!row || !valid) throw new AppError('UNAUTHENTICATED', 'That email and password do not match.', 401);
    return this.startSession({ id: String(row.id), name: String(row.name), email: String(row.email), role: row.role as Role }, SESSION_DAYS * 24);
  }

  /** A private temporary account for each demo visitor, so visitors never see one another's work. */
  startDemo(role: Role): NewSession {
    const user: User = { id: randomUUID(), name: role === 'manager' ? 'Demo manager' : 'Demo analyst', email: null, role };
    this.db.prepare('INSERT INTO users (id, name, role, created_at) VALUES (?, ?, ?, ?)').run(user.id, user.name, role, new Date().toISOString());
    return this.startSession(user, DEMO_HOURS);
  }

  findBySession(token: string): User | null {
    const row = this.db
      .prepare('SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
      .get(hashToken(token), new Date().toISOString());
    return row ? { id: String(row.id), name: String(row.name), email: row.email as string | null, role: row.role as Role } : null;
  }

  logout(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  /** Expired sessions go, and demo accounts with no session left go with everything they created. */
  removeExpired(): void {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
    this.db.prepare('DELETE FROM users WHERE email IS NULL AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = users.id)').run();
  }

  /** Only a hash of the token is stored, so a copy of the database cannot be used to sign in. */
  private startSession(user: User, hours: number): NewSession {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = hoursFromNow(hours);
    this.db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), user.id, expiresAt);
    return { token, expiresAt, user };
  }
}
