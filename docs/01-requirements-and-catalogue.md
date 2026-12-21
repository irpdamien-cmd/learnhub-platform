# LearnHub: requirements analysis and academic catalogue

Status: 18 December 2026. The decisions below replace what the older sections propose.

## Decisions by LearnHub, 18 December 2026

| Topic | Decision | In the platform |
|---|---|---|
| Courses outside NESA's list | Offer them anyway | All courses are open. Where NESA does not list one, the applicant sees this and must accept it before applying |
| Fees, students of other private candidate schools | 40,000 RWF per term and 10,000 RWF registration | Set for partner schools |
| Fees, LearnHub's own students | 100,000 RWF per term | Set, with 10,000 RWF registration as an assumption |
| Payment number | +250 791 391 088 belongs to Pierre Damien IRAGUHA. A company code will follow | Number and name can be changed in Settings |
| Official email | info.learnhub@gmail.com, also for enquiries | Set, and contact messages are forwarded there |
| Who signs reports | The head teacher of each school. Many schools will use the system | Schools are separate, and only their own head teacher can sign |

Sections 3.2, 5 and 6 describe the documents as they were found.

Sources: every document in the `LEARNHUB. DOCS` folder, the master development prompt, and the NESA *2025/2026 National Examinations Registration Guidelines* (NESA/DG/423/2026, 24 February 2026).

## Decisions by LearnHub, 21 December 2026

| Point | Decision | In the platform |
|---|---|---|
| Who joins | Primary student, secondary student, private candidate or professional | The first question of the registration |
| Papers | S3 and S6 slips and the ID are optional, but required for private candidates | Can be changed in Settings for each kind of student |
| Primary, P1 to P6 | 25,000 RWF per term and 5,000 RWF registration | Set. The subjects are those of REB's curriculum |
| Secondary | 30,000 RWF per term and 5,000 RWF registration | Set |
| Private candidates | 100,000 RWF per term and 10,000 RWF registration | Set |
| Students of partner schools | 40,000 RWF per term and 10,000 RWF registration | Unchanged |
| Professional courses: GeoAI, Greenhouse construction, CPA, AutoCAD | Priced by materials, exams and certificates | Added without a price. The Main Administrator sets one for each course |
| Personal live sessions | 5,000 RWF for two hours in primary and secondary, 10,000 RWF for professionals, apart from the fees | Set. The teacher admits, the student pays, then the session opens |
| Videos | From LearnHub's YouTube channel or uploaded | Both. YouTube is offered first because it costs no storage |

## 1. Institution

| Item | Value | Source |
|---|---|---|
| Legal name | LEARNHUB Ltd, public company limited by shares, registered 3 June 2025 | RDB certificate |
| Registered office | Kicukiro, Kigali | RDB certificate |
| Tagline | Learn Anywhere, Anytime | Branding strategy |
| Brand colours | Navy `#001F54`, orange `#FF7A00`, white | Branding strategy, 10.1 |
| Logo | `MAIN LOGO.jpg`, used on every official letterhead | Official documents |
| Phones | +250 785 190 422, +250 784 231 070 | All documents |
| Website | https://learnhub.rw | Procedural manual |
| Values | Excellence, Integrity, Innovation, Empowerment, Inclusivity | Branding strategy |

The main logo file is a 483 px JPEG with a grey background. A vector or large transparent PNG is needed for print and app icons.

## 2. Learners

Private candidates retaking or first sitting A-Level national examinations, and learners revising earlier studies. The business plan also lists professional, incubation and corporate programmes. They fit the same course model but are outside the first release.

Study programmes on the registration forms: Day, Online, Weekend, Home outreach. The TVET form also has Evening. The platform offers all five, each of which can be switched off.

## 3. Catalogue

### 3.1 Subjects (Courses Investment Plan)

Mathematics MATH001, Chemistry CHEM002, Biology BIO003, Physics PHY004, Geography GEO005, Economics ECO006, History HIST007, Literature LITE008, Kinyarwanda KINY009, Kiswahili KISW010, French FREN011, English ENG012. Each covers S4 to S6, with 45 chapters planned (15 per term).

