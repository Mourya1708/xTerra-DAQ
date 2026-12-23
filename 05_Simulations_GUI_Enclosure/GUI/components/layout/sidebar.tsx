"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { NAV } from "@/lib/config/nav";
import { cn } from "@/lib/utils/cn";
import { Tip } from "@/components/ui/primitives";
import { useDaqStore } from "@/stores/daq-store";

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const path = usePathname();
  const faults = useDaqStore((s) => s.activeFaults);
  const faultBy = (href: string) => {
    const codes = faults.map((f) => f.code);
    switch (href) {
      case "/thermal":
        return codes.some((c) => c.startsWith("THERM"));
      case "/can":
        return codes.some((c) => c.startsWith("CAN"));
      case "/ethernet":
        return codes.includes("ETH_BURST");
      case "/diagnostics":
        return codes.some((c) => ["HOST_STALL", "PSRAM_HIGH", "DATA_LOSS", "USB_LINK_LOST", "FAN_FAULT", "INTERNAL_TEMP_WARNING", "INTERNAL_TEMP_CRITICAL", "SAFE_SHUTDOWN"].includes(c));
      default:
        return false;
    }
  };
  return (
    <nav aria-label="Main navigation" className={cn("flex shrink-0 flex-col border-r border-border bg-panel transition-[width] duration-150", collapsed ? "w-12" : "w-52")}>
      <ul className="flex flex-1 flex-col gap-px overflow-y-auto p-1.5">
        {NAV.map((item) => {
          const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
          const Icon = item.icon;
          const link = (
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-8 items-center gap-2.5 rounded-[3px] px-2 text-[12.5px] text-muted transition-colors hover:bg-panel-3 hover:text-text",
                active && "bg-accent-soft text-accent-strong hover:bg-accent-soft hover:text-accent-strong",
              )}
            >
              {active && <span className="absolute left-0 top-1.5 h-5 w-[2px] rounded bg-accent" aria-hidden />}
              <Icon className="size-4 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {faultBy(item.href) && <span className={cn("size-1.5 rounded-full bg-warn", collapsed ? "absolute right-1 top-1" : "ml-auto")} aria-label="has active warnings" />}
            </Link>
          );
          return <li key={item.href}>{collapsed ? <Tip content={item.label} side="right">{link}</Tip> : link}</li>;
        })}
      </ul>
      <div className="border-t border-border p-1.5">
        <button
          type="button"
          onClick={onToggle}
          className="flex h-7 w-full items-center gap-2 rounded-[3px] px-2 text-[11.5px] text-muted hover:bg-panel-3 hover:text-text"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          {!collapsed && <span>Collapse</span>}
        </button>
        {!collapsed && <p className="px-2 pt-1 text-[10px] leading-tight text-faint">Frontend v1.0 · MockDataProvider</p>}
      </div>
    </nav>
  );
}
