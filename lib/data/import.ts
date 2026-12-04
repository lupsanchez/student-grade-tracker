import { requireUser } from "@/lib/auth/session";
import { assertDemoModeAllowed, isSupabaseConfigured } from "@/lib/auth/config";
import { assertDistrict, assertSiteAdmin } from "@/lib/data/access";
import { findTemplateForGrade } from "@/lib/data/hydrate";
import { siteTermStructure, termsForSiteYear } from "@/lib/data/terms";
import { mutateState, loadState } from "@/lib/data/store";
import { csvCell, parseCsv, type CsvRow, type ImportResult } from "@/lib/csv/parse";
import type { ImportKind } from "@/lib/csv/samples";
import { normalizePrintCode, printCodesMatch } from "@/lib/documents/print-code";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  createStudentSupabase,
  updateStudentSupabase,
  addStaffSupabase,
  createCourseSupabase,
  updateCourseSupabase,
  getProfileByEmailSupabase,
  setCourseTeachersSupabase,
  setEnrollmentsSupabase,
} from "@/lib/data/supabase-repo";
import type {
  AttendanceRecord,
  Locale,
  SiteRole,
  StoreState,
  Student,
  TemplateItem,
  Term,
  Site,
  GradeLevel,
  AcademicYear,
} from "@/lib/types";

const id = () => crypto.randomUUID();

function emptyResult(): ImportResult {
  return { created: 0, updated: 0, skipped: 0, errors: [] };
}

async function getSites(): Promise<Site[]> {
  if (isSupabaseConfigured()) {
    const supabase = await createServerSupabase();
    const { data } = await supabase.from("sites").select("*");
    return (data || []).map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      address: row.address,
      createdAt: row.created_at,
    }));
  }
  return loadState().sites;
}

async function getGradeLevels(): Promise<GradeLevel[]> {
  if (isSupabaseConfigured()) {
    const supabase = await createServerSupabase();
    const { data } = await supabase.from("grade_levels").select("*");
    return (data || []).map((row) => ({
      id: row.id,
      code: row.code,
      nameEn: row.name_en,
      nameEs: row.name_es,
      sortOrder: row.sort_order,
    }));
  }
  return loadState().gradeLevels;
}

async function getYears(): Promise<AcademicYear[]> {
  if (isSupabaseConfigured()) {
    const supabase = await createServerSupabase();
    const { data } = await supabase.from("academic_years").select("*");
    return (data || []).map((row) => ({
      id: row.id,
      name: row.name,
      startDate: row.start_date,
      endDate: row.end_date,
    }));
  }
  return loadState().years;
}

function findSite(sites: Site[], code: string) {
  const needle = code.trim().toUpperCase();
  return sites.find((s) => s.code.toUpperCase() === needle);
}

function findGrade(gradeLevels: GradeLevel[], raw: string) {
  const value = raw.trim().toLowerCase().replace(/^grade\s+/, "");
  return gradeLevels.find(
    (g) => g.code.toLowerCase() === value || g.nameEn.toLowerCase() === raw.trim().toLowerCase(),
  );
}

function findYear(years: AcademicYear[], raw: string) {
  const compact = raw.trim().replace(/[–—]/g, "-");
  return years.find(
    (y) => y.name === raw.trim() || y.name.replace(/[–—]/g, "-") === compact,
  );
}

function localeOf(raw: string): Locale {
  return raw.trim().toLowerCase().startsWith("es") ? "es" : "en";
}

export async function importStudentsCsv(csv: string, lockedSiteId?: string) {
  const user = await requireUser();
  const { rows } = parseCsv(csv);
  
  if (isSupabaseConfigured()) {
    const result = emptyResult();
    const sites = await getSites();
    const gradeLevels = await getGradeLevels();
    const supabase = await createServerSupabase();
    
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const rowNo = index + 2;
      const siteCode = csvCell(row, "site_code", "site");
      const site = findSite(sites, siteCode);
      if (!site) {
        result.errors.push({ row: rowNo, message: `Unknown school code "${siteCode}".` });
        result.skipped++;
        continue;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        continue;
      }
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        continue;
      }
      const number = csvCell(row, "student_number", "id");
      const first = csvCell(row, "first_name", "first");
      const last = csvCell(row, "last_name", "last");
      const grade = findGrade(gradeLevels, csvCell(row, "grade", "grade_level"));
      if (!number || !first || !last || !grade) {
        result.errors.push({
          row: rowNo,
          message: "Need student_number, first_name, last_name, and a valid grade.",
        });
        result.skipped++;
        continue;
      }
      
      const { data: existing } = await supabase
        .from("students")
        .select("*")
        .eq("site_id", site.id)
        .eq("student_number", number)
        .maybeSingle();
      
      const next: Omit<Student, "id" | "siteId"> = {
        studentNumber: number,
        firstName: first,
        lastName: last,
        preferredName: csvCell(row, "preferred_name") || first,
        gradeLevelId: grade.id,
        homeLanguage: localeOf(csvCell(row, "home_language", "language")),
      };
      
      try {
        if (existing) {
          await updateStudentSupabase(existing.id, next);
          result.updated++;
        } else {
          await createStudentSupabase(site.id, next);
          result.created++;
        }
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "Database error.",
        });
        result.skipped++;
      }
    }
    return result;
  }
  
  return mutateState((state) => {
    const result = emptyResult();
    rows.forEach((row, index) => {
      const rowNo = index + 2;
      const siteCode = csvCell(row, "site_code", "site");
      const site = findSite(state.sites, siteCode);
      if (!site) {
        result.errors.push({ row: rowNo, message: `Unknown school code "${siteCode}".` });
        result.skipped++;
        return;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        return;
      }
      try {
        if (user.isSystemAdmin) {
          /* ok */
        } else {
          assertSiteAdmin(user, site.id);
        }
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        return;
      }
      const number = csvCell(row, "student_number", "id");
      const first = csvCell(row, "first_name", "first");
      const last = csvCell(row, "last_name", "last");
      const grade = findGrade(state.gradeLevels, csvCell(row, "grade", "grade_level"));
      if (!number || !first || !last || !grade) {
        result.errors.push({
          row: rowNo,
          message: "Need student_number, first_name, last_name, and a valid grade.",
        });
        result.skipped++;
        return;
      }
      const existing = state.students.find(
        (s) => s.siteId === site.id && s.studentNumber === number,
      );
      const next: Omit<Student, "id" | "siteId"> = {
        studentNumber: number,
        firstName: first,
        lastName: last,
        preferredName: csvCell(row, "preferred_name") || first,
        gradeLevelId: grade.id,
        homeLanguage: localeOf(csvCell(row, "home_language", "language")),
      };
      if (existing) {
        Object.assign(existing, next);
        result.updated++;
      } else {
        state.students.push({ id: id(), siteId: site.id, ...next });
        result.created++;
      }
    });
    return result;
  });
}



