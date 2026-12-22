# Google OAuth verification package (Pearl)

Production app URL: https://pearl.diy  
Application home page: https://pearl.diy/about  
Privacy policy: https://pearl.diy/privacy  
Terms of service: https://pearl.diy/terms  
Support email: alex@tonicagentic.com  
GCP project: `tonicagentic-pearl` (350590311352)  
OAuth client redirect: `https://connect.vercel.com/callback`

## Console status

| Step | Status |
| --- | --- |
| Branding (home/privacy/terms, domains, support email) | Done — update URLs to `pearl.diy` if still on `pearl.tonicagentic.com` |
| Audience | **In production** (External) |
| Data Access features | Email productivity + Calendar + Workspace documents and contacts |
| Scope justification | Ready below (one multi-product Workspace consent) |
| Demo video (YouTube Unlisted) | Recording continuous walkthrough on `https://pearl.diy` |
| Verification Center submit | Submit once YouTube Unlisted URL is saved |

Authorized domains: `pearl.diy`, `tonicagentic.com`, `vercel.com`  
Developer contact: `alex@tonicagentic.com`

## Scopes requested

| Scope | Connector | Why Pearl needs it | Why a narrower scope is insufficient |
| --- | --- | --- | --- |
| `https://www.googleapis.com/auth/gmail.readonly` | `google/pearl-google-workspace` | Search threads, open messages, list labels/drafts for inbox triage and summaries | `gmail.metadata` cannot read message bodies needed for triage and summaries |
| `https://www.googleapis.com/auth/gmail.compose` | `google/pearl-google-workspace` | Create editable Gmail drafts and send email only after explicit user approval | `gmail.send` alone cannot create drafts Pearl displays for user review before sending |
| `https://www.googleapis.com/auth/gmail.modify` | `google/pearl-google-workspace` | Archive, mark read/unread, and apply labels in batches after explicit user approval (`apply_mail_batch`) | Label-only scopes cannot archive or mark threads read/unread |
| `https://www.googleapis.com/auth/calendar.readonly` | `google/pearl-google-workspace` | List user calendars and read upcoming schedule/events | No narrower scope reads event details across user calendars |
| `https://www.googleapis.com/auth/calendar.events` | `google/pearl-google-workspace` | Create and update events after explicit in-app confirmation | `calendar.readonly` cannot perform requested event changes |
| `https://www.googleapis.com/auth/drive.readonly` | `google/pearl-google-workspace` | Search and read existing Drive files referenced by the user | `drive.file` cannot search existing user documents |
| `https://www.googleapis.com/auth/documents` | `google/pearl-google-workspace` | Read, create, and edit Google Docs requested by the user | Drive metadata/content access cannot perform Docs-native edits |
| `https://www.googleapis.com/auth/spreadsheets` | `google/pearl-google-workspace` | Read and update spreadsheet cells and structure with approval for writes | Drive access cannot read or edit Sheets cell data |
| `https://www.googleapis.com/auth/presentations` | `google/pearl-google-workspace` | Read, create, and update presentations requested by the user | Drive access cannot perform Slides-native edits |
| `https://www.googleapis.com/auth/contacts.readonly` | `google/pearl-google-workspace` | Find contacts when addressing user-requested messages and meetings | No narrower People API scope provides the required contact lookup |

Application type: **personal productivity assistant** that connects each Google account once for Gmail, Calendar, Drive, Docs, Sheets, Slides, and Contacts. Google Cloud authorization is a separate optional connector.

## Scope justification (paste into Data Access)

Pearl is a personal productivity assistant for self-employed professionals. Users connect their Google account so Pearl can:

