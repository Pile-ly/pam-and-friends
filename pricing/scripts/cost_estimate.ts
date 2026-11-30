// Pilely cost calculator: what an app costs to run, worked out by code
// rather than in your head (unit prices like $0.00000133 are easy to get
// wrong by a factor of 1,000).
//
// Its prices are the ones on https://pam.pilely.app/pricing, /pricing/traffic
// and /pricing/service_cost, and change with them: download it again each
// time you estimate.
//
//   curl -sL https://pam.pilely.app/pricing/scripts/cost_estimate.ts -o .pilely/cost_estimate.ts
//   node .pilely/cost_estimate.ts <input.json>
//   node .pilely/cost_estimate.ts --example
//
// It prints the cost of one visit, part by part; the cost per month at each
// size; what runs on its own; storage against the free 1 GB; how long a
// balance lasts; and how many visits one $10 pack covers.
//
// `--example` runs the public blog from the pricing pages: it must print
// about $0.000022 a visit and about 460,000 visits per $10. Compare your
// app's visits per $10 with the "What $10 covers" table on /pricing: an app
// far off from one like it means a count is wrong.
//
// Input, a JSON file. Every field is optional; a missing count is 0; KB is
// 1,024 bytes.
//
//   {
//     "access": "public",            // or "private": protected or private app;
//                                    // missing: priced as private
//     "visit": {                     // one usual visit, from app_plan and the code
//       "shells": 1, "shell_kb": 3,  // page shells our servers answer
//       "app_files": 4,              // files the first page loads
//       "downloads": 3,              // uploaded-file links shown (each photo shown)
//       "server_answers": 0, "server_answer_kb": 2,
//       "db_calls": 1, "db_read_units": 0.5, "db_write_units": 0, "db_response_kb": 5,
//       "file_uploads": 0, "download_calls": 0,
//       "db_v3_lookups": 0,         // @simple_db_v3: database lookups the service
//                                   // makes (an ordinary record call makes none)
//       "db_v3_response_kb": 0,     // @simple_db_v3: what its calls send back
//       "db_v3_file_uploads": 0,    // @simple_db_v3 upload/start calls; its file
//                                   // links shown go in "downloads"
//       "email_calls": 0, "emails": 0,
//       "group_calls": 0,
//       "env_calls": 0, "env_response_kb": 0,
//       "workspace_calls": 0,       // @simple_workspace database calls
//       "workspace_response_kb": 0
//     },
//     "visits_per_month": [50, 500, 5000],
//     "monthly": { "servers": 0, "build_minutes": 0, "log_gb": 0,
//                  "flow_log_gb": 0 },  // servers' share of the server
//                                       // network's traffic record (flow log)
//     "storage": { "files_gb": 0, "server_program_gb": 0,
//                  "sqlite_gb": 0,      // @simple_db_v3: the app's database file
//                  "records": 0,        // @simple_db records
//                  "record_bytes": 100,
//                  "record_sorts": 1,   // sorts on the records' tables, 0 to 3
//                                       // (missing: 1, creation order, the
//                                       // default); average them across tables
//                  "settings_gb": 0, "group_members": 0 },
//     "balance_usd": 5               // the account's balance now
//   }
//
// An unknown field, or a count that is not a number of 0 or more, is
// refused (exit code 2) rather than counted as 0.
//
// @simple_db units as /pricing/service_cost says: a small write is about 1
// write unit plus 1 per sort of its table (about 2 with only creation order);
// a read of a few small records about half a read unit.

import { readFileSync } from "node:fs";

const PRICES = {
  response_fee: 0.00000133,        // each response our servers send
  bytes_per_gb: 0.30,              // response bytes, per GB
  app_file_public: 0.00000024,     // each file of a public website app
  app_file_private: 0.0000012,     // each file of a protected or private website app
  download_link: 0.0000048,        // each uploaded-file download link
  db_call: 0.00000267,             // each @simple_db call
  db_read_unit: 0.00000052,
  db_write_unit: 0.0000026,
  upload_fee: 0.0000174,           // each file upload, plus its upload/start call
  download_call: 0.0000077,        // a @simple_db download call with its one link
  db_v3_lookup: 0.00000133,        // each database lookup @simple_db_v3 makes; no per-call fee
  email_call: 0.00000267,
  email_recipient: 0.00133,
  group_call: 0.00000267,
  env_call: 0.00000133,
  workspace_db_call: 0.00000133,   // each database call @simple_workspace makes
  server_hour: 0.0073,
  build_minute: 0.0049,
  log_gb: 0.71,
  flow_log_gb: 0.70,               // a server's share of the server flow log, per GB
};
const STORAGE = {                  // pilely GB per GB kept
  files: 0.43,
  server_program: 0.66,
  sqlite: 6.0,                     // a @simple_db_v3 database file
  records: 2.86,                   // applied to (1 + sorts) x (record size + 100 bytes)
  settings: 7.1,
  group_member_kb: 2.1,            // pilely KB per member
  free_gb: 1,
};
const KB = 1024, GB = 1024 ** 3, HOURS_PER_MONTH = 730;

