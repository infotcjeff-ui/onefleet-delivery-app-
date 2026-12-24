# execute-now

*Use when* the operator says an agent is slow, stuck, looping, overthinking,
"花太多時間", "太低效率", "別糾纏", or otherwise demands immediate execution.

This command is the anti-deadloop protocol. It overrides the agent's tendency
to survey, script, retry, or re-check when the task is already concrete.

---

## 0. One sentence

> Read the named file, identify the exact broken line, make the smallest correct edit, run one targeted check, then stop.

Fast means *few decisions*, not fewer fixes. Do not trade correctness for speed.

---

## 1. Hard budgets

| Activity | Limit |
|---|---|
| Discovery | Named files only, plus one directly referenced file if needed |
| Explanation before action | Max 2 sentences |
| Edit attempts | One correct edit; a second only with new code evidence |
| Verification | One targeted check on the edited file (ReadLints / one specific lint command) |
| Whole-program checks | Forbidden unless the operator asks or a real build is failing |
| Browser tools | Forbidden unless explicitly permitted this turn |

---

## 2. Immediate workflow

text
1. Read the exact file and error line.
2. Name the cause in one sentence.
3. Fix the exact cause with StrReplace/Edit.
4. Grep/Read once only if you need to confirm no sibling of the same bug exists.
5. Run one targeted check.
6. Deliver: cause, change, verified, not verified.

Do not create scripts to inspect what Read/Grep already shows.

Do not run repeated broad scans after a targeted check passes.

Do not "clean up" adjacent code unless your edit created the mess.

---

## 3. Failure rule

If the first edit does not fix the reported error:

1. Stop.
2. Re-read the exact failing lines.
3. State what new evidence changes the diagnosis.
4. Make one corrected edit.

If the second edit also fails, stop and report the verbatim error. Do not try a
third guess.

---

## 4. Bulk edit rule

When many similar strings need changing:

- Build one explicit key/value map.
- Apply it in one pass.
- Run one validation.

Never perform a long sequence of tiny replacements followed by repeated checks.

---

## 5. String safety rule

When writing code through shell/PowerShell:

- Never embed \\n, \\t, or shell escape sequences into source code.
- Use the editor tools (Write, StrReplace, Edit) for source edits.
- After bulk shell edits, grep once for literal escape artifacts before validating.

This rule exists after literal \\n sequences caused a Turbopack build failure
in AnalyticsChartsClient.tsx.

---

## 6. Delivery format

Keep it short:

1. *Cause:* one sentence.
2. *Changed:* what is different now.
3. *Verified:* exact check run and result.
4. *Not verified:* anything intentionally left to the operator.
