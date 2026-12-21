import Link from "next/link";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { MarketingSection } from "@/components/marketing/section";
import { marketingType } from "@/components/marketing/type";

const FAQS = [
  {
    question: "Who is Pearl for?",
    answer:
      "Pearl is the AI assistant for people who work for themselves—freelancers, consultants, solo founders, and anyone balancing client work with the rest of life. It keeps the context of that practice and helps carry the work forward.",
  },
  {
    question: "Do I have to replace the tools I already use?",
    answer:
      "No. Connect the accounts you want Pearl to understand, such as Gmail, calendar, GitHub, or your bank. Pearl works from that context, and you can keep using the tools themselves.",
  },
  {
    question: "Will Pearl act on my accounts without asking?",
    answer:
      "Pearl can read connected context and keep everyday notes, tasks, and drafts current. Sending mail, changing inbox state, shipping code, deploying, and other consequential actions wait for your approval. You can review what happened in Activity.",
  },
  {
    question: "Does Pearl keep working when I leave the app?",
    answer:
      "Durable Jobs run on Pearl’s server, not in the background on your phone. You can leave the iOS app, receive a notification when a Job needs you, and return to the same thread to inspect the work or approve the next action.",
  },
  {
    question: "Can I self-host Pearl?",
    answer:
      "Yes. Pearl is open source under Apache-2.0. Clone the project, configure your environment and model routing, and run it on your own infrastructure. The hosted App Store build connects to hosted Pearl.",
  },
  {
    question: "What happens when I connect Gmail?",
    answer:
      "Pearl only uses the Gmail scopes needed to read mail, create drafts, send messages you approve, and apply labels or archive. Mail is not sold or used for advertising. You can disconnect Gmail or delete your account from Settings.",
  },
  {
    question: "Can I choose which AI model Pearl uses?",
    answer:
      "Hosted Pearl offers a supported model picker and routes work through the Vercel AI Gateway. If you self-host Pearl, you can configure the gateway and providers available to your deployment.",
  },
  {
    question: "Does Pearl replace an accountant or financial advisor?",
    answer:
      "No. Pearl can help organize transactions, reconcile accounts, estimate what to set aside, and track tax deadlines. Those outputs can be wrong and do not replace a qualified financial or tax professional.",
  },
  {
    question: "What does Get started do?",
    answer:
      "Get started opens sign-in. After you sign in, the same URL loads Pearl so you can start a conversation, connect accounts, and open a specialist or durable Job.",
  },
] as const;

export function FaqSection() {
  return (
    <MarketingSection id="faq">
      <div className="mx-auto max-w-2xl">
        <h2 className={`text-center ${marketingType.sectionTitle}`}>FAQ</h2>
        <Accordion
          className="mt-10 rounded-xl border border-border bg-card px-4 sm:px-5"
          collapsible
          defaultValue={FAQS[0].question}
          type="single"
        >
          {FAQS.map((item) => (
            <AccordionItem key={item.question} value={item.question}>
              <AccordionTrigger className="text-left text-base font-medium tracking-tight hover:no-underline">
                {item.question}
              </AccordionTrigger>
              <AccordionContent className={marketingType.body}>
                {item.question === "What happens when I connect Gmail?" ? (
                  <>
                    {item.answer}{" "}
                    <Link
                      className="underline underline-offset-4 hover:text-foreground"
                      href="/privacy"
                    >
                      Privacy policy
                    </Link>
                  </>
                ) : (
                  item.answer
                )}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </MarketingSection>
  );
}