type Visit = Partial<Record<
  | "shells" | "shell_kb" | "app_files" | "downloads" | "server_answers" | "server_answer_kb"
  | "db_calls" | "db_read_units" | "db_write_units" | "db_response_kb" | "file_uploads"
  | "download_calls" | "db_v3_lookups" | "db_v3_response_kb" | "db_v3_file_uploads"
  | "email_calls" | "emails" | "group_calls" | "env_calls"
  | "env_response_kb" | "workspace_calls" | "workspace_response_kb",
  number
>>;
type Monthly = { servers?: number; build_minutes?: number; log_gb?: number; flow_log_gb?: number };
type Storage = {
  files_gb?: number; server_program_gb?: number; sqlite_gb?: number; records?: number; record_bytes?: number;
  record_sorts?: number; settings_gb?: number; group_members?: number;
};
type Input = {
  access?: "public" | "private";
  visit?: Visit;
  visits_per_month?: number[];
  monthly?: Monthly;
  storage?: Storage;
  balance_usd?: number;
};

const VISIT_KEYS = [
  "shells", "shell_kb", "app_files", "downloads", "server_answers", "server_answer_kb",
  "db_calls", "db_read_units", "db_write_units", "db_response_kb", "file_uploads",
  "download_calls", "db_v3_lookups", "db_v3_response_kb", "db_v3_file_uploads",
  "email_calls", "emails", "group_calls", "env_calls",
  "env_response_kb", "workspace_calls", "workspace_response_kb",
];
const MONTHLY_KEYS = ["servers", "build_minutes", "log_gb", "flow_log_gb"];
const STORAGE_KEYS = [
  "files_gb", "server_program_gb", "sqlite_gb", "records", "record_bytes", "record_sorts", "settings_gb",
  "group_members",
];
const INPUT_KEYS = ["access", "visit", "visits_per_month", "monthly", "storage", "balance_usd"];

// Refuse what would silently skew the estimate: an unknown field (a typo
// counts as 0), a count that is not a number, or one below 0.
function check(input: Input): string[] {
  const problems: string[] = [];
  const counts = (where: string, obj: unknown, keys: string[]) => {
    if (obj === undefined) return;
    if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
      problems.push(`${where} must be an object`);
      return;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (!keys.includes(k)) problems.push(`${where}.${k} is not a known field (known: ${keys.join(", ")})`);
      else if (typeof v !== "number" || !Number.isFinite(v) || v < 0) problems.push(`${where}.${k} must be a number of 0 or more`);
    }
  };
  for (const k of Object.keys(input)) {
    if (!INPUT_KEYS.includes(k)) problems.push(`${k} is not a known field (known: ${INPUT_KEYS.join(", ")})`);
  }
  if (input.access !== undefined && input.access !== "public" && input.access !== "private") {
    problems.push(`access must be "public" or "private"`);
  }
  counts("visit", input.visit, VISIT_KEYS);
  counts("monthly", input.monthly, MONTHLY_KEYS);
  counts("storage", input.storage, STORAGE_KEYS);
  const sorts = input.storage?.record_sorts;
  if (typeof sorts === "number" && sorts > 3) problems.push("storage.record_sorts must be 0 to 3");
  if (input.visits_per_month !== undefined
    && (!Array.isArray(input.visits_per_month)
      || input.visits_per_month.some((v) => typeof v !== "number" || !Number.isFinite(v) || v < 0))) {
    problems.push("visits_per_month must be a list of numbers of 0 or more");
  }
  if (input.balance_usd !== undefined && (typeof input.balance_usd !== "number" || !Number.isFinite(input.balance_usd))) {
    problems.push("balance_usd must be a number");
  }
  return problems;
}

const EXAMPLE: Input = {
  access: "public",
  visit: { shells: 1, shell_kb: 3, app_files: 4, downloads: 3, db_calls: 1, db_read_units: 0.5, db_response_kb: 5 },
  visits_per_month: [10000],
  storage: { files_gb: 6 / 1024, records: 1, record_bytes: 1000, record_sorts: 1 },
};