export async function importStaffCsv(csv: string, lockedSiteId?: string) {
  const user = await requireUser();
  const { rows } = parseCsv(csv);
  
  if (isSupabaseConfigured()) {
    const result = emptyResult();
    result.authInvited = 0;
    result.authLinked = 0;
    result.authSkipped = 0;
    const sites = await getSites();
    
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const rowNo = index + 2;
      const site = findSite(sites, csvCell(row, "site_code", "site"));
      if (!site) {
        result.errors.push({ row: rowNo, message: "Unknown school code." });
        result.skipped++;
        continue;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        continue;
      }
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        continue;
      }
      const email = csvCell(row, "email").toLowerCase();
      const fullName = csvCell(row, "full_name", "name");
      const roleRaw = csvCell(row, "role").toLowerCase();
      const role: SiteRole = roleRaw.includes("admin") ? "site_admin" : "teacher";
      if (!email || !fullName) {
        result.errors.push({ row: rowNo, message: "Need full_name and email." });
        result.skipped++;
        continue;
      }
      
      try {
        const staffResult = await addStaffSupabase(site.id, { fullName, email, role });
        result.created++;
        
        if (staffResult.authResult.success) {
          if (staffResult.authResult.action === "invited") {
            result.authInvited!++;
          } else if (staffResult.authResult.action === "linked") {
            result.authLinked!++;
          }
        } else {
          result.authSkipped!++;
          if (staffResult.authResult.reason !== "SUPABASE_SERVICE_ROLE_KEY not configured") {
            result.errors.push({
              row: rowNo,
              message: `Staff created but login not set up: ${staffResult.authResult.reason}`,
            });
          }
        }
      } catch (createError) {
        result.errors.push({
          row: rowNo,
          message: createError instanceof Error ? createError.message : "Database error.",
        });
        result.skipped++;
      }
    }
    return result;
  }
  
  return mutateState((state) => {
    const result = emptyResult();
    rows.forEach((row, index) => {
      const rowNo = index + 2;
      const site = findSite(state.sites, csvCell(row, "site_code", "site"));
      if (!site) {
        result.errors.push({ row: rowNo, message: "Unknown school code." });
        result.skipped++;
        return;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        return;
      }
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        return;
      }
      const email = csvCell(row, "email").toLowerCase();
      const fullName = csvCell(row, "full_name", "name");
      const roleRaw = csvCell(row, "role").toLowerCase();
      const role: SiteRole = roleRaw.includes("admin") ? "site_admin" : "teacher";
      if (!email || !fullName) {
        result.errors.push({ row: rowNo, message: "Need full_name and email." });
        result.skipped++;
        return;
      }
      let profile = state.profiles.find((p) => p.email.toLowerCase() === email);
      if (!profile) {
        assertDemoModeAllowed();
        profile = {
          id: id(),
          email,
          fullName,
          isSystemAdmin: false,
          password: "demo",
        };
        state.profiles.push(profile);
      } else {
        profile.fullName = fullName;
      }
      const membership = state.memberships.find(
        (m) => m.profileId === profile!.id && m.siteId === site.id,
      );
      if (membership) {
        membership.role = role;
        result.updated++;
      } else {
        state.memberships.push({
          id: id(),
          profileId: profile.id,
          siteId: site.id,
          role,
        });
        result.created++;
      }
    });
    return result;
  });
}



