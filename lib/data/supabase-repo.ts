import { createServerSupabase } from "@/lib/supabase/server";
import { ensureAuthUser, type AuthUserResult } from "@/lib/auth/admin";
import type {
  Student,
  SiteRole,
  Profile,
  Course,
  Enrollment,
  CourseTeacher,
  Grade,
} from "@/lib/types";

export async function listStudentsSupabase(siteId: string): Promise<Student[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("students")
    .select("*")
    .eq("site_id", siteId)
    .order("last_name")
    .order("first_name");

  if (error) throw new Error(`Failed to list students: ${error.message}`);
  
  return (data || []).map((row) => ({
    id: row.id,
    siteId: row.site_id,
    studentNumber: row.student_number,
    firstName: row.first_name,
    lastName: row.last_name,
    preferredName: row.preferred_name || row.first_name,
    gradeLevelId: row.grade_level_id,
    homeLanguage: row.home_language as "en" | "es",
  }));
}

export async function createStudentSupabase(
  siteId: string,
  input: Omit<Student, "id" | "siteId">,
): Promise<Student> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("students")
    .insert({
      site_id: siteId,
      student_number: input.studentNumber.trim(),
      first_name: input.firstName.trim(),
      last_name: input.lastName.trim(),
      preferred_name: input.preferredName.trim() || input.firstName.trim(),
      grade_level_id: input.gradeLevelId,
      home_language: input.homeLanguage,
    })
    .select()
    .single();

  if (error) throw new Error(`Failed to create student: ${error.message}`);

  return {
    id: data.id,
    siteId: data.site_id,
    studentNumber: data.student_number,
    firstName: data.first_name,
    lastName: data.last_name,
    preferredName: data.preferred_name,
    gradeLevelId: data.grade_level_id,
    homeLanguage: data.home_language as "en" | "es",
  };
}

export async function updateStudentSupabase(
  studentId: string,
  input: Omit<Student, "id" | "siteId">,
): Promise<Student> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("students")
    .update({
      student_number: input.studentNumber.trim(),
      first_name: input.firstName.trim(),
      last_name: input.lastName.trim(),
      preferred_name: input.preferredName.trim() || input.firstName.trim(),
      grade_level_id: input.gradeLevelId,
      home_language: input.homeLanguage,
    })
    .eq("id", studentId)
    .select()
    .single();

  if (error) throw new Error(`Failed to update student: ${error.message}`);

  return {
    id: data.id,
    siteId: data.site_id,
    studentNumber: data.student_number,
    firstName: data.first_name,
    lastName: data.last_name,
    preferredName: data.preferred_name,
    gradeLevelId: data.grade_level_id,
    homeLanguage: data.home_language as "en" | "es",
  };
}

export async function listStaffSupabase(
  siteId: string,
): Promise<Array<{ id: string; profileId: string; siteId: string; role: SiteRole; profile: Profile }>> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("site_memberships")
    .select(
      `
      id,
      profile_id,
      site_id,
      role,
      profiles(
        id,
        email,
        full_name,
        is_system_admin
      )
    `,
    )
    .eq("site_id", siteId);

  if (error) throw new Error(`Failed to list staff: ${error.message}`);

  type ProfileRow = { id: string; email: string; full_name: string; is_system_admin: boolean };
  
  return (data || []).map((row) => {
    const profile = row.profiles as ProfileRow | ProfileRow[] | null;
    const profileData = Array.isArray(profile) ? profile[0] : profile;
    if (!profileData) {
      throw new Error(`Profile not found for membership ${row.id}`);
    }
    return {
      id: row.id,
      profileId: row.profile_id,
      siteId: row.site_id,
      role: row.role as SiteRole,
      profile: {
        id: profileData.id,
        email: profileData.email,
        fullName: profileData.full_name,
        isSystemAdmin: profileData.is_system_admin,
      },
    };
  }).sort((a, b) => a.profile.fullName.localeCompare(b.profile.fullName));
}

export async function addStaffSupabase(
  siteId: string,
  input: { fullName: string; email: string; role: SiteRole },
): Promise<{ 
  id: string; 
  profileId: string; 
  siteId: string; 
  role: SiteRole; 
  profile: Profile;
  authResult: AuthUserResult;
}> {
  const supabase = await createServerSupabase();
  const email = input.email.trim().toLowerCase();

  let { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("email", email)
    .maybeSingle();

  let authResult: AuthUserResult;

  if (!profile) {
    authResult = await ensureAuthUser(email, input.fullName.trim());
    
    if (!authResult.success) {
      throw new Error(`Failed to create auth user: ${authResult.reason}`);
    }
    
    const userId = authResult.userId;
    
    const { data: existing } = await supabase
      .from("site_memberships")
      .select("*")
      .eq("profile_id", userId)
      .eq("site_id", siteId)
      .maybeSingle();

    if (existing) {
      const { data: updated, error: updateError } = await supabase
        .from("site_memberships")
        .update({ role: input.role })
        .eq("id", existing.id)
        .select()
        .single();

      if (updateError) throw new Error(`Failed to update membership: ${updateError.message}`);

      const { data: fetchedProfile } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId)
        .single();

      return {
        id: updated.id,
        profileId: updated.profile_id,
        siteId: updated.site_id,
        role: updated.role as SiteRole,
        profile: fetchedProfile ? {
          id: fetchedProfile.id,
          email: fetchedProfile.email,
          fullName: fetchedProfile.full_name,
          isSystemAdmin: fetchedProfile.is_system_admin,
        } : {
          id: userId,
          email: email,
          fullName: input.fullName.trim(),
          isSystemAdmin: false,
        },
        authResult,
      };
    }

    const { data: membership, error: membershipError } = await supabase
      .from("site_memberships")
      .insert({
        profile_id: userId,
        site_id: siteId,
        role: input.role,
      })
      .select()
      .single();

    if (membershipError) throw new Error(`Failed to create membership: ${membershipError.message}`);

    const { data: fetchedProfile } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();

    return {
      id: membership.id,
      profileId: membership.profile_id,
      siteId: membership.site_id,
      role: membership.role as SiteRole,
      profile: fetchedProfile ? {
        id: fetchedProfile.id,
        email: fetchedProfile.email,
        fullName: fetchedProfile.full_name,
        isSystemAdmin: fetchedProfile.is_system_admin,
      } : {
        id: userId,
        email: email,
        fullName: input.fullName.trim(),
        isSystemAdmin: false,
      },
      authResult,
    };
  } else {
    authResult = await ensureAuthUser(email, input.fullName.trim(), profile.id);
    
    if (!authResult.success) {
      throw new Error(`Failed to verify auth user: ${authResult.reason}`);
    }
  }

  const { data: existing } = await supabase
    .from("site_memberships")
    .select("*")
    .eq("profile_id", profile.id)
    .eq("site_id", siteId)
    .maybeSingle();

  if (existing) {
    const { data: updated, error: updateError } = await supabase
      .from("site_memberships")
      .update({ role: input.role })
      .eq("id", existing.id)
      .select()
      .single();

    if (updateError) throw new Error(`Failed to update membership: ${updateError.message}`);

    return {
      id: updated.id,
      profileId: updated.profile_id,
      siteId: updated.site_id,
      role: updated.role as SiteRole,
      profile: {
        id: profile.id,
        email: profile.email,
        fullName: profile.full_name,
        isSystemAdmin: profile.is_system_admin,
      },
      authResult,
    };
  }

  const { data: membership, error: membershipError } = await supabase
    .from("site_memberships")
    .insert({
      profile_id: profile.id,
      site_id: siteId,
      role: input.role,
    })
    .select()
    .single();

  if (membershipError) throw new Error(`Failed to create membership: ${membershipError.message}`);

  return {
    id: membership.id,
    profileId: membership.profile_id,
    siteId: membership.site_id,
    role: membership.role as SiteRole,
    profile: {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      isSystemAdmin: profile.is_system_admin,
    },
    authResult,
  };
}

