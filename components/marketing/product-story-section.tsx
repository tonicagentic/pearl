import type { ReactNode } from "react";
import {
  BuildVisual,
  FinancesVisual,
  MailVisual,
  MobileWorkVisual,
  PersonalAssistantVisual,
  WorkspaceVisual,
} from "@/components/marketing/capability-visuals";
import { MarketingContainer } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";
import { cn } from "@/lib/utils";

function StoryBand({
  title,
  body,
  detail,
  visual,
  copyFirst,
}: {
  readonly title: string;
  readonly body: ReactNode;
  readonly detail?: ReactNode;
  readonly visual: ReactNode;
  readonly copyFirst: boolean;
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
      <div className={cn(copyFirst ? "lg:order-1" : "lg:order-2")}>
        <h3 className={marketingType.sectionTitle}>{title}</h3>
        <div className={`mt-4 space-y-4 ${marketingType.body}`}>{body}</div>
        {detail ? (
          <div className="mt-5 text-sm leading-relaxed text-muted-foreground">
            {detail}
          </div>
        ) : null}
      </div>
      <div className={cn(copyFirst ? "lg:order-2" : "lg:order-1")}>
        {visual}
      </div>
    </div>
  );
}

export function ProductStorySection() {
  return (
    <section className="py-16 sm:py-24" id="capabilities">
      <MarketingContainer className="flex flex-col gap-20 sm:gap-28">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className={marketingType.sectionTitle}>
            The context stays. The work keeps moving.
          </h2>
          <p className={`mt-4 ${marketingType.body}`}>
            Pearl remembers the decisions, keeps the open loops together, and
            can take the next step—whether you are at your desk or out in the
            world.
          </p>
        </div>

        <StoryBand
          body={
            <p>
              Ask how to do something, get an explanation, or talk through an
              idea. Pearl can use the goals, projects, responsibilities, and
              preferences you choose to save, so its answers become more useful
              to you over time.
            </p>
          }
          copyFirst
          detail={
            <p>
              Edit or forget saved memories, turn past-chat recall off, or use
              a temporary chat when you do not want anything carried forward.
              Researcher and List Builder can also find grounded sources,
              prospect lists, and competitor evidence.
            </p>
          }
          title="An assistant that gets to know you"
          visual={<PersonalAssistantVisual />}
        />

        <StoryBand
          body={
            <p>
              Start a durable Job from your iPhone, put the phone away, and
              return when Pearl has a result or needs a decision. The work
              continues on Pearl’s server; your phone becomes the place to
              follow along, open files, inspect the computer, and approve the
              next action.
            </p>
          }
          copyFirst={false}
          detail={
            <p>
              Pearl can research the web, work with files, prepare reports and
              presentations, and interact with websites. Push notifications
              bring you back to the same thread when a Job needs you.
            </p>
          }
          title="Take the work with you"
          visual={<MobileWorkVisual />}
        />

        <StoryBand
          body={
            <p>
              The Coder specialist can work in a sandbox, change a GitHub
              repository, open a draft pull request, and publish a preview.
              From the same conversation, Pearl can help operate the services
              around the product.
            </p>
          }
          copyFirst
          detail={
            <p>
              Connect GitHub, Vercel, Expo, Neon, Better Stack, PostHog, Sentry,
              Stripe, Resend, or Figma as needed. Pushes, deployments, store
              submissions, and other consequential actions wait for your
              approval.
            </p>
          }
          title="Build and run products with Pearl"
          visual={<BuildVisual />}
        />

        <StoryBand
          body={
            <p>
              Connect Gmail and ask Pearl to summarize unread threads, find the
              messages that matter, gather an answer, turn a request into a
              task, or draft a response in context.
            </p>
          }
          copyFirst={false}
          detail={
            <p>
              Mail is for communication, not autopilot. Pearl can propose
              archives, labels, and replies, but sending or changing mail waits
              for you to approve it.
            </p>
          }
          title="Stay ahead of email without giving up your voice"
          visual={<MailVisual />}
        />

        <StoryBand
          body={
            <p>
              Keep goals, projects, tasks, notes, files, updates, and chats in
              one place designed to give an agent the context it needs. Use the
              wiki to document how your systems work and Responsibilities for
              recurring parts of work and life.
            </p>
          }
          copyFirst
          detail={
            <p>
              Add routines, a checklist for what “done” means, and a note from
              the last time you handled it. Scheduled Jobs can bring recurring
              work back without relying on your memory.
            </p>
          }
          title="One place for what matters"
          visual={<WorkspaceVisual />}
        />

        <StoryBand
          body={
            <p>
              Connect your accounts to understand income and spending,
              reconcile transactions, and plan what to set aside for estimated
              taxes. Pearl keeps the payment dates and the underlying work in
              the same place.
            </p>
          }
          copyFirst={false}
          detail={
            <p>
              Financial and tax outputs are estimates. Review the underlying
              records and use a qualified professional for advice.
            </p>
          }
          title="Finances for self-employed people"
          visual={<FinancesVisual />}
        />
      </MarketingContainer>
    </section>
  );
}
