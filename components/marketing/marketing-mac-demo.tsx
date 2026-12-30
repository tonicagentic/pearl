"use client";

import {
  Anchor,
  ArrowUp,
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Code,
  Copy,
  FileText,
  Folder,
  ImageIcon,
  Italic,
  Laptop,
  Link2,
  List,
  ListOrdered,
  MessageCirclePlus,
  Mountain,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Settings,
  Share,
  Type,
} from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import styles from "./mac-demo.module.css";

const projects = [
  {
    name: "Harbor Co.",
    icon: Anchor,
    thread: "Thursday’s shoot",
    prompt: "What needs my attention before Thursday’s shoot?",
    summary: "Just one thing: confirm the start time with Harbor Co.",
    facts: [
      ["Location", "Pier 7 is booked for Thursday morning."],
      ["Shot list", "Maya approved all three shots yesterday."],
      ["Timing", "You suggested 8:00 AM. Maya hasn’t replied yet."],
    ],
    title: "Coastal campaign",
    detail: "Thursday · Pier 7, San Francisco",
    direction:
      "First light on the water. Cool blues, soft grain, and a little motion in every frame.",
    schedule: [
      ["7:30 AM", "Meet the crew at the pier"],
      ["8:00 AM", "Wide shots from the water"],
      ["9:15 AM", "Product details on deck"],
    ],
    recipient: "Maya",
    subject: "Thursday at Pier 7",
    draft:
      "Does 8:00 AM still work for Thursday’s shoot at Pier 7? The space is booked and we’re set with the shot list you approved.",
  },
  {
    name: "Northline",
    icon: Mountain,
    thread: "Spring lookbook",
    prompt: "Where did we leave things with Northline?",
    summary: "The spring lookbook is ready for review.",
    facts: [
      ["Gallery", "All 24 selects are in the client folder."],
      ["Review", "You and Sam have a call on Friday at 2:00 PM."],
      ["Delivery", "You need Sam’s six favorites before retouching."],
    ],
    title: "Spring lookbook",
    detail: "Friday · Client review",
    direction:
      "A quiet, monochrome story about open water. Pair wide landscapes with tight, abstract details.",
    schedule: [
      ["2:00 PM", "Walk through the selects"],
      ["2:20 PM", "Choose six images for print"],
      ["2:45 PM", "Agree on final crops"],
    ],
    recipient: "Sam",
    subject: "Spring lookbook selects",
    draft:
      "Could you flag your six favorites in the gallery before Friday’s review? I’ll bring a few crop options for each one to our 2:00 PM call.",
  },
] as const;

type Project = (typeof projects)[number];
type Mode = "Chat" | "Workspace";

const compactQuery = "(max-width: 899px)";

function subscribeToWidth(callback: () => void) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

export function WindowLights() {
  return (
    <span aria-hidden className={styles.lights}>
      <i />
      <i />
      <i />
    </span>
  );
}

function Navigator({
  active,
  select,
}: {
  active: Project;
  select: (project: Project) => void;
}) {
  return (
    <div className={styles.sidebar}>
      <div className={styles.bar} aria-hidden>
        <WindowLights />
        <PanelLeft />
        <Search />
      </div>
      <div aria-hidden className={styles.row}>
        <MessageCirclePlus /> New chat
      </div>
      <div aria-hidden className={styles.search}>
        <Search /> Search chats and projects
      </div>
      <div className={styles.label}>
        Projects <Plus />
      </div>
      {projects.map((item) => (
        <button
          key={item.name}
          type="button"
          aria-pressed={active.name === item.name}
          className={styles.row}
          onClick={() => select(item)}
        >
          <item.icon />
          {item.name}
        </button>
      ))}
      <div aria-hidden>
        <div className={styles.label}>This Mac</div>
        <div className={styles.row}>
          <Laptop /> This Mac
        </div>
        <div className={styles.row}>
          <Folder /> Documents
        </div>
      </div>
      <div className={styles.label}>Recents</div>
      {projects.map((item) => (
        <button
          key={item.thread}
          type="button"
          className={styles.row}
          onClick={() => select(item)}
          aria-pressed={active.name === item.name}
        >
          <i />
          {item.thread}
        </button>
      ))}
      <div aria-hidden className={styles.account}>
        <span>JL</span> Jamie <Settings />
      </div>
    </div>
  );
}

