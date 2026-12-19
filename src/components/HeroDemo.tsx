import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Shield, Cpu, Zap, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";

interface Vuln {
  id: string;
  label: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM";
  file: string;
  line: number;
  category: "SECURITY" | "LOGIC" | "STYLE";
  code: string;
  highlight: (line: string, index: number) => boolean;
  description: string;
  agents: { name: string; tier: string; verdict: string; icon: typeof Cpu }[];
}

/**
 * Static, illustrative examples for the landing page. These are NOT live AI
 * results and are labelled as such in the UI.
 */
const VULNS: Vuln[] = [
  {
    id: "sql",
    label: "SQL Injection",
    severity: "CRITICAL",
    file: "src/api/users.ts",
    line: 42,
    category: "SECURITY",
    code: `const query = \`
  SELECT * FROM users
  WHERE id = '\${userId}'
\`;`,
    highlight: (line) => line.includes("SELECT") || line.includes("${"),
    description:
      "Illustrative example: unvalidated user input is concatenated into a SQL string instead of using a parameterized query.",
    agents: [
      { name: "Security_Auditor", tier: "Security", verdict: "Unparameterized query built from request input. Use a parameterized query.", icon: Shield },
      { name: "Logic_Reasoner", tier: "Correctness", verdict: "Input flows into the database layer without validation.", icon: Zap },
      { name: "Performance_Reviewer", tier: "Performance", verdict: "No performance issue specific to this line.", icon: Cpu },
    ],
  },
  {
    id: "reentrancy",
    label: "Reentrancy Bug",
    severity: "HIGH",
    file: "src/contracts/withdraw.sol",
    line: 87,
    category: "LOGIC",
    code: `function withdraw(amount) {
  const balance = balances[msg.sender];
  // external call before state update!
  payable(msg.sender).call{value: amount}("");
  balances[msg.sender] -= amount;
}`,
    highlight: (line) => line.includes("call{value") || line.includes("external call"),
    description:
      "Illustrative example: an external call happens before the balance is updated, which allows re-entry.",
    agents: [
      { name: "Logic_Reasoner", tier: "Correctness", verdict: "State is updated after the external call. Update balances before transferring value.", icon: Zap },
      { name: "Security_Auditor", tier: "Security", verdict: "Checks-effects-interactions pattern is violated. Add a reentrancy guard.", icon: Shield },
      { name: "Performance_Reviewer", tier: "Performance", verdict: "No performance concern in this snippet.", icon: Cpu },
    ],
  },
  {
    id: "unused",
    label: "Unused Variable",
    severity: "MEDIUM",
    file: "src/utils/format.ts",
    line: 12,
    category: "STYLE",
    code: `const cachedResult = await fetch(url);
const data = await response.json();
return data.filter((item) => item.active);`,
    highlight: (line) => line.includes("cachedResult"),
    description:
      "Variable 'cachedResult' is assigned the fetch response but is never read. The next line calls response.json() directly, so the variable can be removed or used.",
    agents: [
      { name: "Logic_Reasoner", tier: "Correctness", verdict: "No behavioral change. The assignment is dead code.", icon: Zap },
      { name: "Performance_Reviewer", tier: "Performance", verdict: "No measurable impact. Remove the dead assignment for clarity.", icon: Cpu },
      { name: "Security_Auditor", tier: "Security", verdict: "No security risk. This is a code hygiene issue.", icon: Shield },
    ],
  },
];

function SeverityIcon({ severity }: { severity: string }) {
  if (severity === "CRITICAL") return <XCircle className="size-3.5" />;
  if (severity === "HIGH") return <AlertTriangle className="size-3.5" />;
  return <CheckCircle2 className="size-3.5" />;
}

export function HeroDemo() {
  const [active, setActive] = useState(0);
  const vuln = VULNS[active];

  const severityColors: Record<string, string> = {
    CRITICAL: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/25",
    HIGH: "bg-orange-500/10 text-orange-700 dark:text-orange-400 border-orange-500/25",
    MEDIUM: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25",
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="relative"
    >
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <div className="flex gap-1.5">
              <div className="size-2.5 rounded-full bg-muted-foreground/25" />
              <div className="size-2.5 rounded-full bg-muted-foreground/25" />
              <div className="size-2.5 rounded-full bg-muted-foreground/25" />
            </div>
            <span className="ml-2 text-[11px] font-medium text-muted-foreground">
              Illustrative example — not generated by a live review
            </span>
          </div>
        </div>

        <div className="flex gap-1.5 border-b border-border bg-muted/10 px-4 py-2.5" role="tablist" aria-label="Illustrative examples">
          {VULNS.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active === index}
              onClick={() => setActive(index)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                active === index
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="grid divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <div className="p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="truncate font-mono text-xs text-muted-foreground">
                {vuln.file}:{vuln.line}
              </span>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${severityColors[vuln.severity]}`}
              >
                <SeverityIcon severity={vuln.severity} />
                {vuln.severity}
              </span>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-[12.5px] leading-6">
              <code>
                {vuln.code.split("\n").map((line, index) => (
                  <div key={index} className="flex">
                    <span className="mr-4 w-6 select-none text-right text-muted-foreground/40">
                      {vuln.line + index}
                    </span>
                    <span className={vuln.highlight(line, index) ? "text-red-600 dark:text-red-400" : ""}>
                      {line}
                    </span>
                  </div>
                ))}
              </code>
            </pre>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{vuln.description}</p>
          </div>

          <div className="p-4 sm:p-5">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
              Illustrative agent notes
            </p>
            <div className="space-y-2.5">
              <AnimatePresence mode="wait">
                {vuln.agents.map((agent, index) => (
                  <motion.div
                    key={`${vuln.id}-${agent.name}`}
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -8 }}
                    transition={{ delay: index * 0.06, duration: 0.2 }}
                    className="rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <div className="mb-1.5 flex items-center gap-2">
                      <div className="flex size-6 items-center justify-center rounded-md bg-muted text-muted-foreground">
                        <agent.icon className="size-3" />
                      </div>
                      <span className="text-xs font-semibold">{agent.name}</span>
                      <span className="text-[10px] text-muted-foreground">{agent.tier}</span>
                    </div>
                    <p className="pl-8 text-xs leading-relaxed text-muted-foreground">{agent.verdict}</p>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            <div className="mt-3 rounded-lg border border-border bg-muted/30 p-3">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                Illustrative output shape
              </p>
              <pre className="overflow-x-auto font-mono text-[11px] leading-5 text-muted-foreground">
{`{
  "severity": "${vuln.severity}",
  "category": "${vuln.category}",
  "filePath": "${vuln.file}",
  "lineNumber": ${vuln.line},
  "evidence": { "verified": true }
}`}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
