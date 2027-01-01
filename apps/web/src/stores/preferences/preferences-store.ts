import { createStore } from "zustand/vanilla";

import { applyPreference } from "@/lib/preferences/preference-runtime";
import {
  PREFERENCE_DEFAULTS,
  PREFERENCE_KEYS,
  type PreferenceKey,
  type PreferenceValueMap,
} from "@/lib/preferences/preferences-config";
import { persistPreference } from "@/lib/preferences/preferences-storage";
import type { ResolvedThemeMode } from "@/lib/preferences/theme";
import { applyThemeMode } from "@/lib/preferences/theme-utils";

export type PreferencesState = {
  values: PreferenceValueMap;
  resolvedThemeMode: ResolvedThemeMode;
  isSynced: boolean;
  setPreference: <K extends PreferenceKey>(key: K, value: PreferenceValueMap[K]) => void;
  /** Áp theme cho DOM + store mà KHÔNG lưu (trang /about theo hệ thống khi người dùng chưa chọn, ADR-296). */
  previewThemeMode: (mode: PreferenceValueMap["theme_mode"]) => void;
  resetPreferences: () => void;
};

export const createPreferencesStore = (initialValues: Partial<PreferenceValueMap> = {}) => {
  const values: PreferenceValueMap = {
    ...PREFERENCE_DEFAULTS,
    ...initialValues,
  };

  return createStore<PreferencesState>()((set) => ({
    values,
    resolvedThemeMode: values.theme_mode === "dark" ? "dark" : "light",
    isSynced: false,

    setPreference: (key, value) => {
      const resolvedThemeMode = applyPreference(key, value);

      set((state) => ({
        values: {
          ...state.values,
          [key]: value,
        } as PreferenceValueMap,
        ...(resolvedThemeMode ? { resolvedThemeMode } : {}),
      }));

      void persistPreference(key, value);
    },

    previewThemeMode: (mode) => {
      const resolvedThemeMode = applyThemeMode(mode);
      set((state) => ({ values: { ...state.values, theme_mode: mode }, resolvedThemeMode }));
    },

    // "Khôi phục mặc định" của bảng giao diện — ngôn ngữ không phải tuỳ chỉnh giao diện nên giữ nguyên.
    resetPreferences: () => {
      let resolvedThemeMode: ResolvedThemeMode = "light";

      for (const key of PREFERENCE_KEYS) {
        if (key === "language") continue;
        const value = PREFERENCE_DEFAULTS[key];
        const resolved = applyPreference(key, value);

        if (resolved) resolvedThemeMode = resolved;
        void persistPreference(key, value);
      }

      set((state) => ({
        values: { ...PREFERENCE_DEFAULTS, language: state.values.language },
        resolvedThemeMode,
      }));
    },
  }));
};
