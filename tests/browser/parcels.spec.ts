// Parcel carriers (#698): in the sandbox, the sample rate sheet is published, a small shipment is rate-shopped across
// three sample services, a label and the manifest print with the tracking field empty until entered, and a sample
// invoice billed in the wrong zone is flagged and listed among the recovery findings.
import { test, expect } from "./fixtures";

test("parcels: rate shop three services, label and manifest, wrong zone flagged", async ({
  app,
}) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open();
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () =>
      void ((window as unknown as { printed: number }).printed += 1);
  });
  await page.evaluate(() => (location.hash = "orders"));
  const main = page.locator("main");
  await main.getByRole("button", { name: "Parcels", exact: true }).click();
  const box = page.getByTestId("parcels");
  await expect(box).toContainText("Small shipments by courier");

  // the sample sheet, read and published by the admin
  await box.getByRole("button", { name: "Try the sample sheet" }).click();
  await expect(box).toContainText("Sample rate sheet: made-up carriers");
  await box.getByRole("button", { name: "Publish 3 services" }).click();
  await expect(box).toContainText("3 parcel services published");
  await expect(
    box.getByTestId("parcel-services").locator("tbody tr"),
  ).toHaveCount(3);
  await box.getByRole("button", { name: "Add practice history" }).click();
  await expect(box).toContainText("practice parcels with deliveries written");

  // rate shop a small shipment
  await box.getByRole("button", { name: "Rate shop" }).click();
  await box.getByLabel("To pincode").fill("560034");
  const rows = box.getByTestId("parcel-shop-row");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("kg");
  await expect(rows.first()).toContainText(/likely range/);
  await rows.first().getByRole("radio").check();
  await box
    .getByLabel("Reason for the choice")
    .fill("Cheapest, promise is enough");
  await box.getByRole("button", { name: /^Book with / }).click();

  // label and manifest
  await expect(box).toContainText(/Booked P-/);
  const row = box.getByTestId("parcel-row");
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Print labels" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { printed: number }).printed),
    )
    .toBe(1);
  const label = box.getByTestId("parcel-label");
  await expect(label).toHaveCount(1);
  await expect(label.getByTestId("parcel-label-tracking")).toContainText(
    "Not entered yet",
  );
  await expect(
    label.getByRole("img", { name: /QR code 4PLP\/P-/ }),
  ).toBeVisible();
  await expect(box.getByTestId("parcel-manifest").first()).toContainText(
    "without a tracking number entered",
  );
  await box
    .getByRole("button", { name: /^Print manifest for / })
    .first()
    .click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { printed: number }).printed),
    )
    .toBe(2);
  await row.getByLabel(/Tracking number for/).fill("SAMPLE-123456");
  await row.getByRole("button", { name: "Save" }).first().click();
  await expect(row).toContainText("SAMPLE-123456");

  // the sample invoice bills the parcel in a dearer zone
  await box.getByRole("button", { name: /^Invoice audit/ }).click();
  await box
    .getByRole("button", { name: /^Try a sample invoice from / })
    .first()
    .click();
  await expect(box).toContainText("1 lines on 1 invoice");
  await box.getByRole("button", { name: "Save 1 invoice" }).click();
  const line = box.getByTestId("parcel-audit-line").first();
  await expect(line).toHaveAttribute("data-flag", "zone");
  await expect(line).toContainText("Billed in another zone");

  // and it is a recovery finding
  await page.evaluate(() => (location.hash = "audit"));
  await main.getByRole("button", { name: "Recoveries", exact: true }).click();
  await page
    .getByTestId("recoveries")
    .getByRole("button", { name: "Findings", exact: true })
    .click();
  const findings = page.getByTestId("recovery-findings");
  await findings
    .getByRole("button", { name: /^Parcel zone errors \(1\)/ })
    .click();
  await expect(page.getByTestId("finding-detail")).toContainText(
    "Parcel billed in the wrong zone",
  );
  expect(app.errors).toEqual([]);
});
