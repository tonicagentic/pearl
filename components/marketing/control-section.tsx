"use client";

import {
  Activity,
  CalendarDays,
  Check,
  CircleUser,
  Cloud,
  Link2,
  Mail,
  Settings2,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useState } from "react";
import { WindowLights } from "./marketing-mac-demo";
import styles from "./home.module.css";

const controls = [
  {
    icon: Settings2,
    title: "Choose the model for the work",
    body: "Pick a supported model in Pearl, or configure your own providers when you self-host.",
  },
  {
    icon: Activity,
    title: "See what Pearl did",
    body: "Follow the steps in the thread and review past actions in Activity.",
  },
  {
    icon: Cloud,
    title: "Run Pearl on your stack",
    body: "Use hosted Pearl or run the open-source app on your own infrastructure.",
  },
];

const panes = [
  {
    name: "Connections",
    icon: Link2,
    title: "Email & Calendar Accounts",
    rows: ["Gmail · Studio", "Google Calendar · Bookings"],
    description:
      "Connect only the accounts you want Pearl to use. Disconnect them anytime.",
  },
  {
    name: "Memory",
    icon: Sparkles,
    title: "Saved memories",
    rows: [
      "Allow 30 minutes for setup before a shoot.",
      "Send proofs before retouching.",
    ],
    description:
      "Review, edit, or forget saved details. Start a temporary chat when you need one.",
  },
] as const;

function SettingsPreview() {
  const [pane, setPane] = useState<(typeof panes)[number]>(panes[0]);
  return (
    <li className={styles.settingsCard}>
      <div
        className={styles.settings}
        role="group"
        aria-label="Pearl Settings preview"
      >
        <div className={styles.settingsNav}>
          <WindowLights />
          <span>
            <CircleUser /> Account
          </span>
          <span>
            <Wallet /> Billing
          </span>
          {panes.map((item) => (
            <button
              type="button"
              key={item.name}
              onClick={() => setPane(item)}
              aria-pressed={pane.name === item.name}
            >
              <item.icon /> {item.name}
            </button>
          ))}
        </div>
        <div className={styles.pane} aria-live="polite">
          <strong>Pearl Settings</strong>
          <div>
            <h4>{pane.name}</h4>
            <p>{pane.title}</p>
            {pane.rows.map((row) => (
              <div key={row}>
                {row}
                {pane.name === "Connections" && <Check size={16} />}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className={styles.caption}>
        <h3>Choose what Pearl can access and remember</h3>
        <p>{pane.description}</p>
      </div>
    </li>
  );
}

export function ControlSection() {
  return (
    <section id="control" className={styles.section}>
      <div className={styles.title}>
        <h2>Your assistant. Your accounts. Your control.</h2>
        <p>You decide what Pearl can read and when it can act.</p>
      </div>
      <ul className={styles.features}>
        <SettingsPreview />
        <li>
          <div className={styles.example}>
            <Mail />{" "}
            <div>
              To: Maya · Harbor Co.
              <br />
              <strong>Thursday at Pier 7</strong>
            </div>
          </div>
          <div className={styles.caption}>
            <h3>Approve what leaves your account</h3>
            <p>Pearl can draft a reply. Sending it waits for your approval.</p>
          </div>
        </li>
        <li>
          <div className={styles.example}>
            <CalendarDays />{" "}
            <div>
              June 15
              <br />
              <strong>Q2 estimated tax payment</strong>
            </div>
          </div>
          <div className={styles.caption}>
            <h3>Keep up with business deadlines</h3>
            <p>
              Track filings and tax payments. Tax and cash-flow estimates are
              for planning, not professional advice.
            </p>
          </div>
        </li>
        {controls.map(({ icon: Icon, title, body }) => (
          <li key={title}>
            <Icon className={styles.tileIcon} />
            <div className={styles.caption}>
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