function Thread({
  project,
  openDraft,
}: {
  project: Project;
  openDraft: () => void;
}) {
  return (
    <div className={styles.chat}>
      <div className={styles.bar}>
        {project.thread} <Laptop />
      </div>
      <div className={styles.conversation} key={project.name}>
        <p className={styles.question}>{project.prompt}</p>
        <details>
          <summary>
            Worked for 8s <ChevronRight />
          </summary>
          Checked the latest email from {project.recipient}, your calendar, and
          project notes.
        </details>
        <p>
          <strong>{project.summary}</strong>
        </p>
        <ul>
          {project.facts.map(([key, value]) => (
            <li key={key}>
              <strong>{key}.</strong> {value}
            </li>
          ))}
        </ul>
        <p>
          I drafted a follow-up for {project.recipient}. Nothing has been sent.
        </p>
        <button className={styles.open} type="button" onClick={openDraft}>
          <FileText /> Open follow-up draft <ChevronRight />
        </button>
        <div aria-hidden className={styles.meta}>
          9:41 AM <Copy />
          <Share />
        </div>
      </div>
      <div aria-hidden className={styles.composer}>
        Message Pearl
        <div>
          <Plus />
          <span>
            <Cloud /> Cloud <ChevronDown />
          </span>
          <span>
            Auto <ChevronDown />
          </span>
          <ArrowUp />
        </div>
      </div>
    </div>
  );
}

function Editor({
  project,
  draft,
  setDraft,
}: {
  project: Project;
  draft: boolean;
  setDraft: (draft: boolean) => void;
}) {
  return (
    <div className={styles.editor}>
      <div className={styles.tabs}>
        <button
          type="button"
          aria-pressed={!draft}
          onClick={() => setDraft(false)}
        >
          <FileText /> Brief
        </button>
        <button
          type="button"
          aria-pressed={draft}
          onClick={() => setDraft(true)}
        >
          <FileText /> Follow-up
        </button>
        <Plus />
        <PanelRight />
      </div>
      <div className={styles.status}>
        {draft ? "Draft · Awaiting your approval" : `Synced · ${project.name}`}
      </div>
      <div aria-hidden className={styles.toolbar}>
        <Bold />
        <Italic />
        <Link2 />
        <Code />
        <Type />
        <List />
        <ListOrdered />
        <ImageIcon />
      </div>
      <div
        className={styles.paper}
        key={project.name + draft}
        aria-live="polite"
      >
        {draft ? (
          <>
            <h3>{project.subject}</h3>
            <p>Hi {project.recipient},</p>
            <p>{project.draft}</p>
            <p>
              Thanks,
              <br />
              Jamie
            </p>
          </>
        ) : (
          <>
            <h3>{project.title}</h3>
            <p className={styles.date}>{project.detail}</p>
            <div
              className={styles.cover}
              data-monochrome={project.name === "Northline"}
            />
            <h4>Creative direction</h4>
            <p>{project.direction}</p>
            <h4>Schedule</h4>
            {project.schedule.map(([time, description]) => (
              <div className={styles.event} key={time}>
                <span>{time}</span>
                {description}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

export function MarketingMacDemo({ merged }: { readonly merged: boolean }) {
  const workspaceButton = useRef<HTMLButtonElement>(null);
  const compact = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(compactQuery).matches,
    () => false,
  );
  const [project, setProject] = useState<Project>(projects[0]);
  const [selectedMode, setMode] = useState<Mode>();
  const mode = selectedMode ?? (compact ? "Chat" : "Workspace");
  const [draft, setDraft] = useState(false);

  function select(item: Project) {
    setProject(item);
    setDraft(false);
    setMode(undefined);
  }

  return (
    <div
      className={styles.demo}
      data-merged={merged || undefined}
      data-mode={mode}
      role="group"
      aria-label="Interactive Pearl preview"
    >
      <div className={styles.heading}>
        <div>
          <h2>From conversation to first draft.</h2>
          <p>Review the details before anything goes out.</p>
        </div>
        <div className={styles.modes} role="group" aria-label="Preview mode">
          {(["Chat", "Workspace"] as const).map((name) => (
            <button
              key={name}
              ref={name === "Workspace" ? workspaceButton : undefined}
              type="button"
              aria-pressed={mode === name}
              onClick={() => setMode(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.windows}>
        <div className={styles.main}>
          <Navigator active={project} select={select} />
          <div className={styles.compact}>
            <WindowLights />
            {projects.map((item) => (
              <button
                type="button"
                key={item.name}
                aria-pressed={project.name === item.name}
                onClick={() => select(item)}
              >
                {item.name}
              </button>
            ))}
          </div>
          <Thread
            project={project}
            openDraft={() => {
              setDraft(true);
              setMode("Workspace");
              // On phones the button that opened the draft disappears with Chat.
              if (compact) {
                workspaceButton.current?.focus({ preventScroll: true });
                workspaceButton.current?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <Editor project={project} draft={draft} setDraft={setDraft} />
        </div>
        <button
          type="button"
          className={styles.companion}
          aria-label="Show chat"
          onClick={() => setMode("Chat")}
        >
          <span className={styles.bar}>
            <WindowLights /> {project.name}
          </span>
          <span className={styles.question}>
            Let me know when {project.recipient} replies.
          </span>
          <span className={styles.watch}>
            <Check /> Watching for a reply
          </span>
          <span>
            I’ll notify you on your iPhone when I hear back from{" "}
            {project.recipient}.
          </span>
        </button>
      </div>
    </div>
  );
}
