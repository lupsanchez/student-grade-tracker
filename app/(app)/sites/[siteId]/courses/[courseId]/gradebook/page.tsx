import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { GradebookGrid } from "@/components/gradebook/gradebook-grid";
import { PageHeader } from "@/components/page-header";
import { canManageSite, getSessionUser } from "@/lib/auth/session";
import { getGradebook } from "@/lib/data/repo";

export default async function SiteGradebookPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; courseId: string }>;
  searchParams: Promise<{ term?: string; section?: string }>;
}) {
  const { siteId, courseId } = await params;
  const { term, section } = await searchParams;
  const user = await getSessionUser();
  const book = await getGradebook(courseId, term);
  if (book.course.siteId !== siteId) notFound();
  const isAdmin = Boolean(user && canManageSite(user, siteId));

  return (
    <div>
      <PageHeader
        eyebrow={`${book.course.site.name} · ${book.course.year.name}`}
        title={book.course.name}
        description={`${book.course.gradeLevel.nameEn} · ${book.course.template.name}. Choose a section to enter marks, or Attendance for absences and tardies imported by a site administrator.`}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/sites/${siteId}`}
              className="text-sm text-primary hover:underline"
            >
              {isAdmin ? "Back to school" : "My classes"}
            </Link>
            {isAdmin ? (
              <Link
                href={`/sites/${book.course.siteId}/courses/${book.course.id}`}
                className="text-sm text-primary hover:underline"
              >
                Roster & permissions
              </Link>
            ) : null}
          </div>
        }
      />
      {book.terms.length === 0 || book.term.id === "none" ? (
        <EmptyState
          title="Terms are not set for this year"
          description={
            isAdmin
              ? "A site or district administrator needs to choose semester, trimester, or quarter on the Terms page before this gradebook can open."
              : "Ask a site administrator to set terms for this school year before the gradebook can open."
          }
          action={
            isAdmin ? (
              <Link
                href={`/sites/${siteId}/terms/${book.course.academicYearId}`}
                className="text-sm text-primary hover:underline"
              >
                Set terms
              </Link>
            ) : undefined
          }
        />
      ) : (
        <GradebookGrid key={book.term.id} book={book} initialSectionId={section} />
      )}
    </div>
  );
}
