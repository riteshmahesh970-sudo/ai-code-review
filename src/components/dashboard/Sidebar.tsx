import { GitBranch, GitCompare, BookOpen, LayoutList, LogOut, Menu, X } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

export type DashboardView = "reviews" | "compare" | "assistant";

const NAV: Array<{ id: DashboardView; label: string; icon: typeof LayoutList; hint: string }> = [
  { id: "reviews", label: "Reviews", icon: LayoutList, hint: "Run and inspect reviews" },
  { id: "compare", label: "Compare", icon: GitCompare, hint: "Compare two reviews" },
  { id: "assistant", label: "Docs Assistant", icon: BookOpen, hint: "Ask indexed documentation" },
];

type SidebarProps = {
  view: DashboardView;
  onSelectView: (view: DashboardView) => void;
  userLabel: string;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
};

function SidebarContent({ view, onSelectView, userLabel, onSignOut }: Omit<SidebarProps, "mobileOpen" | "onCloseMobile">) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-4 py-4">
        <div className="flex size-8 items-center justify-center rounded-lg bg-foreground">
          <GitBranch className="size-4 text-background" strokeWidth={2.5} />
        </div>
        <div className="leading-tight">
          <p className="text-sm font-semibold tracking-tight">Auditflow</p>
          <p className="text-[10px] text-muted-foreground">AI code review</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-2 py-2" aria-label="Main navigation">
        {NAV.map((item) => {
          const active = view === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              aria-current={active ? "page" : undefined}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                active
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              }`}
              title={item.hint}
            >
              <Icon className="size-4" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-border p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="truncate text-xs text-muted-foreground" title={userLabel}>
            {userLabel}
          </span>
          <ThemeToggle />
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <LogOut className="size-4" />
          Sign out
        </button>
      </div>
    </div>
  );
}

export function Sidebar(props: SidebarProps) {
  const { mobileOpen, onCloseMobile } = props;
  return (
    <>
      <aside className="hidden w-60 shrink-0 border-r border-border bg-sidebar md:block">
        <div className="sticky top-0 h-screen">
          <SidebarContent {...props} />
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Close navigation"
            onClick={onCloseMobile}
          />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-border bg-sidebar shadow-xl">
            <div className="flex justify-end p-2">
              <button
                type="button"
                onClick={onCloseMobile}
                className="rounded-lg p-2 text-muted-foreground hover:bg-muted"
                aria-label="Close navigation"
              >
                <X className="size-4" />
              </button>
            </div>
            <SidebarContent {...props} />
          </aside>
        </div>
      )}
    </>
  );
}

export function MobileMenuButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center justify-center rounded-lg border border-border p-2 text-muted-foreground md:hidden"
      aria-label="Open navigation"
    >
      <Menu className="size-4" />
    </button>
  );
}
