// binolabs: accounts via the binolabs SSO gateway (auth.binolabs.com)
// instead of Firebase. firebase.ts delegates here when the backend answers
// /binolabs/session, so the rest of the app keeps its Firebase-shaped API.
//
// The gateway attaches the identity to every /api/ request, so no token is
// held here. "Signing out" of typo is local (a flag) and leaves the shared
// binolabs session alone; signing in again reuses that session if it is
// still valid, else it goes through auth.binolabs.com.
import type { User, UserCredential } from "firebase/auth";
import { envConfig } from "virtual:env-config";

import { setUserId, setUserVerified } from "./states/core";
import { showGoogleSignUpModal } from "./states/google-sign-up";
import { showNoticeNotification } from "./states/notifications";

type Session =
  | { signedIn: false }
  | { signedIn: true; uid: string; email: string; hasAccount: boolean };

type ReadyCallback = (success: boolean, user: User | null) => Promise<void>;

const SIGN_IN_URL = "https://auth.binolabs.com/oauth2/start";
const SIGNED_OUT_KEY = "binolabsSsoSignedOut";
const PENDING_KEY = "binolabsSsoPending";
/** Marks credentials this module made, for the sign-up modal. */
const SSO_CREDENTIAL = Symbol("binolabsSso");

let enabled = false;
let currentUser: User | null = null;
let readyCallback: ReadyCallback | undefined;

export function isSsoAuth(): boolean {
  return enabled;
}

export function ssoGetAuthenticatedUser(): User | null {
  return currentUser;
}

export function isSsoCredential(credential: UserCredential): boolean {
  return SSO_CREDENTIAL in credential;
}

export function ssoCreateUserUnsupported(): never {
  throw new Error("Use the binolabs (Google) sign-in button instead");
}

/** null: no SSO backend (frontend-only build), so accounts are off. */
async function fetchSession(): Promise<Session | null> {
  try {
    const response = await fetch(`${envConfig.backendUrl}/binolabs/session`, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: Session | null };
    return body.data ?? null;
  } catch {
    return null;
  }
}

/**
 * Minimal stand-in for a Firebase user. Only uid, email, emailVerified,
 * providerData and delete() are read by the app on these paths.
 */
function makeUser(uid: string, email: string): User {
  return {
    uid,
    email,
    emailVerified: true,
    isAnonymous: false,
    displayName: null,
    photoURL: null,
    phoneNumber: null,
    providerId: "binolabs",
    providerData: [
      {
        providerId: "google.com",
        uid: email,
        email,
        displayName: null,
        photoURL: null,
        phoneNumber: null,
      },
    ],
    // The sign-in lives in the binolabs SSO; "deleting" (a cancelled sign-up)
    // only forgets the pending user here.
    delete: async () => {
      if (currentUser?.uid === uid) setSignedIn(null);
    },
  } as unknown as User;
}

function setSignedIn(user: User | null): void {
  currentUser = user;
  setUserId(user?.uid ?? null);
  setUserVerified(user !== null);
}

function showSignUp(user: User): void {
  // Like Firebase mid sign-up: the user exists for the modal, but the app is
  // not signed in (no user id) until the account is created.
  currentUser = user;
  showGoogleSignUpModal({
    user,
    providerId: "google.com",
    operationType: "signIn",
    [SSO_CREDENTIAL]: true,
  } as unknown as UserCredential);
}

/** Returns false when there is no SSO backend, so firebase.ts falls back. */
export async function ssoInit(callback: ReadyCallback): Promise<boolean> {
  const session = await fetchSession();
  if (session === null) return false;

  enabled = true;
  readyCallback = callback;

  const pending = sessionStorage.getItem(PENDING_KEY) === "1";
  sessionStorage.removeItem(PENDING_KEY);
  const signedOut = localStorage.getItem(SIGNED_OUT_KEY) === "1";

  if (!session.signedIn) {
    setSignedIn(null);
    await callback(true, null);
    if (pending) {
      showNoticeNotification(
        "Sign-in did not complete. If you did sign in, that Google account is not allowed on typo yet: ask the site owner to add it.",
        { durationMs: 0 },
      );
    }
    return true;
  }

  const user = makeUser(session.uid, session.email);
  if (session.hasAccount && !signedOut) {
    setSignedIn(user);
    await callback(true, user);
    return true;
  }

  // A binolabs session alone does not sign anyone up: only an explicit
  // sign-in (the redirect we just came back from) opens the name picker.
  setSignedIn(null);
  await callback(true, null);
  if (!session.hasAccount && pending) showSignUp(user);
  return true;
}

export async function ssoSignIn(): Promise<void> {
  localStorage.removeItem(SIGNED_OUT_KEY);
  const session = await fetchSession();

  if (session?.signedIn === true) {
    const user = makeUser(session.uid, session.email);
    if (session.hasAccount) {
      setSignedIn(user);
      await readyCallback?.(true, user);
    } else {
      showSignUp(user);
    }
    return;
  }

  sessionStorage.setItem(PENDING_KEY, "1");
  window.location.href = `${SIGN_IN_URL}?rd=${encodeURIComponent(
    window.location.href,
  )}`;
  // the page is navigating away; never settle
  await new Promise(() => undefined);
}

export async function ssoSignOut(): Promise<void> {
  localStorage.setItem(SIGNED_OUT_KEY, "1");
  setSignedIn(null);
  await readyCallback?.(true, null);
}
