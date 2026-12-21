"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

// A solid disc in the status colour with a plain glyph, so the status reads at a glance and is not a faint outline. The warning disc is yellow with a
// dark glyph, because white on yellow is unreadable. Glyphs are drawn here (stroke 2.4, round ends) rather than taken from an icon set.
const GLYPHS = {
  success: <path d="M3.2 6.4 5.1 8.3 8.9 3.9" />,
  info: <path d="M6 5.4v3.2M6 3.4v.01" />,
  warning: <path d="M6 3.2v3.1M6 8.6v.01" />,
  error: <path d="M3.9 3.9l4.2 4.2M8.1 3.9 3.9 8.1" />,
};
const TONE = { success: "bg-success text-white", info: "bg-foreground text-background", warning: "bg-warning text-foreground", error: "bg-danger text-white" };
function StatusIcon({ kind }: { kind: keyof typeof GLYPHS }) {
  return (
    <span className={`grid size-5 place-items-center rounded-full ${TONE[kind]}`}>
      <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {GLYPHS[kind]}
      </svg>
    </span>
  );
}

// The toast area (shadcn's Sonner toast), drawn with the app's tokens. Bottom right, so it never
// covers the top bar. Only the icon carries the status colour. Messages are short and the detail goes in the description.
// It uses the app's own font (Plus Jakarta Sans, not Sonner's built-in system font) and the page's type sizes: 16 px title, 14 px detail.
// The close button is a plain cross inside the corner, not Sonner's floating round badge.
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      position="bottom-right"
      closeButton
      className="toaster group"
      icons={{
        success: <StatusIcon kind="success" />,
        info: <StatusIcon kind="info" />,
        warning: <StatusIcon kind="warning" />,
        error: <StatusIcon kind="error" />,
        loading: (
          <span className="block size-5 animate-spin rounded-full border-[2.5px] border-muted border-t-primary" aria-hidden />
        ),
      }}
      style={
        {
          fontFamily: "var(--font-sans), system-ui, sans-serif",
          "--width": "26rem",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "!items-start !gap-3 !px-5 !py-4 !shadow-lg",
          title: "!text-base !font-semibold !leading-snug",
          description: "!mt-0.5 !text-sm !leading-snug !text-muted-foreground",
          icon: "!mt-0.5 !size-5",
          closeButton:
            "!left-auto !right-2 !top-2 !size-6 !translate-x-0 !translate-y-0 !rounded-md !border-0 !bg-transparent !text-muted-foreground !shadow-none hover:!bg-muted hover:!text-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
