"use client";

import { useRef, useState } from "react";

import { Pause, Play } from "lucide-react";

import { BrandLogo } from "@/components/flow/brand-logo";
import { BRAND_LOGOS } from "@/components/flow/brand-logos";
import { useT } from "@/lib/i18n/use-t";

import styles from "../about.module.css";
import { gsap, MOTION_OK, ScrollTrigger, useGSAP } from "./gsap";

const STATIONS = [
  { id: "sources", title: "about.pipe.sources", note: "about.pipe.sources.note" },
  { id: "verify", title: "about.pipe.verify", note: "about.pipe.verify.note" },
  { id: "commit", title: "about.pipe.commit", note: "about.pipe.commit.note" },
  { id: "normalize", title: "about.pipe.normalize", note: "about.pipe.normalize.note" },
  { id: "deliver", title: "about.pipe.deliver", note: "about.pipe.deliver.note" },
] as const;

/** Năm trạm cách đều nhau (ngang >= 1024px, dọc ở dưới) nên gói tin chỉ cần translate theo %. */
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
        const axis = ctx.conditions.wide ? "xPercent" : "yPercent";
        const rings = gsap.utils.toArray<HTMLElement>("[data-ring]", root.current);
        const pulse = (tl: gsap.core.Timeline, i: number) =>
          tl.fromTo(
            rings[i],
            { scale: 0.6, opacity: 0.9 },
            { scale: 2.2, opacity: 0, duration: 0.7, ease: "power1.out", immediateRender: false },
          );

        const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.8, paused: true });
        tl.set("[data-packet]", { [axis]: 0, autoAlpha: 1 });
        pulse(tl, 0);
        for (let i = 1; i < STATIONS.length; i++) {
          tl.to("[data-packet]", { [axis]: i * 25, duration: 0.8, ease: "power2.inOut" }, "-=0.2");
          pulse(tl, i);
          // 2xx quay về bên gửi đúng lúc COMMIT xong.
          if (STATIONS[i].id === "commit") {
            tl.fromTo(
              "[data-ack]",
              { opacity: 0, y: 8 },
              { opacity: 1, y: 0, duration: 0.4, immediateRender: false },
              "<",
            );
          }
        }
        tl.to("[data-packet]", { autoAlpha: 0, duration: 0.3 });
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
          <span className={styles.packetLane} data-packet>
            <span className={styles.packet} />
          </span>
        </span>
        <ol className={styles.stations}>
          {STATIONS.map((s) => (
            <li key={s.id} data-station={s.id}>
              <span className={styles.node} aria-hidden="true">
                <span className={styles.ring} data-ring />
              </span>
              <div className={styles.stationText}>
                <h2>{t(s.title)}</h2>
                <p>{t(s.note)}</p>
                {s.id === "sources" && (
                  <span className={styles.logos} aria-hidden="true">
                    {["payos", "sepay", "github", "stripe"].map((id) => (
                      <BrandLogo key={id} logo={BRAND_LOGOS[id]} size={20} />
                    ))}
                  </span>
                )}
                {s.id === "commit" && (
                  <span className={styles.ackChip} data-ack>
                    COMMIT → 2xx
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
