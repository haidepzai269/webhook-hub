import Link from "next/link";

import type { Metadata } from "next";

import { BrandLogo } from "@/components/flow/brand-logo";
import { BRAND_LOGOS } from "@/components/flow/brand-logos";
import { createT } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { LocaleProvider } from "@/lib/i18n/use-t";

import { AboutHeader } from "./_components/about-header";
import { AboutMotion } from "./_components/about-motion";
import { DuplicateDemo } from "./_components/duplicate-demo";
import { Pipeline } from "./_components/pipeline";
import { Rich } from "./_components/rich";
import { ShapeDemo } from "./_components/shape-demo";
import styles from "./about.module.css";

// Trang giới thiệu CÔNG KHAI: không AuthGuard, không gọi /api hay /auth, render phía server theo cookie `language`.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("about.meta.title"), description: t("about.meta.description") };
}

const DOCS = "https://github.com/haidepzai269/webhook-hub/blob/master/docs";

const SOURCES = [
  { id: "payos", name: "PayOS", how: "about.why.payos" },
  { id: "sepay", name: "SePay", how: "about.why.sepay" },
  { id: "github", name: "GitHub", how: "about.why.github" },
  { id: "stripe", name: "Stripe", how: "about.why.stripe" },
] as const;

// Thứ tự ingest ở docs/ARCHITECTURE.md §3.1.
const ACK_STEPS = [
  { key: "about.ack.verify", code: "verify(rawBytes)" },
  { key: "about.ack.lookup", code: "GET idem:…" },
  { key: "about.ack.insert", code: "INSERT raw_events, outbox" },
  { key: "about.ack.commit", code: "COMMIT" },
  { key: "about.ack.cache", code: "SET idem:… NX" },
  { key: "about.ack.reply", code: "HTTP 2xx" },
] as const;

// libs/messaging/topology.ts: 5 tầng retry.
const TIERS = [
  { n: 10, unit: "about.retry.seconds" },
  { n: 1, unit: "about.retry.minutes" },
  { n: 5, unit: "about.retry.minutes" },
  { n: 30, unit: "about.retry.minutes" },
  { n: 2, unit: "about.retry.hours" },
] as const;

const ARCH = [
  { name: "hub-api", key: "about.arch.api" },
  { name: "hub-worker", key: "about.arch.worker" },
  { name: "PostgreSQL", key: "about.arch.pg" },
  { name: "RabbitMQ", key: "about.arch.mq" },
  { name: "Redis", key: "about.arch.redis" },
] as const;

