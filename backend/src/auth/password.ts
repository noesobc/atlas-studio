import { PasswordHash, PBKDF2_ITERATIONS, PBKDF2_KEY_BYTES, PBKDF2_SALT_BYTES } from '@atlas/domain';
import { pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

/**
 * Password hashing with PBKDF2-HMAC-SHA256 (node:crypto), in the same format
 * as the frontend's local accounts (@atlas/domain). Only the derived key, its
 * random salt and the parameters are stored, never the password.
 */
const derive = promisify(pbkdf2);

export async function hashPassword(password: string): Promise<PasswordHash> {
  const salt = randomBytes(PBKDF2_SALT_BYTES);
  const hash = await derive(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEY_BYTES, 'sha256');
  return { algorithm: 'PBKDF2-SHA256', iterations: PBKDF2_ITERATIONS, salt: salt.toString('base64'), hash: hash.toString('base64') };
}

/** Recomputes the hash with the stored salt and iterations, and compares in constant time. */
export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  if (stored.algorithm !== 'PBKDF2-SHA256') return false;
  const expected = Buffer.from(stored.hash, 'base64');
  const actual = await derive(password, Buffer.from(stored.salt, 'base64'), stored.iterations, expected.length, 'sha256');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const DUMMY_SALT = randomBytes(PBKDF2_SALT_BYTES);

/** Same work as checking a real password, so an unknown email takes as long as a wrong password. */
export async function simulatePasswordCheck(password: string): Promise<void> {
  await derive(password, DUMMY_SALT, PBKDF2_ITERATIONS, PBKDF2_KEY_BYTES, 'sha256');
}
