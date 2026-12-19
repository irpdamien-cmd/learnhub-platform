# Compliance matrix

LearnHub is **not certified** by RISA, NCSA, NESA or RRA, and this page does not claim that it is. It lists what the software does today and what LearnHub must still do. The legal points come from public summaries. A Rwandan lawyer should confirm them.

| Requirement | Source | In the software | Still to do by LearnHub |
|---|---|---|---|
| Personal data stored in Rwanda unless authorised | Law 058/2021 | Can run on any server; nothing needs a foreign service except the ones you choose for email, video rooms and push | Choose hosting in Rwanda, or get the authorisation |
| Register as data controller | Law 058/2021, NCSA | | Register, and name a responsible person |
| Consent and information | Law 058/2021 | Privacy page; consent before the exam camera, with another arrangement on request | Approve the privacy text; decide how parents of minors consent |
| Access only for those who need it | Law 058/2021 | Six roles, separate schools, identity documents only for Student Affairs and the Main Administrator | Review staff accounts each term |
| Right to see and correct data | Law 058/2021 | Students see their own records; staff correct them with a trace | Set a procedure and answer times |
| Deleting data | Law 058/2021 | Sign-in records are removed after 30 days. Other records are kept | Decide how long records are kept, then have deletion built |
| Breach report within 48 hours | LearnHub ICT-02 and law | Audit log with person, action, time and address | Write the contact list and practise it |
| No biometric data without legal basis | Law 058/2021 | Exam pictures are never recorded, sent or used to recognise a person. A signal alone never changes a mark | |
| Secure sign-in | RISA good practice | Strong password storage (Argon2id), a second step for staff with sensitive access, account lock, session list | |
| Protected connections | RISA good practice | https is required in production | Keep the domain and certificate |
| Security testing | RISA, LearnHub 3.5 | Automatic checks in `npm run test:security` | Yearly independent test |
| Verifiable marks | LearnHub 3.2, NESA | Every attempt is kept; overrides need the Main Administrator, a reason and a trace; reports are signed by each school's head teacher | |
| Verifiable payments | LearnHub 3.6, RRA | Ledger that cannot be edited; verification by a person; numbered receipts | The receipt is not an RRA electronic invoice (EBM). Ask an accountant what is required |
| Admission rules for private candidates | NESA 2025/26 | Years since the last level, documents, and a notice on courses outside NESA's list | Check the new guidelines each year; the last ones came out on 24 February 2026 |
| Usable by people with disabilities | WCAG 2.2 AA | Automatic checks on every page | Test with people who use assistive technology |
