import { createElement } from "react";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument } from "pdf-lib";
import {
  BODY_PT,
  isDarkHex,
  layoutFooter,
  layoutTitle,
  mixHex,
  normalizeLayout,
  PDF_CONTENT_WIDTH,
  TITLE_PT,
} from "@/lib/data/layout";
import { shortTermLabel, structureFromTermCount } from "@/lib/data/terms";
import { ensurePdfFonts, PDF_SANS } from "@/lib/pdf/fonts";
import type {
  AttendanceRecord,
  CourseDetail,
  Grade,
  Locale,
  Student,
  TemplateLayout,
  Term,
  TermStructure,
} from "@/lib/types";

/** US Letter height in PDF points. */
export const US_LETTER_HEIGHT = 792;
/** Hard limit: each student must fit on at most two pages. */
export const MAX_PAGES_PER_STUDENT = 2;
/** Smallest body text size we will use while fitting. */
export const MIN_BODY_PT = 6.5;
/**
 * Plus Jakarta Sans runs slightly taller/wider than Helvetica in @react-pdf,
 * so height estimates are scaled up before fit tightening.
 */
export const PDF_SANS_HEIGHT_FACTOR = 1.24;

export type ReportCardInput = {
  locale: Locale;
  course: CourseDetail;
  /** Selected / "as of" term from the print request (kept for context). */
  term: Term;
  /** All terms for the course school year, in sort order. */
  terms: Term[];
  student: Student;
  /** Grades across all terms for this student. */
  grades: Grade[];
  attendance?: AttendanceRecord[];
};

export type FitProfile = {
  titleSize: number;
  bodySize: number;
  rowPad: number;
  pagePadTop: number;
  pagePadBottom: number;
  pagePadX: number;
  metaPad: number;
  sectionPadY: number;
  headerGap: number;
  signGap: number;
  twoColumn: boolean;
  /** Marks in two columns; comments always full-width below for denser packing. */
  marksTwoColumnCommentsBelow: boolean;
  compactComments: boolean;
  showMarkLabel: boolean;
  showMarkCode: boolean;
  markColWidth: number;
  criterionFlex: number;
};

export type StudentRenderResult = {
  studentId: string;
  studentName: string;
  pages: number;
  bodySize: number;
  buffer: Uint8Array;
  renderPasses: number;
};

export type ReportCardsRenderResult = {
  buffer: Uint8Array;
  students: StudentRenderResult[];
  totalMs: number;
};

/** Thrown when a student card cannot fit on ≤2 pages at the minimum text size. */
export class ReportCardFitError extends Error {
  readonly studentName: string;
  readonly studentId: string;
  readonly pages: number;
  readonly locale: Locale;

  constructor(input: {
    studentName: string;
    studentId: string;
    pages: number;
    locale: Locale;
    message: string;
  }) {
    super(input.message);
    this.name = "ReportCardFitError";
    this.studentName = input.studentName;
    this.studentId = input.studentId;
    this.pages = input.pages;
    this.locale = input.locale;
  }
}

const copy = {
  en: {
    district: "Student Report Cards",
    student: "Student",
    grade: "Grade",
    school: "School",
    term: "Terms",
    year: "Year",
    id: "Student ID",
    comments: "Comments",
    teacher: "Teacher signature",
    parent: "Parent / guardian signature",
    attendance: "Attendance",
    absences: "Absences",
    tardies: "Tardies",
    page: "Page",
  },
  es: {
    district: "Student Report Cards",
    student: "Estudiante",
    grade: "Grado",
    school: "Escuela",
    term: "Periodos",
    year: "Año",
    id: "Número de estudiante",
    comments: "Comentarios",
    teacher: "Firma del maestro",
    parent: "Firma del padre / tutor",
    attendance: "Asistencia",
    absences: "Ausencias",
    tardies: "Tardanzas",
    page: "Página",
  },
};

function t<K extends keyof typeof copy.en>(locale: Locale, key: K) {
  return copy[locale][key];
}

function studentDisplayName(student: Student) {
  return `${student.firstName} ${student.lastName}`.trim();
}

function termStructureOf(card: ReportCardInput): TermStructure {
  return (
    card.course.template.termStructure ??
    structureFromTermCount(card.terms.length || 3)
  );
}

function commentText(raw: string, maxChars?: number) {
  const text = raw.trim();
  if (!text) return "";
  return maxChars ? text.slice(0, maxChars) : text;
}

/** Grades keyed by `templateItemId:termId`. */
function gradeIndex(grades: Grade[]) {
  const map = new Map<string, Grade>();
  for (const g of grades) {
    map.set(`${g.templateItemId}:${g.termId}`, g);
  }
  return map;
}

function markLookup(course: CourseDetail) {
  return new Map(course.template.marks.map((m) => [m.id, m]));
}

