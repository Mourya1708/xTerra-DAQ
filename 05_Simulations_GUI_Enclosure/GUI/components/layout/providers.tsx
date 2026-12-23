"use client";
import { useEffect, useState } from "react";
import { TooltipProvider } from "@/components/ui/primitives";
import { getDataProvider } from "@/lib/data-provider";
import { DataBridge } from "@/lib/live/bridge";
import { useSettingsStore } from "@/stores/settings-store";
import { useCalibrationStore } from "@/stores/calibration-store";
import { notifyThemeChanged } from "@/lib/hooks/use-live";

/**
 * Client-only runtime: creates the data provider, attaches the data bridge
 * once for the lifetime of the app (so acquisition state survives page
 * navigation), applies the theme and pushes configuration to the provider.
 */
let bridge: DataBridge | null = null;

export function Providers({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const theme = useSettingsStore((s) => s.settings.theme);
  const settings = useSettingsStore((s) => s.settings);

  useEffect(() => {
    let cancelled = false;
    // Rehydrate persisted settings/calibration after mount (keeps SSR and first client render identical).
    void Promise.all([useSettingsStore.persist.rehydrate(), useCalibrationStore.persist.rehydrate()]).then(() => {
      if (cancelled) return;
      if (!bridge) {
        bridge = new DataBridge(getDataProvider());
        bridge.attach();
      }
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    notifyThemeChanged();
  }, [theme]);

  // Push applied configuration to the (simulated) device.
  useEffect(() => {
    if (!ready) return;
    void getDataProvider().updateConfig({
      mcuProfile: settings.mcuProfile,
      can: settings.can,
      ethernet: settings.ethernet,
      aux: settings.aux,
      sensorGroups: settings.thermal.sensors.map((s) => s.group),
    });
  }, [ready, settings.mcuProfile, settings.can, settings.ethernet, settings.aux, settings.thermal.sensors]);

  if (!ready) {
    return (
      <div className="flex h-dvh items-center justify-center text-[12px] text-muted" role="status">
        Loading xTerra DAQ…
      </div>
    );
  }
  return <TooltipProvider>{children}</TooltipProvider>;
}
