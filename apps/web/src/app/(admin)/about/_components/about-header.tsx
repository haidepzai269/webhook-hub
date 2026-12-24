"use client";

import { useLayoutEffect } from "react";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Monitor, Moon, Sun } from "lucide-react";

import { nextLocale } from "@/lib/i18n/dictionary";
import { useLocale, useT } from "@/lib/i18n/use-t";
import { THEME_MODE_VALUES, type ThemeMode } from "@/lib/preferences/theme";
import { applyThemeMode, subscribeToSystemTheme } from "@/lib/preferences/theme-utils";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import styles from "../about.module.css";

const hasThemeCookie = () => /(^|;\s*)theme_mode=/.test(document.cookie);
const ICONS = { light: Sun, dark: Moon, system: Monitor } satisfies Record<ThemeMode, unknown>;

/**
 * Đầu trang công khai. KHÔNG dùng DisplaySettings/useChangeLanguage của console: chúng gọi `PUT /api/v1/me/locale`
 * (cần phiên, 401 sẽ đẩy về /login). Cơ chế lưu vẫn là preference store + cookie như cả app.
 */
export function AboutHeader() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const setPreference = usePreferencesStore((s) => s.setPreference);
  const stored = usePreferencesStore((s) => s.values.theme_mode);
  const synced = usePreferencesStore((s) => s.isSynced);
  const mode: ThemeMode = synced ? stored : "system";

  // Không có cookie -> theo hệ thống (mặc định của console là sáng). Không ghi cookie, không hoàn tác khi rời trang:
  // store đã đọc "system" từ DOM, đổi riêng DOM sẽ lệch với store.
  useLayoutEffect(() => {
    if (hasThemeCookie()) return;
    applyThemeMode("system");
    return subscribeToSystemTheme(() => {
      if (!hasThemeCookie()) applyThemeMode("system");
    });
  }, []);

  const Icon = ICONS[mode];
  const next = THEME_MODE_VALUES[(THEME_MODE_VALUES.indexOf(mode) + 1) % THEME_MODE_VALUES.length];
  const themeLabel = t("about.nav.theme", { mode: t(`common.theme.${mode}`) });

  return (
    <header className={styles.header}>
      <Link href="/about" className={styles.logo}>
        <Image src="/brand/webhook-hub-mark.png" alt="" width={28} height={28} />
        <span>Webhook Hub</span>
      </Link>
      <div className={styles.headerTools}>
        <button
          type="button"
          className={styles.tool}
          aria-label={t("about.nav.lang")}
          title={t("about.nav.lang")}
          onClick={() => {
            setPreference("language", nextLocale(locale));
            router.refresh();
          }}
        >
          {locale.toUpperCase()}
        </button>
        <button
          type="button"
          className={styles.tool}
          aria-label={themeLabel}
          title={themeLabel}
          onClick={() => setPreference("theme_mode", next)}
        >
          <Icon size={17} aria-hidden="true" />
        </button>
        <Link href="/login" className={styles.textLink}>
          {t("about.nav.login")}
        </Link>
        <Link href="/register" className={`${styles.primary} ${styles.headerCta}`}>
          {t("about.nav.register")}
        </Link>
      </div>
    </header>
  );
}
