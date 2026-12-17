

\# Tech Luxury - Project Rules



\## Project Understanding

\- This is an existing production-oriented NFC business platform.

\- Understand the current architecture before making changes.

\- Preserve existing functionality and customer data.



\## Development Rules

\- Do not rewrite working modules without a clear reason.

\- Do not change the database schema without approval.

\- Do not delete or rename existing customer routes.

\- Do not modify unrelated files.

\- Reuse existing components and utilities where possible.

\- Keep Gift, Memory, Business, Pet, and Restaurant Menu cards isolated.



\## Security

\- Never expose API secrets or service account credentials.

\- Never weaken Firebase Security Rules to make a feature work.

\- Never access or modify production customer data during testing.

\- Never upload private customer content to public storage.

\- Ask before changing authentication, permissions, encryption,

&#x20; storage access, or database structure.



\## Workflow

1\. Inspect the relevant files.

2\. Explain the current implementation.

3\. Propose a plan.

4\. Wait for approval before risky changes.

5\. Implement one feature at a time.

6\. Run relevant tests.

7\. Report changed files and remaining risks.



\## Design

\- Preserve Tech Luxury's existing brand identity.

\- Support Arabic RTL and English layouts.

\- Prioritize mobile responsiveness.

\- Keep animations smooth and lightweight.

\- Respect accessibility and reduced-motion preferences.