/**
 * Resolve mark display flags so a graded cell is never blank.
 * Labels-only templates keep labels; codes-only keep codes; if both were
 * somehow off, fall back to the mark code.
 */
export function resolveMarkDisplay(opts: {
  showMarkCode: boolean;
  showMarkLabel: boolean;
}): { showMarkCode: boolean; showMarkLabel: boolean } {
  if (opts.showMarkCode || opts.showMarkLabel) {
    return { showMarkCode: opts.showMarkCode, showMarkLabel: opts.showMarkLabel };
  }
  return { showMarkCode: true, showMarkLabel: false };
}

export function formatMarkCell(
  grade: Grade | undefined,
  marks: Map<string, { code: string; labelEn: string; labelEs: string }>,
  locale: Locale,
  opts: { showMarkCode: boolean; showMarkLabel: boolean },
): string {
  const mark = grade?.markId ? marks.get(grade.markId) : null;
  if (!mark) return "";
  const display = resolveMarkDisplay(opts);
  const code = display.showMarkCode ? mark.code : "";
  const label = display.showMarkLabel
    ? locale === "es"
      ? mark.labelEs
      : mark.labelEn
    : "";
  return [code, label].filter(Boolean).join(" ").trim();
}

type ContentStats = {
  markItemCount: number;
  sectionCount: number;
  commentBlocks: number;
  commentChars: number;
  hasAttendance: boolean;
  termCount: number;
};

export function collectContentStats(card: ReportCardInput): ContentStats {
  const byItemTerm = gradeIndex(card.grades);
  let markItemCount = 0;
  let sectionCount = 0;
  let commentBlocks = 0;
  let commentChars = 0;
  for (const section of card.course.template.sections) {
    const markItems = section.items.filter((i) => i.itemType === "mark");
    const commentItems = section.items.filter((i) => i.itemType === "comment");
    if (markItems.length > 0) {
      sectionCount += 1;
      markItemCount += markItems.length;
    }
    for (const item of commentItems) {
      for (const term of card.terms) {
        const g = byItemTerm.get(`${item.id}:${term.id}`);
        const text = commentText(g?.comment ?? "", item.maxChars);
        if (text) {
          commentBlocks += 1;
          commentChars += text.length;
        }
      }
    }
  }
  return {
    markItemCount,
    sectionCount,
    commentBlocks,
    commentChars,
    hasAttendance: Boolean(card.attendance && card.attendance.length > 0),
    termCount: Math.max(1, card.terms.length),
  };
}

function usablePageHeight(profile: FitProfile) {
  return US_LETTER_HEIGHT - profile.pagePadTop - profile.pagePadBottom;
}

/**
 * Rough content-height estimate in PDF points for one student card.
 * Used as a first pass before verifying with the actual rendered page count.
 */
export function estimateContentHeight(card: ReportCardInput, profile: FitProfile): number {
  const stats = collectContentStats(card);
  const layout = normalizeLayout(card.course.template.layout);
  const headerCells = [
    layout.headerFields.student,
    layout.headerFields.id,
    layout.headerFields.grade,
    layout.headerFields.school,
  ].filter(Boolean).length;

  let h = 0;
  h += profile.bodySize + 4;
  h += profile.titleSize + 4;
  h += 8;
  h += profile.bodySize + 10;
  if (headerCells > 0) h += profile.bodySize * 2 + profile.metaPad * 2 + 12;
  h += profile.bodySize + profile.headerGap;

  const rowH = profile.bodySize * 1.08 + profile.rowPad * 2 + 1;
  const sectionH = profile.bodySize * 1.08 + profile.sectionPadY * 2 + 4;
  const headerRowH = profile.bodySize * 1.08 + profile.rowPad * 2;

  if (profile.twoColumn) {
    const rowsPerCol = Math.ceil(stats.markItemCount / 2);
    h += stats.sectionCount * sectionH * 0.7;
    h += rowsPerCol * rowH + headerRowH;
  } else {
    h += stats.sectionCount * (sectionH + headerRowH);
    h += stats.markItemCount * rowH;
  }

  const charsPerLine = Math.max(
    34,
    Math.floor((profile.compactComments ? 68 : 60) * (10 / Math.max(7, profile.bodySize))),
  );
  const commentLineH = profile.bodySize * (profile.compactComments ? 1.25 : 1.45);
  h += stats.commentBlocks * (profile.bodySize + (profile.compactComments ? 3 : 5));
  h += Math.ceil(stats.commentChars / charsPerLine) * commentLineH;

  if (stats.hasAttendance) {
    h += sectionH + rowH * 2 + 10;
  }

  h += profile.bodySize + 14;
  h += profile.signGap + profile.bodySize + 10;
  h += 12;
  return h * PDF_SANS_HEIGHT_FACTOR;
}

export function maxContentBudget(profile: FitProfile) {
  return usablePageHeight(profile) * MAX_PAGES_PER_STUDENT;
}

