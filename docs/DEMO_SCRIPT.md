# Demo Script (6–8 Minutes)

1. **Login & Setup**: Open `/login`, select **Riya** (`requester`, Operations).
2. **Scenario 1 — Ambiguous Bug**:
   - Click **+ New Request**, submit: `"The collection dashboard is showing incorrect numbers."`
   - Show the agent challenging the ambiguity (asking what it should match / which day).
   - Reply: `"It should match the finance report for today."`
   - Open the **Investigation** and **Trace** tabs to show API reproduction, SQL evidence, hypothesis, patch, test run, and open PR.
   - Switch user to **Arjun** (`engineer`), open the request's **Investigation** tab, click **Approve & Merge PR**.
   - Switch back to **Riya**, click **Yes, fixed** (or **Still broken** to demonstrate `reopen`).
3. **Scenario 2 — Ambiguous Requirement**:
   - As **Riya**, submit: `"We need AI to improve agent productivity."`
   - Show the agent asking for concrete pain points, querying `sandbox.call_attempts` baselines, challenging "AI" with alternatives, and creating a structured PRD in the **PRD** tab with `unconfirmed` assumptions.
   - Switch to **Meera** (`pm`), approve the PRD in `/approvals`, then show ticket creation.
4. **Scenario 3 — Incorrect Initial Classification**:
   - As **Riya**, submit: `"The system is not allowing agents to call customers after 7 PM. Please fix this."`
   - Show logs/config/CP-12 lookup and reclassification to `config_ops` in the Classification History timeline (no code patch).
5. **Scenario 4 — Conflicting Stakeholder Requirements**:
   - Start a report export request as **Riya** (Ops): `"Report export must include full customer phone numbers and all agents can download."`
   - Switch to **Karan** (Compliance) on the same request: `"Phone numbers must be masked; only managers can download."`
   - Show the conflict card in the **PRD** tab blocking approval until **Meera** (`pm`) resolves it (`Keep A` / `Keep B` / `Save Merged Decision`), creating a new immutable PRD version.
6. **Scenario 5 — Failed Fix & Escalation**:
   - Switch to **Admin**, open `/admin`, toggle `hidden_cause_paise` ON.
   - Submit a NACH dashboard mismatch as **Riya**; show failed/exhausted attempts and the `escalate` packet in **Investigation**.
7. **Evals**: Open `/evals` to show deterministic pass rates, token usage, and cost per case.