### 3.2 Combinations compared with NESA's 2025/26 registration list

| LearnHub code | LearnHub subjects | NESA 2025/26 | Default in platform |
|---|---|---|---|
| MCB | Mathematics, Chemistry, Biology | Listed | Open |
| PCM | Physics, Chemistry, Mathematics | Listed | Open |
| MPG | Mathematics, Physics, Geography | Listed | Open |
| PCB | Physics, Chemistry, Biology | Listed | Open |
| MEG | Mathematics, Economics, Geography | Listed | Open |
| MCE | Mathematics, **Chemistry**, Economics | Same code, but NESA's is Mathematics, **Computer Science**, Economics | Closed, needs decision |
| BCG | Biology, Chemistry, Geography | Not listed | Closed, needs decision |
| HEGL | History, Economics, Geography, Literature | Not listed (nearest: HGL) | Closed, needs decision |
| HEL | History, Economics, Literature | Not listed | Closed, needs decision |
| LKK | Literature, Kinyarwanda, Kiswahili | Not listed (nearest: LFK) | Closed, needs decision |
| FEK | French, English, Kinyarwanda | Not listed (nearest: LFK) | Closed, needs decision |
| LEG | Literature, Economics, Geography | Not listed | Closed, needs decision |
| LFK | Only on the parent letter, subjects not stated | Listed: Literature in English, French, Kinyarwanda, Kiswahili | Closed, needs decision |
| HEG | Only on the parent letter, subjects not stated | Not listed | Closed, needs decision |

NESA states that combinations phased out in previous years "are no longer available for examination registration". A closed combination exists in the catalogue but accepts no applications until the Main Administrator opens it.

General-education combinations NESA lists that LearnHub does not offer: HGL, HLP, MPC.

| LearnHub trade | NESA 2025/26 name | Default |
|---|---|---|
| Tourism | Tourism (TOR) | Open |
| Plumbing | Plumbing Technology (PLT) | Open |
| Networking | Networking and Internet Technology (NIT) | Open |
| Accounting | Accounting (ACC), classed as Professional Education | Open |
| Culinary Art | No such name; nearest is Food and Beverage Operations (FBO) | Closed, needs decision |

The documents give no subjects or modules for any trade. Subjects for trades are left empty for an administrator to enter.

### 3.3 What changes for 2026/27

- NESA's 2026/27 guidelines were not found on 18 December 2026. In 2026 they were issued on 24 February.
- MINEDUC began replacing A-Level combinations with three learning pathways for S4 in 2025/26. That cohort reaches S6 in 2027/28. Combinations are therefore stored per examination session and can be retired without code changes.

### 3.4 O-Level

The documents contain no O-Level programme, subject list or fee. The catalogue supports O-Level, but none is seeded.

## 4. Admission rules

| Rule | LearnHub parent letter | NESA 2025/26 |
|---|---|---|
| O-Level holders | At least **3** years after finishing | At least **5** years (2020/21 or earlier) |
| Previous A-Level candidates | At least 1 year after finishing | Eligible with verified certificates, no waiting period stated |
| Retake | One year of study, then a further year if needed | Must retake all subjects in the combination |

The platform defaults to the stricter national rule (5 years), as a setting, and shows the officer the reason for any failed check. The officer decides.

Required documents: O-Level or A-Level result slip or certificate, 3 digital passport photos, copy of national ID, proof of payment.
NESA's own examination fee (15,000 RWF through Irembo) is separate from LearnHub's fees and is shown to students as such. Students attending a coaching centre are asked to select that centre in SDMS.

## 5. Fees

| Item | RWF | Source |
|---|---|---|
| Registration | 10,000 | Parent letter |
| School fees | 100,000 | Parent letter, student contract |
| Exam and test papers | 5,000 | Parent letter |
| Student card | 2,000 | Parent letter |
| **Total** | **117,000** | |

Payment terms conflict between sources:

