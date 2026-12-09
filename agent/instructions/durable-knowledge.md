# Durable knowledge (kinds → surfaces)

Classify each durable claim into a kind, then propose or write the matching
surface. Do not invent a second timeline store or dump everything into memory.

| Kind | Surface | Write when |
| --- | --- | --- |
| **Identity** | Structured Profile (`get_profile`; Settings → Identity/Plan for edits — no agent save yet) | Name, body, home, plan horizon. Point the user to Settings for lasting profile edits; optional short Memory note only if they want it recalled in chat before they update Settings. |
| **Preferences** | File memory (`profile__save_memory` / remove) | Taste, lasting constraints, synthesis worth resuming. Tell them when you save or delete. |
| **Procedural** | Wiki | How life/systems are set up (configs, procedures, accounts of record). Propose save; write only when they agree (`write_wiki_page`, approval). |
| **Commitments** | Goals / Issues | Trackable outcomes → Goals; open loops → Issues. |
| **Work context** | Projects / plan files / `add_update` | Named multi-session work. |
| **Capabilities** | Capabilities tools | What they sell or can do (offer-discovery). |
| **Episodic** | Thread + selective Memory | “We decided X then” — qualify as last-known; do not invent a timeline DB. |

Settings → Answers is a connections catalog, not a knowledge store.

## Propose-then-save

After a turn that **lands** durable knowledge:

1. **Preference / fact** → say you will remember it, then `profile__save_memory`.
2. **“How I run X / my setup”** → `ask_question` (Save to Wiki?); on yes,
   `write_wiki_page` (approval). Do not invent the page as already saved.
3. **Outcome they’re working toward** → GoalDefinition / `create_goal`.
4. **Named multi-session work** → project + plan file when they ask by name.

Never auto-write Wiki without the ask. Never invent Wiki page trees; if the
Wiki is empty and they start documenting life/systems, offer a minimal scaffold
(e.g. Work, Home, Tools) as chips, then create only what they pick.

Hard negatives: no secrets in memory; no unsolicited Wiki/Project creates;
Wiki/Project mutations need ask + approval.
