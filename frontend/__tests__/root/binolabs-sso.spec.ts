import { describe, it, expect, vi, beforeEach } from "vitest";
import type { UserCredential } from "firebase/auth";

const { showSignUp, notice } = vi.hoisted(() => ({
  showSignUp: vi.fn(),
  notice: vi.fn(),
}));
vi.mock("../../src/ts/states/google-sign-up", () => ({
  showGoogleSignUpModal: showSignUp,
}));
vi.mock("../../src/ts/states/notifications", () => ({
  showNoticeNotification: notice,
}));

type Session =
  | { signedIn: false }
  | { signedIn: true; uid: string; email: string; hasAccount: boolean };

function serve(session: Session | null, status = 200): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: session !== null && status === 200,
      json: async () => ({ message: "", data: session }),
    })),
  );
}

const member = {
  signedIn: true as const,
  uid: "u1",
  email: "me@example.com",
};

async function load(): Promise<typeof import("../../src/ts/binolabs-sso")> {
  vi.resetModules();
  return import("../../src/ts/binolabs-sso");
}

describe("binolabs-sso", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    showSignUp.mockClear();
    notice.mockClear();
  });

  it("stays off without an SSO backend", async () => {
    serve(null, 503);
    const sso = await load();
    const callback = vi.fn(async () => undefined);
    expect(await sso.ssoInit(callback)).toBe(false);
    expect(sso.isSsoAuth()).toBe(false);
    expect(callback).not.toHaveBeenCalled();
  });

  it("signs in an existing account from the gateway session", async () => {
    serve({ ...member, hasAccount: true });
    const sso = await load();
    const callback = vi.fn(async () => undefined);
    expect(await sso.ssoInit(callback)).toBe(true);
    expect(sso.isSsoAuth()).toBe(true);
    const user = sso.ssoGetAuthenticatedUser();
    expect(user?.uid).toBe("u1");
    expect(user?.providerData[0]?.providerId).toBe("google.com");
    expect(callback).toHaveBeenCalledWith(true, user);
    const core = await import("../../src/ts/states/core");
    expect(core.getUserId()).toBe("u1");
    expect(core.isUserVerified()).toBe(true);
  });

  it("does not sign up a passive binolabs session", async () => {
    serve({ ...member, hasAccount: false });
    const sso = await load();
    const callback = vi.fn(async () => undefined);
    await sso.ssoInit(callback);
    expect(callback).toHaveBeenCalledWith(true, null);
    expect(showSignUp).not.toHaveBeenCalled();
  });

  it("opens the name picker after an explicit sign-in redirect", async () => {
    sessionStorage.setItem("binolabsSsoPending", "1");
    serve({ ...member, hasAccount: false });
    const sso = await load();
    await sso.ssoInit(vi.fn(async () => undefined));
    expect(showSignUp).toHaveBeenCalledOnce();
    const credential = showSignUp.mock.calls[0]?.[0] as UserCredential;
    expect(sso.isSsoCredential(credential)).toBe(true);
    expect(sessionStorage.getItem("binolabsSsoPending")).toBeNull();
    // mid sign-up: the modal has the user, the app is not signed in yet
    const core = await import("../../src/ts/states/core");
    expect(core.getUserId()).toBeNull();
    expect(sso.ssoGetAuthenticatedUser()?.uid).toBe("u1");
    // cancelling the sign-up forgets the pending user
    await credential.user.delete();
    expect(sso.ssoGetAuthenticatedUser()).toBeNull();
  });

  it("explains a sign-in that came back without a session", async () => {
    sessionStorage.setItem("binolabsSsoPending", "1");
    serve({ signedIn: false });
    const sso = await load();
    await sso.ssoInit(vi.fn(async () => undefined));
    expect(notice).toHaveBeenCalledOnce();
  });

  it("signs out locally and back in without a redirect", async () => {
    serve({ ...member, hasAccount: true });
    const sso = await load();
    const callback = vi.fn(async () => undefined);
    await sso.ssoInit(callback);

    await sso.ssoSignOut();
    expect(sso.ssoGetAuthenticatedUser()).toBeNull();
    expect(callback).toHaveBeenLastCalledWith(true, null);
    expect(localStorage.getItem("binolabsSsoSignedOut")).toBe("1");

    // a reload keeps the local sign-out
    const reloaded = await load();
    const again = vi.fn(async () => undefined);
    await reloaded.ssoInit(again);
    expect(again).toHaveBeenCalledWith(true, null);

    await reloaded.ssoSignIn();
    expect(reloaded.ssoGetAuthenticatedUser()?.uid).toBe("u1");
    expect(localStorage.getItem("binolabsSsoSignedOut")).toBeNull();
  });
});