function baseProfile(layout: TemplateLayout): FitProfile {
  const markWidth = Math.round(
    PDF_CONTENT_WIDTH * (1 - layout.table.criterionWidth / 100),
  );
  return {
    titleSize: TITLE_PT[layout.type.titleSize],
    bodySize: BODY_PT[layout.type.bodySize],
    rowPad: layout.table.density === "spacious" ? 7 : 4,
    pagePadTop: 32,
    pagePadBottom: 36,
    pagePadX: 36,
    metaPad: 7,
    sectionPadY: 4,
    headerGap: 10,
    signGap: 22,
    twoColumn: false,
    marksTwoColumnCommentsBelow: false,
    compactComments: false,
    showMarkLabel: layout.table.showMarkLabel,
    showMarkCode: layout.table.showMarkCode,
    markColWidth: Math.max(28, Math.floor(markWidth / 3)),
    criterionFlex: layout.table.criterionWidth,
  };
}

/** Prefer packing space before shrinking type. Never blank graded marks. */
function tighten(profile: FitProfile): FitProfile | null {
  // 1) Use horizontal space first: two-column section layout.
  // Keep inline comments in-column — deferring them full-width uses more pages.
  if (!profile.twoColumn) {
    return {
      ...profile,
      twoColumn: true,
      rowPad: Math.min(profile.rowPad, 3),
    };
  }
  // 2) Tighten padding / margins / signature gap.
  if (profile.rowPad > 2) {
    return { ...profile, rowPad: profile.rowPad - 1 };
  }
  if (profile.pagePadTop > 18) {
    return {
      ...profile,
      pagePadTop: profile.pagePadTop - 4,
      pagePadBottom: Math.max(26, profile.pagePadBottom - 2),
      pagePadX: Math.max(24, profile.pagePadX - 2),
      headerGap: Math.max(3, profile.headerGap - 2),
      metaPad: Math.max(3, profile.metaPad - 1),
      sectionPadY: Math.max(2, profile.sectionPadY - 1),
    };
  }
  if (profile.signGap > 8) {
    return { ...profile, signGap: profile.signGap - 4 };
  }
  if (!profile.compactComments) {
    return { ...profile, compactComments: true };
  }
  // 3) Prefer mark codes over labels when both are on (never hide the only visible form).
  if (profile.showMarkLabel && profile.showMarkCode) {
    return { ...profile, showMarkLabel: false };
  }
  // 4) Shrink type last, floor at MIN_BODY_PT.
  if (profile.bodySize > MIN_BODY_PT) {
    const nextBody = Math.max(MIN_BODY_PT, profile.bodySize - 0.5);
    return {
      ...profile,
      bodySize: nextBody,
      titleSize: Math.max(10, profile.titleSize - 0.5),
    };
  }
  return null;
}

function applyTermMarkWidth(profile: FitProfile, layout: TemplateLayout, termCount: number) {
  const markBand = PDF_CONTENT_WIDTH * (1 - layout.table.criterionWidth / 100);
  profile.markColWidth = Math.max(20, Math.floor(markBand / Math.max(1, termCount)));
}

/**
 * First-pass layout from the height estimate. Actual page count is verified
 * later in {@link resolveStudentPdf}.
 */
export function computeFitProfile(card: ReportCardInput): FitProfile {
  const layout = normalizeLayout(card.course.template.layout);
  const termCount = Math.max(1, card.terms.length);
  const stats = collectContentStats(card);
  let profile = baseProfile(layout);
  applyTermMarkWidth(profile, layout, termCount);

  // Dense multi-term tables: prefer codes when both are enabled.
  if (termCount >= 3 && profile.showMarkLabel && profile.showMarkCode) {
    profile.showMarkLabel = false;
  }
  if (termCount >= 4) {
    profile.rowPad = Math.min(profile.rowPad, 3);
  }
  // Start with two columns when there are many mark rows.
  // Inline comments stay in each column; "bottom" placement already stacks below.
  if (stats.markItemCount >= 24 || (stats.markItemCount >= 16 && termCount >= 4)) {
    profile.twoColumn = true;
  }
  if (layout.commentsPlacement === "bottom") {
    profile.marksTwoColumnCommentsBelow = true;
  }

  let guard = 0;
  while (estimateContentHeight(card, profile) > maxContentBudget(profile) && guard < 48) {
    const next = tighten(profile);
    if (!next) break;
    profile = next;
    applyTermMarkWidth(profile, layout, termCount);
    guard += 1;
  }

  // Safety: never leave both mark displays off.
  const display = resolveMarkDisplay(profile);
  profile.showMarkCode = display.showMarkCode;
  profile.showMarkLabel = display.showMarkLabel;
  return profile;
}

