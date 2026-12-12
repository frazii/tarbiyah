# Product Requirements Document — Tarbiyah (تربية)

| | |
| --- | --- |
| **Product** | Tarbiyah — administration platform for Islamic teaching centers |
| **Version** | 1.0 (MVP shipped) |
| **Date** | 8 July 2026 |
| **Status** | Living document — §7 tracks delivery status per requirement |
| **Related** | [DISCOVERY.md](DISCOVERY.md) — R&D on School Bytes and module mapping |

## 1. Problem statement

Islamic teaching centers (madrasahs, maktabs, weekend Qur'an schools) run enrolment,
attendance, fee collection, parent communication and student progress on a patchwork of
WhatsApp groups, paper registers and spreadsheets. Mainstream school-administration
platforms such as **School Bytes** solve this for public schools but assume a secular
school's structures (SAP finance, government reporting, sport selection) and none of the
rhythms a Muslim community runs on: Hijri dates, prayer times, hifz tracking, Islamic
etiquette (adab/akhlaq) records.

Tarbiyah gives these centers a School Bytes-class admin platform built around the deen,
usable by a single madrasah or a network of centers.

## 2. Goals & non-goals

### Goals
1. One platform for the daily operations of a teaching center: enrolment, classes,
   attendance, fees, communication, events, progress.
2. **Multi-center from day one** — one deployment serves many independent centers with
   strict data isolation.
3. Serve all four audiences with role-appropriate views: platform operator, center
   admin, teacher, parent.
4. Islamic-first UX: Adhan timings, Qibla locator, Hijri dates, hifz-native progress
   tracking, visual identity rooted in Islamic art (white ground, emerald green,
   calligraphy).
5. Web-first and fully usable on a phone (parents are overwhelmingly mobile users).

### Non-goals (v1)
- Native mobile apps (the responsive web app is the mobile experience).
- Real payment processing (v1 simulates payment; gateway integration is v2).
- Email/SMS delivery (announcements are in-app; outbound channels are v2).
- Government/compliance reporting, timetabling optimisation, payroll.
- Student self-service accounts (parents act for students in v1).

## 3. Users & personas

| Persona | Role in product | Top jobs |
| --- | --- | --- |
| **Platform operator** (Super Admin) | Runs the deployment across all centers | Onboard a new center; create its first admin; see cross-center totals |
| **Center administrator** — e.g. Br. Yusuf, volunteer admin at Al-Noor | ADMIN, scoped to one center | Enrol students; manage classes and staff/parent accounts; issue invoices and track outstanding fees; publish announcements and events |
| **Teacher (Ustadh/Ustadha)** — e.g. Ustadh Ahmad, hifz teacher | TEACHER, scoped to one center | Mark the roll in under a minute; record each student's sabaq/surah progress; note behaviour; see own classes |
| **Parent** — e.g. Sr. Fatima, two children enrolled | PARENT, children linked | See children's attendance and progress; pay fees; answer permission slips; read announcements; check prayer times |

## 4. Functional requirements

Priority: **P0** = must have (MVP), **P1** = should have, **P2** = later.

### 4.1 Authentication & access control
- **FR-1 (P0)** Email + password sign-in; passwords stored as bcrypt hashes; session via
  HttpOnly cookie (30-day expiry, revocable server-side).
- **FR-2 (P0)** Four roles: SUPER_ADMIN, ADMIN, TEACHER, PARENT. Every route and mutation
  enforces role checks server-side.
- **FR-3 (P0)** Tenant isolation: all queries scoped to the user's center; super admin
  sees all centers. Cross-center access attempts redirect away without leaking data.
- **FR-4 (P1)** Password reset by email. *(v2 — currently admin resets by recreating account)*

### 4.2 Centers (multi-tenancy)
- **FR-5 (P0)** Super admin can create centers with name, address, city, country,
  coordinates and prayer-calculation method.
- **FR-6 (P0)** Center coordinates + method drive that center's Adhan timings everywhere
  they are shown.
- **FR-6a (P0)** Per-center branding (shipped 9 Jul 2026): center admins upload a logo
  (PNG/JPEG/SVG/WebP ≤512 KB) and pick a primary color. Both are reflected across the
  app shell for everyone at that center (staff and parents) and on the center's own
  sign-in page (`/login?center=<slug>`), which shows the logo, center name and brand
  color. Derived shades (hover, soft tints) are computed from the single brand color.
- **FR-6b (P0)** Brand-color contrast guard (shipped 12 Jul 2026): saving a brand color
  that falls below WCAG AA (4.5:1 contrast against white) is rejected with a clear
  message and nothing is changed.
- **FR-6c (P0)** Super-admin Platform Portal (shipped 12 Jul 2026) at `/portal`:
  - One-step onboarding: create a center **and** its first admin account together;
    success banner shows the branded sign-in link to share. Duplicate admin emails are
    rejected; center slugs are de-duplicated automatically.
  - Platform stats: total centers, students, staff, parents, 30-day attendance rate and
    fees collected, plus an 8-week attendance-trend chart.
  - Per-center 30-day report table: students, classes, staff, parents, attendance rate
    (color-coded ≥85% green / ≥70% amber / else red), absence notices, fees collected
    and outstanding, with a link to each center's sign-in page.
  - CSV export at `/portal/report` (super admin only; 403 otherwise).

### 4.3 Students & classes
- **FR-7 (P0)** Admins create/edit students: name, gender, DOB, medical notes, linked
  parent, and the classes they join (any number, or none — see FR-11a).
- **FR-8 (P0)** Medical notes are flagged prominently (list badge + banner on profile).
- **FR-9 (P0)** Admins create classes with name, description, schedule text, teacher.
- **FR-10 (P0)** Class page shows the roster with links to student profiles.
- **FR-11 (P0)** Student profile is the single hub: attendance history, fees, progress
  records, behaviour notes, with staff entry forms inline.
- **FR-11a (P0)** Class enrolment, transfer and withdrawal (shipped 6 Dec 2026). A student
  can be **enrolled in several classes** at once. From the profile's **Manage enrolment**
  page (`/students/<id>/enrolment`, also linked per student from class rosters) a center
  admin (own center) or the super admin can:
  - **enrol** the student in another class of the student's own center;
  - **transfer** them from one of their classes to another (reason **required**);
  - **withdraw** them from one class, or from **all classes** after an explicit
    confirmation (reason **optional**). A student in no class stays part of the center —
    still listed (badged "Not in any class") and still counted in center stats.
  Every change is kept as **enrolment history** — what changed, the date, who made it and
  the reason — shown newest-first on the profile to the center's staff (teachers see any
  student's history, read-only) and to the child's parent, **reason included**. Changes
  never delete attendance, progress, indicator completions, invoices or notes: class
  rosters, attendance rolls and indicator marking list only actively enrolled students
  (a past roll still shows anyone already marked that day); completed indicators from a
  class the student has left appear under **Past classes** on the profile and stay on the
  parent dashboard labelled "former class"; the parent's child card notes transfers and
  withdrawals for 14 days; class pages list **former students**. Re-enrolling in a former
  class restores the student's earlier completions. Transfers are same-center only (super
  admin included); duplicate enrolment, double submits and stale forms are rejected, and
  all rules are enforced server-side.

