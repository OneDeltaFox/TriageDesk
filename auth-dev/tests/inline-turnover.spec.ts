import { expect, test, type Page } from "@playwright/test";

function fixture(closed = false) {
  return {
    pods: [
      {
        id: "pod", name: "Pod 1", kind: "regular", color: "#facc15", capabilities: [],
        closed, beds: [
          { id: "bed", label: "1-1", status: "cleaning" },
          { id: "other-bed", label: "1-2", status: "cleaning" },
          { id: "open-bed", label: "1-3", status: "open" },
          { id: "missing-turnover", label: "1-4", status: "cleaning" },
        ],
      },
    ],
    visits: [], placements: [],
    turnovers: [{ id: "turnover-1", bed_id: "bed" }, { id: "turnover-2", bed_id: "other-bed" }],
  };
}

async function openBoard(page: Page, snapshot: ReturnType<typeof fixture>, role = "editor") {
  await page.addInitScript(() => {
    localStorage.setItem("tent-flow-dev-auth", JSON.stringify({
      access_token: "token", refresh_token: "refresh", token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: "test-user" },
    }));
    localStorage.setItem("tent-board-pods-v3", "demo-sentinel");
  });
  await page.route("**/rest/v1/rpc/my_races", route =>
    route.fulfill({ json: [{ id: "race", name: "Test Race", role, state: "active" }] }));
  await page.route("**/rest/v1/rpc/available_races", route => route.fulfill({ json: [] }));
  await page.route("**/rest/v1/rpc/my_race_invitations", route => route.fulfill({ json: [] }));
  await page.route("**/rest/v1/rpc/race_complaints", route => route.fulfill({ json: [] }));
  await page.route("**/rest/v1/rpc/patient_board", route => route.fulfill({ json: snapshot }));
  await page.goto("/");
  await page.getByRole("button", { name: "Open board" }).click();
}

test.describe("inline bed turnover on phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const role of ["owner", "admin", "editor"]) {
    test(`${role} can cancel or confirm a cleaning bed directly from its pill`, async ({ page }) => {
      const snapshot = fixture();
      const requests: unknown[] = [];
      await page.route("**/rest/v1/rpc/ready_patient_bed", async route => {
        requests.push(route.request().postDataJSON());
        snapshot.pods[0]!.beds[0]!.status = "open";
        snapshot.turnovers = snapshot.turnovers.filter(t => t.bed_id !== "bed");
        await route.fulfill({ json: null });
      });
      await openBoard(page, snapshot, role);
      const ready = page.getByRole("button", { name: "Mark bed 1-1 ready", exact: true });
      const other = page.getByRole("button", { name: "Mark bed 1-2 ready", exact: true });
      const confirmation = page.getByRole("alertdialog", { name: "Mark bed ready?" });
      await expect(ready).toBeVisible();
      await expect(other).toBeVisible();
      await expect(page.getByRole("button", { name: "Mark bed 1-3 ready" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Mark bed 1-4 ready" })).toHaveCount(0);
      expect((await ready.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await ready.tap();
      await expect(confirmation).toContainText("Pod 1, bed 1-1");
      await expect(confirmation.getByRole("button", { name: "Cancel" })).toBeFocused();
      const bounds = (await confirmation.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
      if (role === "editor") {
        await expect(confirmation).toHaveCSS("opacity", "1");
        await page.screenshot({ path: "test-results/inline-turnover-phone.png" });
      }
      await confirmation.getByRole("button", { name: "Cancel" }).tap();
      await expect(confirmation).toHaveCount(0);
      expect(requests).toHaveLength(0);
      await expect(ready).toBeVisible();
      await ready.tap();
      await confirmation.getByRole("button", { name: "Mark ready", exact: true }).tap();
      await expect(ready).toHaveCount(0);
      await expect(page.locator("article [data-drop-target]").filter({ hasText: "1-1" })).toBeVisible();
      await expect(other).toBeVisible();
      expect(requests).toEqual([{ p_bed: "bed", p_turnover: "turnover-1" }]);
      expect(await page.evaluate(() => localStorage.getItem("tent-board-pods-v3"))).toBe("demo-sentinel");
    });
  }

  test("closed pod can finish cleaning without reopening to assignments", async ({ page }) => {
    const snapshot = fixture(true);
    await page.route("**/rest/v1/rpc/ready_patient_bed", async route => {
      expect(route.request().postDataJSON()).toEqual({ p_bed: "bed", p_turnover: "turnover-1" });
      snapshot.pods[0]!.beds[0]!.status = "open";
      snapshot.turnovers = snapshot.turnovers.filter(t => t.bed_id !== "bed");
      await route.fulfill({ json: null });
    });
    await openBoard(page, snapshot);
    await page.getByRole("button", { name: "Mark bed 1-1 ready", exact: true }).tap();
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation).toContainText("The pod will remain closed to new assignments.");
    await confirmation.getByRole("button", { name: "Mark ready", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Mark bed 1-1 ready", exact: true })).toHaveCount(0);
    await expect(page.locator("article").getByText("Closed", { exact: true })).toBeVisible();
    await expect(page.locator("article [data-drop-target]")).toHaveCount(0);
  });

  test("a newer turnover rejects an outdated confirmation and requires refresh", async ({ page }) => {
    const snapshot = fixture();
    const requests: unknown[] = [];
    await page.route("**/rest/v1/rpc/ready_patient_bed", async route => {
      requests.push(route.request().postDataJSON());
      if (snapshot.turnovers[0]?.id !== route.request().postDataJSON().p_turnover) {
        await route.fulfill({ status: 400, json: { code: "40001", message: "Stale turnover; refresh before retrying" } });
        return;
      }
      snapshot.pods[0]!.beds[0]!.status = "open";
      snapshot.turnovers = snapshot.turnovers.filter(t => t.bed_id !== "bed");
      await route.fulfill({ json: null });
    });
    await openBoard(page, snapshot);
    const ready = page.getByRole("button", { name: "Mark bed 1-1 ready", exact: true });
    await ready.tap();
    // Another device completes and starts a new cleaning cycle while confirmation is open.
    snapshot.turnovers[0]!.id = "new-turnover";
    await page.getByRole("alertdialog").getByRole("button", { name: "Mark ready", exact: true }).tap();
    await expect(page.getByRole("alert")).toContainText("Bed readiness was not confirmed");
    expect(requests).toEqual([{ p_bed: "bed", p_turnover: "turnover-1" }]);
    expect(snapshot.pods[0]!.beds[0]!.status).toBe("cleaning");
    await page.waitForTimeout(600);
    expect(requests).toHaveLength(1);
    await page.getByRole("button", { name: "Refresh board", exact: true }).tap();
    await ready.tap();
    await page.getByRole("alertdialog").getByRole("button", { name: "Mark ready", exact: true }).tap();
    await expect(ready).toHaveCount(0);
    expect(requests).toEqual([
      { p_bed: "bed", p_turnover: "turnover-1" },
      { p_bed: "bed", p_turnover: "new-turnover" },
    ]);
  });
});