function buildFitErrorMessage(card: ReportCardInput, pages: number): string {
  const name = studentDisplayName(card.student);
  const stats = collectContentStats(card);
  const structure = termStructureOf(card);
  const termWord =
    structure === "semester" ? (card.locale === "es" ? "semestres" : "semesters")
    : structure === "quarter" ? (card.locale === "es" ? "trimestres académicos" : "quarters")
    : card.locale === "es" ? "trimestres" : "trimesters";

  if (card.locale === "es") {
    return (
      `No se puede imprimir la boleta de ${name} en 2 páginas (quedó en ${pages}). ` +
      `Tiene demasiado contenido (${stats.markItemCount} calificaciones en ${stats.termCount} ${termWord}` +
      (stats.commentBlocks
        ? ` y ${stats.commentBlocks} comentarios`
        : "") +
      `). Acorte los comentarios, reduzca el número de casillas de comentarios o divida la plantilla en menos secciones e intente de nuevo. ` +
      `No se omitió ninguna calificación, comentario ni asistencia.`
    );
  }
  return (
    `Cannot print ${name}'s report card on 2 pages (it needs ${pages}). ` +
    `The card has too much content (${stats.markItemCount} marks across ${stats.termCount} ${termWord}` +
    (stats.commentBlocks ? ` and ${stats.commentBlocks} comments` : "") +
    `). Shorten comments, reduce the number of comment boxes, or split the template into fewer sections, then try again. ` +
    `No marks, comments, or attendance were removed.`
  );
}

function buildStyles(layout: TemplateLayout, profile: FitProfile, termCount: number) {
  ensurePdfFonts();
  const { colors } = layout;
  const muted = mixHex(colors.ink, colors.page, 0.42);
  const bandFg = isDarkHex(colors.band) ? "#ffffff" : colors.ink;
  const markBand = Math.round(
    PDF_CONTENT_WIDTH * (1 - layout.table.criterionWidth / 100),
  );
  const markColWidth = Math.max(20, Math.floor(markBand / Math.max(1, termCount)));
  const commentLine = profile.compactComments ? 1.25 : 1.35;

  return {
    markColWidth,
    muted,
    styles: StyleSheet.create({
      page: {
        paddingTop: profile.pagePadTop,
        paddingBottom: profile.pagePadBottom,
        paddingHorizontal: profile.pagePadX,
        fontSize: profile.bodySize,
        fontFamily: PDF_SANS,
        fontWeight: 400,
        color: colors.ink,
        backgroundColor: colors.page,
      },
      kicker: {
        fontSize: Math.max(7, profile.bodySize - 1),
        letterSpacing: 1.2,
        textTransform: "uppercase",
        color: muted,
        marginBottom: 3,
      },
      title: {
        fontSize: profile.titleSize,
        fontFamily: PDF_SANS,
        fontWeight: 700,
        marginBottom: 2,
        color: colors.ink,
      },
      titleRule: {
        width: 64,
        height: 2.5,
        backgroundColor: colors.accent,
        marginTop: 3,
        marginBottom: 8,
      },
      subtitle: {
        fontSize: profile.bodySize,
        color: muted,
        marginBottom: profile.headerGap,
      },
      metaRow: {
        flexDirection: "row",
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: profile.headerGap,
      },
      metaCell: {
        flex: 1,
        padding: profile.metaPad,
        borderRightWidth: 1,
        borderRightColor: colors.border,
      },
      metaLabel: {
        fontSize: Math.max(6, profile.bodySize - 2),
        color: muted,
        marginBottom: 2,
        textTransform: "uppercase",
      },
      metaValue: {
        fontSize: profile.bodySize,
        fontFamily: PDF_SANS,
        fontWeight: 700,
        color: colors.ink,
      },
      sectionTitle: {
        fontSize: profile.bodySize,
        fontFamily: PDF_SANS,
        fontWeight: 700,
        backgroundColor: colors.band,
        color: bandFg,
        paddingVertical: profile.sectionPadY,
        paddingHorizontal: 6,
        marginTop: 6,
      },
      tableWrap: layout.table.showOuterBorder
        ? {
            borderWidth: 1,
            borderColor: colors.border,
            borderTopWidth: 0,
          }
        : {},
      colHeaderRow: {
        flexDirection: "row",
        borderBottomWidth: 0.75,
        borderBottomColor: colors.border,
        paddingVertical: Math.max(2, profile.rowPad - 1),
        paddingHorizontal: 6,
        backgroundColor: mixHex(colors.band, colors.page, 0.55),
      },
      itemRow: {
        flexDirection: "row",
        borderBottomWidth: 0.5,
        borderBottomColor: colors.border,
        paddingVertical: profile.rowPad,
        paddingHorizontal: 6,
        alignItems: "center",
      },
      itemName: {
        flexGrow: 1,
        flexShrink: 1,
        fontSize: profile.bodySize,
        paddingRight: 4,
      },
      termHead: {
        width: markColWidth,
        textAlign: "center",
        fontFamily: PDF_SANS,
        fontWeight: 700,
        fontSize: Math.max(6, profile.bodySize - 1),
      },
      itemMark: {
        width: markColWidth,
        textAlign: "center",
        fontFamily: PDF_SANS,
        fontWeight: 700,
        fontSize: Math.max(
          profile.bodySize - (profile.showMarkLabel && !profile.showMarkCode ? 0.5 : 0),
          6,
        ),
      },
      commentBlock: {
        paddingHorizontal: 6,
        paddingVertical: Math.max(2, profile.compactComments ? 2 : profile.rowPad),
      },
      commentLabel: {
        fontSize: profile.bodySize,
        fontFamily: PDF_SANS,
        fontWeight: 700,
        marginBottom: 2,
      },
      commentTerm: {
        fontSize: Math.max(6, profile.bodySize - 1),
        fontFamily: PDF_SANS,
        fontWeight: 700,
        color: muted,
        marginTop: profile.compactComments ? 1 : 3,
      },
      comment: {
        fontSize: profile.bodySize,
        lineHeight: commentLine,
        color: colors.ink,
      },
      legend: {
        marginTop: 8,
        fontSize: Math.max(6, profile.bodySize - 2),
        color: muted,
      },
      sign: {
        marginTop: profile.signGap,
        flexDirection: "row",
        justifyContent: "space-between",
      },
      signLine: {
        width: 180,
        borderTopWidth: 1,
        borderTopColor: colors.accent,
        paddingTop: 3,
        fontSize: Math.max(6, profile.bodySize - 2),
        color: muted,
      },
      footer: {
        position: "absolute",
        bottom: Math.max(12, profile.pagePadBottom - 14),
        left: profile.pagePadX,
        right: profile.pagePadX,
        fontSize: Math.max(6, profile.bodySize - 2),
        color: muted,
        flexDirection: "row",
        justifyContent: "space-between",
      },
      twoColRow: {
        flexDirection: "row",
        gap: 8,
      },
      twoCol: {
        flex: 1,
      },
    }),
  };
}

