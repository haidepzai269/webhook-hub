"use client";

import { type ReactNode, useRef } from "react";

import { gsap, MOTION_OK, useGSAP } from "./gsap";

/**
 * Chuyển động khi cuộn (ADR-296). HTML luôn hiện đủ: trạng thái ẩn chỉ do GSAP đặt, và chỉ khi người dùng không yêu
 * cầu giảm chuyển động. Chỉ transform/opacity.
 */
export function AboutMotion({ children, className }: { children: ReactNode; className: string }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia(root);
      mm.add(MOTION_OK, () => {
        for (const el of gsap.utils.toArray<HTMLElement>("[data-reveal]", root.current)) {
          // Phần đã nằm trong màn hình thì để yên, tránh nháy.
          if (el.getBoundingClientRect().top < window.innerHeight * 0.9) continue;
          gsap.from(el, {
            y: 32,
            opacity: 0,
            duration: 0.6,
            ease: "power2.out",
            scrollTrigger: { trigger: el, start: "top 90%", once: true },
          });
        }
        gsap.fromTo(
          "[data-ack-fill]",
          { scaleY: 0 },
          {
            scaleY: 1,
            ease: "none",
            scrollTrigger: { trigger: "[data-ack-fill]", start: "top 75%", end: "bottom 55%", scrub: 0.4 },
          },
        );
        gsap.from("[data-bar]", {
          scaleY: 0,
          transformOrigin: "bottom",
          duration: 0.5,
          stagger: 0.12,
          ease: "power2.out",
          scrollTrigger: { trigger: "[data-ladder]", start: "top 85%", once: true },
        });
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <div ref={root} className={className}>
      {children}
    </div>
  );
}
