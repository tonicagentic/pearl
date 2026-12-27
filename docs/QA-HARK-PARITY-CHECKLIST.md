# Hark Parity QA Checklist

Manual verification for preview Web + iOS preview binary (runtime `0.1.10`, OTA `6+`).

## Auth

- [ ] **Guest**: open app signed out → continue as guest → send 3 messages → signup gate appears on the 4th.
- [ ] **Email**: sign in / sign up with email+password; session survives relaunch.
- [ ] **Apple** (iOS preview): Continue with Apple; account links to existing email when prompted.
- [ ] **Google** (iOS preview / web): Continue with Google shows on preview/dev-client (not Expo Go). Completes OAuth and lands in home chat. Guest → Google links the anonymous account.
- [ ] Sign out clears session; re-open shows marketing / sign-in.

## First-run onboarding

- [ ] **Web**: a new account sees the focus picker; Continue or Not now persists through `/api/onboarding` and does not reappear after reload or on another device.
- [ ] **Mobile**: the signed-out screen animates the Pearl mark and prompt examples; reduced motion shows a stable frame. After signup, entering a name leads straight to the upgrade prompt, which can be accepted or skipped with Continue free.
- [ ] **Activation handoff**: focus choices rank the shared starter prompts. Selecting one only prefills and focuses the composer; the user can edit it and must explicitly send.

## Core chat

- [ ] New chat streams with live markdown (no long blank ●-only body while Stop is active).
- [ ] Stop cancels; resume / reopen thread does not replay tip-fade on settled text.
- [ ] Ephemeral / subagent workspace tabs still open files and browser pages.

## Feed

- [ ] `/feed` (web) and Feed tab (mobile) load Action Cards + Panels.
- [ ] Action Card CTA opens chat with the card prompt (`/?q=` on web, seeded chat on mobile).
- [ ] Snooze / dismiss / done remove the card; offline mobile queues the mutation and syncs later.
- [ ] Panel **Reply** seeds a chat; interactive `json-render` reply actions also seed chat.
- [ ] Panel state edits PATCH `/api/feed/panels/[id]` (and queue offline on mobile).
- [ ] Empty sections show starter prompts (habit tracker / scan follow-ups).
- [ ] Cold-start mobile Feed hydrates from disk snapshot before network.

## Agents & reusable instructions

- [ ] Agents remain under More / Drawer / `/agents`.
- [ ] Wiki offers **New instruction**; instruction pages are visually identified and can open a Pearl chat grounded in that page.
- [ ] Legacy `/settings/skills` links redirect to Wiki and no consumer skill-registry import UI is exposed.

## Browser handoff

- [ ] Take over browser → log into a site → **Save login session** / **Save login** shows `Saved <domain>` (or a clear error).
- [ ] Later navigate to that domain hydrates cookies without exposing storageState to the client.
- [ ] Web user menu **Computer Use** → `/settings/computer` lists saved site logins.

## Connectors

- [ ] Slack grant connects; agent `search_slack_messages` / `summarize_slack_channel` return real hits (not stubs). Logos render (not grey squares).
- [ ] Outlook grant connects; `search_outlook_mail` returns mail; `create_outlook_draft` creates a draft only (never sends). Logos + grants list links work.

## Billing

### Accounts

- [ ] **Existing and new unpaid accounts**: Billing shows the $20 trial cap and Upgrade, never a free pass.
- [ ] **Trial at cap**: chat shows “Monthly allowance used” and Upgrade. Previously unbilled usage stays unbilled.

### iOS preview (StoreKit Sandbox)

- [ ] For TestFlight against production, use a Pearl account in `APPLE_IAP_SANDBOX_USER_IDS`. Confirm the purchase sheet says Sandbox.
- [ ] Subscribe / Upgrade purchases `pearl_monthly`; billing status refreshes to Subscribed (Apple).
- [ ] Usage packs `pearl_usage_10` / `_25` / `_50` purchase and increase prepaid credits.
- [ ] Restore purchases reports active subscription or a clear empty result.
- [ ] Missing product / no sandbox account surfaces an actionable error (not a silent failure).

### Web Stripe

- [ ] `/billing` or Settings billing: Checkout opens Stripe for Pearl Monthly.
- [ ] Billing Portal opens for payment method / cancel.
- [ ] Spend cap save via `POST /api/billing/cap` updates remaining.
- [ ] Guest 3-message gate still forces signup before paid usage.

## OTA verification (preview)

- [ ] Force-quit Pearl, reopen.
- [ ] Settings version line shows runtime `0.1.10` and `ota 6` (or newer) with a non-`embedded` update id.
- [ ] Feed tab, Google button (if preview binary), and Save-login feedback are present after update.