type MarkSection = {
  section: CourseDetail["template"]["sections"][number];
  markItems: CourseDetail["template"]["sections"][number]["items"];
  commentItems: CourseDetail["template"]["sections"][number]["items"];
};

function sectionWeight(block: MarkSection, card: ReportCardInput, includeComments: boolean) {
  let w = block.markItems.length * 10 + 6;
  if (!includeComments) return w;
  const byItemTerm = gradeIndex(card.grades);
  for (const item of block.commentItems) {
    for (const term of card.terms) {
      const g = byItemTerm.get(`${item.id}:${term.id}`);
      const text = commentText(g?.comment ?? "", item.maxChars);
      if (text) w += 8 + Math.ceil(text.length / 40);
    }
  }
  return w;
}

/** Split sections into two columns with roughly equal weight. */
export function balanceSections(
  sections: MarkSection[],
  card: ReportCardInput,
  includeComments: boolean,
): [MarkSection[], MarkSection[]] {
  const left: MarkSection[] = [];
  const right: MarkSection[] = [];
  let leftW = 0;
  let rightW = 0;
  for (const block of sections) {
    const w = sectionWeight(block, card, includeComments);
    if (leftW <= rightW) {
      left.push(block);
      leftW += w;
    } else {
      right.push(block);
      rightW += w;
    }
  }
  return [left, right];
}

function TermMarkHeaders({
  terms,
  structure,
  styles,
}: {
  terms: Term[];
  structure: TermStructure;
  styles: ReturnType<typeof buildStyles>["styles"];
}) {
  return (
    <View style={styles.colHeaderRow}>
      <Text style={styles.itemName} />
      {terms.map((term) => (
        <Text key={term.id} style={styles.termHead}>
          {shortTermLabel(term, structure)}
        </Text>
      ))}
    </View>
  );
}

function MarkRow({
  item,
  terms,
  byItemTerm,
  marks,
  locale,
  profile,
  styles,
}: {
  item: CourseDetail["template"]["sections"][number]["items"][number];
  terms: Term[];
  byItemTerm: Map<string, Grade>;
  marks: ReturnType<typeof markLookup>;
  locale: Locale;
  profile: FitProfile;
  styles: ReturnType<typeof buildStyles>["styles"];
}) {
  const display = resolveMarkDisplay(profile);
  return (
    <View style={styles.itemRow} wrap={false}>
      <Text style={styles.itemName}>
        {locale === "es" ? item.titleEs : item.titleEn}
      </Text>
      {terms.map((term) => {
        const grade = byItemTerm.get(`${item.id}:${term.id}`);
        const text = formatMarkCell(grade, marks, locale, display);
        return (
          <Text key={term.id} style={styles.itemMark}>
            {text || " "}
          </Text>
        );
      })}
    </View>
  );
}