export async function listCoursesSupabase(siteId: string): Promise<string[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("courses")
    .select("id")
    .eq("site_id", siteId);

  if (error) throw new Error(`Failed to list courses: ${error.message}`);
  return (data || []).map((row) => row.id);
}

export async function createCourseSupabase(
  siteId: string,
  input: { name: string; academicYearId: string; gradeLevelId: string; templateId: string },
): Promise<Course> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("courses")
    .insert({
      site_id: siteId,
      name: input.name.trim(),
      academic_year_id: input.academicYearId,
      grade_level_id: input.gradeLevelId,
      template_id: input.templateId,
    })
    .select()
    .single();

  if (error) throw new Error(`Failed to create course: ${error.message}`);

  return {
    id: data.id,
    siteId: data.site_id,
    academicYearId: data.academic_year_id,
    gradeLevelId: data.grade_level_id,
    templateId: data.template_id,
    name: data.name,
  };
}

export async function setEnrollmentsSupabase(courseId: string, studentIds: string[]): Promise<void> {
  const supabase = await createServerSupabase();

  const { data: course, error: courseError } = await supabase
    .from("courses")
    .select("site_id")
    .eq("id", courseId)
    .single();
  
  if (courseError) throw new Error(`Failed to find course: ${courseError.message}`);
  
  const { data: students, error: studentsError } = await supabase
    .from("students")
    .select("id")
    .eq("site_id", course.site_id)
    .in("id", studentIds);
  
  if (studentsError) throw new Error(`Failed to filter students: ${studentsError.message}`);
  
  const validStudentIds = new Set((students || []).map((s) => s.id));
  const filteredStudentIds = studentIds.filter((id) => validStudentIds.has(id));

  const { data: existing } = await supabase
    .from("enrollments")
    .select("id, student_id")
    .eq("course_id", courseId);

  const existingMap = new Map((existing || []).map((e) => [e.student_id, e.id]));
  const keepIds = new Set(filteredStudentIds);

  const toDelete = Array.from(existingMap.entries())
    .filter(([studentId]) => !keepIds.has(studentId))
    .map(([, id]) => id);

  if (toDelete.length > 0) {
    const { error: deleteError } = await supabase
      .from("enrollments")
      .delete()
      .in("id", toDelete);

    if (deleteError) throw new Error(`Failed to delete enrollments: ${deleteError.message}`);
  }

  const toAdd = filteredStudentIds.filter((studentId) => !existingMap.has(studentId));

  if (toAdd.length > 0) {
    const { error: insertError } = await supabase
      .from("enrollments")
      .insert(toAdd.map((studentId) => ({ course_id: courseId, student_id: studentId })));

    if (insertError) throw new Error(`Failed to create enrollments: ${insertError.message}`);
  }
}

export async function setCourseTeachersSupabase(
  courseId: string,
  teachers: {
    profileId: string;
    canGrade: boolean;
    canPrint: boolean;
    gradesHomeroom?: boolean;
    sectionIds?: string[];
  }[],
): Promise<void> {
  const supabase = await createServerSupabase();

  const { data: existing, error: fetchError } = await supabase
    .from("course_teachers")
    .select("*")
    .eq("course_id", courseId);

  if (fetchError) throw new Error(`Failed to fetch course teachers: ${fetchError.message}`);

  const existingMap = new Map((existing || []).map((t) => [t.profile_id, t]));
  const keptProfileIds = new Set(teachers.map((t) => t.profileId));
  
  const toDelete = (existing || []).filter((t) => !keptProfileIds.has(t.profile_id)).map((t) => t.id);
  
  if (toDelete.length > 0) {
    const { error: deleteError } = await supabase
      .from("course_teachers")
      .delete()
      .in("id", toDelete);
    
    if (deleteError) throw new Error(`Failed to delete removed teachers: ${deleteError.message}`);
  }
  
  for (const teacher of teachers) {
    const record = existingMap.get(teacher.profileId);
    const payload = {
      can_grade: teacher.canGrade,
      can_print: teacher.canPrint,
      grades_homeroom: teacher.gradesHomeroom ?? (teacher.canGrade && (teacher.sectionIds?.length ?? 0) === 0),
      section_ids: teacher.sectionIds ?? [],
    };
    
    if (record) {
      const { error } = await supabase
        .from("course_teachers")
        .update(payload)
        .eq("id", record.id);
      
      if (error) throw new Error(`Failed to update teacher: ${error.message}`);
    } else {
      const { error } = await supabase
        .from("course_teachers")
        .insert({
          course_id: courseId,
          profile_id: teacher.profileId,
          ...payload,
        });
      
      if (error) throw new Error(`Failed to add teacher: ${error.message}`);
    }
  }
}

