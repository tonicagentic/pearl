import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Pearl privacy policy",
  description:
    "How Pearl accesses, uses, stores, and deletes account data and Google user data, including Gmail Limited Use commitments.",
};

/**
 * Public privacy policy for App Store review and Google OAuth verification.
 * Hosted on the same domain as the application home page (/about).
 */
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-8 px-6 py-16">
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Pearl by Tonic Agentic</p>
        <h1 className="text-3xl font-semibold tracking-tight">
          Privacy policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Last updated: December 2, 2026
        </p>
      </div>

      <div className="space-y-6 text-sm leading-6 text-muted-foreground">
        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">Overview</h2>
          <p>
            Pearl is a personal agent operated by Tonic Agentic
            (pearl.tonicagentic.com). This policy explains how Pearl handles
            account data, Sign in with Apple and Google, AI model processing,
            and Google user data when you use the service.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            Account data
          </h2>
          <p>
            Accounts are created with email and password, Sign in with Apple,
            Sign in with Google, or Sign in with Vercel. Each account’s chats,
            projects, issues, skills, and profile stay under that account. One
            account cannot read another account’s chats or connections.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            Sign in with Apple
          </h2>
          <p>
            When you use Sign in with Apple, Pearl receives an Apple user
            identifier and, on the first authorization, the name and email
            Apple shares (including a Hide My Email private relay address when
            you choose that option). Pearl stores those values with your
            account so you can sign in again. Pearl also stores an encrypted
            Apple refresh token so that deleting your Pearl account can revoke
            the Sign in with Apple grant with Apple. Pearl does not sell Apple
            account data or use it for advertising.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            AI model providers
          </h2>
          <p>
            When you chat with Pearl, your messages, attachments, and the
            context needed to answer (for example connected mail or calendar
            snippets the agent retrieves for that turn) are sent to AI model
            providers through the Vercel AI Gateway. Those providers process
            the content to generate replies and tool results. Chat transcripts
            and related tool results are stored in your Pearl account until you
            delete them or delete your account.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            Google / Gmail data
          </h2>
          <p>
            If you connect Gmail, Pearl uses Google OAuth through Vercel Connect
            to obtain tokens scoped to your Google Account. Pearl may request:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <code className="text-foreground">gmail.readonly</code> — search
              and read messages and labels for triage and summaries
            </li>
            <li>
              <code className="text-foreground">gmail.compose</code> — create
              drafts and send mail you approve
            </li>
            <li>
              <code className="text-foreground">gmail.modify</code> — archive,
              mark read, and apply labels in batches you approve
            </li>
          </ul>
          <p>
            Pearl’s servers use those tokens to call the Gmail API so the agent
            can perform the features above inside the Pearl app (web and
            mobile). Message content may be processed transiently to generate
            summaries, drafts, and tool results shown to you. Pearl does not
            sell Google user data, does not use it for advertising or credit
            decisions, and does not transfer it to data brokers.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            Limited Use (Google restricted scopes)
          </h2>
          <p>
            Pearl’s use of information received from Google APIs complies with
            the Google API Services User Data Policy, including the Limited Use
            requirements. Specifically:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Gmail data is used only to provide or improve user-facing Pearl
              features that are prominent in the product (inbox triage,
              drafting, sending with approval, labeling/archiving).
            </li>
            <li>
              Pearl does not transfer Google user data except to provide those
              features with your consent, for security investigations, to
              comply with law, or as part of a merger/acquisition with prior
              consent.
            </li>
            <li>
              Pearl does not allow humans to read Gmail content except with
              your affirmative agreement for specific messages, when required
              for security or legal compliance, or when data is aggregated for
              internal operations consistent with applicable law.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            Calendar data
          </h2>
          <p>
            If you connect Google Calendar, Pearl uses Google OAuth through
            Vercel Connect so the agent can list calendars, search and read
            events, and suggest times. If you connect iCloud Calendar, you
            provide your Apple ID and an app-specific password. Pearl uses
            those credentials only to access your calendars over CalDAV
            (read-only in the current product). Pearl does not sell calendar
            data or use it for advertising.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            Storage and retention
          </h2>
          <p>
            Connection grants for Google and other OAuth plugins are stored by
            Vercel Connect; Pearl keeps mailbox and calendar account metadata
            needed to run the product (for example which Gmail or iCloud
            accounts you linked). iCloud CalDAV app-specific passwords are
            encrypted at rest in Pearl’s database and are never returned to
            the browser or mobile app after you save them. Chat transcripts
            and tool results that include mail or calendar snippets may be
            stored in your Pearl account database until you delete them or
            delete your account. Google access tokens are not stored in Pearl
            application secrets; Connect issues them when Pearl needs to call
            Google APIs.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">
            Deletion and disconnection
          </h2>
          <p>
            You can disconnect Gmail from Settings → Email / Plugins and
            calendars from Settings → Calendar / Plugins. You can delete your
            Pearl account from Settings. Deletion removes your Pearl account
            data from the hosted service (including encrypted iCloud calendar
            credentials), revokes connection grants Pearl holds for you, and
            revokes Sign in with Apple tokens Pearl stored for your account.
            You can also revoke Pearl’s access in your Google Account security
            settings, and revoke or rotate app-specific passwords in your
            Apple ID account.
          </p>
          <p>
            Deleting your Pearl account does not cancel an App Store
            subscription. Pearl Monthly renews until you cancel it in Apple ID
            account settings (Settings → Apple Account → Subscriptions) or
            from Profile → Billing → Manage subscription in the app.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-base font-medium text-foreground">Contact</h2>
          <p>
            Questions about privacy or this policy:{" "}
            <a
              className="underline underline-offset-2 text-foreground"
              href="mailto:alex@tonicagentic.com"
            >
              alex@tonicagentic.com
            </a>
            .
          </p>
        </section>
      </div>

      <nav className="flex flex-wrap gap-4 text-sm">
        <Link className="underline underline-offset-2" href="/about">
          About Pearl
        </Link>
        <Link className="underline underline-offset-2" href="/">
          Open Pearl
        </Link>
      </nav>
    </main>
  );
}
