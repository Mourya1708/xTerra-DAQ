"use client";
import { useEffect, useState } from "react";
import { AlertOctagon, CheckCircle2, Info, X, WifiOff } from "lucide-react";
import { Sidebar } from "./sidebar";
import { StatusBar } from "./status-bar";
import { Toolbar } from "./toolbar";
import { useDaqStore } from "@/stores/daq-store";
import { useDataFreshness } from "@/lib/hooks/use-live";
import { cn } from "@/lib/utils/cn";

const SIDEBAR_KEY = "xterra.ui.sidebarCollapsed";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(SIDEBAR_KEY);
      if (stored !== null) setCollapsed(stored === "1");
      else if (window.innerWidth < 1100) setCollapsed(true);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-panel focus:p-2">
        Skip to content
      </a>
      <StatusBar />
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <Sidebar collapsed={collapsed} onToggle={toggle} />
        <main id="main" className="relative min-w-0 flex-1 overflow-auto p-3">
          <StaleBanner />
          {children}
        </main>
      </div>
      <Toast />
    </div>
  );
}

function StaleBanner() {
  const f = useDataFreshness();
  const latched = useDaqStore((s) => s.status.safeShutdownLatched);
  if (latched) {
    return (
      <div role="alert" className="mb-2 flex items-center gap-2 rounded-[3px] border border-crit/60 bg-crit-soft px-3 py-1.5 text-[12px] text-crit">
        <AlertOctagon className="size-4" />
        <b>Safe shutdown latched.</b> Acquisition stopped and optional loads disabled. Restore the fault cause and use &ldquo;Clear latched fault&rdquo; in the toolbar.
      </div>
    );
  }
  if (!f.stale) return null;
  return (
    <div role="status" className="mb-2 flex items-center gap-2 rounded-[3px] border border-warn/60 bg-warn-soft px-3 py-1.5 text-[12px] text-warn">
      <WifiOff className="size-4" />
      <b>Stale data.</b> {f.reason}. Values shown are the last received readings, not current measurements.
    </div>
  );
}

function Toast() {
  const toast = useDaqStore((s) => s.toast);
  const [visible, setVisible] = useState<typeof toast>(null);
  useEffect(() => {
    if (!toast) return;
    setVisible(toast);
    const id = setTimeout(() => setVisible((v) => (v?.id === toast.id ? null : v)), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  if (!visible) return null;
  const Icon = visible.kind === "error" ? AlertOctagon : visible.kind === "success" ? CheckCircle2 : Info;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed bottom-4 right-4 z-50 flex max-w-md items-start gap-2 rounded-[4px] border bg-panel px-3 py-2 text-[12px] shadow-xl",
        visible.kind === "error" ? "border-crit/60 text-crit" : visible.kind === "success" ? "border-ok/60 text-ok" : "border-accent/60 text-accent-strong",
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <span className="text-text">{visible.text}</span>
      <button type="button" aria-label="Dismiss" className="ml-2 text-muted hover:text-text" onClick={() => setVisible(null)}>
        <X className="size-3.5" />
      </button>
    </div>
  );
}