export async function getEnrollmentsSupabase(courseId: string): Promise<Enrollment[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("enrollments")
    .select("*")
    .eq("course_id", courseId);

  if (error) throw new Error(`Failed to get enrollments: ${error.message}`);

  return (data || []).map((row) => ({
    id: row.id,
    courseId: row.course_id,
    studentId: row.student_id,
  }));
}

export async function getCourseTeachersSupabase(courseId: string): Promise<CourseTeacher[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("course_teachers")
    .select("*")
    .eq("course_id", courseId);

  if (error) throw new Error(`Failed to get course teachers: ${error.message}`);

  return (data || []).map((row) => ({
    id: row.id,
    courseId: row.course_id,
    profileId: row.profile_id,
    canGrade: row.can_grade,
    canPrint: row.can_print,
    gradesHomeroom: row.grades_homeroom,
    sectionIds: row.section_ids || [],
  }));
}

export async function getStudentByIdSupabase(studentId: string): Promise<Student | null> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("students")
    .select("*")
    .eq("id", studentId)
    .maybeSingle();

  if (error) throw new Error(`Failed to get student: ${error.message}`);
  if (!data) return null;

  return {
    id: data.id,
    siteId: data.site_id,
    studentNumber: data.student_number,
    firstName: data.first_name,
    lastName: data.last_name,
    preferredName: data.preferred_name,
    gradeLevelId: data.grade_level_id,
    homeLanguage: data.home_language as "en" | "es",
  };
}

export async function getCourseSupabase(courseId: string): Promise<Course | null> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("courses")
    .select("*")
    .eq("id", courseId)
    .maybeSingle();

  if (error) throw new Error(`Failed to get course: ${error.message}`);
  if (!data) return null;

  return {
    id: data.id,
    siteId: data.site_id,
    academicYearId: data.academic_year_id,
    gradeLevelId: data.grade_level_id,
    templateId: data.template_id,
    name: data.name,
  };
}

export async function getProfileByEmailSupabase(email: string): Promise<Profile | null> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("email", email.toLowerCase())
    .maybeSingle();

  if (error) throw new Error(`Failed to get profile: ${error.message}`);
  if (!data) return null;

  return {
    id: data.id,
    email: data.email,
    fullName: data.full_name,
    isSystemAdmin: data.is_system_admin,
  };
}

export async function listAllCoursesSupabase(): Promise<string[]> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("courses")
    .select("id");

  if (error) throw new Error(`Failed to list all courses: ${error.message}`);
  return (data || []).map((row) => row.id);
}

export async function updateCourseSupabase(
  courseId: string,
  updates: { gradeLevelId?: string; templateId?: string; name?: string },
): Promise<void> {
  const supabase = await createServerSupabase();
  const payload: { grade_level_id?: string; template_id?: string; name?: string } = {};
  
  if (updates.gradeLevelId) payload.grade_level_id = updates.gradeLevelId;
  if (updates.templateId) payload.template_id = updates.templateId;
  if (updates.name) payload.name = updates.name;

  if (Object.keys(payload).length === 0) return;

  const { error } = await supabase
    .from("courses")
    .update(payload)
    .eq("id", courseId);

  if (error) throw new Error(`Failed to update course: ${error.message}`);
}

export async function listGradesSupabase(
  enrollmentIds: string[],
  termId?: string,
): Promise<Array<{ id: string; enrollmentId: string; termId: string; templateItemId: string; markId: string | null; comment: string }>> {
  if (enrollmentIds.length === 0) return [];
  
  const supabase = await createServerSupabase();
  const pageSize = 1000;
  let offset = 0;
  const allGrades: any[] = [];
  
  while (true) {
    let query = supabase
      .from("grades")
      .select("*")
      .in("enrollment_id", enrollmentIds)
      .order("id")
      .range(offset, offset + pageSize - 1);

    if (termId) {
      query = query.eq("term_id", termId);
    }

    const { data, error } = await query;
    if (error) throw new Error(`Failed to list grades: ${error.message}`);
    if (!data || data.length === 0) break;
    
    allGrades.push(...data);
    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return allGrades.map((row) => ({
    id: row.id,
    enrollmentId: row.enrollment_id,
    termId: row.term_id,
    templateItemId: row.template_item_id,
    markId: row.mark_id,
    comment: row.comment || "",
  }));
}

export async function upsertGradeSupabase(input: {
  enrollmentId: string;
  termId: string;
  templateItemId: string;
  markId: string | null;
  comment: string;
}): Promise<{ id: string; enrollmentId: string; termId: string; templateItemId: string; markId: string | null; comment: string }> {
  const supabase = await createServerSupabase();

  const { data: existing } = await supabase
    .from("grades")
    .select("id")
    .eq("enrollment_id", input.enrollmentId)
    .eq("term_id", input.termId)
    .eq("template_item_id", input.templateItemId)
    .maybeSingle();

  if (existing) {
    const { data, error } = await supabase
      .from("grades")
      .update({
        mark_id: input.markId,
        comment: input.comment,
      })
      .eq("id", existing.id)
      .select()
      .single();

    if (error) throw new Error(`Failed to update grade: ${error.message}`);

    return {
      id: data.id,
      enrollmentId: data.enrollment_id,
      termId: data.term_id,
      templateItemId: data.template_item_id,
      markId: data.mark_id,
      comment: data.comment || "",
    };
  }

  const { data, error } = await supabase
    .from("grades")
    .insert({
      enrollment_id: input.enrollmentId,
      term_id: input.termId,
      template_item_id: input.templateItemId,
      mark_id: input.markId,
      comment: input.comment,
    })
    .select()
    .single();

  if (error) throw new Error(`Failed to create grade: ${error.message}`);

  return {
    id: data.id,
    enrollmentId: data.enrollment_id,
    termId: data.term_id,
    templateItemId: data.template_item_id,
    markId: data.mark_id,
    comment: data.comment || "",
  };
}

export async function createTemplateSupabase(input: {
  name: string;
  termStructure: import("@/lib/types").TermStructure;
  gradeLevelIds: string[];
  locale?: import("@/lib/types").Locale;
  academicYearId: string;
  gradeScaleId: string;
}): Promise<string> {
  const supabase = await createServerSupabase();
  
  const { data: template, error: templateError } = await supabase
    .from("report_card_templates")
    .insert({
      name: input.name.trim(),
      academic_year_id: input.academicYearId,
      grade_scale_id: input.gradeScaleId,
      status: "draft",
      term_structure: input.termStructure,
      locale: input.locale || "en",
      html: "",
      layout: {
        headerFields: { student: true, id: true, grade: true, school: true, term: true, year: true, course: true },
        commentsPlacement: "inline",
        table: { showMarkCode: true, showMarkLabel: true, density: "compact", markColumnWidth: "narrow" },
      },
    })
    .select()
    .single();
  
  if (templateError) throw new Error(`Failed to create template: ${templateError.message}`);
  
  if (input.gradeLevelIds.length > 0) {
    const { error: glError } = await supabase
      .from("template_grade_levels")
      .insert(input.gradeLevelIds.map((gradeLevelId) => ({
        template_id: template.id,
        grade_level_id: gradeLevelId,
      })));
    
    if (glError) throw new Error(`Failed to assign grade levels: ${glError.message}`);
  }
  
  return template.id;
}

export async function updateTemplateSupabase(
  templateId: string,
  input: {
    name: string;
    termStructure: import("@/lib/types").TermStructure;
    gradeLevelIds: string[];
    locale?: import("@/lib/types").Locale;
  },
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const updatePayload: {
    name: string;
    term_structure: import("@/lib/types").TermStructure;
    locale?: import("@/lib/types").Locale;
  } = {
    name: input.name.trim(),
    term_structure: input.termStructure,
  };
  
  if (input.locale) {
    updatePayload.locale = input.locale;
  }
  
  const { error: templateError } = await supabase
    .from("report_card_templates")
    .update(updatePayload)
    .eq("id", templateId);
  
  if (templateError) throw new Error(`Failed to update template: ${templateError.message}`);
  
  const { data: existing, error: fetchError } = await supabase
    .from("template_grade_levels")
    .select("*")
    .eq("template_id", templateId);
  
  if (fetchError) throw new Error(`Failed to fetch grade levels: ${fetchError.message}`);
  
  const existingIds = new Set((existing || []).map((tgl) => tgl.grade_level_id));
  const newIds = new Set(input.gradeLevelIds);
  
  const toDelete = (existing || []).filter((tgl) => !newIds.has(tgl.grade_level_id));
  const toAdd = input.gradeLevelIds.filter((id) => !existingIds.has(id));
  
  if (toDelete.length > 0) {
    const { error: deleteError } = await supabase
      .from("template_grade_levels")
      .delete()
      .eq("template_id", templateId)
      .in("grade_level_id", toDelete.map((tgl) => tgl.grade_level_id));
    
    if (deleteError) throw new Error(`Failed to remove grade levels: ${deleteError.message}`);
  }
  
  if (toAdd.length > 0) {
    const { error: insertError } = await supabase
      .from("template_grade_levels")
      .insert(toAdd.map((gradeLevelId) => ({
        template_id: templateId,
        grade_level_id: gradeLevelId,
      })));
    
    if (insertError) throw new Error(`Failed to add grade levels: ${insertError.message}`);
  }
}

export async function publishTemplateSupabase(templateId: string): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("report_card_templates")
    .update({ status: "published" })
    .eq("id", templateId);
  
  if (error) throw new Error(`Failed to publish template: ${error.message}`);
}

