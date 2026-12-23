"use client";
import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";

import { defaultSettings, type AppSettings } from "@/lib/config/defaults";
import { validateSettings, type ValidationErrors } from "@/lib/config/validation";

/** No-op storage used during server prerendering. */
const memoryStorage: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

interface SettingsState {
  settings: AppSettings;
  /** Apply a full candidate settings object after validation. */
  apply: (next: AppSettings) => ValidationErrors;
  /** Apply a section update; validated before being stored. */
  patch: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => ValidationErrors;
  resetAll: () => void;
  resetSection: <K extends keyof AppSettings>(key: K) => void;
}

export const SETTINGS_STORAGE_KEY = "xterra.settings.v1";

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      settings: defaultSettings(),
      apply: (next) => {
        const errs = validateSettings(next);
        if (Object.keys(errs).length === 0) set({ settings: next });
        return errs;
      },
      patch: (key, value) => {
        const next = { ...get().settings, [key]: value };
        const errs = validateSettings(next);
        if (Object.keys(errs).length === 0) set({ settings: next });
        return errs;
      },
      resetAll: () => set({ settings: defaultSettings() }),
      resetSection: (key) => set({ settings: { ...get().settings, [key]: defaultSettings()[key] } }),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      storage: createJSONStorage(() => (typeof window === "undefined" ? memoryStorage : window.localStorage)),
      skipHydration: true,
      version: 1,
      partialize: (s) => ({ settings: s.settings }),
      merge: (persisted, current) => {
        // Merge persisted values over defaults; discard if invalid.
        const p = (persisted as { settings?: Partial<AppSettings> } | undefined)?.settings;
        if (!p) return current;
        const merged = { ...defaultSettings(), ...p } as AppSettings;
        return Object.keys(validateSettings(merged)).length === 0 ? { ...current, settings: merged } : current;
      },
    },
  ),
);

export const getSettings = () => useSettingsStore.getState().settings;
