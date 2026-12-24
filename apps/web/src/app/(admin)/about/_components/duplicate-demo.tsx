"use client";

import { useState } from "react";

import { useT } from "@/lib/i18n/use-t";

import styles from "../about.module.css";

type Kind = "first" | "cache" | "db";

/** Minh hoạ 5 chốt chống trùng (ARCHITECTURE §5.2), thuần client. Redis mất dữ liệu -> PostgreSQL vẫn chặn. */
export function DuplicateDemo() {
  const t = useT();
  const [log, setLog] = useState<Kind[]>([]);
  const [redisLost, setRedisLost] = useState(false);

  const send = () => {
    const repeat: Kind = redisLost ? "db" : "cache";
    setLog((l) => [...l, l.length === 0 ? "first" : repeat]);
  };

  return (
    <div className={styles.demo}>
      <code className={styles.key}>idempotency_key = sepay:92704</code>
      <div className={styles.demoControls}>
        <button type="button" className={styles.primary} onClick={send} disabled={log.length >= 8}>
          {t("about.dup.send")}
        </button>
        <button type="button" className={styles.textLink} onClick={() => setLog([])} disabled={log.length === 0}>
          {t("about.dup.reset")}
        </button>
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={redisLost} onChange={(e) => setRedisLost(e.target.checked)} />
        {t("about.dup.redis")}
      </label>
      <ol className={styles.log} aria-live="polite">
        {log.length === 0 && <li data-kind="empty">{t("about.dup.empty")}</li>}
        {log.map((kind, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: nhật ký chỉ thêm
          <li key={i} data-kind={kind}>
            {t(`about.dup.${kind}`, { n: i + 1 })}
          </li>
        ))}
      </ol>
      <p className={styles.count}>{t("about.dup.count", { count: log.length ? 1 : 0 })}</p>
    </div>
  );
}