export async function addSectionSupabase(
  templateId: string,
  input: { titleEn: string; titleEs: string; gradedBy?: import("@/lib/types").SectionGradedBy },
): Promise<{ id: string; templateId: string; sortOrder: number; titleEn: string; titleEs: string; gradedBy: import("@/lib/types").SectionGradedBy }> {
  const supabase = await createServerSupabase();
  
  const { data: existing } = await supabase
    .from("template_sections")
    .select("sort_order")
    .eq("template_id", templateId)
    .order("sort_order", { ascending: false })
    .limit(1);
  
  const maxSortOrder = existing && existing.length > 0 ? existing[0].sort_order : 0;
  
  const { data, error } = await supabase
    .from("template_sections")
    .insert({
      template_id: templateId,
      sort_order: maxSortOrder + 1,
      title_en: input.titleEn.trim(),
      title_es: input.titleEs.trim(),
      graded_by: input.gradedBy === "specialist" ? "specialist" : "homeroom",
    })
    .select()
    .single();
  
  if (error) throw new Error(`Failed to add section: ${error.message}`);
  
  return {
    id: data.id,
    templateId: data.template_id,
    sortOrder: data.sort_order,
    titleEn: data.title_en,
    titleEs: data.title_es,
    gradedBy: data.graded_by as import("@/lib/types").SectionGradedBy,
  };
}

export async function updateSectionSupabase(
  sectionId: string,
  input: { titleEn: string; titleEs: string; gradedBy?: import("@/lib/types").SectionGradedBy },
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const updatePayload: { title_en: string; title_es: string; graded_by?: string } = {
    title_en: input.titleEn.trim(),
    title_es: input.titleEs.trim(),
  };
  
  if (input.gradedBy) {
    updatePayload.graded_by = input.gradedBy === "specialist" ? "specialist" : "homeroom";
  }
  
  const { error } = await supabase
    .from("template_sections")
    .update(updatePayload)
    .eq("id", sectionId);
  
  if (error) throw new Error(`Failed to update section: ${error.message}`);
}

export async function deleteSectionSupabase(sectionId: string): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("template_sections")
    .delete()
    .eq("id", sectionId);
  
  if (error) throw new Error(`Failed to delete section: ${error.message}`);
}

export async function moveSectionSupabase(sectionId: string, direction: "up" | "down"): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { data: section, error: sectionError } = await supabase
    .from("template_sections")
    .select("template_id, sort_order")
    .eq("id", sectionId)
    .single();
  
  if (sectionError) throw new Error(`Failed to find section: ${sectionError.message}`);
  
  const { data: siblings, error: siblingsError } = await supabase
    .from("template_sections")
    .select("id, sort_order")
    .eq("template_id", section.template_id)
    .order("sort_order", { ascending: true });
  
  if (siblingsError) throw new Error(`Failed to find siblings: ${siblingsError.message}`);
  
  const hasDuplicates = siblings.some((s, i) => i > 0 && s.sort_order === siblings[i - 1].sort_order);
  
  if (hasDuplicates) {
    for (let i = 0; i < siblings.length; i++) {
      const { error } = await supabase
        .from("template_sections")
        .update({ sort_order: i + 1 })
        .eq("id", siblings[i].id);
      
      if (error) throw new Error(`Failed to renumber section: ${error.message}`);
      siblings[i].sort_order = i + 1;
    }
  }
  
  const index = siblings.findIndex((s) => s.id === sectionId);
  const swapIndex = direction === "up" ? index - 1 : index + 1;
  
  if (swapIndex < 0 || swapIndex >= siblings.length) return;
  
  const swapWith = siblings[swapIndex];
  const tempSort = siblings[index].sort_order;
  
  const [result1, result2] = await Promise.all([
    supabase.from("template_sections").update({ sort_order: swapWith.sort_order }).eq("id", sectionId),
    supabase.from("template_sections").update({ sort_order: tempSort }).eq("id", swapWith.id),
  ]);
  
  if (result1.error) throw new Error(`Failed to update section: ${result1.error.message}`);
  if (result2.error) throw new Error(`Failed to update section: ${result2.error.message}`);
}

