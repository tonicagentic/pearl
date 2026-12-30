import { HeroPhoneShowcase } from "@/components/marketing/hero-phone-showcase";
import { Keycaps } from "@/components/marketing/keycaps";
import { ScrollWorkspaceSection } from "@/components/marketing/scroll-workspace-section";
import styles from "./home.module.css";

export function ProductStorySection() {
  return (
    <>
      <ScrollWorkspaceSection />
      <section className={styles.section}>
        <div className={styles.title}>
          <h2>Pick up where you left off on iPhone.</h2>
          <p>
            When Harbor Co. confirms, Pearl brings you back to the same thread.
          </p>
        </div>
        <div className={styles.handoff}>
          <Keycaps />
          <HeroPhoneShowcase />
        </div>
      </section>
    </>
  );
}
