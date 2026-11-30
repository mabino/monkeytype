// binolabs: identity from the binolabs SSO gateway instead of Firebase.
//
// The gateway nginx runs the rbac forward-auth check (which itself asks
// oauth2-proxy at auth.binolabs.com) on every /api/ request and passes the
// result in one header. It ALWAYS sets that header (empty when the visitor is
// signed out or not an RBAC member), so a value sent by the browser never
// reaches here. This trust only holds while the backend is reachable solely
// through that gateway: keep it off every network other services can reach.
import { createHash } from "crypto";

const HEADER_ENV = "BINOLABS_SSO_EMAIL_HEADER";

/** Lower-cased request header carrying the SSO email, or undefined when SSO mode is off. */
export function getSsoHeaderName(): string | undefined {
  const name = process.env[HEADER_ENV]?.trim().toLowerCase();
  return name === undefined || name === "" ? undefined : name;
}

export function isSsoMode(): boolean {
  return getSsoHeaderName() !== undefined;
}

/**
 * Deterministic Monkeytype uid for an SSO email: 28 hex chars, the same
 * length as a Firebase uid. Accounts follow the Google email, so no mapping
 * table is needed and re-deploys keep everyone's data.
 */
export function ssoUid(email: string): string {
  return createHash("sha256")
    .update(`binolabs-sso:${email.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 28);
}

/** SSO identity of the request, or undefined when signed out / SSO off. */
export function getSsoIdentity(
  headers: Record<string, string | string[] | undefined>,
): { uid: string; email: string } | undefined {
  const name = getSsoHeaderName();
  if (name === undefined) return undefined;
  const raw = headers[name];
  const email = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  if (email === undefined || email === "" || !email.includes("@")) {
    return undefined;
  }
  return { uid: ssoUid(email), email };
}
