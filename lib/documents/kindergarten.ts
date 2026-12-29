import { readFileSync } from "fs";
import path from "path";
import { defaultLayout } from "@/lib/data/layout";
import { gradeLevelId, IDS } from "@/lib/ids";
import type {
  AttendanceRecord,
  Course,
  CourseTeacher,
  Enrollment,
  Grade,
  GradeScale,
  GradeScaleMark,
  StoreState,
  Student,
  TemplateGradeLevel,
  TemplateItem,
  TemplateSection,
} from "@/lib/types";

export function kindergartenHtmlEn(): string {
  return readFileSync(path.join(process.cwd(), "lib/documents/kindergarten-en.html"), "utf8");
}

type KinderItem = {
  id: string;
  printCode: string;
  titleEn: string;
  titleEs: string;
  itemType: "mark" | "comment";
  maxChars?: number;
};

type KinderSection = {
  id: string;
  titleEn: string;
  titleEs: string;
  gradedBy?: "homeroom" | "specialist";
  items: KinderItem[];
};

export const KINDER_SECTIONS: KinderSection[] = [
  {
    id: "k-sec-ela",
    titleEn: "English language arts",
    titleEs: "Artes del lenguaje",
    items: [
      { id: "k-101", printCode: "01", titleEn: "Names uppercase letters", titleEs: "Nombra letras mayúsculas", itemType: "mark" },
      { id: "k-102", printCode: "02", titleEn: "Names lowercase letters", titleEs: "Nombra letras minúsculas", itemType: "mark" },
      { id: "k-103", printCode: "03", titleEn: "Produces letter-sound correspondences", titleEs: "Produce correspondencias letra-sonido", itemType: "mark" },
      { id: "k-104", printCode: "04", titleEn: "Identifies beginning, middle, ending sounds", titleEs: "Identifica sonidos inicial, medio y final", itemType: "mark" },
      { id: "k-105", printCode: "05", titleEn: "Demonstrates understanding of rhyming words", titleEs: "Comprende palabras que riman", itemType: "mark" },
      { id: "k-106", printCode: "06", titleEn: "Blending and segmenting", titleEs: "Fusiona y segmenta", itemType: "mark" },
      { id: "k-107", printCode: "07", titleEn: "Reads common high-frequency words", titleEs: "Lee palabras de alta frecuencia", itemType: "mark" },
      { id: "k-108", printCode: "08", titleEn: "Asks and answers questions", titleEs: "Hace y responde preguntas", itemType: "mark" },
      { id: "k-109", printCode: "09", titleEn: "Listens and takes turns", titleEs: "Escucha y espera su turno", itemType: "mark" },
      { id: "k-110", printCode: "10", titleEn: "Describes people, places, things, and events", titleEs: "Describe personas, lugares y eventos", itemType: "mark" },
      { id: "k-111", printCode: "11", titleEn: "Writing: Focus", titleEs: "Escritura: Enfoque", itemType: "mark" },
      { id: "k-112", printCode: "12", titleEn: "Writing: Organization", titleEs: "Escritura: Organización", itemType: "mark" },
      { id: "k-113", printCode: "13", titleEn: "Writing: Elaboration", titleEs: "Escritura: Elaboración", itemType: "mark" },
      { id: "k-114", printCode: "14", titleEn: "Writing: Language and vocabulary", titleEs: "Escritura: Lenguaje y vocabulario", itemType: "mark" },
      { id: "k-115", printCode: "15", titleEn: "Writing: Conventions", titleEs: "Escritura: Convenciones", itemType: "mark" },
      { id: "k-116", printCode: "16", titleEn: "Prints most upper and lower case letters", titleEs: "Escribe la mayoría de las letras", itemType: "mark" },
      { id: "k-117", printCode: "17", titleEn: "Spells simple words", titleEs: "Deletrea palabras sencillas", itemType: "mark" },
      { id: "k-118", printCode: "18", titleEn: "Uses words correctly when speaking or writing", titleEs: "Usa las palabras correctamente", itemType: "mark" },
      { id: "k-119", printCode: "19", titleEn: "Uses known sight words when writing", titleEs: "Usa palabras visuales al escribir", itemType: "mark" },
    ],
  },
  {
    id: "k-sec-math",
    titleEn: "Mathematics",
    titleEs: "Matemáticas",
    items: [
      { id: "k-120", printCode: "20", titleEn: "Identifies numbers 0–20", titleEs: "Identifica números 0–20", itemType: "mark" },
      { id: "k-121", printCode: "21", titleEn: "Writes numbers 0–20", titleEs: "Escribe números 0–20", itemType: "mark" },
      { id: "k-122", printCode: "22", titleEn: "Counts to 100 by ones", titleEs: "Cuenta hasta 100 de uno en uno", itemType: "mark" },
      { id: "k-123", printCode: "23", titleEn: "Counts to 100 by tens", titleEs: "Cuenta hasta 100 de diez en diez", itemType: "mark" },
      { id: "k-124", printCode: "24", titleEn: "Counts objects with 1:1 correspondence", titleEs: "Cuenta objetos uno a uno", itemType: "mark" },
      { id: "k-125", printCode: "25", titleEn: "Understands teen numbers as 10 and some more", titleEs: "Comprende los números adolescentes", itemType: "mark" },
      { id: "k-126", printCode: "26", titleEn: "Compares numbers and groups", titleEs: "Compara números y grupos", itemType: "mark" },
      { id: "k-127", printCode: "27", titleEn: "Addition is putting together", titleEs: "La suma es juntar", itemType: "mark" },
      { id: "k-128", printCode: "28", titleEn: "Subtraction is taking apart", titleEs: "La resta es quitar", itemType: "mark" },
      { id: "k-129", printCode: "29", titleEn: "Decomposes numbers to 10", titleEs: "Descompone números hasta 10", itemType: "mark" },
      { id: "k-130", printCode: "30", titleEn: "Shows how to make 10", titleEs: "Muestra cómo formar 10", itemType: "mark" },
      { id: "k-131", printCode: "31", titleEn: "Adds and subtracts within 5", titleEs: "Suma y resta hasta 5", itemType: "mark" },
      { id: "k-132", printCode: "32", titleEn: "Compares two things", titleEs: "Compara dos cosas", itemType: "mark" },
      { id: "k-133", printCode: "33", titleEn: "Sorts objects into groups", titleEs: "Clasifica objetos", itemType: "mark" },
      { id: "k-134", printCode: "34", titleEn: "Identifies and describes shapes", titleEs: "Identifica y describe figuras", itemType: "mark" },
      { id: "k-135", printCode: "35", titleEn: "Compares 2D and 3D shapes", titleEs: "Compara figuras 2D y 3D", itemType: "mark" },
      { id: "k-136", printCode: "36", titleEn: "Uses simple shapes to form larger shapes", titleEs: "Forma figuras más grandes", itemType: "mark" },
    ],
  },
  {
    id: "k-sec-specials",
    titleEn: "Special subjects",
    titleEs: "Especiales",
    gradedBy: "specialist",
    items: [
      { id: "k-137", printCode: "37", titleEn: "Physical education", titleEs: "Educación física", itemType: "mark" },
      { id: "k-138", printCode: "38", titleEn: "Art", titleEs: "Arte", itemType: "mark" },
      { id: "k-139", printCode: "39", titleEn: "History and social studies", titleEs: "Historia y estudios sociales", itemType: "mark" },
      { id: "k-140", printCode: "40", titleEn: "Spanish", titleEs: "Español", itemType: "mark" },
      { id: "k-141", printCode: "41", titleEn: "Science", titleEs: "Ciencias", itemType: "mark" },
      { id: "k-142", printCode: "42", titleEn: "Music", titleEs: "Música", itemType: "mark" },
    ],
  },
  {
    id: "k-sec-honor",
    titleEn: "Honor code / CARE 4",
    titleEs: "Código de honor / CARE 4",
    items: [
      { id: "k-143", printCode: "43", titleEn: "Cooperation", titleEs: "Cooperación", itemType: "mark" },
      { id: "k-144", printCode: "44", titleEn: "Accountability", titleEs: "Responsabilidad", itemType: "mark" },
      { id: "k-145", printCode: "45", titleEn: "Respect", titleEs: "Respeto", itemType: "mark" },
      { id: "k-146", printCode: "46", titleEn: "Empathy", titleEs: "Empatía", itemType: "mark" },
    ],
  },
  {
    id: "k-sec-notes",
    titleEn: "ILP and comments",
    titleEs: "PIL y comentarios",
    items: [
      { id: "k-ilp-goal", printCode: "ILP_GOAL", titleEn: "ILP Goal", titleEs: "Meta del PIL", itemType: "comment", maxChars: 500 },
      { id: "k-147", printCode: "47", titleEn: "ILP term note", titleEs: "Nota del PIL", itemType: "comment", maxChars: 800 },
      { id: "k-fall", printCode: "FALL_COMMENTS", titleEn: "Fall teacher comments", titleEs: "Comentarios de otoño", itemType: "comment", maxChars: 2000 },
      { id: "k-winter", printCode: "WINTER_COMMENTS", titleEn: "Winter teacher comments", titleEs: "Comentarios de invierno", itemType: "comment", maxChars: 2000 },
      { id: "k-spring", printCode: "SPRING_COMMENTS", titleEn: "Spring teacher comments", titleEs: "Comentarios de primavera", itemType: "comment", maxChars: 2000 },
    ],
  },
];

