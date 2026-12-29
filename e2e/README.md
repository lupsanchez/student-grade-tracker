# Role and access Playwright tests

These tests run against **local demo mode** (`ENABLE_DEMO_MODE=true`) with the seeded Live Demo School file store. They do **not** attach Supabase and therefore do **not** exercise Postgres row-level security.

## Run locally

```bash
# Install browsers once (CI does this too)
pnpm exec playwright install chromium

# Starts Next.js in demo mode and runs the suite
pnpm test:e2e
```

Optional: point at an already-running demo server with `PLAYWRIGHT_BASE_URL=http://127.0.0.1:43147 pnpm test:e2e`.

## What is covered

| Role | Allowed | Denied (nav + direct URL) |
| --- | --- | --- |
| System admin | District overview, templates, school admin surfaces | — |
| Site admin | Own school Students / Staff / Terms / Courses, gradebook, `/api/report-cards` print | District routes, other schools |
| Homeroom teacher | My classes, grade entry, print assigned course | Staff / Terms / Courses / Students, district, other schools / unassigned courses |
| Specialist teacher | Assigned Kindergarten specials grading | Print (seed `canPrint: false`), Grade 3 course, Staff / Terms / Courses, district |

## RLS review (migrations — not executed by these tests)

Policies in `supabase/migrations` are intended to mirror app roles:

- District catalog writes: system admin only; reads are broadly authenticated (same pattern as `listYears` / `listScales` in the app layer).
- `sites` / students / courses / enrollments / course_teachers: members of that site (or system admin); writes for system/site admin.
- `grades`: assigned course teachers (via `can_grade_course`) or site/system admin.
- `attendance`: site members can read; writes use `can_grade_course` in SQL (stricter than the app’s site-admin-only import rule).

**Verified here:** Next.js page guards, cookie session roles in demo mode, gradebook UI affordances, and `/api/report-cards` authorization.

**Not verified here:** Supabase Auth sessions, live RLS enforcement, or production Live Demo School accounts.
