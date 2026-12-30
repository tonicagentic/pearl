import { Keycaps } from "./keycaps";
import { MarketingHeroCta } from "./marketing-hero-cta";
import styles from "./home.module.css";

export function FinalCtaSection({
  macosDownloadURL,
  onGetStarted,
}: {
  readonly macosDownloadURL?: string;
  readonly onGetStarted: () => void;
}) {
  return (
    <section id="get-started" className={styles.section}>
      <div className={styles.title}>
        <h2>Start with one question.</h2>
        <p>“What needs my attention this week?”</p>
      </div>
      <div className={styles.closing}>
        <Keycaps compact />
        <MarketingHeroCta
          className={styles.actions}
          macosDownloadURL={macosDownloadURL}
          onGetStarted={onGetStarted}
        />
      </div>
    </section>
  );
}