export function kindergartenScale(): { scale: GradeScale; marks: GradeScaleMark[] } {
  return {
    scale: { id: IDS.scale431, name: "4 / 3 / 2 / 1 / NYA" },
    marks: [
      { id: IDS.mark4, scaleId: IDS.scale431, code: "4", labelEn: "Above", labelEs: "Sobresaliente", sortOrder: 1, isPassing: true },
      { id: IDS.mark3, scaleId: IDS.scale431, code: "3", labelEn: "Meets", labelEs: "Cumple", sortOrder: 2, isPassing: true },
      { id: IDS.mark2, scaleId: IDS.scale431, code: "2", labelEn: "Approaching", labelEs: "En progreso", sortOrder: 3, isPassing: true },
      { id: IDS.mark1, scaleId: IDS.scale431, code: "1", labelEn: "Below", labelEs: "Por debajo", sortOrder: 4, isPassing: false },
      { id: IDS.markNya, scaleId: IDS.scale431, code: "NYA", labelEn: "Not yet assessed", labelEs: "Aún no evaluado", sortOrder: 5, isPassing: true },
    ],
  };
}

export function kindergartenCatalog(): {
  scale: GradeScale;
  marks: GradeScaleMark[];
  template: StoreState["templates"][number];
  templateGradeLevels: TemplateGradeLevel[];
  sections: TemplateSection[];
  items: TemplateItem[];
} {
  const { scale, marks } = kindergartenScale();
  const html = kindergartenHtmlEn();
  return {
    scale,
    marks,
    template: {
      id: IDS.tmplKinder,
      termStructure: "trimester",
      name: "Kindergarten standards report",
      status: "published",
      layout: defaultLayout(),
      locale: "en",
      html,
    },
    templateGradeLevels: [{ templateId: IDS.tmplKinder, gradeLevelId: gradeLevelId("K") }],
    sections: KINDER_SECTIONS.map((s, i) => ({
      id: s.id,
      templateId: IDS.tmplKinder,
      sortOrder: i + 1,
      titleEn: s.titleEn,
      titleEs: s.titleEs,
      gradedBy: s.gradedBy === "specialist" ? "specialist" : "homeroom",
    })),
    items: KINDER_SECTIONS.flatMap((s) =>
      s.items.map((item, i) => ({
        id: item.id,
        sectionId: s.id,
        sortOrder: i + 1,
        titleEn: item.titleEn,
        titleEs: item.titleEs,
        itemType: item.itemType,
        maxChars: item.maxChars,
        printCode: item.printCode,
        gradeScaleId: item.itemType === "mark" ? IDS.scale431 : undefined,
      })),
    ),
  };
}