export async function addItemSupabase(
  sectionId: string,
  input: {
    titleEn: string;
    titleEs: string;
    itemType: import("@/lib/types").ItemType;
    maxChars?: number;
    printCode?: string;
    gradeScaleId?: string;
  },
): Promise<{ id: string; sectionId: string; sortOrder: number; titleEn: string; titleEs: string; itemType: import("@/lib/types").ItemType; maxChars?: number; printCode?: string; gradeScaleId?: string }> {
  const supabase = await createServerSupabase();
  
  const { data: existing } = await supabase
    .from("template_items")
    .select("sort_order")
    .eq("section_id", sectionId)
    .order("sort_order", { ascending: false })
    .limit(1);
  
  const maxSortOrder = existing && existing.length > 0 ? existing[0].sort_order : 0;
  
  const { data, error } = await supabase
    .from("template_items")
    .insert({
      section_id: sectionId,
      sort_order: maxSortOrder + 1,
      title_en: input.titleEn.trim(),
      title_es: input.titleEs.trim(),
      item_type: input.itemType,
      max_chars: input.itemType === "comment" ? input.maxChars || 500 : null,
      print_code: input.printCode || null,
      grade_scale_id: input.itemType === "mark" ? input.gradeScaleId || null : null,
    })
    .select()
    .single();
  
  if (error) throw new Error(`Failed to add item: ${error.message}`);
  
  return {
    id: data.id,
    sectionId: data.section_id,
    sortOrder: data.sort_order,
    titleEn: data.title_en,
    titleEs: data.title_es,
    itemType: data.item_type as import("@/lib/types").ItemType,
    maxChars: data.max_chars,
    printCode: data.print_code,
    gradeScaleId: data.grade_scale_id,
  };
}

export async function updateItemSupabase(
  itemId: string,
  input: {
    titleEn: string;
    titleEs: string;
    itemType: import("@/lib/types").ItemType;
    maxChars?: number;
    printCode?: string;
    gradeScaleId?: string;
  },
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("template_items")
    .update({
      title_en: input.titleEn.trim(),
      title_es: input.titleEs.trim(),
      item_type: input.itemType,
      max_chars: input.itemType === "comment" ? input.maxChars || 500 : null,
      print_code: input.printCode || null,
      grade_scale_id: input.itemType === "mark" ? input.gradeScaleId || null : null,
    })
    .eq("id", itemId);
  
  if (error) throw new Error(`Failed to update item: ${error.message}`);
}

export async function deleteItemSupabase(itemId: string): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("template_items")
    .delete()
    .eq("id", itemId);
  
  if (error) throw new Error(`Failed to delete item: ${error.message}`);
}

export async function moveItemSupabase(itemId: string, direction: "up" | "down"): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { data: item, error: itemError } = await supabase
    .from("template_items")
    .select("section_id, sort_order")
    .eq("id", itemId)
    .single();
  
  if (itemError) throw new Error(`Failed to find item: ${itemError.message}`);
  
  const { data: siblings, error: siblingsError } = await supabase
    .from("template_items")
    .select("id, sort_order")
    .eq("section_id", item.section_id)
    .order("sort_order", { ascending: true });
  
  if (siblingsError) throw new Error(`Failed to find siblings: ${siblingsError.message}`);
  
  const hasDuplicates = siblings.some((s, i) => i > 0 && s.sort_order === siblings[i - 1].sort_order);
  
  if (hasDuplicates) {
    for (let i = 0; i < siblings.length; i++) {
      const { error } = await supabase
        .from("template_items")
        .update({ sort_order: i + 1 })
        .eq("id", siblings[i].id);
      
      if (error) throw new Error(`Failed to renumber item: ${error.message}`);
      siblings[i].sort_order = i + 1;
    }
  }
  
  const index = siblings.findIndex((s) => s.id === itemId);
  const swapIndex = direction === "up" ? index - 1 : index + 1;
  
  if (swapIndex < 0 || swapIndex >= siblings.length) return;
  
  const swapWith = siblings[swapIndex];
  const tempSort = siblings[index].sort_order;
  
  const [result1, result2] = await Promise.all([
    supabase.from("template_items").update({ sort_order: swapWith.sort_order }).eq("id", itemId),
    supabase.from("template_items").update({ sort_order: tempSort }).eq("id", swapWith.id),
  ]);
  
  if (result1.error) throw new Error(`Failed to update item: ${result1.error.message}`);
  if (result2.error) throw new Error(`Failed to update item: ${result2.error.message}`);
}

export async function updateTemplateHtmlSupabase(templateId: string, html: string): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("report_card_templates")
    .update({ html })
    .eq("id", templateId);
  
  if (error) throw new Error(`Failed to update template HTML: ${error.message}`);
}

export async function updateTemplateLayoutSupabase(
  templateId: string,
  layout: import("@/lib/types").TemplateLayout,
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("report_card_templates")
    .update({ layout })
    .eq("id", templateId);
  
  if (error) throw new Error(`Failed to update template layout: ${error.message}`);
}

