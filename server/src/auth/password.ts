import { hash, verify } from '@node-rs/argon2';

/** argon2id, library defaults (19 MiB memory, 2 iterations, parallelism 1). */
export async function hashPassword(plain: string): Promise<string> {
  return hash(plain);
}

/** Constant-time by construction (argon2 verification does not short-circuit on mismatch). */
export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashed, plain);
  } catch {
    return false;
  }
}