function CommentBlocks({
  items,
  terms,
  structure,
  byItemTerm,
  locale,
  styles,
  asSections,
}: {
  items: CourseDetail["template"]["sections"][number]["items"];
  terms: Term[];
  structure: TermStructure;
  byItemTerm: Map<string, Grade>;
  locale: Locale;
  styles: ReturnType<typeof buildStyles>["styles"];
  asSections?: boolean;
}) {
  return (
    <>
      {items.map((item) => {
        const entries = terms
          .map((term) => {
            const grade = byItemTerm.get(`${item.id}:${term.id}`);
            const text = commentText(grade?.comment ?? "", item.maxChars);
            if (!text) return null;
            return { term, text };
          })
          .filter((e): e is { term: Term; text: string } => Boolean(e));
        if (entries.length === 0) return null;
        const title = locale === "es" ? item.titleEs : item.titleEn;
        return (
          <View key={item.id}>
            {asSections ? (
              <Text style={styles.sectionTitle} minPresenceAhead={36}>
                {title}
              </Text>
            ) : (
              <View style={styles.commentBlock} wrap={false}>
                <Text style={styles.commentLabel}>{title}</Text>
              </View>
            )}
            {entries.map(({ term, text }) => (
              <View key={term.id} style={styles.commentBlock} wrap={false}>
                <Text style={styles.commentTerm}>
                  {shortTermLabel(term, structure)}
                </Text>
                <Text style={styles.comment}>{text}</Text>
              </View>
            ))}
          </View>
        );
      })}
    </>
  );
}

function AttendanceBlock({
  card,
  structure,
  styles,
  profile,
}: {
  card: ReportCardInput;
  structure: TermStructure;
  styles: ReturnType<typeof buildStyles>["styles"];
  profile: FitProfile;
}) {
  const rows = card.attendance;
  if (!rows || rows.length === 0) return null;
  const { locale, terms } = card;
  const byTerm = new Map(rows.map((r) => [r.termId, r]));
  if (!terms.some((term) => byTerm.has(term.id))) return null;

  function cell(termId: string, key: "absences" | "tardies") {
    const row = byTerm.get(termId);
    if (!row) return " ";
    return String(row[key]);
  }

  return (
    <View wrap={false}>
      <Text style={styles.sectionTitle}>{t(locale, "attendance")}</Text>
      <View style={styles.tableWrap}>
        <View style={styles.colHeaderRow}>
          <Text style={styles.itemName} />
          {terms.map((term) => (
            <Text key={term.id} style={styles.termHead}>
              {shortTermLabel(term, structure)}
            </Text>
          ))}
        </View>
        <View style={[styles.itemRow, { paddingVertical: profile.rowPad }]}>
          <Text style={styles.itemName}>{t(locale, "absences")}</Text>
          {terms.map((term) => (
            <Text key={term.id} style={styles.itemMark}>
              {cell(term.id, "absences")}
            </Text>
          ))}
        </View>
        <View style={[styles.itemRow, { paddingVertical: profile.rowPad }]}>
          <Text style={styles.itemName}>{t(locale, "tardies")}</Text>
          {terms.map((term) => (
            <Text key={term.id} style={styles.itemMark}>
              {cell(term.id, "tardies")}
            </Text>
          ))}
        </View>
      </View>
    </View>
  );
}

