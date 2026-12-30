import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { MarketingHeroCta } from "@/components/marketing/marketing-hero-cta";
import { LATEST_CHANGELOG_ITEM } from "@/lib/changelog";
import styles from "./home.module.css";

export function HeroSection({
  macosDownloadURL,
  onGetStarted,
}: {
  readonly macosDownloadURL?: string;
  readonly onGetStarted: () => void;
}) {
  return (
    <section className={styles.intro} id="hero">
      <h1>
        <span>AI for</span> <span>your</span>
        <br />
        <span>life’s</span> <span>work</span>
      </h1>
      <p>
        Pearl is the AI assistant for people who work for themselves. See who
        needs a follow-up, when a client confirms, and what’s due next.
      </p>
      <MarketingHeroCta
        className={styles.actions}
        macosDownloadURL={macosDownloadURL}
        onGetStarted={onGetStarted}
      />
      <Link className={styles.news} href={LATEST_CHANGELOG_ITEM.href}>
        What’s new <ArrowRightIcon size={16} />
      </Link>
    </section>
  );
}