function kStudent(n: string, first: string, last: string, preferred: string, lang: "en" | "es"): Student {
  return {
    id: `77777777-7777-4777-8777-${n.padStart(12, "0")}`,
    siteId: IDS.siteMaple,
    studentNumber: `2026${n.padStart(4, "0")}`,
    firstName: first,
    lastName: last,
    preferredName: preferred,
    gradeLevelId: gradeLevelId("K"),
    homeLanguage: lang,
  };
}

export function kindergartenDemoRoster(): {
  students: Student[];
  course: Course;
  teacher: CourseTeacher;
  teachers: CourseTeacher[];
  enrollments: Enrollment[];
  grades: Grade[];
  attendance: AttendanceRecord[];
} {
  const students = [
    kStudent("21", "Elena", "Ruiz", "Lena", "es"),
    kStudent("22", "Jonah", "Park", "Jonah", "en"),
  ];
  const enrollments: Enrollment[] = students.map((s, i) => ({
    id: `enr-k-${i + 1}`,
    courseId: IDS.courseMapleK,
    studentId: s.id,
  }));
  const course: Course = {
    id: IDS.courseMapleK,
    siteId: IDS.siteMaple,
    academicYearId: IDS.year2627,
    gradeLevelId: gradeLevelId("K"),
    templateId: IDS.tmplKinder,
    name: "Kindergarten Homeroom — Shah",
  };
  const teacher: CourseTeacher = {
    id: "ct-priya-k",
    courseId: IDS.courseMapleK,
    profileId: IDS.userPriya,
    canGrade: true,
    canPrint: true,
    gradesHomeroom: true,
    sectionIds: [],
  };
  const specialist: CourseTeacher = {
    id: "ct-jordan-k",
    courseId: IDS.courseMapleK,
    profileId: IDS.userJordan,
    canGrade: true,
    canPrint: false,
    gradesHomeroom: false,
    sectionIds: ["k-sec-specials"],
  };
  const teachers = [teacher, specialist];
  const grades: Grade[] = [
    { id: "gr-k-1-101", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-101", markId: IDS.mark3, comment: "" },
    { id: "gr-k-1-102", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-102", markId: IDS.mark3, comment: "" },
    { id: "gr-k-1-103", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-103", markId: IDS.mark2, comment: "" },
    { id: "gr-k-1-108", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-108", markId: IDS.mark4, comment: "" },
    { id: "gr-k-1-137", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-137", markId: IDS.mark3, comment: "" },
    { id: "gr-k-1-138", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-138", markId: IDS.mark4, comment: "" },
    { id: "gr-k-1-142", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-142", markId: IDS.mark3, comment: "" },
    { id: "gr-k-1-143", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-143", markId: IDS.mark3, comment: "" },
    {
      id: "gr-k-1-ilp",
      enrollmentId: "enr-k-1",
      termId: IDS.term1,
      templateItemId: "k-ilp-goal",
      markId: null,
      comment: "Build letter-sound fluency in small group.",
    },
    {
      id: "gr-k-1-147",
      enrollmentId: "enr-k-1",
      termId: IDS.term1,
      templateItemId: "k-147",
      markId: null,
      comment: "Practicing uppercase letters daily.",
    },
    {
      id: "gr-k-1-fall",
      enrollmentId: "enr-k-1",
      termId: IDS.term1,
      templateItemId: "k-fall",
      markId: null,
      comment: "Lena is a joyful classmate and is growing as a reader.",
    },
  ];
  const attendance: AttendanceRecord[] = [
    { id: "att-k-1-t1", enrollmentId: "enr-k-1", termId: IDS.term1, absences: 2, tardies: 1 },
  ];
  return { students, course, teacher, teachers, enrollments, grades, attendance };
}

/** Keep Kindergarten mark items on the 4 / 3 / 2 / 1 / NYA scale. */
export function ensureKindergartenScales(state: StoreState) {
  const sectionIds = new Set(
    state.sections.filter((section) => section.templateId === IDS.tmplKinder).map((section) => section.id),
  );
  for (const item of state.items) {
    if (item.itemType === "mark" && sectionIds.has(item.sectionId)) {
      item.gradeScaleId = IDS.scale431;
    }
  }
}

/** Add the Kindergarten catalog to an existing demo store if it is missing. */
export function ensureKindergarten(state: StoreState) {
  if (!state.attendance) state.attendance = [];
  for (const template of state.templates) {
    const legacy = template as typeof template & { htmlEn?: string; htmlEs?: string };
    if (template.html == null) template.html = legacy.htmlEn ?? "";
    if (!template.locale) template.locale = "en";
  }
  if (state.templates.some((t) => t.id === IDS.tmplKinder)) return;

  const catalog = kindergartenCatalog();
  const roster = kindergartenDemoRoster();
  if (!state.scales.some((s) => s.id === catalog.scale.id)) {
    state.scales.push(catalog.scale);
    state.marks.push(...catalog.marks);
  }
  state.templates.push(catalog.template);
  state.templateGradeLevels = state.templateGradeLevels.filter(
    (x) => !(x.templateId === IDS.tmplElem && x.gradeLevelId === gradeLevelId("K")),
  );
  state.templateGradeLevels.push(...catalog.templateGradeLevels);
  state.sections.push(...catalog.sections);
  state.items.push(...catalog.items);
  for (const student of roster.students) {
    if (!state.students.some((s) => s.id === student.id)) state.students.push(student);
  }
  if (!state.courses.some((c) => c.id === roster.course.id)) {
    state.courses.push(roster.course);
    state.courseTeachers.push(...roster.teachers);
    state.enrollments.push(...roster.enrollments);
    state.grades.push(...roster.grades);
    state.attendance.push(...roster.attendance);
  }
}

/** Mark specials as specialist-entered and add the demo specialist teacher. */
export function ensureSpecialistGrading(state: StoreState) {
  for (const section of state.sections) {
    if (section.id === "k-sec-specials" || /^special subjects$/i.test(section.titleEn)) {
      section.gradedBy = "specialist";
    } else if (!section.gradedBy) {
      section.gradedBy = "homeroom";
    }
  }

  const jordan = state.profiles.find((p) => p.id === IDS.userJordan);
  if (!jordan) {
    state.profiles.push({
      id: IDS.userJordan,
      email: "jordan.lee@livedemo.school",
      fullName: "Jordan Lee",
      isSystemAdmin: false,
      password: "demo",
    });
  } else {
    jordan.email = "jordan.lee@livedemo.school";
  }
  if (
    !state.memberships.some(
      (m) => m.profileId === IDS.userJordan && m.siteId === IDS.siteMaple,
    )
  ) {
    state.memberships.push({
      id: "mem-jordan",
      profileId: IDS.userJordan,
      siteId: IDS.siteMaple,
      role: "teacher",
    });
  }
  if (
    state.courses.some((c) => c.id === IDS.courseMapleK) &&
    !state.courseTeachers.some(
      (t) => t.courseId === IDS.courseMapleK && t.profileId === IDS.userJordan,
    )
  ) {
    state.courseTeachers.push({
      id: "ct-jordan-k",
      courseId: IDS.courseMapleK,
      profileId: IDS.userJordan,
      canGrade: true,
      canPrint: false,
      gradesHomeroom: false,
      sectionIds: ["k-sec-specials"],
    });
  }
  const priyaK = state.courseTeachers.find(
    (t) => t.courseId === IDS.courseMapleK && t.profileId === IDS.userPriya,
  );
  if (priyaK && priyaK.gradesHomeroom == null && !priyaK.sectionIds?.length) {
    priyaK.gradesHomeroom = true;
    priyaK.sectionIds = [];
  }

  const sampleSpecials: Grade[] = [
    { id: "gr-k-1-137", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-137", markId: IDS.mark3, comment: "" },
    { id: "gr-k-1-138", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-138", markId: IDS.mark4, comment: "" },
    { id: "gr-k-1-142", enrollmentId: "enr-k-1", termId: IDS.term1, templateItemId: "k-142", markId: IDS.mark3, comment: "" },
  ];
  for (const grade of sampleSpecials) {
    if (!state.grades.some((g) => g.id === grade.id)) {
      state.grades.push(grade);
    }
  }
}