export async function cloneTemplateLanguageSupabase(input: {
  sourceTemplateId: string;
  locale: import("@/lib/types").Locale;
  name: string;
  academicYearId: string;
  gradeScaleId: string;
  termStructure: import("@/lib/types").TermStructure;
  gradeLevelIds: string[];
  layout: import("@/lib/types").TemplateLayout;
  sections: Array<{
    sortOrder: number;
    titleEn: string;
    titleEs: string;
    gradedBy: import("@/lib/types").SectionGradedBy;
    items: Array<{
      sortOrder: number;
      titleEn: string;
      titleEs: string;
      itemType: import("@/lib/types").ItemType;
      maxChars?: number;
      printCode?: string;
      gradeScaleId?: string;
    }>;
  }>;
}): Promise<string> {
  const supabase = await createServerSupabase();
  
  const { data: template, error: templateError } = await supabase
    .from("report_card_templates")
    .insert({
      name: input.name.trim(),
      academic_year_id: input.academicYearId,
      grade_scale_id: input.gradeScaleId,
      status: "draft",
      term_structure: input.termStructure,
      locale: input.locale,
      html: "",
      layout: input.layout,
      source_template_id: input.sourceTemplateId,
    })
    .select()
    .single();
  
  if (templateError) throw new Error(`Failed to clone template: ${templateError.message}`);
  
  if (input.gradeLevelIds.length > 0) {
    const { error: glError } = await supabase
      .from("template_grade_levels")
      .insert(input.gradeLevelIds.map((gradeLevelId) => ({
        template_id: template.id,
        grade_level_id: gradeLevelId,
      })));
    
    if (glError) throw new Error(`Failed to assign grade levels: ${glError.message}`);
  }
  
  for (const section of input.sections) {
    const { data: newSection, error: sectionError } = await supabase
      .from("template_sections")
      .insert({
        template_id: template.id,
        sort_order: section.sortOrder,
        title_en: section.titleEn,
        title_es: section.titleEs,
        graded_by: section.gradedBy === "specialist" ? "specialist" : "homeroom",
      })
      .select()
      .single();
    
    if (sectionError) throw new Error(`Failed to clone section: ${sectionError.message}`);
    
    if (section.items.length > 0) {
      const { error: itemsError } = await supabase
        .from("template_items")
        .insert(section.items.map((item) => ({
          section_id: newSection.id,
          sort_order: item.sortOrder,
          title_en: item.titleEn,
          title_es: item.titleEs,
          item_type: item.itemType,
          max_chars: item.maxChars,
          print_code: item.printCode,
          grade_scale_id: item.gradeScaleId,
        })));
      
      if (itemsError) throw new Error(`Failed to clone items: ${itemsError.message}`);
    }
  }
  
  return template.id;
}

export async function upsertAttendanceSupabase(input: {
  enrollmentId: string;
  termId: string;
  absences: number;
  tardies: number;
}): Promise<{ id: string; enrollmentId: string; termId: string; absences: number; tardies: number }> {
  const supabase = await createServerSupabase();
  
  const absences = Math.max(0, Math.round(input.absences) || 0);
  const tardies = Math.max(0, Math.round(input.tardies) || 0);
  
  const { data: existing } = await supabase
    .from("attendance")
    .select("id")
    .eq("enrollment_id", input.enrollmentId)
    .eq("term_id", input.termId)
    .maybeSingle();
  
  if (existing) {
    const { data, error } = await supabase
      .from("attendance")
      .update({ absences, tardies })
      .eq("id", existing.id)
      .select()
      .single();
    
    if (error) throw new Error(`Failed to update attendance: ${error.message}`);
    
    return {
      id: data.id,
      enrollmentId: data.enrollment_id,
      termId: data.term_id,
      absences: data.absences,
      tardies: data.tardies,
    };
  }
  
  const { data, error } = await supabase
    .from("attendance")
    .insert({
      enrollment_id: input.enrollmentId,
      term_id: input.termId,
      absences,
      tardies,
    })
    .select()
    .single();
  
  if (error) throw new Error(`Failed to create attendance: ${error.message}`);
  
  return {
    id: data.id,
    enrollmentId: data.enrollment_id,
    termId: data.term_id,
    absences: data.absences,
    tardies: data.tardies,
  };
}

export async function createScaleSupabase(input: {
  name: string;
  marks: Array<Omit<import("@/lib/types").GradeScaleMark, "id" | "scaleId">>;
}): Promise<string> {
  const supabase = await createServerSupabase();
  
  const { data: scale, error: scaleError } = await supabase
    .from("grade_scales")
    .insert({ name: input.name.trim() })
    .select()
    .single();
  
  if (scaleError) throw new Error(`Failed to create scale: ${scaleError.message}`);
  
  if (input.marks.length > 0) {
    const { error: marksError } = await supabase
      .from("grade_scale_marks")
      .insert(input.marks.map((mark) => ({
        scale_id: scale.id,
        code: mark.code.trim(),
        label_en: mark.labelEn.trim(),
        label_es: mark.labelEs.trim(),
        sort_order: mark.sortOrder,
        is_passing: mark.isPassing,
      })));
    
    if (marksError) throw new Error(`Failed to create marks: ${marksError.message}`);
  }
  
  return scale.id;
}

export async function updateScaleSupabase(
  scaleId: string,
  input: {
    name: string;
    marks: Array<{
      id?: string;
      code: string;
      labelEn: string;
      labelEs: string;
      sortOrder: number;
      isPassing: boolean;
    }>;
  },
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error: scaleError } = await supabase
    .from("grade_scales")
    .update({ name: input.name.trim() })
    .eq("id", scaleId);
  
  if (scaleError) throw new Error(`Failed to update scale: ${scaleError.message}`);
  
  const kept = new Set<string>();
  for (const mark of input.marks) {
    if (mark.id) {
      const { error } = await supabase
        .from("grade_scale_marks")
        .update({
          code: mark.code.trim(),
          label_en: mark.labelEn.trim(),
          label_es: mark.labelEs.trim(),
          sort_order: mark.sortOrder,
          is_passing: mark.isPassing,
        })
        .eq("id", mark.id)
        .eq("scale_id", scaleId);
      
      if (error) throw new Error(`Failed to update mark: ${error.message}`);
      kept.add(mark.id);
    } else {
      const { data, error } = await supabase
        .from("grade_scale_marks")
        .insert({
          scale_id: scaleId,
          code: mark.code.trim(),
          label_en: mark.labelEn.trim(),
          label_es: mark.labelEs.trim(),
          sort_order: mark.sortOrder,
          is_passing: mark.isPassing,
        })
        .select()
        .single();
      
      if (error) throw new Error(`Failed to create mark: ${error.message}`);
      if (data) kept.add(data.id);
    }
  }
  
  const { data: unused } = await supabase
    .from("grade_scale_marks")
    .select("id")
    .eq("scale_id", scaleId)
    .not("id", "in", `(${[...kept].join(",")})`);
  
  if (unused && unused.length > 0) {
    const { data: gradesUsingMarks } = await supabase
      .from("grades")
      .select("mark_id")
      .in("mark_id", unused.map((m) => m.id))
      .limit(1);
    
    if (gradesUsingMarks && gradesUsingMarks.length > 0) {
      throw new Error("Cannot remove marks that are already used on report cards.");
    }
    
    const { error: deleteError } = await supabase
      .from("grade_scale_marks")
      .delete()
      .in("id", unused.map((m) => m.id));
    
    if (deleteError) throw new Error(`Failed to delete unused marks: ${deleteError.message}`);
  }
}