export async function importCoursesCsv(csv: string, lockedSiteId?: string) {
  const user = await requireUser();
  const { rows } = parseCsv(csv);
  
  if (isSupabaseConfigured()) {
    const result = emptyResult();
    const sites = await getSites();
    const years = await getYears();
    const gradeLevels = await getGradeLevels();
    const supabase = await createServerSupabase();
    
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const rowNo = index + 2;
      const site = findSite(sites, csvCell(row, "site_code", "site"));
      const year = findYear(years, csvCell(row, "year", "academic_year"));
      const grade = findGrade(gradeLevels, csvCell(row, "grade", "grade_level"));
      const name = csvCell(row, "name", "course");
      if (!site || !year || !grade || !name) {
        result.errors.push({
          row: rowNo,
          message: "Need site_code, year, grade, and name.",
        });
        result.skipped++;
        continue;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        continue;
      }
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        continue;
      }
      
      const { data: siteTerms, error: termsError } = await supabase
        .from("terms")
        .select("*")
        .eq("site_id", site.id)
        .eq("academic_year_id", year.id)
        .order("sort_order", { ascending: true });
      
      if (termsError) {
        result.errors.push({
          row: rowNo,
          message: `Failed to load terms: ${termsError.message}`,
        });
        result.skipped++;
        continue;
      }
      
      if (!siteTerms || siteTerms.length === 0) {
        result.errors.push({
          row: rowNo,
          message: `Set terms for ${site.code} in ${year.name} before importing courses.`,
        });
        result.skipped++;
        continue;
      }
      
      const termCount = siteTerms.length;
      const structure = termCount <= 2 ? "semester" : termCount >= 4 ? "quarter" : "trimester";
      
      const { data: templates, error: templatesError } = await supabase
        .from("report_card_templates")
        .select(`
          *,
          template_grade_levels!inner (
            grade_level_id
          )
        `)
        .eq("academic_year_id", year.id)
        .eq("status", "published")
        .eq("template_grade_levels.grade_level_id", grade.id);
      
      if (templatesError) {
        result.errors.push({
          row: rowNo,
          message: `Failed to load templates: ${templatesError.message}`,
        });
        result.skipped++;
        continue;
      }
      
      const matchingTemplate = (templates || [])
        .filter((t: any) => (t.term_structure ?? structure) === structure)
        .sort((a: any, b: any) => {
          if (a.locale === b.locale) return 0;
          if (a.locale === "en") return -1;
          if (b.locale === "en") return 1;
          return a.locale.localeCompare(b.locale);
        })[0];
      
      if (!matchingTemplate) {
        result.errors.push({
          row: rowNo,
          message: `No published ${structure} report card for ${grade.nameEn} in ${year.name}.`,
        });
        result.skipped++;
        continue;
      }
      
      const { data: existing } = await supabase
        .from("courses")
        .select("*")
        .eq("site_id", site.id)
        .eq("academic_year_id", year.id)
        .eq("name", name)
        .maybeSingle();
      
      try {
        let courseId: string;
        if (existing) {
          await updateCourseSupabase(existing.id, {
            gradeLevelId: grade.id,
            templateId: matchingTemplate.id,
          });
          courseId = existing.id;
          result.updated++;
        } else {
          const course = await createCourseSupabase(site.id, {
            name,
            academicYearId: year.id,
            gradeLevelId: grade.id,
            templateId: matchingTemplate.id,
          });
          courseId = course.id;
          result.created++;
        }
        
        const teacherEmail = csvCell(row, "teacher_email", "teacher").toLowerCase();
        if (teacherEmail) {
          const profile = await getProfileByEmailSupabase(teacherEmail);
          if (!profile) {
            result.errors.push({
              row: rowNo,
              message: `Teacher ${teacherEmail} is not on staff. Import staff first.`,
            });
          } else {
            const { data: existingTeachers } = await supabase
              .from("course_teachers")
              .select("*")
              .eq("course_id", courseId)
              .eq("profile_id", profile.id)
              .maybeSingle();
            
            if (!existingTeachers) {
              await setCourseTeachersSupabase(courseId, [{
                profileId: profile.id,
                canGrade: true,
                canPrint: true,
              }]);
            }
          }
        }
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "Database error.",
        });
        result.skipped++;
      }
    }
    return result;
  }
  
  return mutateState((state) => {
    const result = emptyResult();
    rows.forEach((row, index) => {
      const rowNo = index + 2;
      const site = findSite(state.sites, csvCell(row, "site_code", "site"));
      const year = findYear(state.years, csvCell(row, "year", "academic_year"));
      const grade = findGrade(state.gradeLevels, csvCell(row, "grade", "grade_level"));
      const name = csvCell(row, "name", "course");
      if (!site || !year || !grade || !name) {
        result.errors.push({
          row: rowNo,
          message: "Need site_code, year, grade, and name.",
        });
        result.skipped++;
        return;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        return;
      }
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        return;
      }
      const structure = siteTermStructure(state, site.id, year.id);
      if (!structure) {
        result.errors.push({
          row: rowNo,
          message: `Set terms for ${site.code} in ${year.name} before importing courses.`,
        });
        result.skipped++;
        return;
      }
      const template = findTemplateForGrade(state, year.id, grade.id, structure);
      if (!template) {
        result.errors.push({
          row: rowNo,
          message: `No published ${structure} report card for ${grade.nameEn} in ${year.name}.`,
        });
        result.skipped++;
        return;
      }
      let course = state.courses.find(
        (c) => c.siteId === site.id && c.academicYearId === year.id && c.name === name,
      );
      if (course) {
        course.gradeLevelId = grade.id;
        course.templateId = template.id;
        result.updated++;
      } else {
        course = {
          id: id(),
          siteId: site.id,
          academicYearId: year.id,
          gradeLevelId: grade.id,
          templateId: template.id,
          name,
        };
        state.courses.push(course);
        result.created++;
      }
      const teacherEmail = csvCell(row, "teacher_email", "teacher").toLowerCase();
      if (teacherEmail) {
        const profile = state.profiles.find((p) => p.email.toLowerCase() === teacherEmail);
        if (!profile) {
          result.errors.push({
            row: rowNo,
            message: `Teacher ${teacherEmail} is not on staff. Import staff first.`,
          });
        } else if (
          !state.courseTeachers.some((t) => t.courseId === course!.id && t.profileId === profile.id)
        ) {
          state.courseTeachers.push({
            id: id(),
            courseId: course.id,
            profileId: profile.id,
            canGrade: true,
            canPrint: true,
          });
        }
      }
    });
    return result;
  });
}



const SCALE_14_MARKS = [
  { code: "1", labelEn: "Beginning", labelEs: "Principiante" },
  { code: "2", labelEn: "Developing", labelEs: "En desarrollo" },
  { code: "3", labelEn: "Proficient", labelEs: "Competente" },
  { code: "4", labelEn: "Exceeds", labelEs: "Sobresaliente" },
];

function ensureScale(state: StoreState, raw: string) {
  const name = raw.trim();
  if (!name) return null;
  const existing = state.scales.find(
    (s) => s.name.toLowerCase() === name.toLowerCase() || (isFourPoint(name) && s.name === "1–4"),
  );
  if (existing) return existing;
  if (!isFourPoint(name)) {
    return state.scales.find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? null;
  }
  const scale = { id: id(), name: "1–4" };
  state.scales.push(scale);
  SCALE_14_MARKS.forEach((mark, i) => {
    state.marks.push({
      id: id(),
      scaleId: scale.id,
      code: mark.code,
      labelEn: mark.labelEn,
      labelEs: mark.labelEs,
      sortOrder: i + 1,
      isPassing: i > 0,
    });
  });
  return scale;
}

function isFourPoint(name: string) {
  const n = name.trim();
  return /^1\s*[-–to]+\s*4$/i.test(n) || /^1\s*,\s*2\s*,\s*3\s*,\s*4$/.test(n);
}

function isSkippedScale(name: string) {
  return /^comments?$/i.test(name.trim());
}

function parseItemType(raw: string): "mark" | "comment" {
  const value = raw.trim().toLowerCase();
  if (value === "c" || value === "comment" || value.includes("comment")) return "comment";
  return "mark";
}

const DEFAULT_SECTION_EN = "Line items";
const DEFAULT_SECTION_ES = "Criterios";

