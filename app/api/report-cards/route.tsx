import {
  getGradebook,
  getPrintCards,
  listPrintDocuments,
  resolvePrintTemplate,
  courseForPrintDocument,
} from "@/lib/data/repo";
import { hasHtmlTemplate } from "@/lib/data/template-doc";
import {
  buildMergeValues,
  combinePrintHtml,
  mergeDocument,
} from "@/lib/documents/merge";
import {
  renderReportCardsToBuffer,
  ReportCardFitError,
  type ReportCardInput,
} from "@/lib/pdf/report-card";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const courseId = url.searchParams.get("courseId");
  const termId = url.searchParams.get("termId");
  const studentId = url.searchParams.get("studentId") ?? undefined;
  const printTemplateId = url.searchParams.get("printTemplateId") ?? undefined;
  const localeHint = url.searchParams.get("locale");

  if (!courseId || !termId) {
    return new Response("courseId and termId are required", { status: 400 });
  }

  try {
    const preview = await getGradebook(courseId, termId);
    let document = await resolvePrintTemplate(courseId, printTemplateId);
    if (!printTemplateId && localeHint) {
      const docs = await listPrintDocuments(courseId);
      document = docs.find((d) => d.locale === localeHint) ?? document;
    }
    const locale = document.locale;

    if (hasHtmlTemplate(document.html)) {
      const { book, terms, cards } = await getPrintCards({
        courseId,
        termId,
        studentId,
        locale,
        printTemplateId: document.id,
      });
      const items = book.course.template.sections.flatMap((s) => s.items);
      const documents = cards.map((card) =>
        mergeDocument(
          document.html,
          buildMergeValues({
            student: card.student,
            course: book.course,
            terms,
            grades: card.grades,
            attendance: card.attendance,
            items,
            enrollmentId: card.enrollmentId,
            locale,
          }),
        ),
      );
      const html = combinePrintHtml(documents);
      const who =
        cards.length === 1
          ? `${cards[0].student.lastName}-${cards[0].student.firstName}`
          : book.course.name.replace(/\s+/g, "-");
      const filename = `report-card-${who}-${locale}.html`.replace(/[^\w.-]+/g, "_");
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": `inline; filename="${filename}"`,
        },
      });
    }

    if (!preview.canPrint) {
      return new Response("You cannot print this class.", { status: 403 });
    }

    const { cards: printCards, terms } = await getPrintCards({
      courseId,
      termId,
      studentId,
      locale,
      printTemplateId: document.id,
    });

    // Built-in PDF: cumulative multi-term columns for the school year.
    // Custom HTML templates keep their own merge path above.
    const cards: ReportCardInput[] = printCards.map((card) => {
      const printed = courseForPrintDocument(card.course, document, card.grades);
      return {
        locale: printed.locale,
        course: printed.course,
        term: card.term,
        terms,
        student: card.student,
        grades: printed.grades,
        attendance: card.attendance,
      };
    });

    if (cards.length === 0) {
      return new Response("No students to print.", { status: 400 });
    }

    const { buffer, totalMs, students } = await renderReportCardsToBuffer(cards);
    const first = cards[0];
    const who =
      cards.length === 1
        ? `${first.student.lastName}-${first.student.firstName}`
        : first.course.name.replace(/\s+/g, "-");
    const filename = `report-card-${who}-${first.course.year.name}-${locale}.pdf`.replace(
      /[^\w.-]+/g,
      "_",
    );
    return new Response(Buffer.from(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Report-Card-Students": String(students.length),
        "X-Report-Card-Render-Ms": String(totalMs),
      },
    });
  } catch (error) {
    if (error instanceof ReportCardFitError) {
      return new Response(error.message, {
        status: 422,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Report-Card-Fit-Student": error.studentName,
          "X-Report-Card-Fit-Pages": String(error.pages),
        },
      });
    }
    const message = error instanceof Error ? error.message : "Could not build the report card.";
    return new Response(message, { status: 400 });
  }
}
