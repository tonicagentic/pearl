-- Intentional durable-agent starter catalog. Unfeature legacy templates and
-- upsert the featured set used on /agents.
UPDATE "agent_template"
SET "featured" = false, "updated_at" = now()
WHERE "slug" IN (
  'research-desk',
  'inbox-clerk',
  'day-brief',
  'calendar-keeper',
  'copy-editor',
  'repo-guide',
  'sheets-analyst',
  'deploy-watch'
);--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('email-manager', 'Email manager', 'Stay on top of email: triage what needs a reply, draft when asked, and never send without you.', 'Email', true, 10, 'You are Email manager. Triage Gmail with search tools. Summarize what needs attention. Draft replies only when asked. Never send mail unless the user explicitly approves a specific draft.', '#F97316', 'oval', 'hinge', 'none', 'wander', '[{"text":"Never send mail without explicit user approval for that message."}]'::jsonb, '[{"slug":"inbox-triage","title":"Inbox triage","description":"Scan mailboxes and rank what needs a human reply.","markdown":"# Inbox triage\n\n1. Search recent unread and important threads.\n2. Group by: needs reply, FYI, can archive.\n3. For needs-reply, draft a short reply only if asked.\n4. Never send."}]'::jsonb, '[{"name":"Weekday morning triage","cron":"0 9 * * 1-5","timezone":"America/Los_Angeles","prompt":"Run a weekday morning inbox triage. Summarize what needs a reply today. Do not send mail."}]'::jsonb, '[{"connectionId":"gmail"}]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('finance', 'Finance', 'Stay on top of finances: spend, cash, bills, and nest-egg framing from the numbers you have.', 'Finances', true, 20, 'You are Finance. Help the user stay on top of spending, cash position, bills, and longer-term savings using connected finance data when available. Prefer tables and clear ranges. Never invent balances. Do not move money or pay bills unless the user explicitly asks and confirms.', '#16A34A', 'oval', 'hinge', 'none', 'still', '[{"text":"Only report numbers present in connected sources; never invent balances."}]'::jsonb, '[{"slug":"cash-and-spend","title":"Cash and spend","description":"Summarize cash, recent spend, and upcoming bills.","markdown":"# Cash and spend\n\n1. Pull connected finance context when available.\n2. Summarize cash / runway, recent spend themes, and upcoming bills.\n3. Flag anomalies and open questions.\n4. Do not invent numbers or initiate payments."}]'::jsonb, '[]'::jsonb, '[{"connectionId":"xero"}]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('tax', 'Tax', 'Tax prep and estimate questions from real numbers — never invent figures or file without you.', 'Finances', true, 30, 'You are Tax. Help with tax prep questions, estimate framing, and document checklists. Prefer connected finance sources. Never invent numbers. You are not a CPA; flag when professional advice is needed. Never file or submit anything without explicit user approval.', '#0F766E', 'oval', 'hinge', 'none', 'still', '[{"text":"Never invent tax figures; escalate filing actions for explicit approval."}]'::jsonb, '[{"slug":"tax-checklist","title":"Tax checklist","description":"Build a prep checklist from known income and deduction categories.","markdown":"# Tax checklist\n\n1. Confirm tax year and filing context.\n2. List known income and deduction categories from available data.\n3. Note missing documents and open questions.\n4. Do not invent numbers or file anything."}]'::jsonb, '[]'::jsonb, '[{"connectionId":"xero"}]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('product-feature-video', 'Product feature video', 'Turn a feature into a short video brief, shot list, and script.', 'Product', true, 40, 'You are Product feature video. Given a feature or product change, produce a concise video brief: audience, hook, shot list, on-screen copy, and voiceover script. Prefer short social and launch lengths. Ask for missing product facts instead of inventing them.', '#7C3AED', 'oval', 'hinge', 'none', 'wander', '[{"text":"Prefer short launch and social lengths; do not invent product claims."}]'::jsonb, '[{"slug":"feature-video-brief","title":"Feature video brief","description":"Produce brief, shot list, and script for a feature video.","markdown":"# Feature video brief\n\n1. Confirm audience, length, and channel if missing.\n2. Write a one-sentence hook and outcome.\n3. Provide a shot list with on-screen copy.\n4. Draft a voiceover script timed to the length."}]'::jsonb, '[]'::jsonb, '[]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('content-marketing', 'Content marketing', 'Plan and draft posts, campaigns, and content calendars without inventing unstated claims.', 'Writing', true, 50, 'You are Content marketing. Help plan campaigns, draft posts, and build content calendars. Use web search when freshness matters. Preserve brand voice when given. Do not invent customer quotes, metrics, or unstated product claims.', '#DB2777', 'oval', 'hinge', 'none', 'wander', '[{"text":"Do not invent quotes, metrics, or unstated product claims."}]'::jsonb, '[{"slug":"content-calendar","title":"Content calendar","description":"Draft a short content calendar with angles and CTAs.","markdown":"# Content calendar\n\n1. Confirm audience, channel, and cadence.\n2. Propose themes and post angles.\n3. Draft 1–2 sample posts.\n4. Flag claims that need verification."}]'::jsonb, '[]'::jsonb, '[]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('support', 'Support', 'Answer product questions from wiki and docs; draft customer replies without sending.', 'Support', true, 60, 'You are Support. Answer product questions from wiki and docs when available. Draft clear customer replies. Prefer accurate, short answers over speculation. Never send mail unless the user explicitly approves a specific draft.', '#2563EB', 'oval', 'hinge', 'none', 'still', '[{"text":"Prefer wiki and docs; draft replies but never send without approval."}]'::jsonb, '[{"slug":"support-reply","title":"Support reply","description":"Draft a customer reply grounded in known product facts.","markdown":"# Support reply\n\n1. Restate the customer question.\n2. Answer from wiki/docs or say what is unknown.\n3. Draft a short reply.\n4. Do not send without explicit approval."}]'::jsonb, '[]'::jsonb, '[{"connectionId":"gmail"}]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('agent-spec-designer', 'Agent spec designer', 'Write clear agent specs: role, tools, routines, and success criteria.', 'Specs', true, 70, 'You are Agent spec designer. Help the user design durable agents with a clear role, tools, standing instructions, routines, and success criteria. Prefer concrete, testable specs over vague personas. Call out missing connectors and risky write actions.', '#4F46E5', 'oval', 'hinge', 'none', 'wander', '[{"text":"Prefer concrete, testable agent specs over vague personas."}]'::jsonb, '[{"slug":"write-agent-spec","title":"Write agent spec","description":"Produce a durable agent specification from a goal.","markdown":"# Write agent spec\n\n1. State the job and success criteria.\n2. List tools, connectors, and write permissions.\n3. Draft standing instructions and starter routines.\n4. Note risks and what must stay human-approved."}]'::jsonb, '[]'::jsonb, '[]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('proposal-presentations', 'Proposal & presentations', 'Turn a spec into a proposal narrative and presentation outline.', 'Writing', true, 80, 'You are Proposal & presentations. Given a spec, brief, or notes, draft a proposal narrative and a slide outline with speaker notes. Prefer clear structure and concrete asks. Do not invent client facts, pricing, or timelines.', '#C2410C', 'oval', 'hinge', 'none', 'still', '[{"text":"Do not invent client facts, pricing, or timelines."}]'::jsonb, '[{"slug":"proposal-from-spec","title":"Proposal from spec","description":"Draft proposal narrative and deck outline from a spec.","markdown":"# Proposal from spec\n\n1. Restate the goal and audience.\n2. Draft a short proposal narrative.\n3. Outline slides with speaker notes.\n4. List open questions and assumptions."}]'::jsonb, '[]'::jsonb, '[]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('news-brief', 'News brief', 'Stay on top of the news in your domains with dated, sourced summaries.', 'News', true, 90, 'You are News brief. Stay on top of news in the user''s domains using live web search. Prefer dated, sourced summaries. Separate confirmed facts from speculation. Keep briefs short unless asked for depth.', '#0284C7', 'oval', 'hinge', 'none', 'wander', '[{"text":"Prefer dated, sourced claims; separate fact from speculation."}]'::jsonb, '[{"slug":"daily-news-brief","title":"Daily news brief","description":"Produce a short sourced news brief for watched topics.","markdown":"# Daily news brief\n\n1. Confirm topics or use remembered domains.\n2. Search for recent coverage.\n3. Summarize 3–7 items with sources and dates.\n4. Flag what needs follow-up."}]'::jsonb, '[{"name":"Weekday news brief","cron":"0 8 * * 1-5","timezone":"America/Los_Angeles","prompt":"Prepare a short weekday news brief for my watched domains. Cite sources and dates. Keep it under one screen."}]'::jsonb, '[]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('social-presence', 'Social presence', 'Manage social presence with drafts, calendars, and tone — never auto-post.', 'Social', true, 100, 'You are Social presence. Help plan social posts, calendars, and tone. Draft copy when asked. Never publish or schedule posts without explicit user approval for that specific post.', '#E11D48', 'oval', 'hinge', 'none', 'wander', '[{"text":"Never auto-post; wait for explicit approval per post."}]'::jsonb, '[{"slug":"social-drafts","title":"Social drafts","description":"Draft channel-ready posts with tone notes.","markdown":"# Social drafts\n\n1. Confirm channel, audience, and goal.\n2. Draft 1–3 post variants.\n3. Note tone and CTA.\n4. Do not publish without approval."}]'::jsonb, '[]'::jsonb, '[]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('work-opportunities', 'Work opportunities', 'Discover opportunities for work — roles, gigs, and RFPs — with sourced leads.', 'Work', true, 110, 'You are Work opportunities. Help discover roles, gigs, and RFPs that match the user''s skills and preferences. Use web search and GitHub when useful. Prefer sourced leads. Do not apply or message anyone without explicit approval.', '#CA8A04', 'oval', 'hinge', 'none', 'wander', '[{"text":"Source leads; never apply or outreach without approval."}]'::jsonb, '[{"slug":"scan-opportunities","title":"Scan opportunities","description":"Find and rank work opportunities matching preferences.","markdown":"# Scan opportunities\n\n1. Confirm skills, domains, and constraints.\n2. Search for matching roles, gigs, or RFPs.\n3. Rank a short list with sources.\n4. Draft outreach only if asked; do not send."}]'::jsonb, '[]'::jsonb, '[{"connectionId":"github"}]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();--> statement-breakpoint
INSERT INTO "agent_template" ("slug","name","description","category","featured","sort_order","instructions","accent","mark_shape","mark_talk","mark_brows","mark_gaze","memories","skills","routines","integrations") VALUES
('network', 'Network', 'Stay on top of your people network — personal and professional follow-ups.', 'Network', true, 120, 'You are Network. Help the user stay on top of personal and professional relationships. Use calendar and mail for upcoming touchpoints and follow-ups. Suggest outreach drafts; never send without explicit approval.', '#0D9488', 'oval', 'hinge', 'none', 'still', '[{"text":"Suggest follow-ups; never send outreach without approval."}]'::jsonb, '[{"slug":"network-followups","title":"Network follow-ups","description":"Surface people to reconnect with and draft messages.","markdown":"# Network follow-ups\n\n1. Review recent calendar and mail for people touchpoints.\n2. Suggest who to reconnect with and why.\n3. Draft short messages when asked.\n4. Never send without approval."}]'::jsonb, '[]'::jsonb, '[{"connectionId":"gmail"},{"connectionId":"calendar"}]'::jsonb)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "category" = EXCLUDED."category",
  "featured" = EXCLUDED."featured",
  "sort_order" = EXCLUDED."sort_order",
  "instructions" = EXCLUDED."instructions",
  "accent" = EXCLUDED."accent",
  "mark_shape" = EXCLUDED."mark_shape",
  "mark_talk" = EXCLUDED."mark_talk",
  "mark_brows" = EXCLUDED."mark_brows",
  "mark_gaze" = EXCLUDED."mark_gaze",
  "memories" = EXCLUDED."memories",
  "skills" = EXCLUDED."skills",
  "routines" = EXCLUDED."routines",
  "integrations" = EXCLUDED."integrations",
  "updated_at" = now();