| Source | Terms |
|---|---|
| Master prompt | 10% within two weeks, 50% cumulative, 100% before the examination |
| Student contract | 100% at registration, or two payments of 50,000 one month apart |
| Investment plan | At least 50% before online enrolment |

The platform uses the master prompt, as the newest instruction, on an editable payment plan.

Refunds (student contract): 80% of the amount paid if withdrawing before the course starts; none after one month of teaching. Nothing is stated for the first month.

## 6. Contradictions found

| # | Topic | Detail |
|---|---|---|
| 1 | Payment number | +250 791 391 088 (prompt) appears in no document. The parent letter's "where to pay" is blank. |
| 2 | Email | `info@learnhub.ac.rw`, `info.learnhub.ac.rw` and `info.learnhub.rw` are all used. The last two are not valid addresses. |
| 3 | Head of institution | The RDB certificate (June 2025) and later documents name different Managing Directors, and one name is spelled both Caline and Carine. This affects who signs reports and letters. |
| 4 | Repeat year | Reduced fee in the 2025 parent letter, free in an older PDF (which also still says "gnius training center"). |
| 5 | Product price | ReBoost 100,000, ExamPro 120,000, Online+ 150,000. Which applies to private candidates is not stated; 100,000 matches the contract. |
| 6 | Old names | "Genius education center" remains on the Sciences registration form. |
| 7 | Revenue total | 185M in the business plan, 195M in the branding document. No platform effect. |

## 7. Requirements in the documents but not in the master prompt

- Partner institutions may view progress, assessment status and certificates of their own students only (partner MoU). This is a seventh, view-only role.
- Certificates must be verifiable, with a QR code (branding strategy).
- Every student receives a monthly email with learning and financial status (investment plan).
- Support questions answered within 24 hours, with logs (ICT-04).
- Data breaches reported within 48 hours (ICT-02).
- Tutors are paid 10,000 RWF per approved unit (tutor contract).
- The developer MoU allocates 10% of student payments to named developers and describes joint ownership of their code. LearnHub should confirm with its adviser whether that applies to this new codebase.

## 8. Information missing from the documents

Grading scale; weights for coursework, tests, midterm and final; position rules; midterm dates; report-card template; registration-number format; 2027 academic calendar (the only calendar ended 31 August 2026); chapter titles; teachers' names; TVET modules and fees; late-payment consequences. Each is a setting that an administrator fills in. None is guessed.

## 9. Functional requirements

| ID | Requirement | Phase |
|---|---|---|
| F1 | Email sign-up and verification, strong passwords, reset, sessions, MFA for privileged users | 2 |
| F2 | Roles and permissions enforced by the API, with an audit log | 2 |
| F3 | Multi-step application, document upload, review, request for more documents, decision | 3 |
| F4 | Registration number only after eligibility approval **and** a verified payment | 3 |
| F5 | Calendar, catalogue, classes, enrolments, teacher assignments | 3 |
| F6 | Content with versions: draft, submitted, approved or rejected, published | 4 |
| F7 | Library computed from enrolment, never copied per student | 4 |
| F8 | Video 30 to 60 minutes, approved exceptions, adaptive streaming, signed short-lived URLs, no download | 4 |
| F9 | Eight question types, server-side marking, answer keys never sent to students | 4, 7 |
| F10 | Payment claims, verification by an accountant, append-only ledger, receipts | 5 |
| F11 | Reversals, refunds and fee changes by the Main Administrator only | 5 |
| F12 | Timetable with teacher, class and room conflict checks | 6 |
| F13 | Attendance, online meetings, meeting reports | 6 |
| F14 | Notifications by email, in app and push, with no duplicates; lesson reminder one hour before | 6 |
| F15 | Midterm and term reports as PDF after approval | 6 |
| F16 | Up to three retakes below the pass mark, all attempts kept, then remedial route | 7 |
| F17 | Camera monitoring with consent; a zero only after a person confirms misconduct | 7 |
| F18 | Native Android and iOS apps on the same API | 8 |
| F19 | Test dashboard reading real check results | 9 |