export function applyTemplateItemsImport(
  state: StoreState,
  templateId: string,
  rows: CsvRow[],
): ImportResult {
  const result = emptyResult();
  const template = state.templates.find((t) => t.id === templateId);
  if (!template) {
    result.errors.push({ row: 0, message: "Template not found." });
    return result;
  }
  const sectionIds = () =>
    new Set(state.sections.filter((s) => s.templateId === templateId).map((s) => s.id));

  rows.forEach((row, index) => {
    const rowNo = index + 2;
    const titleEnRaw = csvCell(row, "list_item_eng", "title_en", "item", "title");
    const titleEsRaw = csvCell(row, "list_item_span", "title_es");
    const locale = template.locale === "es" ? "es" : "en";
    const title = locale === "es" ? titleEsRaw || titleEnRaw : titleEnRaw || titleEsRaw;
    if (!title) {
      result.errors.push({
        row: rowNo,
        message: locale === "es" ? "Need list_item_span or title_es." : "Need list_item_eng or title_en.",
      });
      result.skipped++;
      return;
    }
    const titleEn = titleEnRaw || title;
    const titleEs = titleEsRaw || title;
    const sectionEnRaw = csvCell(row, "section_en", "section");
    const sectionEsRaw = csvCell(row, "section_es");
    const sectionEn = sectionEnRaw || (locale === "es" ? sectionEsRaw : "") || DEFAULT_SECTION_EN;
    const sectionEs = sectionEsRaw || (sectionEnRaw ? sectionEn : DEFAULT_SECTION_ES);
    const itemType = parseItemType(csvCell(row, "mark/comment", "type", "item_type"));
    const printCode = normalizePrintCode(csvCell(row, "print_code", "printcode"));
    const maxCharsRaw = csvCell(row, "char", "max_chars", "max_characters");
    const maxChars =
      itemType === "comment" ? (maxCharsRaw ? Number(maxCharsRaw) || 500 : 500) : undefined;

    const ids = sectionIds();
    let existing = printCode
      ? state.items.find((item) => ids.has(item.sectionId) && printCodesMatch(item.printCode, printCode))
      : undefined;

    const sectionName = locale === "es" ? sectionEs : sectionEn;
    let section = state.sections.find((s) => {
      if (s.templateId !== templateId) return false;
      const name = locale === "es" ? s.titleEs : s.titleEn;
      return name.toLowerCase() === sectionName.toLowerCase();
    });

    if (!existing && section) {
      const needle = title.toLowerCase();
      existing = state.items.find((item) => {
        if (item.sectionId !== section!.id) return false;
        const name = locale === "es" ? item.titleEs : item.titleEn;
        return name.toLowerCase() === needle;
      });
    }

    let saved = existing;
    if (existing) {
      existing.titleEn = titleEn;
      existing.titleEs = titleEs || existing.titleEs;
      existing.itemType = itemType;
      existing.maxChars = itemType === "comment" ? maxChars || 500 : undefined;
      if (printCode) existing.printCode = printCode;
      result.updated++;
    } else {
      if (!section) {
        const max = Math.max(
          0,
          ...state.sections.filter((s) => s.templateId === templateId).map((s) => s.sortOrder),
        );
        section = {
          id: id(),
          templateId,
          sortOrder: max + 1,
          titleEn: sectionEn,
          titleEs: sectionEs,
        };
        state.sections.push(section);
      }
      const sort = Math.max(
        0,
        ...state.items.filter((i) => i.sectionId === section!.id).map((i) => i.sortOrder),
      );
      const item: TemplateItem = {
        id: id(),
        sectionId: section.id,
        sortOrder: sort + 1,
        titleEn,
        titleEs,
        itemType,
        maxChars: itemType === "comment" ? maxChars || 500 : undefined,
        printCode,
      };
      state.items.push(item);
      saved = item;
      result.created++;
    }

    const scaleName = csvCell(row, "grade_scale", "scale");
    if (scaleName && itemType === "mark" && !isSkippedScale(scaleName)) {
      const scale = ensureScale(state, scaleName);
      if (scale && saved) saved.gradeScaleId = scale.id;
      else if (!scale) {
        result.errors.push({
          row: rowNo,
          message: `Unknown scale “${scaleName}”. Use 1-4, 1,2,3,4, or an existing scale name.`,
        });
      }
    }
  });
  return result;
}