export async function createYearSupabase(input: {
  name: string;
  startDate: string;
  endDate: string;
  termStructure: import("@/lib/types").TermStructure;
}): Promise<string> {
  const supabase = await createServerSupabase();
  
  const { data, error } = await supabase
    .from("academic_years")
    .insert({
      name: input.name.trim(),
      start_date: input.startDate,
      end_date: input.endDate,
      term_structure: input.termStructure,
    })
    .select()
    .single();
  
  if (error) throw new Error(`Failed to create year: ${error.message}`);
  
  return data.id;
}

export async function updateYearSupabase(
  yearId: string,
  input: { name: string; startDate: string; endDate: string },
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("academic_years")
    .update({
      name: input.name.trim(),
      start_date: input.startDate,
      end_date: input.endDate,
    })
    .eq("id", yearId);
  
  if (error) throw new Error(`Failed to update year: ${error.message}`);
}

export async function updateTermSupabase(
  termId: string,
  input: { nameEn: string; nameEs: string; startDate: string; endDate: string },
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("terms")
    .update({
      name_en: input.nameEn.trim(),
      name_es: input.nameEs.trim(),
      start_date: input.startDate,
      end_date: input.endDate,
    })
    .eq("id", termId);
  
  if (error) throw new Error(`Failed to update term: ${error.message}`);
}

export async function createSiteTermsSupabase(
  siteId: string,
  yearId: string,
  terms: Array<{
    sortOrder: number;
    nameEn: string;
    nameEs: string;
    startDate: string;
    endDate: string;
  }>,
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { data: existing } = await supabase
    .from("terms")
    .select("id")
    .eq("site_id", siteId)
    .eq("academic_year_id", yearId);
  
  if (existing && existing.length > 0) {
    const existingIds = existing.map((t) => t.id);
    const { data: gradesUsingTerms } = await supabase
      .from("grades")
      .select("term_id")
      .in("term_id", existingIds)
      .limit(1);
    
    if (gradesUsingTerms && gradesUsingTerms.length > 0) {
      throw new Error("This school already has marks on these terms. Dates and names can still be edited.");
    }
    
    const { error: deleteError } = await supabase
      .from("terms")
      .delete()
      .in("id", existingIds);
    
    if (deleteError) throw new Error(`Failed to delete existing terms: ${deleteError.message}`);
  }
  
  const { error: insertError } = await supabase
    .from("terms")
    .insert(terms.map((term) => ({
      academic_year_id: yearId,
      site_id: siteId,
      sort_order: term.sortOrder,
      name_en: term.nameEn,
      name_es: term.nameEs,
      start_date: term.startDate,
      end_date: term.endDate,
    })));
  
  if (insertError) throw new Error(`Failed to create terms: ${insertError.message}`);
}

export async function createSiteSupabase(input: {
  name: string;
  code: string;
  address: string;
}): Promise<{ id: string; name: string; code: string; address: string; createdAt: string }> {
  const supabase = await createServerSupabase();
  
  const { data, error } = await supabase
    .from("sites")
    .insert({
      name: input.name.trim(),
      code: input.code.trim().toUpperCase(),
      address: input.address.trim(),
    })
    .select()
    .single();
  
  if (error) throw new Error(`Failed to create site: ${error.message}`);
  
  return {
    id: data.id,
    name: data.name,
    code: data.code,
    address: data.address,
    createdAt: data.created_at,
  };
}

export async function updateSiteSupabase(
  siteId: string,
  input: { name: string; code: string; address: string },
): Promise<void> {
  const supabase = await createServerSupabase();
  
  const { error } = await supabase
    .from("sites")
    .update({
      name: input.name.trim(),
      code: input.code.trim().toUpperCase(),
      address: input.address.trim(),
    })
    .eq("id", siteId);
  
  if (error) throw new Error(`Failed to update site: ${error.message}`);
}

export async function getSiteSupabase(siteId: string): Promise<import("@/lib/types").Site | null> {
  const supabase = await createServerSupabase();
  
  const { data, error } = await supabase
    .from("sites")
    .select("*")
    .eq("id", siteId)
    .maybeSingle();
  
  if (error) throw new Error(`Failed to get site: ${error.message}`);
  if (!data) return null;
  
  return {
    id: data.id,
    name: data.name,
    code: data.code,
    address: data.address,
    createdAt: data.created_at,
  };
}

async function paginatedFetch<T>(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  table: string,
): Promise<T[]> {
  const pageSize = 1000;
  let offset = 0;
  const allData: T[] = [];
  
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .order("id")
      .range(offset, offset + pageSize - 1);
    
    if (error) throw new Error(`Failed to load ${table}: ${error.message}`);
    if (!data || data.length === 0) break;
    
    allData.push(...(data as T[]));
    if (data.length < pageSize) break;
    offset += pageSize;
  }
  
  return allData;
}

