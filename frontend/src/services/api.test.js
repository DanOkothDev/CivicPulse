import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

describe("capture photo API", () => {
  beforeEach(() => {
    localStorage.setItem("civicpulse_token", "resident-jwt");
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem("civicpulse_token");
  });

  it("retrieves the original photo as a Blob using resident authentication", async () => {
    const blob = new Blob(["photo bytes"], { type: "image/jpeg" });
    const json = vi.fn();
    fetch.mockResolvedValue({
      ok: true,
      status: 200,
      blob: vi.fn().mockResolvedValue(blob),
      json,
    });

    const result = await api.captures.getPhoto("capture/uuid");

    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("/api/v1/captures/capture%2Fuuid/photo");
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer resident-jwt");
    expect(result).toBe(blob);
    expect(json).not.toHaveBeenCalled();
  });

  it("preserves the standard API error shape for unsuccessful photo responses", async () => {
    fetch.mockResolvedValue({
      ok: false,
      status: 404,
      json: vi.fn().mockResolvedValue({
        error: { code: "not_found", message: "Photo unavailable", details: { reason: "expired" } },
      }),
    });

    await expect(api.captures.getPhoto("capture-id")).rejects.toMatchObject({
      message: "Photo unavailable",
      status: 404,
      code: "not_found",
      details: { reason: "expired" },
    });
  });

  it("maps network failures consistently with the JSON API client", async () => {
    fetch.mockRejectedValue(new Error("network down"));

    await expect(api.captures.getPhoto("capture-id")).rejects.toMatchObject({
      message: "Unable to connect to CivicPulse right now. Please try again shortly.",
      code: "backend_offline",
    });
  });

  it("leaves existing JSON API requests unchanged", async () => {
    const data = { items: [{ id: 1 }] };
    const json = vi.fn().mockResolvedValue(data);
    fetch.mockResolvedValue({ ok: true, status: 200, json });

    await expect(api.reports.list()).resolves.toBe(data);

    expect(fetch).toHaveBeenCalledWith(
      "/api/v1/reports",
      expect.objectContaining({ headers: expect.any(Headers) }),
    );
    expect(json).toHaveBeenCalledOnce();
  });
});
