# Businesses Roadmap

This document tracks post-v1 work for the Businesses workspace hub.
It mirrors the implementation plan backlog so follow-on phases are not lost.

## v1.5 Compliance Loop

- Obligation -> issue task (`linked_issue_id`) from Calendar.
- Recurrence roll-forward when an obligation is marked filed.
- Search obligations + vault document titles.
- Filing proof UX polish (prompt for confirmation document).
- Agent helper: create task from obligation.

## v2.1 People, Advisors, and Agents

- `business_party` for human members/managers and ownership percentages.
- `business_advisor` roster for CPA, attorney, and registered agent vendor.
- Sync registered-agent renewal obligations from advisor/foreign registration data.

## v2.2 Reminders and Automations

- Weekly automations digest: "Business calendar this week".
- Optional push/email notices for obligations due in 7 days.
- Design Responsibilities mirroring without duplicating obligation semantics.

## v2.3 Finance and Integrations

- Stripe/Brex/Shopify cards on hub overview.
- Shared account modeling (hub-level tagging where needed).
- Sales tax nexus hints from finance activity by state.
- Multi-entity deep links into Finances views.

## v2.4 Tax and Legal Depth

- Expand templates to a maintained 50-state matrix.
- Fiscal-year-aware due-date calculator for corp / S-corp structures.
- Wind-down checklist + lifecycle-aware obligation skipping.
- Corporation formalities (minutes, annual meetings).
- Contractors vs payroll obligations (1099/W-2 workflow).

## v2.5 Platform

- Insurance policy registry and renewal obligations.
- Trademark / DBA tracking.
- Multi-user roles for vault and compliance credentials.
- Optional default project per business hub.

## Non-goals Until v4

- Pearl-filed legal documents as a paid filing service.
- Guaranteed legal accuracy of templates (keep manual confirmation + disclaimer).
