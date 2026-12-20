import { motion } from "framer-motion";
import { useAuth } from "@/hooks/use-auth";
import { useNavigate } from "react-router";
import { ThemeToggle } from "@/components/ThemeToggle";
import { HeroDemo } from "@/components/HeroDemo";
import {
  Shield,
  Cpu,
  Zap,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  GitBranch,
  Braces,
  Eye,
  Lock,
  Sparkles,
  ChevronRight,
  BookOpen,
  FileCheck2,
} from "lucide-react";

const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  visible: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      delay: i * 0.05,
      duration: 0.4,
      ease: [0.22, 1, 0.36, 1] as [number, number, number, number],
    },
  }),
};

const agents = [
  {
    name: "Security_Auditor",
    tier: "Security",
    description:
      "Checks authentication and authorization logic, injection risks, secret exposure, unsafe input handling and trust boundaries.",
    icon: Shield,
  },
  {
    name: "Logic_Reasoner",
    tier: "Correctness",
    description:
      "Looks for edge cases, state management mistakes, concurrency problems, error-handling gaps and likely runtime bugs.",
    icon: Zap,
  },
  {
    name: "Performance_Reviewer",
    tier: "Performance",
    description:
      "Reviews algorithmic complexity, unnecessary work, I/O patterns, memory growth, caching and scalability risks.",
    icon: Cpu,
  },
  {
    name: "Review_Synthesizer",
    tier: "Synthesis",
    description:
      "Merges specialist findings, removes duplicates, and produces the summary and confidence score. Evidence is verified deterministically after synthesis.",
    icon: FileCheck2,
  },
];

const steps = [
  { label: "Paste a public GitHub repository URL", icon: Braces },
  { label: "The loader samples up to 18 eligible files and records coverage", icon: FileCheck2 },
  { label: "Three specialist agents review the snapshot in parallel", icon: Cpu },
  { label: "The synthesizer merges findings; Zod and evidence checks filter output", icon: Shield },
  { label: "Results stream live to the dashboard and export as JSON or PDF", icon: CheckCircle2 },
];

const stats = [
  { value: "3 + 1", label: "Specialist agents + synthesizer" },
  { value: "18", label: "Maximum files sampled per review" },
  { value: "Zod", label: "Validated model output" },
  { value: "RAG", label: "Documentation assistant with citations" },
];

const outputExample = `{
  "repository": "https://github.com/owner/repository",
  "verdict": "INCOMPLETE_REVIEW",
  "coverage": {
    "eligibleFiles": 120,
    "selectedFiles": 18,
    "processedFiles": 18,
    "partial": true
  },
  "executionMetadata": {
    "tokensConsumed": 14820,
    "latencyMs": 3240,
    "agentsInvoked": [
      "Security_Auditor",
      "Logic_Reasoner",
      "Performance_Reviewer",
      "Review_Synthesizer"
    ],
    "cacheHit": false
  },
  "findings": [
    {
      "findingId": "SECURITY-src/api/auth.ts-42",
      "severity": "HIGH",
      "category": "SECURITY",
      "filePath": "src/api/auth.ts",
      "lineNumber": 42,
      "description": "…",
      "suggestedFix": "…",
      "evidence": { "verified": true, "lineStart": 40, "lineEnd": 44 }
    }
  ]
}`;