### 4.4 Attendance
- **FR-12 (P0)** Staff select class + date, mark every student Present / Absent / Late /
  Excused with an optional note, in one screen with one save.
- **FR-13 (P0)** Re-loading a marked roll shows saved values and allows correction (upsert).
- **FR-14 (P0)** Teachers see only their own classes in the roll picker; admins see all.
- **FR-15 (P1)** Attendance rate summaries and exportable reports. *(v1 shows per-student history only)*
- **FR-16 (P1)** Automatic absence notification to the parent. *(v2, needs outbound channel)*
- **FR-16a (P0)** Parents can report an upcoming absence for their child (single day or
  range, with reason). Staff can log absences a parent communicated offline.
- **FR-16b (P0)** When staff load the roll for a date covered by a notice, the student
  defaults to **Excused**, with the reporter and reason shown inline and the note prefilled.
- **FR-16c (P0)** Attendance calendar (School Bytes parity): month grid on the student
  profile coloring each day by status (present / late / excused / absent), marking
  reported-absence days and today, with prev/next month navigation. Visible to the
  linked parent and staff.

### 4.5 Fees
- **FR-17 (P0)** Admins issue invoices (title, description, amount, due date) per student.
- **FR-18 (P0)** Parents see their children's invoices and can pay in-app
  (v1: simulated instant payment, clearly labelled as demo).
- **FR-19 (P0)** Admins can record offline payments ("mark paid") and see outstanding
  totals; overdue invoices are flagged.
- **FR-20 (P1)** Real payment gateway — **Stripe** (decided 8 Jul 2026): checkout per
  invoice, receipts, webhook-driven status updates; per-center Stripe account (Connect).
- **FR-20a (P1)** Per-center currency (decided 8 Jul 2026): each center configures its
  currency (AUD, GBP, USD, PKR…); all invoices and totals for that center display in it.

### 4.6 Progress (academic reports, Islamic-native)
- **FR-21 (P0)** Staff record progress per student: date, type (Hifz / Tilawah / Islamic
  Studies / Arabic), surah + ayah range for Qur'an work (full 114-surah list), grade
  (Mumtaz / Jayyid / Maqbul / Needs Improvement), notes.
