import { expect, type Browser, type Page } from "@playwright/test";
import { IDS } from "../lib/ids";

export const DEMO = {
  systemAdmin: {
    id: IDS.userElena,
    email: "elena.voss@livedemo.school",
    password: "demo",
  },
  siteAdminMaple: {
    id: IDS.userMarco,
    email: "marco.santos@livedemo.school",
    password: "demo",
  },
  siteAdminCedar: {
    id: IDS.userLena,
    email: "lena.cho@demo.academy",
    password: "demo",
  },
  homeroomTeacher: {
    id: IDS.userPriya,
    email: "priya.shah@livedemo.school",
    password: "demo",
  },
  specialistTeacher: {
    id: IDS.userJordan,
    email: "jordan.lee@livedemo.school",
    password: "demo",
  },
} as const;

export const SITES = {
  maple: IDS.siteMaple,
  cedar: IDS.siteCedar,
} as const;

export const COURSES = {
  mapleG3: IDS.courseMapleG3,
  mapleK: IDS.courseMapleK,
  cedarG5: IDS.courseCedarG5,
} as const;

export const TERMS = {
  mapleT1: IDS.term1,
} as const;

export const TEMPLATES = {
  elementary: IDS.tmplElem,
} as const;

export async function loginAs(
  browser: Browser,
  profileId: string,
): Promise<Page> {
  const context = await browser.newContext();
  await context.addCookies([
    {
      name: "sis_session",
      value: profileId,
      url: "http://127.0.0.1:43147",
    },
  ]);
  return context.newPage();
}

export async function loginWithForm(
  page: Page,
  email: string,
  password = "demo",
) {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Assert a school-admin route sends teachers back to My classes. */
export async function expectRedirectedFromSiteAdmin(
  page: Page,
  path: string,
  siteId: string,
) {
  await page.goto(path);
  await expect(page).toHaveURL(new RegExp(`/sites/${siteId}/?$`));
  await expect(page.getByRole("heading", { name: "My classes" })).toBeVisible();
}

/** Assert a district route sends non–system-admins to their school home. */
export async function expectRedirectedFromDistrict(
  page: Page,
  path: string,
  siteId: string,
) {
  await page.goto(path);
  await expect(page).toHaveURL(new RegExp(`/sites/${siteId}`));
}

export function reportCardApiUrl(courseId: string, termId: string) {
  return `/api/report-cards?courseId=${courseId}&termId=${termId}`;
}

export function expectDeniedStatus(status: number) {
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).not.toBe(200);
}
