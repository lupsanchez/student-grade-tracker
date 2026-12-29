import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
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
/** Soft budget: content for one student must fit in at most two pages. */
export const MAX_PAGES_PER_STUDENT = 2;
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
  showMarkLabel: boolean;
  showMarkCode: boolean;
  markColWidth: number;
  criterionFlex: number;
};

const copy = {
  en: {
    district: "Northside Unified School District",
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
    district: "Distrito Escolar Unificado de Northside",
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

export function formatMarkCell(
  grade: Grade | undefined,
  marks: Map<string, { code: string; labelEn: string; labelEs: string }>,
  locale: Locale,
  opts: { showMarkCode: boolean; showMarkLabel: boolean },
): string {
  const mark = grade?.markId ? marks.get(grade.markId) : null;
  if (!mark) return "";
  const code = opts.showMarkCode ? mark.code : "";
  const label = opts.showMarkLabel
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
 * Used to tighten layout until the card fits within {@link MAX_PAGES_PER_STUDENT} pages.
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
  h += profile.bodySize + 4; // kicker
  h += profile.titleSize + 4; // title
  h += 8; // rule + gaps
  h += profile.bodySize + 10; // subtitle
  if (headerCells > 0) h += profile.bodySize * 2 + profile.metaPad * 2 + 12;
  h += profile.bodySize + profile.headerGap; // term/year row

  // Slightly taller rows than Helvetica: Plus Jakarta metrics + occasional wrap.
  const rowH = profile.bodySize * 1.08 + profile.rowPad * 2 + 1;
  const sectionH = profile.bodySize * 1.08 + profile.sectionPadY * 2 + 4;
  const headerRowH = profile.bodySize * 1.08 + profile.rowPad * 2;

  if (profile.twoColumn) {
    const cols = 2;
    const rowsPerCol = Math.ceil(stats.markItemCount / cols);
    // Approximate sections split across columns + shared section headers overhead
    h += stats.sectionCount * sectionH * 0.65;
    h += rowsPerCol * rowH + headerRowH;
  } else {
    h += stats.sectionCount * (sectionH + headerRowH);
    h += stats.markItemCount * rowH;
  }

  // Comments: label + wrapped text. Plus Jakarta Sans is slightly wider than
  // Helvetica, so use a tighter chars/line budget than the Helvetica estimate.
  const charsPerLine = Math.max(
    34,
    Math.floor(60 * (10 / Math.max(7, profile.bodySize))),
  );
  h += stats.commentBlocks * (profile.bodySize + 5);
  h += Math.ceil(stats.commentChars / charsPerLine) * (profile.bodySize * 1.45);

  if (stats.hasAttendance) {
    h += sectionH + rowH * 2 + 10;
  }

  h += profile.bodySize + 14; // legend
  h += profile.signGap + profile.bodySize + 10; // signatures
  h += 12; // breathing room for page-break / wrap={false} blocks
  return h * PDF_SANS_HEIGHT_FACTOR;
}

export function maxContentBudget(profile: FitProfile) {
  return usablePageHeight(profile) * MAX_PAGES_PER_STUDENT;
}

function baseProfile(layout: TemplateLayout): FitProfile {
  const termSlots = 3; // placeholder; recomputed in computeFitProfile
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
    showMarkLabel: layout.table.showMarkLabel,
    showMarkCode: layout.table.showMarkCode,
    markColWidth: Math.max(28, Math.floor(markWidth / termSlots)),
    criterionFlex: layout.table.criterionWidth,
  };
}

function tighten(profile: FitProfile): FitProfile | null {
  if (profile.rowPad > 2) {
    return { ...profile, rowPad: profile.rowPad - 1 };
  }
  if (profile.pagePadTop > 20) {
    return {
      ...profile,
      pagePadTop: profile.pagePadTop - 4,
      pagePadBottom: Math.max(28, profile.pagePadBottom - 2),
      pagePadX: Math.max(28, profile.pagePadX - 2),
      headerGap: Math.max(4, profile.headerGap - 2),
      metaPad: Math.max(4, profile.metaPad - 1),
      sectionPadY: Math.max(2, profile.sectionPadY - 1),
    };
  }
  if (profile.signGap > 10) {
    return { ...profile, signGap: profile.signGap - 4 };
  }
  if (profile.bodySize > 7) {
    return {
      ...profile,
      bodySize: profile.bodySize - 0.5,
      titleSize: Math.max(11, profile.titleSize - 0.5),
    };
  }
  if (profile.showMarkLabel) {
    return { ...profile, showMarkLabel: false };
  }
  if (!profile.twoColumn) {
    return { ...profile, twoColumn: true, rowPad: Math.min(profile.rowPad, 3) };
  }
  if (profile.bodySize > 6.5) {
    return { ...profile, bodySize: 6.5, titleSize: Math.max(10, profile.titleSize - 1) };
  }
  return null;
}

/** Compute layout metrics so one student fits on ≤ {@link MAX_PAGES_PER_STUDENT} pages. */
export function computeFitProfile(card: ReportCardInput): FitProfile {
  const layout = normalizeLayout(card.course.template.layout);
  const termCount = Math.max(1, card.terms.length);
  let profile = baseProfile(layout);
  const markBand = PDF_CONTENT_WIDTH * (1 - layout.table.criterionWidth / 100);
  profile.markColWidth = Math.max(22, Math.floor(markBand / termCount));
  // Dense multi-term tables: prefer codes so columns stay readable
  if (termCount >= 3 && profile.showMarkLabel && profile.showMarkCode) {
    profile.showMarkLabel = false;
  }
  if (termCount >= 4) {
    profile.showMarkLabel = false;
    profile.rowPad = Math.min(profile.rowPad, 3);
  }

  let guard = 0;
  while (estimateContentHeight(card, profile) > maxContentBudget(profile) && guard < 40) {
    const next = tighten(profile);
    if (!next) break;
    profile = next;
    profile.markColWidth = Math.max(20, Math.floor(markBand / termCount));
    guard += 1;
  }
  return profile;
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
        fontSize: profile.bodySize,
      },
      commentBlock: {
        paddingHorizontal: 6,
        paddingVertical: Math.max(3, profile.rowPad),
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
        marginTop: 3,
      },
      comment: {
        fontSize: profile.bodySize,
        lineHeight: 1.35,
        color: colors.ink,
      },
      legend: {
        marginTop: 10,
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
        bottom: Math.max(14, profile.pagePadBottom - 14),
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

export function ReportCardDocument({ cards }: { cards: ReportCardInput[] }) {
  return (
    <Document>
      {cards.map((card) => (
        <ReportCardPages
          key={`${card.student.id}-${card.term.id}`}
          card={card}
        />
      ))}
    </Document>
  );
}

function ReportCardPages({ card }: { card: ReportCardInput }) {
  // One logical Page per student; react-pdf wraps onto a 2nd sheet when needed.
  // Fit profile keeps estimated height within the 2-page budget.
  return <ReportCardPage card={card} />;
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
    <View style={styles.colHeaderRow} wrap={false}>
      <Text style={styles.itemName} />
      {terms.map((term) => (
        <Text key={term.id} style={styles.termHead}>
          {shortTermLabel(term, structure)}
        </Text>
      ))}
    </View>
  );
}

function MarkRows({
  items,
  terms,
  byItemTerm,
  marks,
  locale,
  profile,
  styles,
}: {
  items: CourseDetail["template"]["sections"][number]["items"];
  terms: Term[];
  byItemTerm: Map<string, Grade>;
  marks: ReturnType<typeof markLookup>;
  locale: Locale;
  profile: FitProfile;
  styles: ReturnType<typeof buildStyles>["styles"];
}) {
  return (
    <>
      {items.map((item) => (
        <View key={item.id} style={styles.itemRow} wrap={false}>
          <Text style={styles.itemName}>
            {locale === "es" ? item.titleEs : item.titleEn}
          </Text>
          {terms.map((term) => {
            const grade = byItemTerm.get(`${item.id}:${term.id}`);
            const text = formatMarkCell(grade, marks, locale, profile);
            return (
              <Text key={term.id} style={styles.itemMark}>
                {text || " "}
              </Text>
            );
          })}
        </View>
      ))}
    </>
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
          <View key={item.id} wrap={false}>
            {asSections ? (
              <Text style={styles.sectionTitle}>{title}</Text>
            ) : null}
            <View style={styles.commentBlock}>
              {!asSections ? <Text style={styles.commentLabel}>{title}</Text> : null}
              {entries.map(({ term, text }) => (
                <View key={term.id}>
                  <Text style={styles.commentTerm}>
                    {shortTermLabel(term, structure)}
                  </Text>
                  <Text style={styles.comment}>{text}</Text>
                </View>
              ))}
            </View>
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

function ReportCardPage({ card }: { card: ReportCardInput }) {
  const { locale, course, student, grades, terms } = card;
  const marks = markLookup(course);
  const byItemTerm = gradeIndex(grades);
  const structure = termStructureOf(card);
  const layout = normalizeLayout(course.template.layout);
  const profile = computeFitProfile(card);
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

  const markSections = course.template.sections
    .map((section) => {
      const markItems = section.items.filter((i) => i.itemType === "mark");
      const commentItems = section.items.filter((i) => i.itemType === "comment");
      return { section, markItems, commentItems };
    })
    .filter((s) => s.markItems.length > 0 || (layout.commentsPlacement === "inline" && s.commentItems.length > 0));

  function renderSection(block: (typeof markSections)[number], keyPrefix = "") {
    const { section, markItems, commentItems } = block;
    const showComments =
      layout.commentsPlacement === "inline" && commentItems.length > 0;
    return (
      <View key={`${keyPrefix}${section.id}`}>
        {markItems.length > 0 ? (
          <>
            <Text style={styles.sectionTitle} minPresenceAhead={24}>
              {locale === "es" ? section.titleEs : section.titleEn}
            </Text>
            <View style={styles.tableWrap}>
              <TermMarkHeaders terms={terms} structure={structure} styles={styles} />
              <MarkRows
                items={markItems}
                terms={terms}
                byItemTerm={byItemTerm}
                marks={marks}
                locale={locale}
                profile={profile}
                styles={styles}
              />
            </View>
          </>
        ) : null}
        {showComments ? (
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

  const mid = Math.ceil(markSections.length / 2);
  const leftSections = profile.twoColumn ? markSections.slice(0, mid) : markSections;
  const rightSections = profile.twoColumn ? markSections.slice(mid) : [];

  return (
    <Page size="LETTER" style={styles.page} wrap>
      <Text style={styles.kicker}>{t(locale, "district")}</Text>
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
          <View style={styles.twoCol}>{leftSections.map((s) => renderSection(s, "L-"))}</View>
          <View style={styles.twoCol}>{rightSections.map((s) => renderSection(s, "R-"))}</View>
        </View>
      ) : (
        markSections.map((s) => renderSection(s))
      )}

      {layout.commentsPlacement === "bottom" ? (
        <CommentBlocks
          items={allComments}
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