export async function importTemplateItemsCsv(templateId: string, csv: string) {
  const user = await requireUser();
  assertDistrict(user);
  const { rows } = parseCsv(csv);
  
  if (isSupabaseConfigured()) {
    const { loadStateFromSupabase, addSectionSupabase, addItemSupabase, updateItemSupabase } = await import("@/lib/data/supabase-repo");
    const state = await loadStateFromSupabase();
    const result = emptyResult();
    const template = state.templates.find((t) => t.id === templateId);
    if (!template) {
      result.errors.push({ row: 0, message: "Template not found." });
      return result;
    }
    
    for (const [index, row] of rows.entries()) {
      const rowNo = index + 2;
      const titleEnRaw = csvCell(row, "list_item_eng", "title_en", "item", "title");
      const titleEsRaw = csvCell(row, "list_item_span", "title_es");
      const locale = template.locale === "es" ? "es" : "en";
      const title = locale === "es" ? titleEsRaw || titleEnRaw : titleEnRaw || titleEsRaw;
      if (!title) {
        result.errors.push({
          row: rowNo,
          message: locale === "es" ? "Need list_item_span or title_es." : "Need list_item_eng or title_en.",
        });
        result.skipped++;
        continue;
      }
      const titleEn = titleEnRaw || title;
      const titleEs = titleEsRaw || title;
      const sectionEnRaw = csvCell(row, "section_en", "section");
      const sectionEsRaw = csvCell(row, "section_es");
      const sectionEn = sectionEnRaw || (locale === "es" ? sectionEsRaw : "") || DEFAULT_SECTION_EN;
      const sectionEs = sectionEsRaw || (sectionEnRaw ? sectionEn : DEFAULT_SECTION_ES);
      const itemType = parseItemType(csvCell(row, "mark/comment", "type", "item_type"));
      const printCode = normalizePrintCode(csvCell(row, "print_code", "printcode"));
      const maxCharsRaw = csvCell(row, "char", "max_chars", "max_characters");
      const maxChars = itemType === "comment" ? (maxCharsRaw ? Number(maxCharsRaw) || 500 : 500) : undefined;
      
      const sectionIds = new Set(state.sections.filter((s) => s.templateId === templateId).map((s) => s.id));
      let existing = printCode
        ? state.items.find((item) => sectionIds.has(item.sectionId) && printCodesMatch(item.printCode, printCode))
        : undefined;
      
      const sectionName = locale === "es" ? sectionEs : sectionEn;
      let section = state.sections.find((s) => {
        if (s.templateId !== templateId) return false;
        const name = locale === "es" ? s.titleEs : s.titleEn;
        return name.toLowerCase() === sectionName.toLowerCase();
      });
      
      if (!existing && section) {
        const needle = title.toLowerCase();
        existing = state.items.find((item) => {
          if (item.sectionId !== section!.id) return false;
          const name = locale === "es" ? item.titleEs : item.titleEn;
          return name.toLowerCase() === needle;
        });
      }
      
      try {
        if (existing) {
          await updateItemSupabase(existing.id, {
            titleEn,
            titleEs: titleEs || existing.titleEs,
            itemType,
            maxChars: itemType === "comment" ? maxChars || 500 : undefined,
            printCode: printCode || existing.printCode,
            gradeScaleId: existing.gradeScaleId,
          });
          existing.titleEn = titleEn;
          existing.titleEs = titleEs || existing.titleEs;
          existing.itemType = itemType;
          existing.maxChars = itemType === "comment" ? maxChars || 500 : undefined;
          if (printCode) existing.printCode = printCode;
          result.updated++;
        } else {
          if (!section) {
            const newSection = await addSectionSupabase(templateId, {
              titleEn: sectionEn,
              titleEs: sectionEs,
            });
            section = {
              id: newSection.id,
              templateId: newSection.templateId,
              sortOrder: newSection.sortOrder,
              titleEn: newSection.titleEn,
              titleEs: newSection.titleEs,
              gradedBy: newSection.gradedBy,
            };
            state.sections.push(section);
          }
          const newItem = await addItemSupabase(section.id, {
            titleEn,
            titleEs,
            itemType,
            maxChars,
            printCode,
          });
          state.items.push({
            id: newItem.id,
            sectionId: newItem.sectionId,
            sortOrder: newItem.sortOrder,
            titleEn: newItem.titleEn,
            titleEs: newItem.titleEs,
            itemType: newItem.itemType,
            maxChars: newItem.maxChars,
            printCode: newItem.printCode,
            gradeScaleId: newItem.gradeScaleId,
          });
          result.created++;
        }
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "Failed to save item.",
        });
        result.skipped++;
      }
    }
    return result;
  }
  
  return mutateState((state) => applyTemplateItemsImport(state, templateId, rows));
}

function findTerm(state: StoreState, siteId: string, yearId: string, raw: string): Term | undefined {
  const terms = termsForSiteYear(state, siteId, yearId);
  const value = raw.trim().toLowerCase();
  if (!value) return undefined;
  const byName = terms.find(
    (t) => t.nameEn.toLowerCase() === value || t.nameEs.toLowerCase() === value,
  );
  if (byName) return byName;
  const digits = value.match(/(\d+)/);
  if (!digits) return undefined;
  const n = Number(digits[1]);
  return terms.find((t) => t.sortOrder === n);
}

function parseCount(raw: string, rowNo: number, field: string, result: ImportResult) {
  const value = raw.trim();
  if (!value) return 0;
  if (!/^\d+$/.test(value)) {
    result.errors.push({ row: rowNo, message: `${field} must be a whole number.` });
    return null;
  }
  return Number(value);
}

export async function importEnrollmentsCsv(csv: string, lockedSiteId?: string) {
  const user = await requireUser();
  const { rows } = parseCsv(csv);
  
  if (isSupabaseConfigured()) {
    const result = emptyResult();
    const sites = await getSites();
    const years = await getYears();
    const gradeLevels = await getGradeLevels();
    const supabase = await createServerSupabase();
    
    const courseEnrollmentMap = new Map<string, Set<string>>();
    
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const rowNo = index + 2;
      const site = findSite(sites, csvCell(row, "site_code", "site"));
      const year = findYear(years, csvCell(row, "year", "academic_year"));
      const grade = findGrade(gradeLevels, csvCell(row, "grade", "grade_level"));
      const courseName = csvCell(row, "course_name", "name", "course");
      const studentNumber = csvCell(row, "student_number", "student_id", "id");
      
      if (!site || !year || !grade || !courseName || !studentNumber) {
        result.errors.push({
          row: rowNo,
          message: "Need site_code, year, grade, course_name, and student_number.",
        });
        result.skipped++;
        continue;
      }
      
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        continue;
      }
      
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        continue;
      }
      
      const { data: course } = await supabase
        .from("courses")
        .select("*")
        .eq("site_id", site.id)
        .eq("academic_year_id", year.id)
        .eq("name", courseName)
        .maybeSingle();
      
      if (!course) {
        result.errors.push({
          row: rowNo,
          message: `Course "${courseName}" not found for ${site.code} in ${year.name}. Import courses first.`,
        });
        result.skipped++;
        continue;
      }
      
      const { data: student } = await supabase
        .from("students")
        .select("*")
        .eq("site_id", site.id)
        .eq("student_number", studentNumber)
        .maybeSingle();
      
      if (!student) {
        result.errors.push({
          row: rowNo,
          message: `Student ${studentNumber} not found at ${site.code}. Import students first.`,
        });
        result.skipped++;
        continue;
      }
      
      if (!courseEnrollmentMap.has(course.id)) {
        const { data: existing } = await supabase
          .from("enrollments")
          .select("student_id")
          .eq("course_id", course.id);
        courseEnrollmentMap.set(course.id, new Set((existing || []).map((e) => e.student_id)));
      }
      
      const enrollmentSet = courseEnrollmentMap.get(course.id)!;
      if (enrollmentSet.has(student.id)) {
        result.skipped++;
      } else {
        enrollmentSet.add(student.id);
        result.created++;
      }
    }
    
    for (const [courseId, studentIds] of courseEnrollmentMap.entries()) {
      try {
        await setEnrollmentsSupabase(courseId, Array.from(studentIds));
      } catch (error) {
        result.errors.push({
          row: 0,
          message: error instanceof Error ? error.message : "Failed to save enrollments.",
        });
      }
    }
    
    return result;
  }
  
  return mutateState((state) => {
    const result = emptyResult();
    rows.forEach((row, index) => {
      const rowNo = index + 2;
      const site = findSite(state.sites, csvCell(row, "site_code", "site"));
      const year = findYear(state.years, csvCell(row, "year", "academic_year"));
      const grade = findGrade(state.gradeLevels, csvCell(row, "grade", "grade_level"));
      const courseName = csvCell(row, "course_name", "name", "course");
      const studentNumber = csvCell(row, "student_number", "student_id", "id");
      
      if (!site || !year || !grade || !courseName || !studentNumber) {
        result.errors.push({
          row: rowNo,
          message: "Need site_code, year, grade, course_name, and student_number.",
        });
        result.skipped++;
        return;
      }
      
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        return;
      }
      
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        return;
      }
      
      const course = state.courses.find(
        (c) => c.siteId === site.id && c.academicYearId === year.id && c.name === courseName,
      );
      
      if (!course) {
        result.errors.push({
          row: rowNo,
          message: `Course "${courseName}" not found for ${site.code} in ${year.name}. Import courses first.`,
        });
        result.skipped++;
        return;
      }
      
      const student = state.students.find(
        (s) => s.siteId === site.id && s.studentNumber === studentNumber,
      );
      
      if (!student) {
        result.errors.push({
          row: rowNo,
          message: `Student ${studentNumber} not found at ${site.code}. Import students first.`,
        });
        result.skipped++;
        return;
      }
      
      const existing = state.enrollments.find(
        (e) => e.courseId === course.id && e.studentId === student.id,
      );
      
      if (existing) {
        result.skipped++;
      } else {
        assertDemoModeAllowed();
        state.enrollments.push({
          id: id(),
          courseId: course.id,
          studentId: student.id,
        });
        result.created++;
      }
    });
    return result;
  });
}

