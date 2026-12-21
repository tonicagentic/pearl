import { MarketingSection } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";

const CONTROLS = [
  {
    title: "Approve what leaves your account",
    body: "Sending mail, shipping code, deploying, and other consequential actions wait for you.",
  },
  {
    title: "Control what Pearl remembers",
    body: "Edit or forget saved memories, turn past-chat recall off, or start a temporary chat.",
  },
  {
    title: "Choose the model for the work",
    body: "Hosted Pearl offers a supported model picker. Self-hosters can configure their own gateway and providers.",
  },
  {
    title: "See what Pearl did",
    body: "Follow the steps in the thread, inspect tool activity, and review consequential actions later.",
  },
  {
    title: "Connect and disconnect anytime",
    body: "Link only the services you want Pearl to use, export your data, and disconnect whenever you want.",
  },
  {
    title: "Run Pearl on your stack",
    body: "Pearl is open source under Apache-2.0. Use the hosted service or self-host the project on your own infrastructure.",
  },
] as const;

export function ControlSection() {
  return (
    <MarketingSection id="control">
      <div className="mx-auto max-w-3xl text-center">
        <h2 className={marketingType.sectionTitle}>
          Your assistant. Your accounts. Your control.
        </h2>
        <p className={`mt-4 ${marketingType.body}`}>
          Pearl can read the apps you connect and keep working after you leave
          the chat. You decide what it remembers, which model it uses, and which
          actions need your approval before they go through.
        </p>
      </div>
      <ul className="mx-auto mt-12 grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CONTROLS.map((control) => (
          <li
            className="rounded-2xl border border-border bg-card px-5 py-5 text-left"
            key={control.title}
          >
            <h3 className="text-base font-medium tracking-tight text-foreground">
              {control.title}
            </h3>
            <p className={`mt-2 ${marketingType.caption}`}>{control.body}</p>
          </li>
        ))}
      </ul>
    </MarketingSection>
  );
}
