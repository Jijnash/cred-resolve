import { sql } from "drizzle-orm";
import { db } from "./index";
import {
  users,
  requests,
  messages,
  knowledgeItems,
  failureInjections,
  sandboxAgents,
  sandboxAccounts,
  sandboxPayments,
  sandboxCallAttempts,
} from "./schema";

export async function seedDatabase() {
  // 1. Clean app & sandbox tables in dependency order
  await db.execute(sql`
    TRUNCATE TABLE
      app.audit_log,
      app.agent_runs,
      app.test_runs,
      app.pull_requests,
      app.patches,
      app.hypotheses,
      app.evidence,
      app.escalations,
      app.ticket_events,
      app.tickets,
      app.follow_ups,
      app.approvals,
      app.decisions,
      app.conflicts,
      app.requirements,
      app.prd_versions,
      app.prds,
      app.feedback,
      app.classification_history,
      app.facts,
      app.messages,
      app.requests,
      app.knowledge_items,
      app.failure_injections,
      app.users,
      sandbox.call_attempts,
      sandbox.payments,
      sandbox.accounts,
      sandbox.agents
    RESTART IDENTITY CASCADE;
  `);

  // 2. Seed Users
  await db.insert(users).values([
    { id: "usr_riya", name: "Riya", role: "requester", department: "Operations" },
    { id: "usr_karan", name: "Karan", role: "requester", department: "Compliance" },
    { id: "usr_arjun", name: "Arjun", role: "engineer", department: "Engineering" },
    { id: "usr_meera", name: "Meera", role: "pm", department: "Product" },
    { id: "usr_admin", name: "Admin", role: "admin", department: "Platform" },
  ]);

  // 3. Seed Failure Injections
  await db.insert(failureInjections).values([
    { key: "llm_error_once", enabled: false },
    { key: "tool_timeout_logs", enabled: false },
    { key: "db_slow", enabled: false },
    { key: "tests_always_fail", enabled: false },
    { key: "hidden_cause_paise", enabled: false },
    { key: "bad_classification", enabled: false },
  ]);

  // 4. Seed Knowledge Items (§6.3 & §6.4)
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400 * 1000);

  await db.insert(knowledgeItems).values([
    {
      id: "kn_cp12_old",
      kind: "business_rule",
      title: "Calling Window Policy (Legacy 2024)",
      body: "Collection calls to customers are allowed 09:00–18:00 IST. Superseded by CP-12.",
      source: "compliance/legacy-2024.md",
      validFrom: daysAgo(365),
      supersededBy: "kn_cp12",
    },
    {
      id: "kn_cp12",
      kind: "business_rule",
      title: "CP-12: Customer Calling Window Restriction",
      body: "Demo policy modelled on common Indian fair-practice guidance (not legal advice). CP-12: Collection calls to customers are allowed only 08:00–19:00 local time (Asia/Kolkata). Owner: Compliance. Changes require Compliance/PM approval.",
      source: "compliance/CP-12.md",
      validFrom: daysAgo(90),
      supersededBy: null,
    },
    {
      id: "kn_dialer_doc",
      kind: "product_doc",
      title: "Dialer Features & Capabilities",
      body: "The internal dialer supports power dialing, call dispositions (connected, no_answer, blocked, ptp), and team-level calling window overrides. Currently has no AI features, no call transcription, and no automated coaching.",
      source: "docs/dialer.md",
      validFrom: daysAgo(60),
      supersededBy: null,
    },
    {
      id: "kn_reports_doc",
      kind: "product_doc",
      title: "Reports & Analytics Capabilities",
      body: "Collection and agent productivity reports are currently on-screen only in the Ops Dashboard. There is no CSV/Excel export, no scheduled email delivery, and no role-based PII masking yet.",
      source: "docs/reports.md",
      validFrom: daysAgo(45),
      supersededBy: null,
    },
    {
      id: "kn_prd_leaderboard",
      kind: "prd",
      title: "PRD: Agent Leaderboard (Approved)",
      body: "Approved PRD for displaying daily collected amount and PTP conversion rate per agent on the Ops TV screen. Metrics: baseline PTP rate 14%, target 18%. Out of scope: AI coaching or automated call scoring.",
      source: "prds/agent-leaderboard.md",
      validFrom: daysAgo(30),
      supersededBy: null,
    },
    {
      id: "kn_whatsapp_bug",
      kind: "resolved_bug",
      title: "Resolved Bug: Customers not receiving WhatsApp payment reminders",
      body: "Root cause: WhatsApp template 'payment_reminder_v2' was in PENDING_APPROVAL state with the messaging provider after a copy edit. Resolution: Reverted to approved template 'payment_reminder_v1' and added pre-deploy template status check.",
      source: "requests/req_seed_wa_1",
      validFrom: daysAgo(20),
      supersededBy: null,
    },
  ]);

  // 5. Seed Historical Requests (for duplicate/recurring detection)
  await db.insert(requests).values([
    {
      id: "req_seed_wa_1",
      title: "Customers not receiving WhatsApp payment reminders",
      requesterId: "usr_riya",
      status: "resolved",
      classification: "bug",
      confidence: 0.95,
      readiness: 1,
      summary: "WhatsApp payment reminder template payment_reminder_v2 was unapproved by provider. Reverted to v1 and verified delivery.",
      recurring: false,
      createdAt: daysAgo(20),
      updatedAt: daysAgo(19),
    },
    {
      id: "req_seed_wa_2",
      title: "WhatsApp payment reminders failing again for overdue accounts",
      requesterId: "usr_riya",
      status: "resolved",
      classification: "duplicate",
      confidence: 0.92,
      readiness: 1,
      summary: "Recurring WhatsApp reminder delivery failure due to template approval mismatch. Linked to req_seed_wa_1.",
      duplicateOf: "req_seed_wa_1",
      recurring: true,
      createdAt: daysAgo(6),
      updatedAt: daysAgo(5),
    },
  ]);

  await db.insert(messages).values([
    {
      id: "msg_seed_wa_1",
      requestId: "req_seed_wa_1",
      authorType: "user",
      authorId: "usr_riya",
      content: "Customers are not receiving WhatsApp payment reminders since this morning.",
      createdAt: daysAgo(20),
    },
    {
      id: "msg_seed_wa_2",
      requestId: "req_seed_wa_2",
      authorType: "user",
      authorId: "usr_riya",
      content: "Customers are not receiving WhatsApp reminders again today.",
      createdAt: daysAgo(6),
    },
  ]);

  // 6. Seed Sandbox Agents (10 agents across Team A and Team B)
  const agentsData = [
    { id: "ag_1", name: "Aarav", team: "Team A" },
    { id: "ag_2", name: "Bhavna", team: "Team A" },
    { id: "ag_3", name: "Chetan", team: "Team A" },
    { id: "ag_4", name: "Divya", team: "Team A" },
    { id: "ag_5", name: "Eshan", team: "Team A" },
    { id: "ag_6", name: "Farah", team: "Team B" },
    { id: "ag_7", name: "Gaurav", team: "Team B" },
    { id: "ag_8", name: "Hina", team: "Team B" },
    { id: "ag_9", name: "Ishaan", team: "Team B" },
    { id: "ag_10", name: "Jaya", team: "Team B" },
  ];
  await db.insert(sandboxAgents).values(agentsData);

  // 7. Seed Sandbox Accounts (50 fake accounts)
  const accountsData = Array.from({ length: 50 }, (_, i) => ({
    id: `acc_${String(i + 1).padStart(3, "0")}`,
    customerName: `Customer ${i + 1}`,
    phone: `+9198000${String(10000 + i).slice(-5)}`,
    dpd: ((i * 7) % 90) + 5,
    outstanding: (((i % 10) + 1) * 2500),
  }));
  await db.insert(sandboxAccounts).values(accountsData);

  // 8. Seed Sandbox Payments (~200 rows across last 3 days, deterministic)
  // Anchor "today" in IST: compute today's 00:00 IST in UTC
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(now.getTime() + IST_OFFSET_MS);
  const istMidnightUtc = new Date(
    Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate(), 0, 0, 0) -
      IST_OFFSET_MS
  );

  const istTime = (dayOffset: number, hour: number, minute: number) =>
    new Date(istMidnightUtc.getTime() + dayOffset * 86400 * 1000 + (hour * 60 + minute) * 60 * 1000);

  const paymentsData: Array<typeof sandboxPayments.$inferInsert> = [];

  // Today 02:00 IST NACH autopay batch (before 05:30 IST = before UTC midnight!) -> 12 SUCCESS rows
  for (let i = 0; i < 12; i++) {
    paymentsData.push({
      accountId: accountsData[i].id,
      agentId: agentsData[i % 10].id,
      amountInr: 5000 + (i % 4) * 1500,
      status: "SUCCESS",
      channel: "NACH",
      paidAt: istTime(0, 2, 5 + i),
    });
  }

  // Today daytime (09:00 - 16:00 IST): mix of SUCCESS, REVERSED, PENDING, FAILED
  for (let i = 0; i < 58; i++) {
    const status =
      i % 11 === 0
        ? "REVERSED"
        : i % 13 === 0
          ? "PENDING"
          : i % 17 === 0
            ? "FAILED"
            : "SUCCESS";
    const channel = i % 3 === 0 ? "UPI" : i % 3 === 1 ? "CASH" : "NACH";
    paymentsData.push({
      accountId: accountsData[(i + 12) % 50].id,
      agentId: agentsData[i % 10].id,
      amountInr: 2000 + (i % 6) * 1000,
      status,
      channel,
      paidAt: istTime(0, 9 + (i % 7), (i * 7) % 55),
    });
  }

  // Yesterday & 2 days ago (~130 rows), including 23:00 IST yesterday
  for (let i = 0; i < 130; i++) {
    const dayOffset = i < 70 ? -1 : -2;
    const hour = i < 6 && dayOffset === -1 ? 23 : 9 + (i % 10);
    const status = i % 15 === 0 ? "FAILED" : i % 19 === 0 ? "REVERSED" : "SUCCESS";
    paymentsData.push({
      accountId: accountsData[i % 50].id,
      agentId: agentsData[i % 10].id,
      amountInr: 1500 + (i % 8) * 750,
      status,
      channel: i % 2 === 0 ? "UPI" : "NACH",
      paidAt: istTime(dayOffset, hour, (i * 3) % 55),
    });
  }

  await db.insert(sandboxPayments).values(paymentsData);

  // 9. Seed Sandbox Call Attempts (including blocked calls after 19:00 IST and Team B after 17:00 IST)
  const callsData: Array<typeof sandboxCallAttempts.$inferInsert> = [];
  for (let i = 0; i < 80; i++) {
    const agent = agentsData[i % 10];
    const hour = 9 + (i % 12); // 09:00 to 20:00 IST
    let outcome = "connected";
    let blockReason: string | null = null;
    let durationS = 90 + (i % 5) * 45;

    if (hour >= 19) {
      outcome = "blocked";
      blockReason = "OUTSIDE_CALLING_WINDOW";
      durationS = 0;
    } else if (agent.team === "Team B" && hour >= 17) {
      outcome = "blocked";
      blockReason = "OUTSIDE_CALLING_WINDOW";
      durationS = 0;
    } else if (i % 4 === 0) {
      outcome = "no_answer";
      durationS = 12;
    } else if (i % 5 === 0) {
      outcome = "ptp";
      durationS = 180;
    }

    callsData.push({
      agentId: agent.id,
      accountId: accountsData[i % 50].id,
      startedAt: istTime(-1, hour, (i * 5) % 55),
      durationS,
      outcome,
      blockReason,
    });
  }
  await db.insert(sandboxCallAttempts).values(callsData);
}
