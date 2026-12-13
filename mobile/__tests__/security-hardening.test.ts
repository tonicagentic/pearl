import { isAllowedExternalUrl } from "../src/open-web-url";
import { authedFetch } from "../src/http";
import { AGENT_URL, setAuthCookie } from "../src/eve-transport";
import { accountStorageSlug } from "../src/local-data-wipe";

describe("mobile security hardening", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    setAuthCookie(null);
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("allowlists only https:, http:, and mailto: for external URL opening", () => {
    expect(isAllowedExternalUrl("https://pearl.diy")).toBe(true);
    expect(isAllowedExternalUrl("http://example.com")).toBe(true);
    expect(isAllowedExternalUrl("mailto:support@pearl.diy")).toBe(true);
    expect(isAllowedExternalUrl("tel:+15551234567")).toBe(false);
    expect(isAllowedExternalUrl("sms:+15551234567")).toBe(false);
    expect(isAllowedExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedExternalUrl("pearl://settings/self-host")).toBe(false);
    expect(isAllowedExternalUrl("not-a-url")).toBe(false);
  });

  it("refuses to send Bearer credentials to cross-origin absolute URLs in authedFetch", async () => {
    setAuthCookie("secret-token");
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      authedFetch("https://evil.example.com/steal"),
    ).rejects.toThrow(/untrusted origin/i);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    await authedFetch(`${AGENT_URL}/api/account`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("hashes account keys so raw emails never appear in storage directory slugs", async () => {
    const slug = await accountStorageSlug("account:alex@example.com");
    expect(slug).not.toContain("alex");
    expect(slug).not.toContain("example.com");
    expect(slug).toMatch(/^acct_[0-9a-f]+$/);
    const repeat = await accountStorageSlug("account:ALEX@example.com");
    expect(repeat).toBe(slug);
  });
});
