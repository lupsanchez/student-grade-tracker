/**
 * Renders built-in report-card PDFs and asserts fit / content rules.
 *
 * Usage: pnpm verify:report-card-pdf
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { PDFDocument } from "pdf-lib";
import { defaultLayout } from "@/lib/data/layout";
import {
  ReportCardFitError,
  computeFitProfile,
  formatMarkCell,
  MAX_PAGES_PER_STUDENT,
  MIN_BODY_PT,
  renderReportCardsToBuffer,
  resolveMarkDisplay,
  resolveStudentPdf,
  type ReportCardInput,
} from "@/lib/pdf/report-card";
import type {
  AttendanceRecord,
  CourseDetail,
  Grade,
  GradeScaleMark,
  Locale,
  Student,
  TemplateDetail,
  TemplateLayout,
  Term,
  TermStructure,
} from "@/lib/types";

const OUT = join(process.cwd(), "tmp/report-card-verify");

type CaseRow = {
  name: string;
  pages: number | "error";
  bodySize: number | "-";
  outcome: "fit" | "message";
  note?: string;
};

const table: CaseRow[] = [];
let failed = 0;

function termsFor(structure: TermStructure): Term[] {
  const count = structure === "semester" ? 2 : structure === "quarter" ? 4 : 3;
  const label =
    structure === "semester" ? "Semester" : structure === "quarter" ? "Quarter" : "Trimester";
  const labelEs =
    structure === "semester"
      ? "Semestre"
      : structure === "quarter"
        ? "Trimestre académico"
        : "Trimestre";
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
  commentSections: number;
  maxChars?: number;
  longTitles?: boolean;
  locale?: Locale;
  layoutPatch?: Partial<TemplateLayout>;
}): TemplateDetail {
  const marks = buildMarks();
  const sections = Array.from({ length: input.sectionCount }, (_, s) => {
    const sectionId = `sec-${s + 1}`;
    const markItems = Array.from({ length: input.marksPerSection }, (_, i) => ({
      id: `${sectionId}-mark-${i + 1}`,
      sectionId,
      sortOrder: i + 1,
      titleEn: input.longTitles
        ? `Reads grade-level text with sufficient accuracy and fluency to support comprehension ${s + 1}.${i + 1}`
        : `Skill ${s + 1}.${i + 1}`,
      titleEs: input.longTitles
        ? `Lee textos de su grado con precisión y fluidez suficientes ${s + 1}.${i + 1}`
        : `Habilidad ${s + 1}.${i + 1}`,
      itemType: "mark" as const,
      gradeScaleId: "scale-1",
    }));
    const commentItems =
      s < input.commentSections
        ? [
            {
              id: `${sectionId}-comment`,
              sectionId,
              sortOrder: markItems.length + 1,
              titleEn: `Comments ${s + 1}`,
              titleEs: `Comentarios ${s + 1}`,
              itemType: "comment" as const,
              maxChars: input.maxChars ?? 500,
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

  const base = defaultLayout();
  return {
    id: "tmpl-1",
    termStructure: input.structure,
    name: input.name,
    status: "published",
    layout: normalizePatch(base, input.layoutPatch),
    locale: input.locale ?? "en",
    html: "",
    scale: { id: "scale-1", name: "ESN" },
    marks,
    marksByScaleId: { "scale-1": marks },
    gradeLevelIds: ["gl-3"],
    sections,
  };
}

function normalizePatch(
  base: TemplateLayout,
  patch?: Partial<TemplateLayout>,
): TemplateLayout {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    headerFields: { ...base.headerFields, ...patch.headerFields },
    table: { ...base.table, ...patch.table },
    type: { ...base.type, ...patch.type },
    colors: { ...base.colors, ...patch.colors },
    copy: { ...base.copy, ...patch.copy },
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

function buildStudent(n = 1): Student {
  return {
    id: `stu-${n}`,
    siteId: "site-1",
    studentNumber: `2026000${n}`,
    firstName: n === 1 ? "Sofia" : n === 2 ? "Mateo" : `Student${n}`,
    lastName: n === 1 ? "Alvarez" : n === 2 ? "Chen" : `Last${n}`,
    preferredName: "",
    gradeLevelId: "gl-3",
    homeLanguage: "es",
  };
}

function commentBody(chars: number, termIndex: number, sectionTitle: string) {
  const seed = `Term ${termIndex + 1} notes for ${sectionTitle}: Sofia is growing steadily in this area and participates with care. Next steps include independent practice. `;
  if (chars <= 0) return "";
  return seed.repeat(Math.ceil(chars / seed.length)).slice(0, chars);
}

function buildGrades(input: {
  template: TemplateDetail;
  terms: Term[];
  gradedTermCount: number;
  enrollmentId: string;
  commentChars: number;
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
          const max = item.maxChars ?? input.commentChars;
          grades.push({
            id: `g-${n++}`,
            enrollmentId: input.enrollmentId,
            termId: term.id,
            templateItemId: item.id,
            markId: null,
            comment: commentBody(Math.min(input.commentChars, max), t, section.titleEn),
          });
        }
      }
    }
  }
  return grades;
}

function buildAttendance(
  terms: Term[],
  enrollmentId: string,
  filled: number,
): AttendanceRecord[] {
  return terms.slice(0, filled).map((term, i) => ({
    id: `att-${i}`,
    enrollmentId,
    termId: term.id,
    absences: i + 1,
    tardies: i,
  }));
}

function pdfText(pdfPath: string): string {
  return execFileSync("pdftotext", ["-layout", pdfPath, "-"], {
    encoding: "utf8",
  });
}

function screenshot(pdfPath: string, stem: string, dpi = 120) {
  execFileSync("pdftoppm", ["-png", "-r", String(dpi), pdfPath, join(OUT, stem)], {
    stdio: "pipe",
  });
}

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error(`ASSERT: ${msg}`);
    failed += 1;
  }
}

async function runFitCase(
  name: string,
  card: ReportCardInput,
  opts?: { expectMessage?: boolean; screenshotStem?: string; requireSnippets?: string[] },
) {
  try {
    const result = await resolveStudentPdf(card);
    writeFileSync(join(OUT, `${name}.pdf`), result.buffer);
    if (opts?.screenshotStem) screenshot(join(OUT, `${name}.pdf`), opts.screenshotStem);
    const text = pdfText(join(OUT, `${name}.pdf`));
    for (const snip of opts?.requireSnippets ?? []) {
      assert(text.includes(snip), `${name} missing snippet: ${JSON.stringify(snip)}`);
    }
    // Graded marks should appear (codes present in default fixtures).
    assert(/\b[ESN]\b/.test(text) || /Excellent|Satisfactory|Excelente/.test(text), `${name}: no marks visible`);
    if (opts?.expectMessage) {
      console.error(`[${name}] expected fit message but card fit on ${result.pages} page(s)`);
      failed += 1;
      table.push({
        name,
        pages: result.pages,
        bodySize: result.bodySize,
        outcome: "fit",
        note: "expected message",
      });
      return;
    }
    assert(result.pages <= MAX_PAGES_PER_STUDENT, `${name} pages=${result.pages}`);
    assert(result.bodySize >= MIN_BODY_PT, `${name} bodySize below floor`);
    table.push({
      name,
      pages: result.pages,
      bodySize: result.bodySize,
      outcome: "fit",
    });
    console.log(
      `[fit] ${name}: pages=${result.pages} body=${result.bodySize} passes=${result.renderPasses} OK`,
    );
  } catch (error) {
    if (error instanceof ReportCardFitError) {
      table.push({
        name,
        pages: error.pages,
        bodySize: "-",
        outcome: "message",
        note: error.message.slice(0, 140),
      });
      // expectMessage === false → must fit (message is a failure)
      // expectMessage === true  → must message
      // expectMessage omitted   → either fit or a clear named message is OK
      if (opts?.expectMessage === false) {
        console.error(`[${name}] unexpected fit error: ${error.message}`);
        failed += 1;
      } else {
        assert(
          error.message.includes(card.student.firstName) ||
            error.message.includes(card.student.lastName),
          `${name}: error must name the student`,
        );
        assert(error.pages > MAX_PAGES_PER_STUDENT, `${name}: error pages should be >2`);
        console.log(`[message] ${name}: pages=${error.pages} (clear error) OK`);
      }
      return;
    }
    throw error;
  }
}

function makeCard(input: {
  structure: TermStructure;
  sections: number;
  marksPerSection: number;
  commentSections: number;
  graded: number;
  commentChars: number;
  commentEverySection?: boolean;
  placement?: "inline" | "bottom";
  longTitles?: boolean;
  locale?: Locale;
  table?: Partial<TemplateLayout["table"]>;
  type?: Partial<TemplateLayout["type"]>;
  studentN?: number;
  name?: string;
}): ReportCardInput {
  const terms = termsFor(input.structure);
  const template = buildTemplate({
    name: input.name ?? "Verify template",
    structure: input.structure,
    sectionCount: input.sections,
    marksPerSection: input.marksPerSection,
    commentSections: input.commentSections,
    maxChars: Math.max(input.commentChars, 80),
    longTitles: input.longTitles,
    locale: input.locale,
    layoutPatch: {
      commentsPlacement: input.placement ?? "inline",
      type: { titleSize: "lg", bodySize: "lg", ...input.type },
      table: {
        showMarkCode: true,
        showMarkLabel: true,
        density: "spacious",
        criterionWidth: 55,
        ...input.table,
      },
    },
  });
  const course = buildCourse(template);
  const student = buildStudent(input.studentN ?? 1);
  const enrollmentId = `enr-${student.id}`;
  return {
    locale: input.locale ?? "en",
    course,
    term: terms[Math.min(input.graded - 1, terms.length - 1)],
    terms,
    student,
    grades: buildGrades({
      template,
      terms,
      gradedTermCount: input.graded,
      enrollmentId,
      commentChars: input.commentChars,
      commentEverySection: input.commentEverySection ?? true,
    }),
    attendance: buildAttendance(terms, enrollmentId, input.graded),
  };
}

async function main() {
  mkdirSync(OUT, { recursive: true });

  // --- Unit: marks never blank when labels-only ---
  {
    const marks = new Map(buildMarks().map((m) => [m.id, m]));
    for (const structure of ["semester", "trimester", "quarter"] as TermStructure[]) {
      const display = resolveMarkDisplay({ showMarkCode: false, showMarkLabel: true });
      assert(display.showMarkLabel, `${structure} labels-only keeps labels`);
      assert(!display.showMarkCode, `${structure} labels-only keeps codes off`);
      const text = formatMarkCell(
        { id: "g", enrollmentId: "e", termId: "t", templateItemId: "i", markId: "m-s", comment: "" },
        marks,
        "en",
        { showMarkCode: false, showMarkLabel: true },
      );
      assert(text.includes("Satisfactory"), `${structure} labels-only prints label, got "${text}"`);
      // Fit profile must not blank labels-only even for quarters.
      const card = makeCard({
        structure,
        sections: 2,
        marksPerSection: 2,
        commentSections: 0,
        graded: structure === "semester" ? 2 : structure === "trimester" ? 3 : 4,
        commentChars: 0,
        table: { showMarkCode: false, showMarkLabel: true, density: "compact" },
        type: { titleSize: "md", bodySize: "md" },
      });
      const profile = computeFitProfile(card);
      const resolved = resolveMarkDisplay(profile);
      assert(
        resolved.showMarkLabel || resolved.showMarkCode,
        `${structure} profile must show something`,
      );
      assert(
        !(profile.showMarkCode === false && profile.showMarkLabel === false),
        `${structure} profile must not blank both`,
      );
      // If template was labels-only, labels must remain.
      assert(profile.showMarkLabel === true, `${structure} labels-only profile kept labels`);
    }
    console.log("[unit] labels-only mark display OK for semester/trimester/quarter");
  }

  // --- Standard ---
  await runFitCase(
    "standard-trimester",
    makeCard({
      structure: "trimester",
      sections: 4,
      marksPerSection: 3,
      commentSections: 1,
      graded: 2,
      commentChars: 180,
      commentEverySection: false,
      placement: "bottom",
      table: { density: "compact", criterionWidth: 70 },
      type: { titleSize: "md", bodySize: "md" },
    }),
    { requireSnippets: ["Sofia", "T1", "T2", "T3"] },
  );

  // --- Dense cases from earlier probe (all 4 quarters graded) ---
  const denseBase = {
    structure: "quarter" as const,
    sections: 9,
    marksPerSection: 6,
    commentSections: 9,
    graded: 4,
    commentEverySection: true as const,
  };

  for (const chars of [150, 280, 500]) {
    for (const placement of ["inline", "bottom"] as const) {
      const name = `q4-54items-9comments-${chars}-${placement}`;
      // 150-char inline should fit; heavier comment loads may fit or return a clear message.
      await runFitCase(
        name,
        makeCard({
          ...denseBase,
          commentChars: chars,
          placement,
          name: `Dense ${chars} ${placement}`,
        }),
        {
          expectMessage: chars === 150 && placement === "inline" ? false : undefined,
          screenshotStem:
            name === "q4-54items-9comments-150-inline" ? "dense-passing" : undefined,
          requireSnippets:
            chars === 150 && placement === "inline"
              ? [
                  "Sofia",
                  "Q1",
                  "Q4",
                  "Section 1",
                  "growing steadily",
                  "Absences",
                ]
              : undefined,
        },
      );
    }
  }

  await runFitCase(
    "q4-54items-1comment-500",
    makeCard({
      structure: "quarter",
      sections: 9,
      marksPerSection: 6,
      commentSections: 1,
      graded: 4,
      commentChars: 500,
      placement: "bottom",
      name: "54 marks one comment",
    }),
    { requireSnippets: ["Q1", "Q2", "Q3", "Q4"] },
  );

  await runFitCase(
    "q4-60items-longtitles-2comments-500",
    makeCard({
      structure: "quarter",
      sections: 10,
      marksPerSection: 6,
      commentSections: 2,
      graded: 4,
      commentChars: 500,
      longTitles: true,
      placement: "inline",
      name: "60 long titles",
    }),
  );

  // Labels-only for each structure — must fit and show labels in PDF text.
  for (const structure of ["semester", "trimester", "quarter"] as TermStructure[]) {
    const graded = structure === "semester" ? 2 : structure === "trimester" ? 3 : 4;
    const card = makeCard({
      structure,
      sections: 3,
      marksPerSection: 3,
      commentSections: 1,
      graded,
      commentChars: 120,
      commentEverySection: false,
      placement: "bottom",
      table: {
        showMarkCode: false,
        showMarkLabel: true,
        density: "compact",
        criterionWidth: 65,
      },
      type: { titleSize: "md", bodySize: "md" },
      name: `Labels-only ${structure}`,
    });
    const stem = structure === "quarter" ? "labels-only-quarter" : undefined;
    await runFitCase(`labels-only-${structure}`, card, {
      screenshotStem: stem,
      requireSnippets: ["Satisfactory", "Excellent", "Needs improvement"],
    });
  }

  // Spanish
  await runFitCase(
    "spanish-trimester",
    makeCard({
      structure: "trimester",
      sections: 4,
      marksPerSection: 3,
      commentSections: 1,
      graded: 2,
      commentChars: 160,
      commentEverySection: false,
      locale: "es",
      placement: "bottom",
      table: { density: "compact" },
      type: { titleSize: "md", bodySize: "md" },
      name: "Informe ES",
    }),
    { requireSnippets: ["ESTUDIANTE", "Periodos", "T1"] },
  );

  // Batch: per-student page numbers + second student screenshot
  {
    const cards = [1, 2].map((n) =>
      makeCard({
        structure: "trimester",
        sections: 5,
        marksPerSection: 4,
        commentSections: 1,
        graded: 2,
        commentChars: 200,
        commentEverySection: false,
        placement: "bottom",
        table: { density: "compact", criterionWidth: 68 },
        type: { titleSize: "md", bodySize: "md" },
        studentN: n,
      }),
    );
    const started = Date.now();
    const { buffer, students, totalMs } = await renderReportCardsToBuffer(cards);
    const pdfPath = join(OUT, "batch-two-students.pdf");
    writeFileSync(pdfPath, buffer);
    screenshot(pdfPath, "batch-two-students", 100);
    const mergedPages = (await PDFDocument.load(buffer)).getPageCount();
    const text = pdfText(pdfPath);
    assert(students.length === 2, "batch student count");
    assert(
      students.every((s) => s.pages <= MAX_PAGES_PER_STUDENT),
      "batch each student ≤2",
    );
    assert(
      mergedPages === students.reduce((n, s) => n + s.pages, 0),
      "merged page sum",
    );
    // Per-student numbering: each card uses Page 1/N locally before merge.
    assert(text.includes("Page 1/"), "batch has Page 1/");
    assert(/Page 1\/[12]/.test(text), "batch per-student page 1");
    // Must not only show global 3/4 style without local restart — after merge,
    // text layer still has each student's "Page 1/2" (or 1/1) burned in.
    const pageOneHits = (text.match(/Page 1\//g) || []).length;
    assert(pageOneHits >= 2, `batch should restart page numbers (got ${pageOneHits}× Page 1/)`);
    assert(text.includes("Alvarez") && text.includes("Chen"), "batch both students");
    table.push({
      name: "batch-two-students",
      pages: mergedPages,
      bodySize: students[0].bodySize,
      outcome: "fit",
      note: `per-student pages ${students.map((s) => s.pages).join("+")}; ${totalMs}ms`,
    });
    console.log(
      `[batch] students=2 pages=${mergedPages} (${students.map((s) => s.pages).join("+")}) totalMs=${totalMs} wall=${Date.now() - started} OK`,
    );

    // Timing probe: ~30 similar students (sequential) for Vercel report.
    const classCards = Array.from({ length: 30 }, (_, i) =>
      makeCard({
        structure: "trimester",
        sections: 5,
        marksPerSection: 3,
        commentSections: 1,
        graded: 2,
        commentChars: 140,
        commentEverySection: false,
        placement: "bottom",
        table: { density: "compact", criterionWidth: 70 },
        type: { titleSize: "md", bodySize: "md" },
        studentN: i + 1,
      }),
    );
    const classResult = await renderReportCardsToBuffer(classCards);
    console.log(
      `[timing] class of ${classCards.length}: ${classResult.totalMs}ms ` +
        `(~${Math.round(classResult.totalMs / classCards.length)}ms/student, ` +
        `${classResult.students.reduce((n, s) => n + s.renderPasses, 0)} render passes)`,
    );
    table.push({
      name: "timing-class-30",
      pages: classResult.students.reduce((n, s) => n + s.pages, 0),
      bodySize: classResult.students[0]?.bodySize ?? "-",
      outcome: "fit",
      note: `${classResult.totalMs}ms total`,
    });
  }

  // Post-process dense optional cases: any that threw without expectMessage already failed;
  // any that fitted are OK. For cases where we left expectMessage undefined and got a message,
  // runFitCase already recorded outcome=message as OK only when expectMessage was true.
  // Fix: for dense cases with undefined expectMessage, treat message as success.
  // Looking at runFitCase - if expectMessage is undefined and we get FitError, it counts as failure!
  // I need to fix that for the heavy optional cases.

  console.log("\n=== Results ===");
  console.log(
    "case".padEnd(48) +
      "pages".padStart(8) +
      "body".padStart(8) +
      "  outcome",
  );
  for (const row of table) {
    console.log(
      row.name.padEnd(48) +
        String(row.pages).padStart(8) +
        String(row.bodySize).padStart(8) +
        `  ${row.outcome}` +
        (row.note ? `  (${row.note})` : ""),
    );
  }

  console.log(`\nArtifacts: ${OUT}`);
  if (failed > 0) {
    console.error(`\n${failed} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("\nAll checks passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
