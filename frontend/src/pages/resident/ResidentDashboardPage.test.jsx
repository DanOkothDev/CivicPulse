import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { api } from "../../services/api";
import ResidentDashboardPage from "./ResidentDashboardPage";

vi.mock("../../context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../../context/ToastContext", () => ({ useToast: vi.fn() }));
vi.mock("../../services/api", () => ({
  api: {
    reports: { list: vi.fn(), toggleFollow: vi.fn() },
    captures: { listDrafts: vi.fn() },
  },
}));

describe("resident dashboard camera drafts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({
      user: { id: 8, name: "Resident", role: "resident", county_id: 1 },
    });
    useToast.mockReturnValue({ error: vi.fn(), success: vi.fn() });
    api.reports.list.mockResolvedValue({ items: [] });
  });

  it("keeps draft content off the dashboard while retaining its My Drafts link", async () => {
    render(
      <MemoryRouter>
        <ResidentDashboardPage />
      </MemoryRouter>,
    );

    const draftsLink = screen.getByRole("link", { name: "My Drafts" });
    expect(draftsLink.getAttribute("href")).toBe("/my-drafts");
    expect(await screen.findByText("Total reports")).toBeTruthy();
    expect(screen.queryByText("Camera drafts")).toBeNull();
    expect(screen.queryByRole("link", { name: "Complete report" })).toBeNull();
    expect(api.captures.listDrafts).not.toHaveBeenCalled();
    const reportStats = screen.getByText("Total reports").parentElement;
    expect(within(reportStats).getByText("0")).toBeTruthy();
  });
});