function visitCost(v: Visit, access: "public" | "private") {
  const n = (k: keyof Visit): number => Number(v[k] || 0);
  const bytes = (kb: number): number => (kb * KB) / GB * PRICES.bytes_per_gb;
  const parts: Record<string, number> = {
    "page shells": n("shells") * (PRICES.response_fee + bytes(n("shell_kb"))),
    "app files": n("app_files") * (access === "public" ? PRICES.app_file_public : PRICES.app_file_private),
    "file download links": n("downloads") * PRICES.download_link,
    "server answers": n("server_answers") * (PRICES.response_fee + bytes(n("server_answer_kb"))),
    "database": n("db_calls") * PRICES.db_call + n("db_read_units") * PRICES.db_read_unit
      + n("db_write_units") * PRICES.db_write_unit + bytes(n("db_response_kb")),
    "file uploads": n("file_uploads") * (PRICES.db_call + PRICES.upload_fee),
    "download calls": n("download_calls") * PRICES.download_call,
    "database (v3)": n("db_v3_lookups") * PRICES.db_v3_lookup + bytes(n("db_v3_response_kb")),
    "file uploads (v3)": n("db_v3_file_uploads") * PRICES.upload_fee,
    "email": n("email_calls") * PRICES.email_call + n("emails") * PRICES.email_recipient,
    "groups": n("group_calls") * PRICES.group_call,
    "server settings": n("env_calls") * PRICES.env_call + bytes(n("env_response_kb")),
    "workspace": n("workspace_calls") * PRICES.workspace_db_call + bytes(n("workspace_response_kb")),
  };
  return { parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
}

function monthlyFixed(m: Monthly = {}): number {
  return (m.servers || 0) * HOURS_PER_MONTH * PRICES.server_hour
    + (m.build_minutes || 0) * PRICES.build_minute + (m.log_gb || 0) * PRICES.log_gb
    + (m.flow_log_gb || 0) * PRICES.flow_log_gb;
}

function storagePilelyGb(s: Storage = {}): number {
  return (s.files_gb || 0) * STORAGE.files
    + (s.server_program_gb || 0) * STORAGE.server_program
    + (s.sqlite_gb || 0) * STORAGE.sqlite
    + ((s.records || 0) * (1 + (s.record_sorts ?? 1)) * ((s.record_bytes || 100) + 100) / GB) * STORAGE.records
    + (s.settings_gb || 0) * STORAGE.settings
    + ((s.group_members || 0) * STORAGE.group_member_kb * KB) / GB;
}

const usd = (x: number): string => (x === 0 ? "$0" : x >= 0.01 ? "$" + x.toFixed(2) : "$" + x.toFixed(1 - Math.floor(Math.log10(x))));
const count = (x: number): string => Math.round(x).toLocaleString("en-US");

function run(input: Input): void {
  const problems = check(input);
  if (problems.length > 0) {
    for (const p of problems) console.error(`input: ${p}`);
    process.exit(2);
  }
  const access = input.access === "public" ? "public" : "private";
  if (input.access === undefined) console.log(`(no "access" given: priced as a private app, the dearer of the two)`);
  const { parts, total } = visitCost(input.visit || {}, access);
  const fixed = monthlyFixed(input.monthly);
  console.log(`One visit (${access} app): ${usd(total)}`);
  for (const [k, x] of Object.entries(parts)) if (x > 0) console.log(`  ${k}: ${usd(x)}`);
  if (total > 0) console.log(`$10 covers about ${count(10 / total)} visits (before anything that runs on its own)`);
  else console.log("A visit costs nothing as given: check the visit's counts");
  console.log(`Runs on its own: ${usd(fixed)} a month`);
  for (const visits of input.visits_per_month || [50, 500, 5000]) {
    const month = visits * total + fixed;
    const left = input.balance_usd != null && month > 0 ? `; a $${input.balance_usd} balance lasts about ${(input.balance_usd / month).toFixed(1)} months` : "";
    console.log(`${count(visits)} visits a month: ${usd(month)} a month${left}`);
  }
  const pgb = storagePilelyGb(input.storage);
  const shown = pgb === 0 ? "0" : pgb >= 0.01 ? pgb.toFixed(2) : pgb.toPrecision(2);
  console.log(`Storage: ${shown} pilely GB of the free ${STORAGE.free_gb} GB (${(100 * pgb / STORAGE.free_gb).toPrecision(2)}%)`);
}

const arg = process.argv[2];
if (arg === "--example") run(EXAMPLE);
else if (arg) run(JSON.parse(readFileSync(arg, "utf8")) as Input);
else console.log("usage: node cost_estimate.ts <input.json> | --example");
