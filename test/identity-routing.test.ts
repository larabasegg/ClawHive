import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/identity/store.js", () => {
  class ChannelLinkConflictError extends Error {
    existingUserId: string;

    constructor(channel: string, channelUserId: string, existingUserId: string) {
      super(`Channel link already belongs to another user: ${channel}:${channelUserId}`);
      this.name = "ChannelLinkConflictError";
      this.existingUserId = existingUserId;
    }
  }

  return {
    ChannelLinkConflictError,
    getUserIdByChannel: vi.fn(),
    findOrCreateUserByIdentity: vi.fn(),
    linkChannel: vi.fn(),
    getUserStatus: vi.fn(),
  };
});

import {
  findOrCreateUserByIdentity,
  getUserIdByChannel,
  getUserStatus,
} from "../src/identity/store.js";
import { deriveAgentId, resolveTenant } from "../src/identity/resolve.js";

describe("identity routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("derives a stable agent id from canonical user id", () => {
    expect(deriveAgentId("usr_ABC-123")).toBe("u-e66548cf87f7");
  });

  it("routes multiple channels for same user to one agent", async () => {
    vi.mocked(getUserIdByChannel).mockResolvedValue("usr_shared");
    vi.mocked(getUserStatus).mockResolvedValue("approved");

    const slack = await resolveTenant("slack", "U123");
    const telegram = await resolveTenant("telegram", "42");

    expect(slack.userId).toBe("usr_shared");
    expect(telegram.userId).toBe("usr_shared");
    expect(slack.agentId).toBe("u-a36491e5e6bb");
    expect(telegram.agentId).toBe("u-a36491e5e6bb");
    expect(findOrCreateUserByIdentity).not.toHaveBeenCalled();
  });
});