export default async function AboutPage() {
  const locale = await getLocale();
  const t = createT(locale);

  return (
    <LocaleProvider locale={locale}>
      {/* Chưa chọn giao diện (không có cookie) -> theo hệ thống ngay trước lần vẽ đầu; không ghi cookie. */}
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: chuỗi tĩnh, chạy trước khi vẽ
        dangerouslySetInnerHTML={{
          __html: `(function(){try{if(/(^|;\\s*)theme_mode=/.test(document.cookie))return;var d=matchMedia("(prefers-color-scheme: dark)").matches,r=document.documentElement;r.setAttribute("data-theme-mode","system");r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"}catch(e){}})()`,
        }}
      />
      <AboutMotion
        className={`${styles.page} [--hold:oklch(0.62_0.14_70)] [--signal:oklch(0.52_0.12_165)] dark:[--hold:oklch(0.8_0.13_75)] dark:[--signal:oklch(0.78_0.14_165)]`}
      >
        <a href="#main" className={styles.skip}>
          {t("about.nav.skip")}
        </a>
        <AboutHeader />

        <main id="main">
          <section className={styles.hero}>
            <h1 className={styles.heroTitle}>
              {t("about.hero.title")} <em>{t("about.hero.title.accent")}</em>
            </h1>
            <div className={styles.heroSide}>
              <p className={styles.lead}>{t("about.hero.lead")}</p>
              <div className={styles.actions}>
                <Link href="/register" className={styles.primary}>
                  {t("about.hero.cta")}
                </Link>
                <Link href="/login" className={`${styles.textLink} ${styles.heroLogin}`}>
                  {t("about.nav.login")}
                </Link>
                <a href={`${DOCS}/QUICKSTART.md`} className={styles.textLink} rel="noopener noreferrer">
                  {t("about.hero.quickstart")}
                </a>
              </div>
            </div>
          </section>

          <Pipeline />

          <section className={`${styles.section} ${styles.split}`} data-reveal>
            <div>
              <h2 className={styles.h2}>{t("about.why.title")}</h2>
              <p className={styles.body}>{t("about.why.body")}</p>
            </div>
            <div>
              <table className={styles.table}>
                <caption className="sr-only">{t("about.why.table")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("about.why.col.source")}</th>
                    <th scope="col">{t("about.why.col.how")}</th>
                  </tr>
                </thead>
                <tbody>
                  {SOURCES.map((s) => (
                    <tr key={s.id}>
                      <th scope="row">
                        <span className={styles.brand}>
                          <BrandLogo logo={BRAND_LOGOS[s.id]} size={18} />
                          {s.name}
                        </span>
                      </th>
                      <td>
                        <Rich text={t(s.how)} />
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">{t("about.why.custom")}</th>
                    <td>{t("about.why.custom.how")}</td>
                  </tr>
                </tbody>
              </table>
              <p className={styles.note}>
                <Rich text={t("about.why.footnote")} />
              </p>
            </div>
          </section>

          <section className={`${styles.section} ${styles.ack} ${styles.band}`}>
            <div className={styles.ackIntro}>
              <h2 className={styles.h2Big}>{t("about.ack.title")}</h2>
              <p className={styles.body}>{t("about.ack.body")}</p>
            </div>
            <div>
              <div className={styles.ackTrack}>
                <span className={styles.ackRail} aria-hidden="true">
                  <span className={styles.ackFill} data-ack-fill />
                </span>
                <ol className={styles.ackList}>
                  {ACK_STEPS.map((s) => (
                    <li key={s.key} data-commit={s.code === "COMMIT" || undefined}>
                      <code>{s.code}</code>
                      <span>{t(s.key)}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <p className={styles.note}>{t("about.ack.fail")}</p>
            </div>
          </section>

          <section className={`${styles.section} ${styles.split}`} data-reveal>
            <div>
              <h2 className={styles.h2}>{t("about.dup.title")}</h2>
              <p className={styles.body}>{t("about.dup.body")}</p>
              <p className={styles.note}>{t("about.dup.sample")}</p>
            </div>
            <DuplicateDemo />
          </section>

          <section className={styles.section} data-reveal>
            <h2 className={styles.h2}>{t("about.shape.title")}</h2>
            <p className={styles.body}>
              <Rich text={t("about.shape.body")} />
            </p>
            <ShapeDemo />
          </section>

          <section className={`${styles.section} ${styles.band}`}>
            <h2 className={styles.h2}>{t("about.retry.title")}</h2>
            <p className={styles.body}>{t("about.retry.body")}</p>
            <ol className={styles.ladder} data-ladder>
              <li style={{ "--step": 0 } as React.CSSProperties} data-bar>
                <strong>{t("about.retry.first")}</strong>
                <span>{t("about.retry.attempt", { n: 1 })}</span>
              </li>
              {TIERS.map((tier, i) => (
                <li key={`${tier.n}${tier.unit}`} style={{ "--step": i + 1 } as React.CSSProperties} data-bar>
                  <small>{t("about.retry.wait")}</small>
                  <strong>{t(tier.unit, { n: tier.n })}</strong>
                  <span>{t("about.retry.attempt", { n: i + 2 })}</span>
                </li>
              ))}
              <li className={styles.deadTile} style={{ "--step": 6 } as React.CSSProperties} data-bar>
                <strong>{t("about.retry.dlq")}</strong>
              </li>
            </ol>
            <div className={styles.twoNotes}>
              <p>{t("about.retry.dead")}</p>
              <p>{t("about.retry.circuit")}</p>
            </div>
          </section>

          <section className={styles.section} data-reveal>
            <h2 className={styles.h2}>{t("about.out.title")}</h2>
            <div className={styles.ways}>
              <div>
                <h3>{t("about.out.push")}</h3>
                <p className={styles.body}>{t("about.out.push.body")}</p>
                <pre className={styles.code}>
                  {`POST /webhooks
webhook-id: <event id>
webhook-timestamp: <unix seconds>
webhook-signature: v1,<base64 HMAC-SHA256>`}
                </pre>
              </div>
              <div>
                <h3>{t("about.out.poll")}</h3>
                <p className={styles.body}>{t("about.out.poll.body")}</p>
                <pre className={styles.code}>
                  {`GET /v1/p/<project>/events
      ?after=<cursor>&wait=20
Authorization: Bearer hk_…`}
                </pre>
              </div>
            </div>
          </section>

          <section className={`${styles.section} ${styles.split}`} data-reveal>
            <div>
              <h2 className={styles.h2}>{t("about.arch.title")}</h2>
              <p className={styles.body}>{t("about.arch.body")}</p>
            </div>
            <dl className={styles.arch}>
              {ARCH.map((a) => (
                <div key={a.name}>
                  <dt>{a.name}</dt>
                  <dd>{t(a.key)}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={`${styles.end} ${styles.band}`} data-reveal>
            <h2 className={styles.h2Big}>{t("about.end.title")}</h2>
            <p className={styles.body}>{t("about.end.body")}</p>
            <div className={styles.actions}>
              <Link href="/register" className={styles.primary}>
                {t("about.hero.cta")}
              </Link>
              <Link href="/login" className={styles.textLink}>
                {t("about.nav.login")}
              </Link>
            </div>
          </section>
        </main>

        <footer className={styles.footer}>
          <nav aria-label={t("about.end.docs")}>
            <a href={`${DOCS}/QUICKSTART.md`} rel="noopener noreferrer">
              {t("about.end.doc.quickstart")}
            </a>
            <a href={`${DOCS}/ARCHITECTURE.md`} rel="noopener noreferrer">
              {t("about.end.doc.arch")}
            </a>
            <a href={`${DOCS}/EVENT-CATALOG.md`} rel="noopener noreferrer">
              {t("about.end.doc.catalog")}
            </a>
            <Link href="/privacy">{t("about.end.privacy")}</Link>
          </nav>
          <span>Webhook Hub</span>
        </footer>
      </AboutMotion>
    </LocaleProvider>
  );
}