export async function importAttendanceCsv(csv: string, lockedSiteId?: string) {
  const user = await requireUser();
  const { rows } = parseCsv(csv);
  
  if (isSupabaseConfigured()) {
    const { loadStateFromSupabase, upsertAttendanceSupabase } = await import("@/lib/data/supabase-repo");
    const state = await loadStateFromSupabase();
    const result = emptyResult();
    
    for (const [index, row] of rows.entries()) {
      const rowNo = index + 2;
      const site = findSite(state.sites, csvCell(row, "site_code", "site"));
      if (!site) {
        result.errors.push({ row: rowNo, message: "Unknown school code." });
        result.skipped++;
        continue;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        continue;
      }
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        continue;
      }
      const year = findYear(state.years, csvCell(row, "year", "academic_year"));
      const term = year ? findTerm(state, site.id, year.id, csvCell(row, "term", "period")) : undefined;
      const number = csvCell(row, "student_number", "id");
      if (!year || !term || !number) {
        result.errors.push({
          row: rowNo,
          message: "Need student_number, year, and term (1, 2, 3, or Trimester 2).",
        });
        result.skipped++;
        continue;
      }
      const student = state.students.find(
        (s) => s.siteId === site.id && s.studentNumber === number,
      );
      if (!student) {
        result.errors.push({
          row: rowNo,
          message: `No student ${number} at ${site.code}. Import the roster first.`,
        });
        result.skipped++;
        continue;
      }
      const courseName = csvCell(row, "course", "course_name");
      const enrollments = state.enrollments.filter((enrollment) => {
        if (enrollment.studentId !== student.id) return false;
        if (!courseName) return true;
        const course = state.courses.find((c) => c.id === enrollment.courseId);
        return course?.name.toLowerCase().includes(courseName.toLowerCase());
      });
      if (enrollments.length === 0) {
        result.errors.push({
          row: rowNo,
          message: `${number} is not enrolled${courseName ? ` in ${courseName}` : ""}.`,
        });
        result.skipped++;
        continue;
      }
      const absences = parseCount(csvCell(row, "absent", "absences"), rowNo, "Absences", result);
      const tardies = parseCount(csvCell(row, "tardy", "tardies"), rowNo, "Tardies", result);
      if (absences === null || tardies === null) {
        result.skipped++;
        continue;
      }
      
      for (const enrollment of enrollments) {
        try {
          await upsertAttendanceSupabase({
            enrollmentId: enrollment.id,
            termId: term.id,
            absences,
            tardies,
          });
          result.created++;
        } catch (error) {
          result.errors.push({
            row: rowNo,
            message: error instanceof Error ? error.message : "Failed to save attendance.",
          });
          result.skipped++;
        }
      }
    }
    return result;
  }
  
  return mutateState((state) => {
    const result = emptyResult();
    if (!state.attendance) state.attendance = [];
    rows.forEach((row, index) => {
      const rowNo = index + 2;
      const site = findSite(state.sites, csvCell(row, "site_code", "site"));
      if (!site) {
        result.errors.push({ row: rowNo, message: "Unknown school code." });
        result.skipped++;
        return;
      }
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        return;
      }
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        return;
      }
      const year = findYear(state.years, csvCell(row, "year", "academic_year"));
      const term = year ? findTerm(state, site.id, year.id, csvCell(row, "term", "period")) : undefined;
      const number = csvCell(row, "student_number", "id");
      if (!year || !term || !number) {
        result.errors.push({
          row: rowNo,
          message: "Need student_number, year, and term (1, 2, 3, or Trimester 2).",
        });
        result.skipped++;
        return;
      }
      const student = state.students.find(
        (s) => s.siteId === site.id && s.studentNumber === number,
      );
      if (!student) {
        result.errors.push({
          row: rowNo,
          message: `No student ${number} at ${site.code}. Import the roster first.`,
        });
        result.skipped++;
        return;
      }
      const courseName = csvCell(row, "course", "course_name");
      const enrollments = state.enrollments.filter((enrollment) => {
        if (enrollment.studentId !== student.id) return false;
        const course = state.courses.find((c) => c.id === enrollment.courseId);
        if (!course || course.academicYearId !== year.id) return false;
        if (courseName && course.name.toLowerCase() !== courseName.toLowerCase()) return false;
        return true;
      });
      if (enrollments.length === 0) {
        result.errors.push({
          row: rowNo,
          message: courseName
            ? `Student ${number} is not enrolled in “${courseName}” for ${year.name}.`
            : `Student ${number} is not enrolled in a course for ${year.name}.`,
        });
        result.skipped++;
        return;
      }
      const absences = parseCount(csvCell(row, "absences", "absent"), rowNo, "absences", result);
      const tardies = parseCount(csvCell(row, "tardies", "tardy"), rowNo, "tardies", result);
      if (absences == null || tardies == null) {
        result.skipped++;
        return;
      }
      let created = false;
      for (const enrollment of enrollments) {
        const existing = state.attendance.find(
          (a) => a.enrollmentId === enrollment.id && a.termId === term.id,
        );
        if (existing) {
          existing.absences = absences;
          existing.tardies = tardies;
        } else {
          const next: AttendanceRecord = {
            id: id(),
            enrollmentId: enrollment.id,
            termId: term.id,
            absences,
            tardies,
          };
          state.attendance.push(next);
          created = true;
        }
      }
      if (created) result.created++;
      else result.updated++;
    });
    return result;
  });
}

