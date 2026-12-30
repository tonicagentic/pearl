"use client";

import {
  motion,
  type MotionStyle,
  useMotionValueEvent,
  useScroll,
  useTransform,
} from "motion/react";
import { useRef, useState } from "react";
import { MarketingMacDemo } from "./marketing-mac-demo";
import styles from "./home.module.css";

export function ScrollWorkspaceSection() {
  const runway = useRef<HTMLDivElement>(null);
  const [merged, setMerged] = useState(false);
  // Measure the extra scroll distance, not the sticky window moving inside it.
  const { scrollYProgress } = useScroll({
    target: runway,
    offset: ["start 72px", "end 72px"],
  });
  const merge = useTransform(scrollYProgress, [0, 0.78], [0, 1]);
  useMotionValueEvent(merge, "change", (value) => setMerged(value > 0.78));

  return (
    <section
      id="capabilities"
      className={styles.stage}
      aria-label="Pearl on Mac"
    >
      <div ref={runway} className={styles.runway} />
      <motion.div
        className={styles.pin}
        style={{ "--merge": merge } as MotionStyle}
      >
        <div aria-hidden className={styles.sky} />
        <div className={styles.arrival}>
          <MarketingMacDemo merged={merged} />
        </div>
      </motion.div>
    </section>
  );
}
