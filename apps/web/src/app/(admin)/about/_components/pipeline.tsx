"use client";

import { useRef, useState } from "react";

import { Database, Inbox, Pause, Play, Send, ShieldCheck, Shuffle } from "lucide-react";

import { BrandLogo } from "@/components/flow/brand-logo";
import { BRAND_LOGOS } from "@/components/flow/brand-logos";
import { useT } from "@/lib/i18n/use-t";

import styles from "../about.module.css";
import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "./gsap";

const STATIONS = [
  { id: "sources", icon: Inbox, title: "about.pipe.sources", note: "about.pipe.sources.note", chip: null },
  {
    id: "verify",
    icon: ShieldCheck,
    title: "about.pipe.verify",
    note: "about.pipe.verify.note",
    chip: "verify(rawBytes)",
  },
  { id: "commit", icon: Database, title: "about.pipe.commit", note: "about.pipe.commit.note", chip: "COMMIT → 2xx" },
  {
    id: "normalize",
    icon: Shuffle,
    title: "about.pipe.normalize",
    note: "about.pipe.normalize.note",
    chip: "payment.received",
  },
  {
    id: "deliver",
    icon: Send,
    title: "about.pipe.deliver",
    note: "about.pipe.deliver.note",
    chip: "webhook-signature",
  },
] as const;

/** Năm trạm cách đều nhau (ngang >= 1024px, dọc ở dưới) nên gói tin chỉ cần translate theo %, ray chỉ cần scale. */
export function Pipeline() {
  const t = useT();
  const root = useRef<HTMLElement>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const userPaused = useRef(false);
  const [paused, setPaused] = useState(false);

  useGSAP(
    () => {
      const mm = gsap.matchMedia(root);
      mm.add({ wide: "(min-width: 1024px)", narrow: "(max-width: 1023.98px)", motion: MOTION_OK }, (ctx) => {
        if (!ctx.conditions?.motion) return;
        const wide = ctx.conditions.wide;
        const axis = wide ? "xPercent" : "yPercent";
        const scale = wide ? "scaleX" : "scaleY";
        const q = gsap.utils.selector(root);
        const lit = q("[data-lit]");
        const rings = q("[data-ring]");
        const chips = q("[data-chip]");

        // Không chuyển động (hoặc không JS) -> mọi trạm sáng, ray đầy. Có chuyển động -> bắt đầu từ trạm đầu.
        gsap.set(lit.slice(1), { opacity: 0 });
        gsap.set(chips.slice(1), { opacity: 0.65 });
        gsap.set("[data-fill]", { [scale]: 0 });

        const tl = gsap.timeline({ repeat: -1, paused: true });
        const arrive = (i: number) => {
          tl.to(lit[i], { opacity: 1, duration: 0.25 });
          tl.to(chips[i], { opacity: 1, duration: 0.25 }, "<");
          tl.fromTo(
            rings[i],
            { scale: 0.9, opacity: 0.9 },
            { scale: 1.7, opacity: 0, duration: 0.7, ease: "power1.out", immediateRender: false },
            "<",
          );
        };
        tl.set("[data-packet]", { [axis]: 0, autoAlpha: 1 });
        arrive(0);
        for (let i = 1; i < STATIONS.length; i++) {
          tl.to("[data-packet]", { [axis]: i * 25, duration: 0.8, ease: "power2.inOut" }, "-=0.25");
          tl.to("[data-fill]", { [scale]: i / 4, duration: 0.8, ease: "power2.inOut" }, "<");
          arrive(i);
        }
        tl.to("[data-packet]", { autoAlpha: 0, duration: 0.3 }, "+=1");
        tl.to(lit.slice(1), { opacity: 0, duration: 0.4 }, "<");
        tl.to(chips.slice(1), { opacity: 0.65, duration: 0.4 }, "<");
        tl.to("[data-fill]", { opacity: 0, duration: 0.4 }, "<");
        tl.set("[data-fill]", { [scale]: 0, opacity: 1 });
        timeline.current = tl;

        ScrollTrigger.create({
          trigger: root.current,
          onToggle: (self) => (self.isActive && !userPaused.current ? tl.play() : tl.pause()),
          onRefresh: (self) => (self.isActive && !userPaused.current ? tl.play() : tl.pause()),
        });
        return () => {
          timeline.current = null;
        };
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  const toggle = () => {
    userPaused.current = !userPaused.current;
    setPaused(userPaused.current);
    if (userPaused.current) timeline.current?.pause();
    else timeline.current?.play();
  };

  return (
    <section ref={root} className={styles.pipeline} aria-label={t("about.pipe.label")}>
      <div className={styles.track}>
        <span className={styles.rail} aria-hidden="true">
          <span className={styles.fill} data-fill />
          <span className={styles.packetLane} data-packet>
            <span className={styles.packet} />
          </span>
        </span>
        <ol className={styles.stations}>
          {STATIONS.map((s) => (
            <li key={s.id}>
              <span className={styles.node} aria-hidden="true">
                <s.icon className={styles.nodeIcon} />
                <span className={styles.lit} data-lit>
                  <s.icon className={styles.nodeIcon} />
                </span>
                <span className={styles.ring} data-ring />
              </span>
              <div className={styles.stationText}>
                <h2>{t(s.title)}</h2>
                <p>{t(s.note)}</p>
                {s.chip ? (
                  <code className={styles.chip} data-chip>
                    {s.chip}
                  </code>
                ) : (
                  <span className={styles.logos} aria-hidden="true" data-chip>
                    {["payos", "sepay", "github", "stripe"].map((id) => (
                      <span key={id}>
                        <BrandLogo logo={BRAND_LOGOS[id]} size={18} />
                      </span>
                    ))}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
      <button type="button" className={styles.pause} onClick={toggle}>
        {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
        {paused ? t("about.pipe.play") : t("about.pipe.pause")}
      </button>
    </section>
  );
}
