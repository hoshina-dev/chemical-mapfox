import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/auth/dal", () => ({ requireSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ createSession: vi.fn(), deleteSession: vi.fn() }));
vi.mock("@/lib/auth/sessionStore", () => ({
  revokeUserSessions: vi.fn(),
  updateUserSessions: vi.fn(),
}));
vi.mock("@/lib/auth/loginThrottle", () => ({
  clearLoginFailures: vi.fn(),
  isLoginThrottled: vi.fn(),
  recordLoginFailure: vi.fn(),
}));
vi.mock("@/lib/custapi/client", () => ({ usersApi: { usersIdIdPatch: vi.fn() } }));
vi.mock("@/lib/s3/client", () => ({ uploadImageToS3: vi.fn() }));
vi.mock("@/lib/log/handled", () => ({ logHandledError: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
import { requireSession } from "@/lib/auth/dal";
import { usersApi } from "@/lib/custapi/client";

import { updateProfile } from "./account";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireSession).mockResolvedValue({ userId: "user-1" } as never);
  vi.mocked(usersApi.usersIdIdPatch).mockResolvedValue({
    name: "Ada",
    email: "ada@example.com",
  } as never);
});

const submit = (fields: Record<string, string>) => {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return updateProfile(formData);
};

it("saves the organization under its metadata key", async () => {
  const result = await submit({ name: "Ada", organization: "  Hoshina Labs  " });
  expect(result).toEqual({ success: true });
  expect(usersApi.usersIdIdPatch).toHaveBeenCalledWith("user-1", {
    name: "Ada",
    metadata: { organization: "Hoshina Labs" },
  });
});

it("deletes the metadata key when the organization is cleared", async () => {
  await submit({ name: "Ada", organization: "   " });
  expect(vi.mocked(usersApi.usersIdIdPatch).mock.calls[0][1].metadata).toEqual({
    organization: null,
  });
});

it("refuses an organization over the length limit", async () => {
  const result = await submit({ name: "Ada", organization: "x".repeat(256) });
  expect(result).toEqual({
    success: false,
    errors: { organization: ["organizationTooLong"] },
  });
  expect(usersApi.usersIdIdPatch).not.toHaveBeenCalled();
});
