import { Link } from "react-router";
import { ArrowLeft, GitBranch } from "lucide-react";

export default function NotFound() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground px-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-foreground">
        <GitBranch className="size-5 text-background" strokeWidth={2.5} />
      </div>
      <p className="mt-6 text-sm font-medium text-muted-foreground">404</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Page not found</h1>
      <p className="mt-3 max-w-md text-sm text-muted-foreground">
        The page you requested does not exist or may have moved.
      </p>
      <Link
        to="/"
        className="mt-7 inline-flex items-center gap-2 rounded-lg bg-foreground px-5 py-2.5 text-sm font-medium text-background transition-opacity hover:opacity-90"
      >
        <ArrowLeft className="size-4" />
        Back to home
      </Link>
    </main>
  );
}
