"use client";

import { useState } from "react";

import { useT } from "@/lib/i18n/use-t";

import styles from "../about.module.css";

type Kind = "first" | "cache" | "db";

/**
 * Minh hoạ chống trùng (ARCHITECTURE §3.1, §5.2), thuần client. Khoá Redis chỉ được ghi sau COMMIT của lần đầu; bản
 * trùng KHÔNG ghi lại nó, nên đã mất thì mọi lần sau đều tới PostgreSQL.
 */
export function DuplicateDemo() {
  const t = useT();
  const [log, setLog] = useState<Kind[]>([]);
  const [redisHasKey, setRedisHasKey] = useState(false);
  const stored = log.length > 0 ? 1 : 0;

  const send = () => {
    if (!stored) {
      setRedisHasKey(true);
      setLog(["first"]);
      return;
    }
    const repeat: Kind = redisHasKey ? "cache" : "db";
    setLog((l) => [...l, repeat]);
  };
  const reset = () => {
    setLog([]);
    setRedisHasKey(false);
  };

  return (
    <div className={styles.demo}>
      <code className={styles.key}>idempotency_key = sepay:92704</code>
      <div className={styles.stores}>
        <div data-on={redisHasKey || undefined}>
          <span>Redis</span>
          <strong>{t(redisHasKey ? "about.dup.redis.has" : "about.dup.redis.empty")}</strong>
        </div>
        <div data-on={stored === 1 || undefined}>
          <span>PostgreSQL · {t("about.dup.count")}</span>
          <strong>{stored}</strong>
        </div>
      </div>
      <div className={styles.demoControls}>
        <button type="button" className={styles.primary} onClick={send} disabled={log.length >= 6}>
          {t("about.dup.send")}
        </button>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => setRedisHasKey(false)}
          disabled={!redisHasKey}
        >
          {t("about.dup.redis")}
        </button>
        <button type="button" className={styles.textLink} onClick={reset} disabled={log.length === 0}>
          {t("about.dup.reset")}
        </button>
      </div>
      <ol className={styles.log} aria-live="polite">
        {log.length === 0 && <li data-kind="empty">{t("about.dup.empty")}</li>}
        {log.map((kind, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: nhật ký chỉ thêm
          <li key={i} data-kind={kind}>
            {t(`about.dup.${kind}`, { n: i + 1 })}
          </li>
        ))}
      </ol>
    </div>
  );
}