1. **Gmail (`gmail.readonly`, `gmail.compose`, `gmail.modify`):** Search and read email threads for triage and summaries (`gmail.readonly`), create editable drafts and send replies only after explicit user approval (`gmail.compose`), and archive, mark read, or apply labels in batches the user explicitly approves (`gmail.modify`). `gmail.metadata` cannot read bodies needed for triage; `gmail.send` alone cannot create editable drafts; label-only scopes cannot archive or mark-read.
2. **Google Calendar (`calendar.readonly`, `calendar.events`):** Read calendars and upcoming events to summarize the user's schedule (`calendar.readonly`), and create, update, or delete events only after explicit user approval in Pearl (`calendar.events`).
3. **Google Drive (`drive.readonly`):** Search and read the user's Drive files and Docs/Sheets/Slides on request to answer questions and ground research in chat (`drive.readonly`). `drive.file` cannot search existing documents the user references in conversation.
4. **Docs, Sheets, Slides, and Contacts (`documents`, `spreadsheets`, `presentations`, `contacts.readonly`):** Read and create or update Workspace documents the user explicitly requests, and look up contacts needed for a requested message or meeting. Native document scopes are required because Drive access alone cannot edit Docs, cell data, or slide structure. Contacts remains read-only.

The scopes are presented in one consent so a person connects each Google identity once; Pearl keeps each identity isolated and requires an account choice when more than one is connected. Google user data is used solely to provide these user-facing features inside Pearl. Pearl does not serve ads, does not sell or transfer Google user data to data brokers or third parties, and does not use Google user data to train generalized AI/ML models. Human access occurs only with explicit user agreement for specific support items, for security/legal compliance, or aggregated internal operations.

## Limited Use attestation

Pearl's use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. Pearl uses Google user data only to provide user-facing features in the Pearl UI (email search/read, draft/approved send, approved label/archive, calendar read/approved event edits, and read-only Drive search/lookup). No ads, no sale/transfer to brokers, no credit scoring, and no generalized AI/ML model training.

## Demo video checklist (YouTube Unlisted)

Record continuously in English with the live browser URL bar visible (clearly showing `accounts.google.com` and the `client_id` parameter on each OAuth consent screen). Include the “unverified app” warning if it appears.

1. Open `https://pearl.diy` (homepage + `/about` + `/privacy`)
2. Sign in to Pearl and open **Settings → Connections → Google**
3. Click **Add Google account** once → show the Google OAuth consent screen with the live URL bar (`client_id`) and combined Workspace scopes → click **Allow**
4. Return to Settings and show the same account connected for Gmail, Calendar, Drive, Docs, Sheets, Slides, and Contacts
5. Add a second Google account and show that both identities are listed independently
6. In Pearl chat, demonstrate each granted scope:
   - **Gmail (`gmail.readonly`):** search recent Gmail threads and open a thread
   - **Gmail (`gmail.compose`):** create a draft (`create_gmail_draft`) showing the explicit user approval gate (without sending)
   - **Gmail (`gmail.modify`):** archive/mark-read (`apply_mail_batch`) showing the explicit user approval gate
   - **Calendar (`calendar.readonly` + `calendar.events`):** check upcoming calendar events and create a test event showing the explicit user approval gate
   - **Drive (`drive.readonly`):** search Google Drive files, open a PDF or markdown file in Pearl, play an audio file from its chat card, and read a document summary
7. Return to **Settings** and disconnect one Google account without affecting the other (and show the Account / Delete account path)

Upload the finished `.mp4` as **Unlisted** on YouTube, paste the link into **Google Auth Platform → Data Access → Demo video**, click **Save**, then submit in **Verification Center**.

## CASA / security assessment

Because Pearl's backend calls Gmail and Drive with Connect-issued tokens (server-side access to restricted scopes), Google will require an annual CASA Tier 2 assessment from a Google-approved assessor during or after restricted-scope review. Schedule an assessor once Google's verification team emails the CASA instructions.

## Documentation links to attach in Verification Center

1. https://pearl.diy/about  
2. https://pearl.diy/privacy  
3. https://pearl.diy/terms  
4. https://github.com/tonicagentic/pearl (optional public source)  
