import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextFunction, Response } from "express";
import * as AuthUtils from "../../src/utils/auth";
import * as Auth from "../../src/middlewares/auth";
import * as ApeKeys from "../../src/dal/ape-keys";
import * as Misc from "../../src/utils/misc";
import { getCachedConfiguration } from "../../src/init/configuration";
import { ssoUid, getSsoIdentity } from "../../src/utils/binolabs-sso";
import {
  EndpointMetadata,
  RequestAuthenticationOptions,
} from "@monkeytype/contracts/util/api";
import { ObjectId } from "mongodb";
import { hashSync } from "bcrypt";

const HEADER = "x-binolabs-sso-email";
const verifyIdTokenMock = vi.spyOn(AuthUtils, "verifyIdToken");
vi.spyOn(ApeKeys, "getApeKey").mockResolvedValue({
  _id: new ObjectId(),
  uid: "apekey-uid",
  name: "test",
  hash: hashSync("key", 5),
  createdOn: Date.now(),
  modifiedOn: Date.now(),
  lastUsedOn: Date.now(),
  useCount: 0,
  enabled: true,
});
vi.spyOn(ApeKeys, "updateLastUsedOn").mockResolvedValue();

let nextFunction: NextFunction;

async function authenticate(
  headers: Record<string, string>,
  authenticationOptions: RequestAuthenticationOptions = {},
): Promise<Auth.DecodedToken> {
  const configuration = await getCachedConfiguration(false);
  configuration.apeKeys.acceptKeys = true;
  const req = {
    baseUrl: "/users",
    route: { path: "/" },
    headers,
    ctx: {
      configuration,
      decodedToken: { type: "None", uid: "", email: "" },
    },
    tsRestRoute: {
      metadata: { authenticationOptions } as EndpointMetadata,
    },
  } as any;
  await Auth.authenticateTsRestRequest()(req, {} as Response, nextFunction);
  return (req.ctx as { decodedToken: Auth.DecodedToken }).decodedToken;
}

describe("binolabs SSO", () => {
  beforeEach(() => {
    vi.spyOn(Misc, "isDevEnvironment").mockReturnValue(false);
    verifyIdTokenMock.mockClear();
    nextFunction = vi.fn((error) => {
      if (error !== undefined) throw error;
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("ssoUid", () => {
    it("is stable, 28 hex chars and case-insensitive", () => {
      const uid = ssoUid("Someone@Example.com");
      expect(uid).toMatch(/^[0-9a-f]{28}$/);
      expect(ssoUid(" someone@example.com ")).toBe(uid);
      expect(ssoUid("other@example.com")).not.toBe(uid);
    });
  });

  describe("getSsoIdentity", () => {
    it("is undefined when SSO mode is off", () => {
      expect(getSsoIdentity({ [HEADER]: "a@b.c" })).toBeUndefined();
    });
    it("ignores empty and malformed values", () => {
      vi.stubEnv("BINOLABS_SSO_EMAIL_HEADER", "X-Binolabs-SSO-Email");
      expect(getSsoIdentity({ [HEADER]: "" })).toBeUndefined();
      expect(getSsoIdentity({ [HEADER]: "not-an-email" })).toBeUndefined();
      expect(getSsoIdentity({})).toBeUndefined();
      expect(getSsoIdentity({ [HEADER]: "A@B.c" })).toEqual({
        uid: ssoUid("a@b.c"),
        email: "a@b.c",
      });
    });
  });

  describe("middleware in SSO mode", () => {
    beforeEach(() => {
      vi.stubEnv("BINOLABS_SSO_EMAIL_HEADER", HEADER);
    });

    it("authenticates from the gateway header", async () => {
      const token = await authenticate({ [HEADER]: "me@example.com" });
      expect(token).toEqual({
        type: "Bearer",
        uid: ssoUid("me@example.com"),
        email: "me@example.com",
      });
    });

    it("treats an SSO session as fresh", async () => {
      const token = await authenticate(
        { [HEADER]: "me@example.com" },
        { requireFreshToken: true },
      );
      expect(token.uid).toBe(ssoUid("me@example.com"));
    });

    it("never consults Firebase for Bearer tokens", async () => {
      await expect(
        authenticate({ authorization: "Bearer forged", [HEADER]: "" }),
      ).rejects.toThrow("Unauthorized");
      expect(verifyIdTokenMock).not.toHaveBeenCalled();
    });

    it("lets a Bearer token ride along with a real SSO identity", async () => {
      const token = await authenticate({
        authorization: "Bearer stale",
        [HEADER]: "me@example.com",
      });
      expect(token.uid).toBe(ssoUid("me@example.com"));
      expect(verifyIdTokenMock).not.toHaveBeenCalled();
    });

    it("rejects the dev-only Uid scheme", async () => {
      await expect(
        authenticate({ authorization: "Uid someone|a@b.c" }),
      ).rejects.toThrow("Unauthorized");
    });

    it("still accepts ApeKeys", async () => {
      const token = await authenticate(
        { authorization: "ApeKey aWQua2V5", [HEADER]: "" },
        { acceptApeKeys: true },
      );
      expect(token.type).toBe("ApeKey");
      expect(token.uid).toBe("apekey-uid");
    });

    it("is anonymous on public endpoints without a session", async () => {
      const token = await authenticate({ [HEADER]: "" }, { isPublic: true });
      expect(token.type).toBe("None");
    });

    it("blocks email and password changes", async () => {
      await expect(AuthUtils.updateUserEmail("x", "a@b.c")).rejects.toThrow(
        "managed by your binolabs",
      );
      await expect(AuthUtils.updateUserPassword("x", "pw")).rejects.toThrow(
        "managed by your binolabs",
      );
      await expect(AuthUtils.deleteUser("x")).resolves.toBeUndefined();
    });
  });
});