async function loadStateFromSupabaseUncached(): Promise<import("@/lib/types").StoreState> {
  const supabase = await createServerSupabase();
  
  const [
    sitesResult,
    profilesResult,
    membershipsResult,
    yearsResult,
    termsResult,
    gradeLevelsResult,
    scalesResult,
    marksResult,
    templatesResult,
    templateGradeLevelsResult,
    sectionsResult,
    itemsResult,
  ] = await Promise.all([
    supabase.from("sites").select("*"),
    supabase.from("profiles").select("*"),
    supabase.from("site_memberships").select("*"),
    supabase.from("academic_years").select("*"),
    supabase.from("terms").select("*"),
    supabase.from("grade_levels").select("*").order("sort_order"),
    supabase.from("grade_scales").select("*"),
    supabase.from("grade_scale_marks").select("*"),
    supabase.from("report_card_templates").select("*"),
    supabase.from("template_grade_levels").select("*"),
    supabase.from("template_sections").select("*"),
    supabase.from("template_items").select("*"),
  ]);
  
  const [students, courses, courseTeachers, enrollments, grades, attendance] = await Promise.all([
    paginatedFetch<any>(supabase, "students"),
    paginatedFetch<any>(supabase, "courses"),
    paginatedFetch<any>(supabase, "course_teachers"),
    paginatedFetch<any>(supabase, "enrollments"),
    paginatedFetch<any>(supabase, "grades"),
    paginatedFetch<any>(supabase, "attendance"),
  ]);
  
  if (sitesResult.error) throw new Error(`Failed to load sites: ${sitesResult.error.message}`);
  if (profilesResult.error) throw new Error(`Failed to load profiles: ${profilesResult.error.message}`);
  if (membershipsResult.error) throw new Error(`Failed to load memberships: ${membershipsResult.error.message}`);
  if (yearsResult.error) throw new Error(`Failed to load years: ${yearsResult.error.message}`);
  if (termsResult.error) throw new Error(`Failed to load terms: ${termsResult.error.message}`);
  if (gradeLevelsResult.error) throw new Error(`Failed to load grade levels: ${gradeLevelsResult.error.message}`);
  if (scalesResult.error) throw new Error(`Failed to load scales: ${scalesResult.error.message}`);
  if (marksResult.error) throw new Error(`Failed to load marks: ${marksResult.error.message}`);
  if (templatesResult.error) throw new Error(`Failed to load templates: ${templatesResult.error.message}`);
  if (templateGradeLevelsResult.error) throw new Error(`Failed to load template grade levels: ${templateGradeLevelsResult.error.message}`);
  if (sectionsResult.error) throw new Error(`Failed to load sections: ${sectionsResult.error.message}`);
  if (itemsResult.error) throw new Error(`Failed to load items: ${itemsResult.error.message}`);
  
  return {
    sites: sitesResult.data.map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      address: row.address,
      createdAt: row.created_at,
    })),
    profiles: profilesResult.data.map((row) => ({
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      isSystemAdmin: row.is_system_admin,
    })),
    memberships: membershipsResult.data.map((row) => ({
      id: row.id,
      profileId: row.profile_id,
      siteId: row.site_id,
      role: row.role as import("@/lib/types").SiteRole,
    })),
    years: yearsResult.data.map((row) => ({
      id: row.id,
      name: row.name,
      startDate: row.start_date,
      endDate: row.end_date,
      termStructure: row.term_structure as import("@/lib/types").TermStructure,
    })),
    terms: termsResult.data.map((row) => ({
      id: row.id,
      academicYearId: row.academic_year_id,
      siteId: row.site_id,
      sortOrder: row.sort_order,
      nameEn: row.name_en,
      nameEs: row.name_es,
      startDate: row.start_date,
      endDate: row.end_date,
    })),
    gradeLevels: gradeLevelsResult.data.map((row) => ({
      id: row.id,
      code: row.code,
      nameEn: row.name_en,
      nameEs: row.name_es,
      sortOrder: row.sort_order,
    })),
    scales: scalesResult.data.map((row) => ({
      id: row.id,
      name: row.name,
    })),
    marks: marksResult.data.map((row) => ({
      id: row.id,
      scaleId: row.scale_id,
      code: row.code,
      labelEn: row.label_en,
      labelEs: row.label_es,
      sortOrder: row.sort_order,
      isPassing: row.is_passing,
    })),
    templates: templatesResult.data.map((row) => ({
      id: row.id,
      academicYearId: row.academic_year_id,
      gradeScaleId: row.grade_scale_id,
      name: row.name,
      status: row.status as "draft" | "published",
      layout: row.layout,
      locale: row.locale as import("@/lib/types").Locale,
      html: row.html,
      sourceTemplateId: row.source_template_id || undefined,
      termStructure: row.term_structure as import("@/lib/types").TermStructure,
    })),
    templateGradeLevels: templateGradeLevelsResult.data.map((row) => ({
      templateId: row.template_id,
      gradeLevelId: row.grade_level_id,
    })),
    sections: sectionsResult.data.map((row) => ({
      id: row.id,
      templateId: row.template_id,
      sortOrder: row.sort_order,
      titleEn: row.title_en,
      titleEs: row.title_es,
      gradedBy: (row.graded_by === "specialist" ? "specialist" : "homeroom") as import("@/lib/types").SectionGradedBy,
    })),
    items: itemsResult.data.map((row) => ({
      id: row.id,
      sectionId: row.section_id,
      sortOrder: row.sort_order,
      titleEn: row.title_en,
      titleEs: row.title_es,
      itemType: row.item_type as import("@/lib/types").ItemType,
      maxChars: row.max_chars,
      printCode: row.print_code,
      gradeScaleId: row.grade_scale_id,
    })),
    students: students.map((row) => ({
      id: row.id,
      siteId: row.site_id,
      studentNumber: row.student_number,
      firstName: row.first_name,
      lastName: row.last_name,
      preferredName: row.preferred_name,
      gradeLevelId: row.grade_level_id,
      homeLanguage: row.home_language as "en" | "es",
    })),
    courses: courses.map((row) => ({
      id: row.id,
      siteId: row.site_id,
      academicYearId: row.academic_year_id,
      gradeLevelId: row.grade_level_id,
      templateId: row.template_id,
      name: row.name,
    })),
    courseTeachers: courseTeachers.map((row) => ({
      id: row.id,
      courseId: row.course_id,
      profileId: row.profile_id,
      canGrade: row.can_grade,
      canPrint: row.can_print,
      gradesHomeroom: row.grades_homeroom,
      sectionIds: row.section_ids || [],
    })),
    enrollments: enrollments.map((row) => ({
      id: row.id,
      courseId: row.course_id,
      studentId: row.student_id,
    })),
    grades: grades.map((row) => ({
      id: row.id,
      enrollmentId: row.enrollment_id,
      termId: row.term_id,
      templateItemId: row.template_item_id,
      markId: row.mark_id,
      comment: row.comment || "",
    })),
    attendance: attendance.map((row) => ({
      id: row.id,
      enrollmentId: row.enrollment_id,
      termId: row.term_id,
      absences: row.absences,
      tardies: row.tardies,
    })),
  };
}

export const loadStateFromSupabase = (await import("react")).cache(loadStateFromSupabaseUncached);
