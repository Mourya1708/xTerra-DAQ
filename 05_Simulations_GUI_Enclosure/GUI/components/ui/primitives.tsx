"use client";
/**
 * shadcn/ui-style primitives (vendored, adapted to the instrument theme).
 * Built on Radix UI for accessible behaviour; styled with Tailwind tokens.
 */
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/* ------------------------------- Button ------------------------------- */

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] border text-[12px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 select-none [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-border-strong bg-panel-3 text-text hover:bg-panel-2 hover:border-accent/60",
        primary: "border-accent/70 bg-accent-soft text-accent-strong hover:bg-accent/25",
        ghost: "border-transparent bg-transparent text-muted hover:text-text hover:bg-panel-3",
        danger: "border-crit/60 bg-crit-soft text-crit hover:bg-crit/25",
        ok: "border-ok/60 bg-ok-soft text-ok hover:bg-ok/25",
        warn: "border-warn/60 bg-warn-soft text-warn hover:bg-warn/25",
      },
      size: {
        sm: "h-6 px-2",
        md: "h-7 px-2.5",
        icon: "h-7 w-7 p-0",
        iconSm: "h-6 w-6 p-0",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  active?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, active, ...props }, ref) => {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      ref={ref}
      className={cn(buttonVariants({ variant, size }), active && "border-accent bg-accent-soft text-accent-strong", className)}
      aria-pressed={active === undefined ? undefined : active}
      {...props}
    />
  );
});
Button.displayName = "Button";

/* ------------------------------- Inputs ------------------------------- */

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  ({ className, invalid, ...props }, ref) => (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        "h-7 w-full rounded-[3px] border border-border-strong bg-panel-2 px-2 text-[12px] text-text placeholder:text-faint focus:border-accent focus:outline-none disabled:opacity-50",
        props.type === "number" && "num",
        invalid && "border-crit focus:border-crit",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn("h-7 rounded-[3px] border border-border-strong bg-panel-2 px-1.5 text-[12px] text-text focus:border-accent focus:outline-none disabled:opacity-50", className)}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-[11px] font-medium uppercase tracking-wide text-muted", className)} {...props} />;
}

export function Field({ label, hint, error, children, className, htmlFor }: { label: string; hint?: string; error?: string; children: React.ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error ? <span className="text-[11px] text-crit">{error}</span> : hint ? <span className="text-[11px] text-faint">{hint}</span> : null}
    </div>
  );
}

export function Checkbox({ label, checked, onChange, disabled, id }: { label: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; id?: string }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-1.5 text-[12px]", disabled && "opacity-50")}>
      <input id={id} type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/* ------------------------------- Switch ------------------------------- */

export function Switch({ checked, onCheckedChange, disabled, label, id }: { checked: boolean; onCheckedChange: (v: boolean) => void; disabled?: boolean; label?: string; id?: string }) {
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={label}
      className="relative h-4 w-7 shrink-0 rounded-full border border-border-strong bg-panel-3 transition-colors data-[state=checked]:border-accent data-[state=checked]:bg-accent/40 disabled:opacity-40"
    >
      <SwitchPrimitive.Thumb className="block size-3 translate-x-0.5 rounded-full bg-muted transition-transform data-[state=checked]:translate-x-[13px] data-[state=checked]:bg-accent-strong" />
    </SwitchPrimitive.Root>
  );
}

/* -------------------------------- Tabs -------------------------------- */

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn("inline-flex h-7 items-center gap-0.5 rounded-[3px] border border-border bg-panel-2 p-0.5", className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "inline-flex h-full items-center gap-1 rounded-[2px] px-2.5 text-[12px] text-muted transition-colors hover:text-text data-[state=active]:bg-panel-3 data-[state=active]:text-accent-strong [&_svg]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}

export const TabsContent = TabsPrimitive.Content;

/* ------------------------------- Tooltip ------------------------------ */

export const TooltipProvider = TooltipPrimitive.Provider;

export function Tip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <TooltipPrimitive.Root delayDuration={350}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={4} className="z-50 max-w-72 rounded-[3px] border border-border-strong bg-panel-3 px-2 py-1 text-[11px] text-text shadow-lg">
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/* -------------------------------- Dialog ------------------------------- */

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ title, description, children, className }: { title: string; description?: string; children: React.ReactNode; className?: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/60" />
      <DialogPrimitive.Content
        className={cn("fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[min(560px,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-[4px] border border-border-strong bg-panel p-4 shadow-2xl", className)}
      >
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            <DialogPrimitive.Title className="text-[14px] font-semibold text-strong">{title}</DialogPrimitive.Title>
            {description ? <DialogPrimitive.Description className="mt-0.5 text-[12px] text-muted">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>}
          </div>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="iconSm" aria-label="Close">
              <X />
            </Button>
          </DialogPrimitive.Close>
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* ---------------------------- Segmented control ------------------------ */

export function Segmented<T extends string | number>({ value, onChange, options, ariaLabel, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode; title?: string }[]; ariaLabel: string; size?: "sm" | "md" }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn("inline-flex items-center rounded-[3px] border border-border bg-panel-2 p-0.5", size === "sm" ? "h-6" : "h-7")}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cn(
            "num h-full rounded-[2px] px-2 text-[11px] text-muted transition-colors hover:text-text",
            o.value === value && "bg-panel-3 text-accent-strong",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
