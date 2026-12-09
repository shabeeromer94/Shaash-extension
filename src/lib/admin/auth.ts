import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * Password protection for /admin.
 *
 * There is a single shop-owner password, ADMIN_PASSWORD (server-only env
 * var, never NEXT_PUBLIC_). After a correct login we store an HMAC of a fixed
 * string keyed by that password in an httpOnly cookie — so the password itself
 * never sits in the browser, and changing ADMIN_PASSWORD logs everyone out.
 */
export const ADMIN_COOKIE = "shaash_admin";
export const ADMIN_SESSION_DAYS = 30;

function getPassword(): string | null {
  const pw = process.env.ADMIN_PASSWORD;
  return pw && pw.length >= 8 ? pw : null;
}

export function isAdminConfigured(): boolean {
  return getPassword() !== null;
}

function sessionToken(password: string): string {
  return createHmac("sha256", password).update("shaash-admin-session-v1").digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function checkPassword(attempt: string): boolean {
  const pw = getPassword();
  if (!pw) return false;
  // Compare HMACs so the comparison is constant-length.
  return safeEqual(sessionToken(attempt), sessionToken(pw));
}

export function expectedSessionToken(): string | null {
  const pw = getPassword();
  return pw ? sessionToken(pw) : null;
}

export async function isAdmin(): Promise<boolean> {
  const expected = expectedSessionToken();
  if (!expected) return false;
  const value = (await cookies()).get(ADMIN_COOKIE)?.value;
  return !!value && safeEqual(value, expected);
}

/** Call at the top of every admin page and Server Function. */
export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login");
}
