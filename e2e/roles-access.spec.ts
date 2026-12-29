import { expect, test } from "@playwright/test";
import {
  COURSES,
  DEMO,
  SITES,
  TEMPLATES,
  TERMS,
  expectDeniedStatus,
  expectRedirectedFromDistrict,
  expectRedirectedFromSiteAdmin,
  loginAs,
  loginWithForm,
  reportCardApiUrl,
} from "./helpers";

test.describe.configure({ mode: "serial" });

test.describe("system admin", () => {
  test("opens district overview and report-card templates", async ({
    browser,
  }) => {
    const page = await loginAs(browser, DEMO.systemAdmin.id);
    await page.goto("/district");
    await expect(
      page.getByRole("heading", { name: "Student Report Cards" }),
    ).toBeVisible();
    await expect(
      page.locator("aside").getByRole("link", { name: "Schools", exact: true }),
    ).toBeVisible();
    await expect(
      page.locator("aside").getByRole("link", { name: "Report cards", exact: true }),
    ).toBeVisible();

    await page.goto("/district/templates");
    await expect(
      page.getByRole("heading", { name: "Report card templates" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Elementary progress report|Kindergarten/i).first(),
    ).toBeVisible();

    await page.goto(`/sites/${SITES.maple}`);
    await expect(
      page.getByRole("heading", { name: "Live Demo School" }),
    ).toBeVisible();
    await expect(
      page.locator("aside").getByRole("link", { name: "Students", exact: true }),
    ).toBeVisible();
    await expect(
      page.locator("aside").getByRole("link", { name: "Staff", exact: true }),
    ).toBeVisible();
    await expect(
      page.locator("aside").getByRole("link", { name: "Terms", exact: true }),
    ).toBeVisible();
    await expect(
      page.locator("aside").getByRole("link", { name: "Courses", exact: true }),
    ).toBeVisible();
    await page.context().close();
  });
});

test.describe("site admin", () => {
  test("can manage own school and print a report card", async ({ browser }) => {
    const page = await loginAs(browser, DEMO.siteAdminMaple.id);
    await page.goto(`/sites/${SITES.maple}`);
    await expect(
      page.getByRole("heading", { name: "Live Demo School" }),
    ).toBeVisible();

    for (const label of ["Students", "Staff", "Terms", "Courses"] as const) {
      await expect(
        page.locator("aside").getByRole("link", { name: label, exact: true }),
      ).toBeVisible();
    }

    await page.goto(`/sites/${SITES.maple}/students`);
    await expect(page.getByRole("heading", { name: "Students" })).toBeVisible();
    await expect(page.getByText("Sofia").first()).toBeVisible();

    await page.goto(`/sites/${SITES.maple}/staff`);
    await expect(page.getByRole("heading", { name: "Staff" })).toBeVisible();

    await page.goto(`/sites/${SITES.maple}/terms`);
    await expect(page.getByRole("heading", { name: "Terms" })).toBeVisible();

    await page.goto(`/sites/${SITES.maple}/courses`);
    await expect(page.getByRole("heading", { name: "Courses" })).toBeVisible();

    const gradebook = `/sites/${SITES.maple}/courses/${COURSES.mapleG3}/gradebook?term=${TERMS.mapleT1}`;
    await page.goto(gradebook);
    await expect(page.getByText(/Grade 3 Homeroom/i)).toBeVisible();
    await expect(page.locator('input[aria-label="Mark"]').first()).toBeEnabled();

    const print = await page.request.get(
      reportCardApiUrl(COURSES.mapleG3, TERMS.mapleT1),
    );
    expect(print.status()).toBe(200);
    const type = print.headers()["content-type"] ?? "";
    expect(type.includes("pdf") || type.includes("html")).toBeTruthy();
    await page.context().close();
  });

  test("cannot open district pages or another school", async ({ browser }) => {
    const page = await loginAs(browser, DEMO.siteAdminMaple.id);

    for (const path of [
      "/district",
      "/district/sites",
      "/district/years",
      "/district/scales",
      "/district/templates",
      `/district/templates/${TEMPLATES.elementary}`,
      "/district/import",
      "/district/reports",
    ]) {
      await expectRedirectedFromDistrict(page, path, SITES.maple);
    }

    await page.goto(`/sites/${SITES.cedar}`);
    await expect(page).toHaveURL(new RegExp(`/sites/${SITES.maple}`));

    await page.goto(`/sites/${SITES.cedar}/students`);
    await expect(page).toHaveURL(new RegExp(`/sites/${SITES.maple}`));

    await page.goto(`/sites/${SITES.cedar}/courses/${COURSES.cedarG5}/gradebook`);
    await expect(
      page.getByRole("heading", { name: "That page is not available" }),
    ).toBeVisible();
    await page.context().close();
  });
});

test.describe("homeroom teacher", () => {
  test("sees own classes, can grade and print", async ({ browser }) => {
    const page = await loginAs(browser, DEMO.homeroomTeacher.id);
    await page.goto(`/sites/${SITES.maple}`);
    await expect(page.getByRole("heading", { name: "My classes" })).toBeVisible();
    await expect(
      page.locator("aside").getByRole("link", { name: "Staff", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.locator("aside").getByRole("link", { name: "Terms", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.locator("aside").getByRole("link", { name: "Courses", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.locator("aside").getByRole("link", { name: "Students", exact: true }),
    ).toHaveCount(0);

    await page.getByRole("link", { name: /Grade 3 Homeroom/i }).click();
    await expect(page).toHaveURL(/gradebook/);

    const mark = page.locator('input[aria-label="Mark"]:not([readonly])').first();
    await expect(mark).toBeVisible();
    await mark.click();
    await mark.fill("E");
    await mark.blur();
    await expect(mark).toHaveValue(/E/i);

    const commentsSection = page.getByRole("tab", { name: /Teacher comments|Comments/i });
    const commentsButton = page.getByRole("button", { name: /Teacher comments|Comments/i });
    if (await commentsSection.count()) {
      await commentsSection.click();
    } else if (await commentsButton.count()) {
      await commentsButton.click();
    }
    const comment = page.locator("textarea").first();
    if (await comment.count()) {
      await comment.fill("Homeroom progress note for the demo.");
      await comment.blur();
    }

    await page.goto(
      `/sites/${SITES.maple}/courses/${COURSES.mapleG3}/report-cards?term=${TERMS.mapleT1}`,
    );
    await expect(page.getByRole("heading", { name: /report cards/i })).toBeVisible();

    const print = await page.request.get(
      reportCardApiUrl(COURSES.mapleG3, TERMS.mapleT1),
    );
    expect(print.status()).toBe(200);
    await page.context().close();
  });

  test("cannot open admin, district, other teacher, or other school pages", async ({
    browser,
  }) => {
    const page = await loginAs(browser, DEMO.homeroomTeacher.id);

    await expectRedirectedFromSiteAdmin(
      page,
      `/sites/${SITES.maple}/staff`,
      SITES.maple,
    );
    await expectRedirectedFromSiteAdmin(
      page,
      `/sites/${SITES.maple}/terms`,
      SITES.maple,
    );
    await expectRedirectedFromSiteAdmin(
      page,
      `/sites/${SITES.maple}/courses`,
      SITES.maple,
    );
    await expectRedirectedFromSiteAdmin(
      page,
      `/sites/${SITES.maple}/students`,
      SITES.maple,
    );

    for (const path of [
      "/district",
      "/district/sites",
      "/district/years",
      "/district/scales",
      "/district/templates",
      "/district/import",
      "/district/reports",
    ]) {
      await expectRedirectedFromDistrict(page, path, SITES.maple);
    }

    await page.goto(`/sites/${SITES.cedar}`);
    await expect(page).toHaveURL(new RegExp(`/sites/${SITES.maple}`));

    await page.goto(
      `/sites/${SITES.cedar}/courses/${COURSES.cedarG5}/gradebook?term=${TERMS.mapleT1}`,
    );
    await expect(
      page.getByRole("heading", { name: "That page is not available" }),
    ).toBeVisible();

    const deniedPrint = await page.request.get(
      reportCardApiUrl(COURSES.cedarG5, TERMS.mapleT1),
    );
    expectDeniedStatus(deniedPrint.status());
    await page.context().close();
  });
});

test.describe("specialist teacher", () => {
  test("opens assigned class; cannot print or open unassigned courses", async ({
    browser,
  }) => {
    const page = await loginAs(browser, DEMO.specialistTeacher.id);
    await page.goto(`/sites/${SITES.maple}`);
    await expect(page.getByRole("heading", { name: "My classes" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Kindergarten/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Grade 3 Homeroom/i })).toHaveCount(0);

    await page.goto(
      `/sites/${SITES.maple}/courses/${COURSES.mapleK}/gradebook?term=${TERMS.mapleT1}&section=k-sec-specials`,
    );
    await expect(page.getByText(/Kindergarten Homeroom/i)).toBeVisible();
    await expect(
      page.getByRole("tab", { name: /Special subjects/i }),
    ).toHaveAttribute("aria-selected", "true");

    const editable = page.locator('input[aria-label="Mark"]:not([readonly])');
    await expect(editable.first()).toBeVisible();
    await editable.first().click();
    await editable.first().fill("4");
    await editable.first().blur();
    await expect(editable.first()).toHaveValue("4");

    // Homeroom sections stay view-only for the specialist.
    await page.getByRole("tab", { name: /English language arts/i }).click();
    await expect(
      page.locator('input[aria-label="Mark"]:not([readonly])'),
    ).toHaveCount(0);

    await page.goto(
      `/sites/${SITES.maple}/courses/${COURSES.mapleG3}/gradebook?term=${TERMS.mapleT1}`,
    );
    await expect(
      page.getByRole("heading", { name: "That page is not available" }),
    ).toBeVisible();

    const print = await page.request.get(
      reportCardApiUrl(COURSES.mapleK, TERMS.mapleT1),
    );
    expect(print.status()).toBe(403);
    await page.context().close();
  });

  test("cannot open staff/terms/courses or district", async ({ browser }) => {
    const page = await loginAs(browser, DEMO.specialistTeacher.id);
    await expectRedirectedFromSiteAdmin(
      page,
      `/sites/${SITES.maple}/staff`,
      SITES.maple,
    );
    await expectRedirectedFromSiteAdmin(
      page,
      `/sites/${SITES.maple}/terms`,
      SITES.maple,
    );
    await expectRedirectedFromSiteAdmin(
      page,
      `/sites/${SITES.maple}/courses`,
      SITES.maple,
    );
    await expectRedirectedFromDistrict(page, "/district", SITES.maple);
    await page.context().close();
  });
});

test.describe("login form", () => {
  test("demo password signs the site admin into Live Demo School", async ({
    page,
  }) => {
    await loginWithForm(page, DEMO.siteAdminMaple.email);
    await expect(page).toHaveURL(new RegExp(`/sites/${SITES.maple}`));
    await expect(page.getByText("Live Demo School").first()).toBeVisible();
  });
});