export async function importGradesCsv(csv: string, lockedSiteId?: string) {
  const user = await requireUser();
  const { rows } = parseCsv(csv);
  
  if (isSupabaseConfigured()) {
    const result = emptyResult();
    const sites = await getSites();
    const years = await getYears();
    const supabase = await createServerSupabase();
    
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const rowNo = index + 2;
      const site = findSite(sites, csvCell(row, "site_code", "site"));
      const year = findYear(years, csvCell(row, "year", "academic_year"));
      const courseName = csvCell(row, "course_name", "course");
      const studentNumber = csvCell(row, "student_number", "student_id", "id");
      const termRaw = csvCell(row, "term", "marking_period", "grading_period", "period");
      
      if (!site || !year || !courseName || !studentNumber || !termRaw) {
        result.errors.push({
          row: rowNo,
          message: "Need site_code, year, course_name, student_number, and term.",
        });
        result.skipped++;
        continue;
      }
      
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        continue;
      }
      
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        continue;
      }
      
      const { data: course } = await supabase
        .from("courses")
        .select("*")
        .eq("site_id", site.id)
        .eq("academic_year_id", year.id)
        .eq("name", courseName)
        .maybeSingle();
      
      if (!course) {
        result.errors.push({
          row: rowNo,
          message: `Course "${courseName}" not found for ${site.code} in ${year.name}. Import courses first.`,
        });
        result.skipped++;
        continue;
      }
      
      const { data: student } = await supabase
        .from("students")
        .select("*")
        .eq("site_id", site.id)
        .eq("student_number", studentNumber)
        .maybeSingle();
      
      if (!student) {
        result.errors.push({
          row: rowNo,
          message: `Student ${studentNumber} not found at ${site.code}. Import students first.`,
        });
        result.skipped++;
        continue;
      }
      
      const { data: enrollment } = await supabase
        .from("enrollments")
        .select("*")
        .eq("course_id", course.id)
        .eq("student_id", student.id)
        .maybeSingle();
      
      if (!enrollment) {
        result.errors.push({
          row: rowNo,
          message: `Student ${studentNumber} is not enrolled in "${courseName}". Import enrollments first.`,
        });
        result.skipped++;
        continue;
      }
      
      const { data: siteTerms, error: termsError } = await supabase
        .from("terms")
        .select("*")
        .eq("site_id", site.id)
        .eq("academic_year_id", year.id)
        .order("sort_order", { ascending: true });
      
      if (termsError) {
        result.errors.push({
          row: rowNo,
          message: `Failed to load terms: ${termsError.message}`,
        });
        result.skipped++;
        continue;
      }
      
      const termValue = termRaw.trim().toLowerCase();
      let termDb = (siteTerms || []).find(
        (t: any) => t.name_en.toLowerCase() === termValue || t.name_es.toLowerCase() === termValue
      );
      
      if (!termDb) {
        const digits = termValue.match(/(\d+)/);
        if (digits) {
          const n = Number(digits[1]);
          termDb = (siteTerms || []).find((t: any) => t.sort_order === n);
        }
      }
      
      if (!termDb) {
        result.errors.push({
          row: rowNo,
          message: `Term "${termRaw}" not found for ${site.code} in ${year.name}.`,
        });
        result.skipped++;
        continue;
      }
      
      const itemTitle = csvCell(row, "template_item", "item", "line_item");
      const printCode = csvCell(row, "print_code", "printcode");
      
      if (!itemTitle && !printCode) {
        result.errors.push({
          row: rowNo,
          message: "Need template_item or print_code to identify which line item to grade.",
        });
        result.skipped++;
        continue;
      }
      
      const { data: templateItems } = await supabase
        .from("template_items")
        .select(`
          *,
          template_sections!inner (
            template_id
          )
        `)
        .eq("template_sections.template_id", course.template_id);
      
      if (!templateItems || templateItems.length === 0) {
        result.errors.push({
          row: rowNo,
          message: `No template items found for course template.`,
        });
        result.skipped++;
        continue;
      }
      
      const templateItem = templateItems.find((item: any) => {
        if (printCode && item.print_code) {
          return printCodesMatch(item.print_code, printCode);
        }
        if (itemTitle) {
          const titleMatch = item.title_en.toLowerCase() === itemTitle.toLowerCase() ||
                            item.title_es.toLowerCase() === itemTitle.toLowerCase();
          return titleMatch;
        }
        return false;
      });
      
      if (!templateItem) {
        result.errors.push({
          row: rowNo,
          message: `Template item "${itemTitle || printCode}" not found in course template.`,
        });
        result.skipped++;
        continue;
      }
      
      const markCode = csvCell(row, "mark_code", "mark", "grade", "score");
      const comment = csvCell(row, "comment");
      
      let markId: string | null = null;
      if (markCode && templateItem.item_type === "mark") {
        const { data: scaleMarks } = await supabase
          .from("grade_scale_marks")
          .select("*")
          .eq("scale_id", templateItem.grade_scale_id || "");
        
        const mark = (scaleMarks || []).find((m: any) => 
          m.code.toLowerCase() === markCode.toLowerCase()
        );
        
        if (!mark) {
          result.errors.push({
            row: rowNo,
            message: `Mark code "${markCode}" not found in the scale for this item.`,
          });
          result.skipped++;
          continue;
        }
        markId = mark.id;
      }
      
      try {
        const { data: existing } = await supabase
          .from("grades")
          .select("id")
          .eq("enrollment_id", enrollment.id)
          .eq("term_id", termDb.id)
          .eq("template_item_id", templateItem.id)
          .maybeSingle();
        
        if (existing) {
          await supabase
            .from("grades")
            .update({
              mark_id: markId,
              comment: comment || "",
            })
            .eq("id", existing.id);
          result.updated++;
        } else {
          await supabase
            .from("grades")
            .insert({
              enrollment_id: enrollment.id,
              term_id: termDb.id,
              template_item_id: templateItem.id,
              mark_id: markId,
              comment: comment || "",
            });
          result.created++;
        }
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "Database error.",
        });
        result.skipped++;
      }
    }
    
    return result;
  }
  
  return mutateState((state) => {
    const result = emptyResult();
    if (!state.grades) state.grades = [];
    
    rows.forEach((row, index) => {
      const rowNo = index + 2;
      const site = findSite(state.sites, csvCell(row, "site_code", "site"));
      const year = findYear(state.years, csvCell(row, "year", "academic_year"));
      const courseName = csvCell(row, "course_name", "course");
      const studentNumber = csvCell(row, "student_number", "student_id", "id");
      const termRaw = csvCell(row, "term", "marking_period", "grading_period", "period");
      
      if (!site || !year || !courseName || !studentNumber || !termRaw) {
        result.errors.push({
          row: rowNo,
          message: "Need site_code, year, course_name, student_number, and term.",
        });
        result.skipped++;
        return;
      }
      
      if (lockedSiteId && site.id !== lockedSiteId) {
        result.errors.push({ row: rowNo, message: `Row is for ${site.code}, not this school.` });
        result.skipped++;
        return;
      }
      
      try {
        if (!user.isSystemAdmin) assertSiteAdmin(user, site.id);
      } catch (error) {
        result.errors.push({
          row: rowNo,
          message: error instanceof Error ? error.message : "No permission.",
        });
        result.skipped++;
        return;
      }
      
      const course = state.courses.find(
        (c) => c.siteId === site.id && c.academicYearId === year.id && c.name === courseName,
      );
      
      if (!course) {
        result.errors.push({
          row: rowNo,
          message: `Course "${courseName}" not found for ${site.code} in ${year.name}. Import courses first.`,
        });
        result.skipped++;
        return;
      }
      
      const student = state.students.find(
        (s) => s.siteId === site.id && s.studentNumber === studentNumber,
      );
      
      if (!student) {
        result.errors.push({
          row: rowNo,
          message: `Student ${studentNumber} not found at ${site.code}. Import students first.`,
        });
        result.skipped++;
        return;
      }
      
      const enrollment = state.enrollments.find(
        (e) => e.courseId === course.id && e.studentId === student.id,
      );
      
      if (!enrollment) {
        result.errors.push({
          row: rowNo,
          message: `Student ${studentNumber} is not enrolled in "${courseName}". Import enrollments first.`,
        });
        result.skipped++;
        return;
      }
      
      const term = findTerm(state, site.id, year.id, termRaw);
      if (!term) {
        result.errors.push({
          row: rowNo,
          message: `Term "${termRaw}" not found for ${site.code} in ${year.name}.`,
        });
        result.skipped++;
        return;
      }
      
      const itemTitle = csvCell(row, "template_item", "item", "line_item");
      const printCode = csvCell(row, "print_code", "printcode");
      
      if (!itemTitle && !printCode) {
        result.errors.push({
          row: rowNo,
          message: "Need template_item or print_code to identify which line item to grade.",
        });
        result.skipped++;
        return;
      }
      
      const sectionIds = state.sections
        .filter((s) => s.templateId === course.templateId)
        .map((s) => s.id);
      
      const templateItems = state.items.filter((item) => sectionIds.includes(item.sectionId));
      
      if (templateItems.length === 0) {
        result.errors.push({
          row: rowNo,
          message: `No template items found for course template.`,
        });
        result.skipped++;
        return;
      }
      
      const templateItem = templateItems.find((item) => {
        if (printCode && item.printCode) {
          return printCodesMatch(item.printCode, printCode);
        }
        if (itemTitle) {
          const titleMatch = item.titleEn.toLowerCase() === itemTitle.toLowerCase() ||
                            item.titleEs.toLowerCase() === itemTitle.toLowerCase();
          return titleMatch;
        }
        return false;
      });
      
      if (!templateItem) {
        result.errors.push({
          row: rowNo,
          message: `Template item "${itemTitle || printCode}" not found in course template.`,
        });
        result.skipped++;
        return;
      }
      
      const markCode = csvCell(row, "mark_code", "mark", "grade", "score");
      const comment = csvCell(row, "comment");
      
      let markId: string | null = null;
      if (markCode && templateItem.itemType === "mark") {
        const scaleMarks = state.marks.filter((m) => m.scaleId === templateItem!.gradeScaleId);
        const mark = scaleMarks.find((m) => m.code.toLowerCase() === markCode.toLowerCase());
        
        if (!mark) {
          result.errors.push({
            row: rowNo,
            message: `Mark code "${markCode}" not found in the scale for this item.`,
          });
          result.skipped++;
          return;
        }
        markId = mark.id;
      }
      
      const existing = state.grades.find(
        (g) => g.enrollmentId === enrollment.id && g.termId === term.id && g.templateItemId === templateItem!.id,
      );
      
      if (existing) {
        existing.markId = markId;
        existing.comment = comment || "";
        result.updated++;
      } else {
        assertDemoModeAllowed();
        state.grades.push({
          id: id(),
          enrollmentId: enrollment.id,
          termId: term.id,
          templateItemId: templateItem.id,
          markId,
          comment: comment || "",
        });
        result.created++;
      }
    });
    
    return result;
  });
}

export async function runImport(kind: ImportKind, csv: string, opts?: { siteId?: string; templateId?: string }) {
  if (kind === "students") return importStudentsCsv(csv, opts?.siteId);
  if (kind === "staff") return importStaffCsv(csv, opts?.siteId);
  if (kind === "courses") return importCoursesCsv(csv, opts?.siteId);
  if (kind === "enrollments") return importEnrollmentsCsv(csv, opts?.siteId);
  if (kind === "grades") return importGradesCsv(csv, opts?.siteId);
  if (kind === "attendance") return importAttendanceCsv(csv, opts?.siteId);
  if (!opts?.templateId) throw new Error("Template is required for item import.");
  return importTemplateItemsCsv(opts.templateId, csv);
}
