import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../services/api";
import MyDraftsPage, { DraftPhotoPreview } from "./MyDraftsPage";

vi.mock("../../services/api", () => ({
  api: {
    captures: {
      listDrafts: vi.fn(),
      getPhoto: vi.fn(),
    },
  },
}));

const activeDraft = (overrides = {}) => ({
  id: 21,
  capture_id: "capture-21",
  captured_at: "2026-05-04T10:30:00Z",
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  category: { name: "Road damage" },
  description: "A damaged road surface",
  latitude: -1.29,
  longitude: 36.82,
  accuracy: 8,
  ...overrides,
});

let objectUrlNumber = 0;
const createObjectURL = vi.fn(() => `blob:private-photo-${++objectUrlNumber}`);
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  objectUrlNumber = 0;
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revokeObjectURL,
  });
  api.captures.listDrafts.mockResolvedValue({ items: [activeDraft()] });
  api.captures.getPhoto.mockResolvedValue(new Blob(["private photo"], { type: "image/jpeg" }));
});

function renderPage() {
  return render(
    <MemoryRouter>
      <MyDraftsPage />
    </MemoryRouter>,
  );
}

describe("My Drafts page", () => {
  it("lists private drafts with original photos, metadata, expiry and the existing report workflow link", async () => {
    renderPage();

    expect(await screen.findByRole("heading", { name: "Road damage" }, { timeout: 10_000 })).toBeTruthy();
    expect(await screen.findByRole("img", { name: "Original captured photograph" })).toBeTruthy();
    expect(screen.getByText("Private camera draft")).toBeTruthy();
    expect(screen.getByText("A damaged road surface")).toBeTruthy();
    expect(screen.getByText("-1.29, 36.82 (±8 m)")).toBeTruthy();
    expect(screen.getByText(/^Expires in/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Complete Report/ }).getAttribute("href")).toBe(
      "/report/new?capture_draft_id=21",
    );
    expect(api.captures.getPhoto).toHaveBeenCalledWith("capture-21");
  });

  it("shows an empty state and expired drafts cannot be submitted", async () => {
    api.captures.listDrafts.mockResolvedValue({
      items: [activeDraft({ id: 22, expires_at: new Date(Date.now() - 1).toISOString() })],
    });
    renderPage();

    expect(await screen.findByText("Expired")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Complete Report/ })).toBeNull();
    expect(screen.getByText("This draft is not available for report submission.")).toBeTruthy();

    api.captures.listDrafts.mockResolvedValue({ items: [] });
    fireEvent.click(screen.getByRole("button", { name: "Refresh drafts" }));
    expect(await screen.findByRole("heading", { name: "No active drafts" })).toBeTruthy();
  });

  it("shows a retry action when an authenticated photo request fails", async () => {
    api.captures.getPhoto
      .mockRejectedValueOnce(Object.assign(new Error("unauthorized"), { status: 401 }))
      .mockResolvedValueOnce(new Blob(["photo"], { type: "image/jpeg" }));
    renderPage();

    expect((await screen.findByRole("alert")).textContent).toContain("session has expired");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login");
    fireEvent.click(screen.getByRole("button", { name: "Retry photo" }));
    expect(await screen.findByRole("img", { name: "Original captured photograph" })).toBeTruthy();
    expect(api.captures.getPhoto).toHaveBeenCalledTimes(2);
  });

  it("explains photo network failures and offers retry", async () => {
    api.captures.getPhoto.mockRejectedValue(
      Object.assign(new Error("offline"), { code: "backend_offline" }),
    );
    renderPage();

    expect((await screen.findByRole("alert")).textContent).toContain("Check your connection");
    expect(screen.getByRole("button", { name: "Retry photo" })).toBeTruthy();
  });

  it("revokes private object URLs when the capture changes and when the preview unmounts", async () => {
    const view = render(<DraftPhotoPreview captureId="capture-a" />);
    expect(await screen.findByRole("img", { name: "Original captured photograph" })).toBeTruthy();

    view.rerender(<DraftPhotoPreview captureId="capture-b" />);
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:private-photo-1"));
    expect(await screen.findByRole("img", { name: "Original captured photograph" })).toBeTruthy();
    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:private-photo-2");
  });

  it("shows loading and recoverable errors while loading the draft list", async () => {
    api.captures.listDrafts.mockRejectedValueOnce(new Error("network unavailable"));
    renderPage();

    expect((await screen.findByRole("alert")).textContent).toContain("network unavailable");
    api.captures.listDrafts.mockResolvedValueOnce({ items: [] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "No active drafts" })).toBeTruthy();
  });
});
