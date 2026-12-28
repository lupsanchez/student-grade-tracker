/**
 * Renders built-in report-card PDFs with @react-pdf/renderer and asserts
 * each student fits on at most 2 US Letter pages.
 *
 * Usage: pnpm exec tsx scripts/verify-report-card-pdf.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument } from "pdf-lib";
import { createElement } from "react";
import { defaultLayout } from "@/lib/data/layout";
import {
  ReportCardDocument,
  computeFitProfile,
  estimateContentHeight,
  maxContentBudget,
  MAX_PAGES_PER_STUDENT,
  type ReportCardInput,
} from "@/lib/pdf/report-card";
import type {
  AttendanceRecord,
  CourseDetail,
  Grade,
  GradeScaleMark,
  Student,
  TemplateDetail,
  Term,
  TermStructure,
} from "@/lib/types";

const OUT = join(process.cwd(), "tmp/report-card-verify");

function termsFor(structure: TermStructure): Term[] {
  const count = structure === "semester" ? 2 : structure === "quarter" ? 4 : 3;
  const label =
    structure === "semester" ? "Semester" : structure === "quarter" ? "Quarter" : "Trimester";
  const labelEs =
    structure === "semester" ? "Semestre" : structure === "quarter" ? "Trimestre académico" : "Trimestre";
  return Array.from({ length: count }, (_, i) => ({
    id: `term-${i + 1}`,
    academicYearId: "year-1",
    siteId: "site-1",
    sortOrder: i + 1,
    nameEn: `${label} ${i + 1}`,
    nameEs: `${labelEs} ${i + 1}`,
    startDate: "2026-08-01",
    endDate: "2027-06-15",
  }));
}

function buildMarks(): GradeScaleMark[] {
  return [
    {
      id: "m-e",
      scaleId: "scale-1",
      code: "E",
      labelEn: "Excellent",
      labelEs: "Excelente",
      sortOrder: 1,
      isPassing: true,
    },
    {
      id: "m-s",
      scaleId: "scale-1",
      code: "S",
      labelEn: "Satisfactory",
      labelEs: "Satisfactorio",
      sortOrder: 2,
      isPassing: true,
    },
    {
      id: "m-n",
      scaleId: "scale-1",
      code: "N",
      labelEn: "Needs improvement",
      labelEs: "Necesita mejorar",
      sortOrder: 3,
      isPassing: true,
    },
  ];
}

function buildTemplate(input: {
  name: string;
  structure: TermStructure;
  sectionCount: number;
  marksPerSection: number;
  withComments: boolean;
}): TemplateDetail {
  const marks = buildMarks();
  const sections = Array.from({ length: input.sectionCount }, (_, s) => {
    const sectionId = `sec-${s + 1}`;
    const markItems = Array.from({ length: input.marksPerSection }, (_, i) => ({
      id: `${sectionId}-mark-${i + 1}`,
      sectionId,
      sortOrder: i + 1,
      titleEn: `Skill ${s + 1}.${i + 1}`,
      titleEs: `Habilidad ${s + 1}.${i + 1}`,
      itemType: "mark" as const,
      gradeScaleId: "scale-1",
    }));
    const commentItems = input.withComments
      ? [
          {
            id: `${sectionId}-comment`,
            sectionId,
            sortOrder: markItems.length + 1,
            titleEn: `Comments ${s + 1}`,
            titleEs: `Comentarios ${s + 1}`,
            itemType: "comment" as const,
            maxChars: 280,
          },
        ]
      : [];
    return {
      id: sectionId,
      templateId: "tmpl-1",
      sortOrder: s + 1,
      titleEn: `Section ${s + 1}`,
      titleEs: `Sección ${s + 1}`,
      items: [...markItems, ...commentItems],
    };
  });

  return {
    id: "tmpl-1",
    termStructure: input.structure,
    name: input.name,
    status: "published",
    layout: {
      ...defaultLayout(),
      commentsPlacement: "bottom",
      table: {
        ...defaultLayout().table,
        showMarkCode: true,
        showMarkLabel: true,
        density: "spacious",
        criterionWidth: 62,
      },
    },
    locale: "en",
    html: "",
    scale: { id: "scale-1", name: "ESN" },
    marks,
    marksByScaleId: { "scale-1": marks },
    gradeLevelIds: ["gl-3"],
    sections,
  };
}

function buildCourse(template: TemplateDetail): CourseDetail {
  return {
    id: "course-1",
    siteId: "site-1",
    academicYearId: "year-1",
    gradeLevelId: "gl-3",
    templateId: template.id,
    name: "Grade 3 Homeroom — Verify",
    site: {
      id: "site-1",
      name: "Maple Elementary",
      code: "MPL",
      address: "1 Maple St",
      createdAt: "2026-01-01",
    },
    year: {
      id: "year-1",
      name: "2026–27",
      startDate: "2026-08-01",
      endDate: "2027-06-15",
    },
    gradeLevel: {
      id: "gl-3",
      code: "3",
      nameEn: "Grade 3",
      nameEs: "3.° grado",
      sortOrder: 3,
    },
    template,
    teachers: [],
    enrollments: [],
  };
}

function buildStudent(): Student {
  return {
    id: "stu-1",
    siteId: "site-1",
    studentNumber: "20260001",
    firstName: "Sofia",
    lastName: "Alvarez",
    preferredName: "Sofia",
    gradeLevelId: "gl-3",
    homeLanguage: "es",
  };
}

function buildGrades(input: {
  template: TemplateDetail;
  terms: Term[];
  gradedTermCount: number;
  enrollmentId: string;
  commentEverySection?: boolean;
}): Grade[] {
  const grades: Grade[] = [];
  const markIds = ["m-e", "m-s", "m-n"];
  let n = 0;
  for (let t = 0; t < input.gradedTermCount; t++) {
    const term = input.terms[t];
    for (const section of input.template.sections) {
      for (const item of section.items) {
        if (item.itemType === "mark") {
          grades.push({
            id: `g-${n++}`,
            enrollmentId: input.enrollmentId,
            termId: term.id,
            templateItemId: item.id,
            markId: markIds[n % markIds.length],
            comment: "",
          });
        } else if (input.commentEverySection || t === 0) {
          grades.push({
            id: `g-${n++}`,
            enrollmentId: input.enrollmentId,
            termId: term.id,
            templateItemId: item.id,
            markId: null,
            comment: `Term ${t + 1} notes for ${section.titleEn}: Sofia is growing steadily in this area and participates with care. Next steps include independent practice.`,
          });
        }
      }
    }
  }
  return grades;
}

function buildAttendance(terms: Term[], enrollmentId: string, filled: number): AttendanceRecord[] {
  return terms.slice(0, filled).map((term, i) => ({
    id: `att-${i}`,
    enrollmentId,
    termId: term.id,
    absences: i + 1,
    tardies: i,
  }));
}

async function pageCount(buffer: Buffer): Promise<number> {
  const doc = await PDFDocument.load(buffer);
  return doc.getPageCount();
}

async function renderCase(
  name: string,
  card: ReportCardInput,
): Promise<{ pages: number; path: string; estimated: number; budget: number }> {
  const profile = computeFitProfile(card);
  const estimated = estimateContentHeight(card, profile);
  const budget = maxContentBudget(profile);
  const element = createElement(ReportCardDocument, { cards: [card] });
  // react-pdf types expect DocumentProps; our wrapper is compatible at runtime.
  const buffer = Buffer.from(
    await renderToBuffer(element as Parameters<typeof renderToBuffer>[0]),
  );
  const pages = await pageCount(buffer);
  const pdfPath = join(OUT, `${name}.pdf`);
  writeFileSync(pdfPath, buffer);
  try {
    execFileSync("pdftoppm", ["-png", "-r", "120", pdfPath, join(OUT, name)], {
      stdio: "pipe",
    });
  } catch (error) {
    console.warn(`pdftoppm failed for ${name}:`, error);
  }
  return { pages, path: pdfPath, estimated, budget };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const student = buildStudent();
  const enrollmentId = "enr-1";
  let failed = 0;

  // 1) Standard: ~12 mark items, 3 trimesters, 2 graded
  {
    const structure: TermStructure = "trimester";
    const terms = termsFor(structure);
    const template = buildTemplate({
      name: "Elementary progress report",
      structure,
      sectionCount: 4,
      marksPerSection: 3,
      withComments: true,
    });
    const course = buildCourse(template);
    const card: ReportCardInput = {
      locale: "en",
      course,
      term: terms[1],
      terms,
      student,
      grades: buildGrades({
        template,
        terms,
        gradedTermCount: 2,
        enrollmentId,
        commentEverySection: false,
      }),
      attendance: buildAttendance(terms, enrollmentId, 2),
    };
    const markCount = template.sections.reduce(
      (n, s) => n + s.items.filter((i) => i.itemType === "mark").length,
      0,
    );
    const result = await renderCase("standard-trimester", card);
    const ok = result.pages <= MAX_PAGES_PER_STUDENT;
    console.log(
      `[standard] marks=${markCount} terms=3 graded=2 pages=${result.pages} est=${Math.round(result.estimated)} budget=${Math.round(result.budget)} ${ok ? "OK" : "FAIL"}`,
    );
    if (!ok) failed += 1;
  }

  // 2) Heavy: ~54 marks across sections, 4 quarters, comments on multiple terms
  {
    const structure: TermStructure = "quarter";
    const terms = termsFor(structure);
    const template = buildTemplate({
      name: "Dense elementary standards report",
      structure,
      sectionCount: 9,
      marksPerSection: 6,
      withComments: true,
    });
    const course = buildCourse(template);
    // Force spacious + labels so fit algorithm must tighten
    course.template.layout = {
      ...course.template.layout,
      type: { titleSize: "lg", bodySize: "lg" },
      table: {
        ...course.template.layout.table,
        density: "spacious",
        showMarkCode: true,
        showMarkLabel: true,
        criterionWidth: 55,
      },
      commentsPlacement: "inline",
    };
    const card: ReportCardInput = {
      locale: "en",
      course,
      term: terms[2],
      terms,
      student,
      grades: buildGrades({
        template: course.template,
        terms,
        gradedTermCount: 3,
        enrollmentId,
        commentEverySection: true,
      }),
      attendance: buildAttendance(terms, enrollmentId, 3),
    };
    const markCount = course.template.sections.reduce(
      (n, s) => n + s.items.filter((i) => i.itemType === "mark").length,
      0,
    );
    const result = await renderCase("heavy-quarters", card);
    const ok = result.pages <= MAX_PAGES_PER_STUDENT;
    console.log(
      `[heavy] marks=${markCount} terms=4 graded=3 pages=${result.pages} est=${Math.round(result.estimated)} budget=${Math.round(result.budget)} twoCol=${computeFitProfile(card).twoColumn} ${ok ? "OK" : "FAIL"}`,
    );
    if (!ok) failed += 1;
    if (result.pages > MAX_PAGES_PER_STUDENT) {
      console.error(
        `Heavy template exceeded ${MAX_PAGES_PER_STUDENT} pages (got ${result.pages}).`,
      );
    }
  }

  // 3) Batch: two students, each must start fresh and stay ≤2 pages
  {
    const structure: TermStructure = "trimester";
    const terms = termsFor(structure);
    const template = buildTemplate({
      name: "Batch check",
      structure,
      sectionCount: 5,
      marksPerSection: 4,
      withComments: true,
    });
    const course = buildCourse(template);
    const base = {
      locale: "en" as const,
      course,
      term: terms[0],
      terms,
      grades: buildGrades({
        template,
        terms,
        gradedTermCount: 2,
        enrollmentId,
      }),
      attendance: buildAttendance(terms, enrollmentId, 1),
    };
    const cards: ReportCardInput[] = [
      { ...base, student },
      {
        ...base,
        student: {
          ...student,
          id: "stu-2",
          firstName: "Mateo",
          lastName: "Chen",
          studentNumber: "20260002",
        },
      },
    ];
    const element = createElement(ReportCardDocument, { cards });
    const buffer = Buffer.from(
      await renderToBuffer(element as Parameters<typeof renderToBuffer>[0]),
    );
    const pages = await pageCount(buffer);
    const pdfPath = join(OUT, "batch-two-students.pdf");
    writeFileSync(pdfPath, buffer);
    execFileSync("pdftoppm", ["-png", "-r", "100", pdfPath, join(OUT, "batch-two-students")], {
      stdio: "pipe",
    });
    const ok = pages <= MAX_PAGES_PER_STUDENT * cards.length;
    console.log(`[batch] students=2 totalPages=${pages} maxAllowed=${MAX_PAGES_PER_STUDENT * 2} ${ok ? "OK" : "FAIL"}`);
    if (!ok) failed += 1;
  }

  console.log(`\nArtifacts written to ${OUT}`);
  if (failed > 0) {
    console.error(`\n${failed} case(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll PDF page-count checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