function MarkSectionView({
  block,
  card,
  structure,
  byItemTerm,
  marks,
  profile,
  styles,
  showInlineComments,
  keyPrefix = "",
}: {
  block: MarkSection;
  card: ReportCardInput;
  structure: TermStructure;
  byItemTerm: Map<string, Grade>;
  marks: ReturnType<typeof markLookup>;
  profile: FitProfile;
  styles: ReturnType<typeof buildStyles>["styles"];
  showInlineComments: boolean;
  keyPrefix?: string;
}) {
  const { locale, terms } = card;
  const { section, markItems, commentItems } = block;
  const first = markItems[0];
  const rest = markItems.slice(1);

  return (
    <View key={`${keyPrefix}${section.id}`}>
      {markItems.length > 0 ? (
        <>
          {/* Keep section title + term headers + first row together (no orphans). */}
          <View wrap={false}>
            <Text style={styles.sectionTitle}>
              {locale === "es" ? section.titleEs : section.titleEn}
            </Text>
            <View style={styles.tableWrap}>
              <TermMarkHeaders terms={terms} structure={structure} styles={styles} />
              {first ? (
                <MarkRow
                  item={first}
                  terms={terms}
                  byItemTerm={byItemTerm}
                  marks={marks}
                  locale={locale}
                  profile={profile}
                  styles={styles}
                />
              ) : null}
            </View>
          </View>
          {rest.length > 0 ? (
            <View style={styles.tableWrap}>
              {rest.map((item) => (
                <MarkRow
                  key={item.id}
                  item={item}
                  terms={terms}
                  byItemTerm={byItemTerm}
                  marks={marks}
                  locale={locale}
                  profile={profile}
                  styles={styles}
                />
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      {showInlineComments ? (
        <CommentBlocks
          items={commentItems}
          terms={terms}
          structure={structure}
          byItemTerm={byItemTerm}
          locale={locale}
          styles={styles}
        />
      ) : null}
    </View>
  );
}

function ReportCardPage({
  card,
  profile,
}: {
  card: ReportCardInput;
  profile: FitProfile;
}) {
  const { locale, course, student, grades, terms } = card;
  const marks = markLookup(course);
  const byItemTerm = gradeIndex(grades);
  const structure = termStructureOf(card);
  const layout = normalizeLayout(course.template.layout);
  const { styles } = buildStyles(layout, profile, terms.length);
  const gradeName = locale === "es" ? course.gradeLevel.nameEs : course.gradeLevel.nameEn;
  const headerCells = [
    layout.headerFields.student
      ? { label: t(locale, "student"), value: `${student.firstName} ${student.lastName}` }
      : null,
    layout.headerFields.id ? { label: t(locale, "id"), value: student.studentNumber } : null,
    layout.headerFields.grade ? { label: t(locale, "grade"), value: gradeName } : null,
    layout.headerFields.school ? { label: t(locale, "school"), value: course.site.name } : null,
  ].filter((c): c is { label: string; value: string } => Boolean(c));

  const allComments = course.template.sections.flatMap((s) =>
    s.items.filter((i) => i.itemType === "comment"),
  );

  const termLabels = terms.map((term) => shortTermLabel(term, structure)).join(" · ");
  const studentLabel = `${student.lastName}, ${student.firstName}`;

  const markSections: MarkSection[] = course.template.sections
    .map((section) => {
      const markItems = section.items.filter((i) => i.itemType === "mark");
      const commentItems = section.items.filter((i) => i.itemType === "comment");
      return { section, markItems, commentItems };
    })
    .filter(
      (s) =>
        s.markItems.length > 0 ||
        (layout.commentsPlacement === "inline" &&
          !profile.marksTwoColumnCommentsBelow &&
          s.commentItems.length > 0),
    );

  const commentsBelow =
    layout.commentsPlacement === "bottom" || profile.marksTwoColumnCommentsBelow;
  const showInlineInSection =
    layout.commentsPlacement === "inline" && !profile.marksTwoColumnCommentsBelow;

  const [leftSections, rightSections] = profile.twoColumn
    ? balanceSections(markSections, card, showInlineInSection)
    : [markSections, []];

  const deferredComments = commentsBelow
    ? layout.commentsPlacement === "inline"
      ? markSections.flatMap((s) => s.commentItems)
      : allComments
    : [];

  return (
    <Page size="LETTER" style={styles.page} wrap>
      <Text style={styles.kicker}>
        {course.site.name?.trim() || t(locale, "district")}
      </Text>
      <Text style={styles.title}>{layoutTitle(layout, locale)}</Text>
      <View style={styles.titleRule} />
      <Text style={styles.subtitle}>{course.template.name}</Text>
      {headerCells.length > 0 ? (
        <View style={styles.metaRow}>
          {headerCells.map((cell, i) => (
            <View
              key={cell.label}
              style={[
                styles.metaCell,
                i === headerCells.length - 1 ? { borderRightWidth: 0 } : {},
              ]}
            >
              <Text style={styles.metaLabel}>{cell.label}</Text>
              <Text style={styles.metaValue}>{cell.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: "row", marginBottom: 6, gap: 14 }}>
        {layout.headerFields.term ? (
          <Text>
            {t(locale, "term")}: {termLabels}
          </Text>
        ) : null}
        {layout.headerFields.year ? (
          <Text>
            {t(locale, "year")}: {course.year.name}
          </Text>
        ) : null}
        {layout.headerFields.course ? <Text>{course.name}</Text> : null}
      </View>

      {profile.twoColumn ? (
        <View style={styles.twoColRow}>
          <View style={styles.twoCol}>
            {leftSections.map((s) => (
              <MarkSectionView
                key={`L-${s.section.id}`}
                block={s}
                card={card}
                structure={structure}
                byItemTerm={byItemTerm}
                marks={marks}
                profile={profile}
                styles={styles}
                showInlineComments={showInlineInSection}
                keyPrefix="L-"
              />
            ))}
          </View>
          <View style={styles.twoCol}>
            {rightSections.map((s) => (
              <MarkSectionView
                key={`R-${s.section.id}`}
                block={s}
                card={card}
                structure={structure}
                byItemTerm={byItemTerm}
                marks={marks}
                profile={profile}
                styles={styles}
                showInlineComments={showInlineInSection}
                keyPrefix="R-"
              />
            ))}
          </View>
        </View>
      ) : (
        markSections.map((s) => (
          <MarkSectionView
            key={s.section.id}
            block={s}
            card={card}
            structure={structure}
            byItemTerm={byItemTerm}
            marks={marks}
            profile={profile}
            styles={styles}
            showInlineComments={showInlineInSection}
          />
        ))
      )}

      {deferredComments.length > 0 ? (
        <CommentBlocks
          items={deferredComments}
          terms={terms}
          structure={structure}
          byItemTerm={byItemTerm}
          locale={locale}
          styles={styles}
          asSections
        />
      ) : null}

      <AttendanceBlock card={card} structure={structure} styles={styles} profile={profile} />

      <Text style={styles.legend}>
        {course.template.marks
          .map((m) => `${m.code} = ${locale === "es" ? m.labelEs : m.labelEn}`)
          .join("   ·   ")}
      </Text>

      <View style={styles.sign} wrap={false}>
        <Text style={styles.signLine}>{t(locale, "teacher")}</Text>
        <Text style={styles.signLine}>{t(locale, "parent")}</Text>
      </View>

      <View style={styles.footer} fixed>
        <Text style={{ maxWidth: "42%" }}>
          {course.site.name} · {studentLabel}
        </Text>
        <Text
          render={({ pageNumber, totalPages }) =>
            `${t(locale, "page")} ${pageNumber}/${totalPages} · ${layoutFooter(layout, locale)}`
          }
        />
      </View>
    </Page>
  );
}

/** Single-student document so page numbers restart per student. */
export function StudentReportCardDocument({
  card,
  profile,
}: {
  card: ReportCardInput;
  profile: FitProfile;
}) {
  return (
    <Document>
      <ReportCardPage card={card} profile={profile} />
    </Document>
  );
}

/** Multi-student document (preview / simple path). Prefer {@link renderReportCardsToBuffer}. */
export function ReportCardDocument({ cards }: { cards: ReportCardInput[] }) {
  return (
    <Document>
      {cards.map((card) => (
        <ReportCardPage
          key={`${card.student.id}-${card.term.id}`}
          card={card}
          profile={computeFitProfile(card)}
        />
      ))}
    </Document>
  );
}

async function pageCountOf(buffer: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(buffer);
  return doc.getPageCount();
}

async function renderStudentOnce(
  card: ReportCardInput,
  profile: FitProfile,
): Promise<Uint8Array> {
  const element = createElement(StudentReportCardDocument, { card, profile });
  const buf = await renderToBuffer(element as Parameters<typeof renderToBuffer>[0]);
  return new Uint8Array(buf);
}

/**
 * Render one student, tightening from the estimate until the *actual* page
 * count is ≤ {@link MAX_PAGES_PER_STUDENT}, or throw {@link ReportCardFitError}.
 */
export async function resolveStudentPdf(card: ReportCardInput): Promise<StudentRenderResult> {
  let profile = computeFitProfile(card);
  const layout = normalizeLayout(card.course.template.layout);
  const termCount = Math.max(1, card.terms.length);
  let renderPasses = 0;
  let buffer = await renderStudentOnce(card, profile);
  renderPasses += 1;
  let pages = await pageCountOf(buffer);

  while (pages > MAX_PAGES_PER_STUDENT) {
    const next = tighten(profile);
    if (!next) break;
    profile = next;
    applyTermMarkWidth(profile, layout, termCount);
    const display = resolveMarkDisplay(profile);
    profile.showMarkCode = display.showMarkCode;
    profile.showMarkLabel = display.showMarkLabel;
    buffer = await renderStudentOnce(card, profile);
    renderPasses += 1;
    pages = await pageCountOf(buffer);
  }

  if (pages > MAX_PAGES_PER_STUDENT) {
    throw new ReportCardFitError({
      studentName: studentDisplayName(card.student),
      studentId: card.student.id,
      pages,
      locale: card.locale,
      message: buildFitErrorMessage(card, pages),
    });
  }

  return {
    studentId: card.student.id,
    studentName: studentDisplayName(card.student),
    pages,
    bodySize: profile.bodySize,
    buffer,
    renderPasses,
  };
}

/**
 * Render every student as their own PDF (correct per-student page numbers),
 * enforce the 2-page limit with real page counts, then merge for batch download.
 */
export async function renderReportCardsToBuffer(
  cards: ReportCardInput[],
): Promise<ReportCardsRenderResult> {
  const started = Date.now();
  if (cards.length === 0) {
    return { buffer: new Uint8Array(), students: [], totalMs: 0 };
  }

  const students: StudentRenderResult[] = [];
  for (const card of cards) {
    students.push(await resolveStudentPdf(card));
  }

  if (students.length === 1) {
    return {
      buffer: students[0].buffer,
      students,
      totalMs: Date.now() - started,
    };
  }

  const merged = await PDFDocument.create();
  for (const student of students) {
    const src = await PDFDocument.load(student.buffer);
    const pages = await merged.copyPages(src, src.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }
  const bytes = await merged.save();
  return {
    buffer: bytes,
    students,
    totalMs: Date.now() - started,
  };
}