- **FR-22 (P0)** Parents see progress on the child's profile; staff see a center-wide
  recent-progress feed.
- **FR-22a (P0)** Course progress indicators (shipped 15 Nov 2026): a class's own teacher
  adds progress indicators on the class page — type **Milestone / Achievement / Skill /
  Goal**, a title (e.g. "Complete Chapter 3") and optional details. Each indicator is
  defined once per class but its status is tracked **per student**: the teacher opens a
  roll for the indicator and sets each enrolled student **Pending / Completed** (or uses
  "Mark everyone completed"); the completion date is recorded and kept when re-saving
  unchanged. Indicators are created and students marked by the class's teacher, and —
  so a teacher's mistakes or leave never block changes — by any **center admin** of that
  center or the **super admin** (any center), including classes with no teacher assigned
  (decided 15 Nov 2026). Rules are enforced server-side; students not enrolled in the
  class are ignored. The same people can **edit** an indicator's title, type and details
  (students' statuses are kept) or **delete** it after an explicit confirmation that
  states how many students' completions will be lost (deletion removes every student's
  status on it; an indicator on the wrong class is fixed by deleting and re-adding it).
  When marking a student completed the teacher can attach a short **note** (e.g.
  "Recited with excellent tajweed"), editable later and cleared if the student is set
  back to pending; the note is shown to staff and to the child's parent. Class pages and
  the profile's course-progress card separate indicators with **type tabs** (All /
  Milestones / Achievements / Skills / Goals, with counts; plain links so they work
  without JS). Completed indicators are celebrated on the **parent dashboard**: a
  prominent "Achievements" band of gold-glow cards (child, indicator, class, date,
  teacher's note; gentle animated halo honouring prefers-reduced-motion) linking to the
  child's profile. Each student's status records who last marked it, shown to staff
  on the class page so overrides are visible. Other teachers in the center see
  per-indicator "X of N students completed" and each student's status read-only; the
  class list shows overall completion. Parents see their own child's status on each indicator of the child's
  class, with a completion bar, on the child's profile.
- **FR-23 (P1)** Hifz completion visualisation (juz'/surah coverage map) and printable
  term reports.

### 4.7 Behaviour (akhlaq)
- **FR-24 (P0)** Staff record positive / neutral / negative notes per student; visible to
  the linked parent on the profile.

### 4.8 Announcements
- **FR-25 (P0)** Staff publish announcements with audience targeting: everyone, parents
  only, teachers only. Audience filtering enforced on read.
- **FR-26 (P1)** Outbound fan-out — **email first** (decided 8 Jul 2026): announcements,
  absence alerts and invoice notices by email; SMS/push deferred until after email ships.
  Per-class targeting alongside.

### 4.9 Events & permission slips
- **FR-27 (P0)** Staff create events (title, description, location, date/time) and flag
  whether parent permission is required.
- **FR-28 (P0)** Parents grant/decline permission per child, from the dashboard or the
  event page; response is recorded with who answered and when.
- **FR-29 (P0)** Staff see a per-event response tally (granted / declined / awaiting) for
  every student in the center.
- **FR-30 (P2)** Staff→executive approval workflow before an event is published
  (School Bytes parity).

### 4.10 Adhan timings
- **FR-31 (P0)** Prayer times (Fajr, Dhuhr, Asr, Maghrib, Isha + sunrise) from the
  AlAdhan API, with Hijri date and a next-prayer countdown.
- **FR-32 (P0)** Shown on: public landing page (visitor's geolocation, Makkah fallback),
  every dashboard (center's coordinates + method), dedicated page (both).

### 4.11 Qibla locator
- **FR-33 (P0)** Compute the great-circle bearing from the user's location to the Kaaba
  (21.4225°N 39.8262°E); show bearing, distance, and a compass rose.
- **FR-34 (P0)** On devices with an orientation sensor, a live compass rotates the needle;
  graceful degradation to a static bearing elsewhere; explicit iOS permission flow.

### 4.12 Administration
- **FR-35 (P0)** Center admins create teacher/parent accounts for their center; super
  admin creates any account for any center.

## 5. Non-functional requirements

- **NFR-1 Responsive**: every screen usable at 390 px; drawer nav on mobile, sidebar ≥ lg.
- **NFR-2 Theme** (updated 9 Jul 2026 — School Bytes-style UI): white surfaces on a soft
  sage canvas; **green + blue** palette — emerald `#046A38` primary, blue `#1B5FA8`
  secondary (alternating on tiles, stats and icons), brass `#C8A24B` reserved for
  calligraphic accents; green→blue gradient band with eight-point-star lattice.
  Layout mirrors School Bytes: white top bar (brand, center name, user avatar, sign out),
  icon sidebar with active states, module tile grid on dashboards, card/table content.
  Marcellus display / Karla body / Amiri Arabic; mihrab-arch prayer niches retained.
  No dark mode in v1.
- **NFR-3 Accessibility**: semantic forms with labels, keyboard-visible focus, reduced-
  motion respected, radio groups labelled per student.
- **NFR-4 Security**: server-side authorization on every action; HttpOnly SameSite=Lax
  cookies; no client-trusted role checks.
- **NFR-5 Portability**: SQLite for zero-infra local/dev; Prisma schema swaps to Postgres
  for production hosting without app changes.
- **NFR-6 Seed/demo**: one command seeds two realistic centers and all record types.

## 6. Success metrics (post-launch)

- A center can go from zero to first marked roll in under 15 minutes.
- ≥ 80 % of permission slips answered digitally within 72 h of event publication.
- ≥ 70 % of invoices paid/recorded through the platform within a term.
- Weekly active parents ≥ 50 % of linked parent accounts.

## 7. Delivery status (v1 audit — 8 Jul 2026)

| Area | Status |
| --- | --- |
| Auth, roles, tenant isolation (FR-1–3, 5, 6, 35) | ✅ Shipped & verified E2E |
| Students, classes, profiles (FR-7–11) | ✅ Shipped |
| Multi-class enrolment, transfer, withdrawal + history (FR-11a) | ✅ Shipped & verified E2E (6 Dec 2026) |
| Attendance marking + history (FR-12–14) | ✅ Shipped & verified E2E |
| Parent absence notices + roll integration + calendar (FR-16a–c) | ✅ Shipped & verified E2E (9 Jul 2026) |
| Fees: issue, pay (demo), record, overdue (FR-17–19) | ✅ Shipped & verified E2E |
| Progress + behaviour (FR-21, 22, 24) | ✅ Shipped |
| Course progress indicators (FR-22a) | ✅ Shipped & verified E2E (15 Nov 2026) |
| Announcements with audiences (FR-25) | ✅ Shipped |
| Events + permission slips + tally (FR-27–29) | ✅ Shipped & verified E2E |
| Adhan timings, Qibla locator (FR-31–34) | ✅ Shipped & verified E2E |
| Password reset (FR-4), reports (FR-15, 23), notifications (FR-16, 26), real payments (FR-20), approval workflow (FR-30) | ⏳ Backlog (P1/P2) |

## 8. Roadmap (beyond v1)

1. **Payments v2** — Stripe checkout + per-center currency (FR-20/20a), receipts,
   sibling discounts.
2. **Outbound communication** — email first (FR-26); SMS absence alerts and web push later.
3. **Reports** — attendance analytics, printable hifz term reports, juz' coverage map.
4. **Forms module** — generic response-required forms (School Bytes parity).
5. **Calendar view** — month grid combining events, class schedules and Islamic dates.
6. **Ramadan mode** — automatic timetable shifts and iftar/taraweeh event templates.
7. **Student portal** — read-only progress and sabaq for older students.
8. **Postgres + hosted deployment** — multi-center SaaS with per-center subdomains.

## 9. Decisions log

Resolved 8 Jul 2026 (product owner):

| Question | Decision |
| --- | --- |
| Payment processing | **Stripe integration** (FR-20) — real checkout with receipts; per-center accounts |
| Parent onboarding | **Admin-invited only** — current behavior confirmed; no self-registration in scope |
| First outbound channel | **Email** (FR-26) — SMS and web push deferred until email ships |
| Currency | **Per-center currency** (FR-20a) — configured on the center, drives all money display |

Resolved 6 Dec 2026 (product owner) — class enrolment (FR-11a):

| Question | Decision |
| --- | --- |
| Who can transfer / withdraw | **Center admins (own center) and the super admin** only; teachers and parents view |
| Record of changes | **Yes** — enrolment history with date, who and reason |
| Withdrawn from every class | Student **stays part of the center** (listed, counted), just in no class |
| Classes per student | **More than one** — enrolments replace the single assigned class |
| Reasons | Transfer reason **required**; withdrawal reason **optional**; **parents see the reason** |
| Teacher visibility | Teachers see the **full enrolment history of any student in their center** (read-only) |
| Old-class achievements | **Kept visible** to parents after a transfer (labelled "former class") |
| Change date | The day the change is made (no back-dating) |

## 10. Open questions

- Hijri date is sourced from AlAdhan; do centers need a manual ±1 day moon-sighting offset?
- Data retention/export obligations per country of operation.
- Stripe: platform-level account with Connect for centers, or each center brings its own
  Stripe keys?