export default function Landing() {
  const { isAuthenticated, configured } = useAuth();
  const navigate = useNavigate();

  const handleCta = () => {
    if (isAuthenticated) navigate("/dashboard");
    else navigate("/auth?returnTo=/dashboard");
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <nav className="sticky top-0 z-50 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5 lg:px-8">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-foreground">
              <GitBranch className="size-4 text-background" strokeWidth={2.5} />
            </div>
            <span className="text-sm font-semibold tracking-tight">Auditflow</span>
          </div>
          <div className="flex items-center gap-3">
            <a href="#architecture" className="hidden text-sm text-muted-foreground transition-colors hover:text-foreground sm:block">
              How it works
            </a>
            <a href="#assistant" className="hidden text-sm text-muted-foreground transition-colors hover:text-foreground sm:block">
              Docs assistant
            </a>
            <ThemeToggle />
            <button
              type="button"
              onClick={handleCta}
              className="rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
              Open app
            </button>
          </div>
        </div>
      </nav>

      {!configured && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-5 py-2.5 text-center text-xs text-amber-800 dark:text-amber-300">
          Backend is not configured. The interface is visible, but sign-in and reviews
          are disabled until <code className="font-mono">VITE_CONVEX_URL</code> is set in{" "}
          <code className="font-mono">.env.local</code>.
        </div>
      )}

      <section className="relative mx-auto max-w-6xl px-5 pb-16 pt-16 lg:px-8 lg:pb-24 lg:pt-24">
        <div className="pointer-events-none absolute inset-0 dot-grid opacity-30" aria-hidden="true" />
        <motion.div initial="hidden" animate="visible" className="relative max-w-3xl">
          <motion.div
            variants={fadeUp}
            custom={0}
            className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1"
          >
            <Sparkles className="size-3.5 text-muted-foreground" />
            <span className="text-xs font-medium text-muted-foreground">Multi-agent AI code review</span>
          </motion.div>

          <motion.h1
            variants={fadeUp}
            custom={1}
            className="text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl"
          >
            Multi-agent code review
            <br />
            <span className="text-muted-foreground">with checked evidence.</span>
          </motion.h1>

          <motion.p
            variants={fadeUp}
            custom={2}
            className="mt-6 max-w-2xl text-[15px] leading-relaxed text-muted-foreground"
          >
            Security, logic and performance agents review a sample of up to 18 supported files in parallel.
            A synthesis pass removes duplicates, and each finding is verified against the repository snapshot.
            Coverage is reported explicitly, so a partial review is never shown as a complete approval.
          </motion.p>

          <motion.div variants={fadeUp} custom={3} className="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={handleCta}
              className="group inline-flex items-center gap-2 rounded-lg bg-foreground px-5 py-2.5 text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
              Start a review
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </button>
            <a href="#architecture" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
              See how it works
              <ChevronRight className="size-3.5" />
            </a>
          </motion.div>
        </motion.div>

        <motion.dl
          initial="hidden"
          animate="visible"
          className="relative mt-14 grid grid-cols-2 gap-6 sm:grid-cols-4"
        >
          {stats.map((stat, index) => (
            <motion.div key={stat.label} variants={fadeUp} custom={index + 2}>
              <dt className="text-2xl font-semibold tracking-tight">{stat.value}</dt>
              <dd className="mt-1 text-xs text-muted-foreground">{stat.label}</dd>
            </motion.div>
          ))}
        </motion.dl>

        <div className="relative mt-14">
          <HeroDemo />
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 lg:px-8">
        <div className="border-t border-border" />
      </div>

      <section id="architecture" className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-24">
        <motion.div initial="hidden" whileInView="visible" viewport={{ once: true, amount: 0.2 }}>
          <motion.div variants={fadeUp} custom={0} className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1">
            <Eye className="size-3.5 text-muted-foreground" />
            <span className="text-xs font-medium text-muted-foreground">Agent architecture</span>
          </motion.div>
          <motion.h2 variants={fadeUp} custom={1} className="text-3xl font-bold tracking-tight lg:text-4xl">
            Three specialists. One synthesizer.
          </motion.h2>
          <motion.p variants={fadeUp} custom={2} className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
            Each agent receives the same numbered snapshot and reviews it from a separate perspective.
            Agent runs, status, duration and token counts are recorded live in Convex.
          </motion.p>
        </motion.div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {agents.map((agent) => (
            <div key={agent.name} className="rounded-xl border border-border bg-card p-5">
              <div className="mb-4 inline-flex size-9 items-center justify-center rounded-lg border border-border bg-muted">
                <agent.icon className="size-4" />
              </div>
              <h3 className="text-sm font-semibold tracking-tight">{agent.name}</h3>
              <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">{agent.tier}</p>
              <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{agent.description}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 lg:px-8">
        <div className="border-t border-border" />
      </div>

      <section className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-24">
        <div className="mb-10 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1">
          <Lock className="size-3.5 text-muted-foreground" />
          <span className="text-xs font-medium text-muted-foreground">Pipeline</span>
        </div>
        <h2 className="text-3xl font-bold tracking-tight lg:text-4xl">From URL to verified report.</h2>

        <ol className="mt-10 space-y-0">
          {steps.map((step, index) => (
            <li key={step.label} className="flex items-center gap-4 border-b border-border/70 py-4 last:border-0">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground">
                <step.icon className="size-4" />
              </div>
              <span className="font-mono text-xs text-muted-foreground/60">{String(index + 1).padStart(2, "0")}</span>
              <span className="text-sm">{step.label}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="mx-auto max-w-6xl px-5 lg:px-8">
        <div className="border-t border-border" />
      </div>

      <section id="assistant" className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-24">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1">
          <BookOpen className="size-3.5 text-muted-foreground" />
          <span className="text-xs font-medium text-muted-foreground">Documentation assistant</span>
        </div>
        <h2 className="text-3xl font-bold tracking-tight lg:text-4xl">Ask your project documentation.</h2>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          Index README, architecture and docs markdown from a repository. Documents are chunked, embedded and searched by vector similarity.
          Answers include source citations, and questions are declined when the documentation does not contain the answer.
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {[
            { title: "Chunk & embed", text: "Markdown is split on headings and paragraphs, then embedded with Gemini into a 768-dimension vector index." },
            { title: "Retrieve & cite", text: "Answers reference exact source paths and chunk indexes. Citations are checked against retrieved chunks." },
            { title: "Decline honestly", text: "If retrieval or citation checks fail, the assistant declines instead of guessing." },
          ].map((item) => (
            <div key={item.title} className="rounded-xl border border-border bg-card p-5">
              <h3 className="text-sm font-semibold">{item.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 lg:px-8">
        <div className="border-t border-border" />
      </div>

      <section className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-24">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1">
          <Braces className="size-3.5 text-muted-foreground" />
          <span className="text-xs font-medium text-muted-foreground">Output</span>
        </div>
        <h2 className="text-3xl font-bold tracking-tight lg:text-4xl">Structured JSON, validated end to end.</h2>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          Model responses use Gemini structured output and are validated with Zod. Findings that reference missing files or lines are rejected.
          Illustrative shape of an exported review:
        </p>
        <div className="mt-8 overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
            <div className="flex gap-1.5">
              <div className="size-2.5 rounded-full bg-muted-foreground/25" />
              <div className="size-2.5 rounded-full bg-muted-foreground/25" />
              <div className="size-2.5 rounded-full bg-muted-foreground/25" />
            </div>
            <span className="ml-2 font-mono text-xs text-muted-foreground">review_export.json</span>
          </div>
          <pre className="overflow-x-auto p-5 font-mono text-xs leading-6 text-muted-foreground">{outputExample}</pre>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 lg:px-8">
        <div className="border-t border-border" />
      </div>

      <section className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-24">
        <h2 className="text-center text-2xl font-bold tracking-tight lg:text-3xl">Coverage-aware verdicts.</h2>
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-4" />
              <p className="text-sm font-semibold">APPROVED</p>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">All eligible files were processed and no high-severity findings were produced.</p>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="size-4" />
              <p className="text-sm font-semibold">CHANGES REQUESTED</p>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">High or medium-severity findings need attention.</p>
          </div>
          <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4">
            <div className="flex items-center gap-2 text-red-700 dark:text-red-400">
              <XCircle className="size-4" />
              <p className="text-sm font-semibold">CRITICAL BLOCKER</p>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">At least one critical finding needs immediate action.</p>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="size-4" />
              <p className="text-sm font-semibold">INCOMPLETE REVIEW</p>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">The sample was partial or no supported files were found. Not an approval.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-16 lg:px-8 lg:pb-24">
        <div className="rounded-2xl border border-border bg-card p-8 text-center sm:p-12">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">Review your codebase with evidence.</h2>
          <p className="mx-auto mt-3 max-w-lg text-sm text-muted-foreground">
            Paste a repository URL, follow real agent progress, and export a report that states exactly what was and was not reviewed.
          </p>
          <button
            type="button"
            onClick={handleCta}
            className="group mt-7 inline-flex items-center gap-2 rounded-lg bg-foreground px-6 py-3 text-sm font-medium text-background transition-opacity hover:opacity-90"
          >
            Get started
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
      </section>

      <footer className="border-t border-border bg-card/40">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-5 lg:px-8">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-md bg-foreground">
              <GitBranch className="size-3 text-background" strokeWidth={2.5} />
            </div>
            <p className="text-xs text-muted-foreground">Auditflow — AI-assisted code review</p>
          </div>
          <p className="text-xs text-muted-foreground/70">Findings are AI-assisted and must be verified by a developer.</p>
        </div>
      </footer>
    </div>
  );
}
