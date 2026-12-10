const express = require("express");
const session = require("express-session");
const path = require("path");
const { createClient } = require("@libsql/client");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3001;

// ---------- Turso DB ----------
const db = createClient({
  url: process.env.TURSO_URL || "libsql://vyaysetu-satyendravish07-max.aws-ap-south-1.turso.io",
  authToken: process.env.TURSO_TOKEN || "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3OTY0ODE1MzgsImlkIjoiMDFhMjQ2YTQtNWYwMS03NDI5LThiOWEtOGI4Y2FlNTVmZjllIiwia2lkIjoiVkJwTkxpTk9DRlUtVnZKdVRkYkpSMG00U3h2TGxHem92S3pHc29xbkZucyIsInJpZCI6IjcxMjgzNGViLTMzYjMtNGQ5ZC1hM2JhLThhMDNiNGU1OWVhOSJ9.p6gfcB7McSmlth62BwdVtDNXrxgoVsICEFmXcYZRsjNgr3RVSH6TWMmJr6Q3F-T8MUqNpzgAH2ke6HQNAG6FCg"
});

// helper: run query, return rows array
async function q(sql, args = []) {
  const r = await db.execute({ sql, args });
  return r.rows;
}
// helper: run query, return first row or null
async function q1(sql, args = []) {
  const rows = await q(sql, args);
  return rows[0] || null;
}
// helper: run insert/update/delete, return lastInsertRowid
async function run(sql, args = []) {
  const r = await db.execute({ sql, args });
  return r.lastInsertRowid;
}

function hash(pw) {
  return crypto.createHash("sha256").update(pw).digest("hex");
}

// ---------- schema + seed ----------
async function initDb() {
  await db.executeMultiple(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'Viewer',
  modules TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS masters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  code TEXT,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  module TEXT NOT NULL,
  fy TEXT, company TEXT, indent_ref TEXT, item_no TEXT,
  date TEXT NOT NULL, description TEXT, reason TEXT,
  qty REAL, amount REAL, budget_head TEXT, department TEXT,
  subdepartment TEXT, location TEXT, vendor TEXT,
  po_no TEXT, po_date TEXT, remarks TEXT, keyword TEXT,
  status TEXT NOT NULL DEFAULT 'Draft',
  created_by TEXT, created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT, action TEXT, detail TEXT,
  at TEXT DEFAULT (datetime('now'))
);
  `);

  const seed = await q1("SELECT COUNT(*) c FROM users");
  if (!seed || Number(seed.c) === 0) {
    await run("INSERT INTO users (username,password_hash,full_name,role,modules) VALUES (?,?,?,?,?)",
      ["admin", hash("admin123"), "Super Admin", "Super Admin", JSON.stringify(["CAPEX","OPEX","STORE","REPAIR"])]);
    const masters = {
      "FY": [["2026-27","FY 2026-27"]],
      "Company": [["IE","Indian Express"],["IEL","Indian Express Ltd"]],
      "Type": [["CAPEX","CAPEX"],["OPEX","OPEX"],["STORE","Store"],["REPAIR","Repair"]],
      "Budget Head": [["BH01","Machinery"],["BH02","Consumables"],["BH03","Repairs & Maint."],["BH04","IT & Admin"]],
      "Department": [["D01","Finance"],["D02","Production"],["D03","Stores"],["D04","IT"]],
      "Subdepartment": [["S01","Accounts"],["S02","Plant"]],
      "Location": [["L01","Head Office"],["L02","Plant 1"],["L03","Branch"]],
      "Vendor": [["V01","ABC Traders"],["V02","XYZ Services"]],
      "Item": [["IT01","Spare Part A"],["IT02","Laptop"]],
    };
    for (const [type, rows] of Object.entries(masters))
      for (const [code, name] of rows)
        await run("INSERT INTO masters (type,code,name) VALUES (?,?,?)", [type, code, name]);
    await run("INSERT INTO audit_logs (username,action,detail) VALUES (?,?,?)", ["system","seed","Initial seed data created"]);
    console.log("Database seeded.");
  }
}

// ---------- middleware ----------
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || "vyaysetu-secret-change-me",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));

function auth(req, res, next) {
  if (req.session.user) return next();
  res.status(401).json({ error: "Not logged in" });
}
function can(user, mod) {
  if (user.role === "Super Admin") return true;
  return (user.modules || []).includes(mod);
}
async function audit(username, action, detail) {
  await run("INSERT INTO audit_logs (username,action,detail) VALUES (?,?,?)", [username, action, detail]).catch(()=>{});
}

// ---------- auth ----------
app.post("/api/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    const u = await q1("SELECT * FROM users WHERE username=? AND active=1", [username]);
    if (!u || u.password_hash !== hash(password))
      return res.status(401).json({ error: "Invalid username or password" });
    req.session.user = {
      id: Number(u.id), username: u.username, full_name: u.full_name,
      role: u.role, modules: JSON.parse(u.modules)
    };
    await audit(u.username, "login", "signed in");
    res.json({ ok: true, user: req.session.user });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.post("/api/logout", async (req, res) => {
  await audit(req.session.user?.username, "logout", "signed out");
  req.session.destroy(() => res.json({ ok: true }));
});
app.get("/api/me", (req, res) => res.json(req.session.user || null));

// ---------- numbering ----------
async function nextRef(module, fy) {
  const prefix = { CAPEX: "CAP", OPEX: "OPE", STORE: "STR", REPAIR: "REP" }[module] || "GEN";
  const year = (fy || "2026").split("-")[0];
  const row = await q1("SELECT COUNT(*) c FROM transactions WHERE module=? AND indent_ref LIKE ?",
    [module, `${prefix}-${year}-%`]);
  return `${prefix}-${year}-${String(Number(row.c) + 1).padStart(6, "0")}`;
}

// ---------- transactions ----------
app.get("/api/transactions", auth, async (req, res) => {
  try {
    const { module, date, q: qStr, status } = req.query;
    let sql = "SELECT * FROM transactions WHERE 1=1";
    const args = [];
    if (module && module !== "ALL") { sql += " AND module=?"; args.push(module); }
    if (date) { sql += " AND date=?"; args.push(date); }
    if (status && status !== "ALL") { sql += " AND status=?"; args.push(status); }
    if (qStr) {
      sql += " AND (description LIKE ? OR indent_ref LIKE ? OR keyword LIKE ? OR vendor LIKE ? OR department LIKE ?)";
      const like = `%${qStr}%`;
      args.push(like, like, like, like, like);
    }
    const u = req.session.user;
    if (u.role !== "Super Admin" && u.modules.length) {
      sql += ` AND module IN (${u.modules.map(() => "?").join(",")})`;
      args.push(...u.modules);
    }
    sql += " ORDER BY date DESC, id DESC LIMIT 1000";
    res.json(await q(sql, args));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/transactions", auth, async (req, res) => {
  try {
    const t = req.body;
    if (!can(req.session.user, t.module))
      return res.status(403).json({ error: `No access to ${t.module}` });
    if (!t.date || !t.description)
      return res.status(400).json({ error: "Date and Description are required" });
    const fyRow = await q1("SELECT name FROM masters WHERE type='FY' AND active=1 ORDER BY id DESC LIMIT 1");
    const fy = t.fy || fyRow?.name || "2026-27";
    const ref = await nextRef(t.module, fy);
    const dateCount = await q1("SELECT COUNT(*) c FROM transactions WHERE date=?", [t.date]);
    const itemNo = `${ref}/${Number(dateCount.c) + 1}`;
    const id = await run(`INSERT INTO transactions
      (module,fy,company,indent_ref,item_no,date,description,reason,qty,amount,budget_head,department,subdepartment,location,vendor,po_no,po_date,remarks,keyword,status,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [t.module, fy, t.company||"", ref, itemNo, t.date, t.description, t.reason||"",
       t.qty||0, t.amount||0, t.budget_head||"", t.department||"", t.subdepartment||"",
       t.location||"", t.vendor||"", t.po_no||"", t.po_date||"", t.remarks||"",
       t.keyword||"", t.status||"Draft", req.session.user.username]);
    await audit(req.session.user.username, "create", `${t.module} ${ref}`);
    res.json({ ok: true, id: Number(id), ref });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put("/api/transactions/:id", auth, async (req, res) => {
  try {
    const t = await q1("SELECT * FROM transactions WHERE id=?", [req.params.id]);
    if (!t) return res.status(404).json({ error: "Not found" });
    if (!can(req.session.user, t.module)) return res.status(403).json({ error: "No access" });
    if (t.status === "Approved") return res.status(400).json({ error: "Approved records are read-only" });
    const b = req.body;
    const fields = ["fy","company","date","description","reason","qty","amount","budget_head","department","subdepartment","location","vendor","po_no","po_date","remarks","keyword"];
    const sets = [], args = [];
    for (const f of fields) if (b[f] !== undefined) { sets.push(`${f}=?`); args.push(b[f]); }
    if (sets.length) {
      sets.push("updated_at = datetime('now')");
      args.push(req.params.id);
      await run(`UPDATE transactions SET ${sets.join(",")} WHERE id=?`, args);
      await audit(req.session.user.username, "edit", `${t.module} ${t.indent_ref}`);
    }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/transactions/:id/status", auth, async (req, res) => {
  try {
    const t = await q1("SELECT * FROM transactions WHERE id=?", [req.params.id]);
    if (!t) return res.status(404).json({ error: "Not found" });
    const to = req.body.status;
    const u = req.session.user;
    const isOwner = t.created_by === u.username;
    const isApprover = u.role === "Super Admin" || u.role === "Approver";
    const allowed = {
      "Submitted": isOwner && ["Draft","Returned","Rejected"].includes(t.status),
      "Approved": isApprover && t.status === "Submitted",
      "Rejected": isApprover && t.status === "Submitted",
      "Returned": isApprover && t.status === "Submitted",
    };
    if (!allowed[to]) return res.status(403).json({ error: "Not allowed for this status change" });
    await run("UPDATE transactions SET status=? WHERE id=?", [to, req.params.id]);
    await audit(u.username, `status:${to}`, `${t.module} ${t.indent_ref}`);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete("/api/transactions/:id", auth, async (req, res) => {
  try {
    const t = await q1("SELECT * FROM transactions WHERE id=?", [req.params.id]);
    if (!t) return res.status(404).json({ error: "Not found" });
    const u = req.session.user;
    if (u.role !== "Super Admin" && t.created_by !== u.username)
      return res.status(403).json({ error: "Only owner or Super Admin can delete" });
    if (t.status === "Approved") return res.status(400).json({ error: "Approved records cannot be deleted" });
    await run("DELETE FROM transactions WHERE id=?", [req.params.id]);
    await audit(u.username, "delete", `${t.module} ${t.indent_ref}`);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- users ----------
app.get("/api/users", auth, async (req, res) => {
  if (req.session.user.role !== "Super Admin") return res.status(403).json({ error: "Super Admin only" });
  res.json(await q("SELECT id,username,full_name,role,modules,active FROM users"));
});
app.post("/api/users", auth, async (req, res) => {
  if (req.session.user.role !== "Super Admin") return res.status(403).json({ error: "Super Admin only" });
  const { username, password, full_name, role, modules } = req.body;
  if (!username || !password) return res.status(400).json({ error: "username and password required" });
  try {
    await run("INSERT INTO users (username,password_hash,full_name,role,modules) VALUES (?,?,?,?,?)",
      [username, hash(password), full_name||username, role||"Viewer", JSON.stringify(modules||[])]);
    await audit(req.session.user.username, "user:create", username);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: "Username already exists" }); }
});
app.put("/api/users/:id", auth, async (req, res) => {
  if (req.session.user.role !== "Super Admin") return res.status(403).json({ error: "Super Admin only" });
  const b = req.body;
  const sets = [], args = [];
  if (b.full_name !== undefined) { sets.push("full_name=?"); args.push(b.full_name); }
  if (b.role !== undefined) { sets.push("role=?"); args.push(b.role); }
  if (b.modules !== undefined) { sets.push("modules=?"); args.push(JSON.stringify(b.modules)); }
  if (b.active !== undefined) { sets.push("active=?"); args.push(b.active); }
  if (b.password) { sets.push("password_hash=?"); args.push(hash(b.password)); }
  if (!sets.length) return res.json({ ok: true });
  args.push(req.params.id);
  await run(`UPDATE users SET ${sets.join(",")} WHERE id=?`, args);
  await audit(req.session.user.username, "user:edit", `id ${req.params.id}`);
  res.json({ ok: true });
});
app.delete("/api/users/:id", auth, async (req, res) => {
  if (req.session.user.role !== "Super Admin") return res.status(403).json({ error: "Super Admin only" });
  if (Number(req.params.id) === req.session.user.id) return res.status(400).json({ error: "Cannot delete yourself" });
  await run("DELETE FROM users WHERE id=?", [req.params.id]);
  await audit(req.session.user.username, "user:delete", `id ${req.params.id}`);
  res.json({ ok: true });
});

// ---------- masters ----------
app.get("/api/masters", auth, async (req, res) => {
  res.json(await q("SELECT * FROM masters WHERE active=1 ORDER BY type, name"));
});
app.post("/api/masters", auth, async (req, res) => {
  if (req.session.user.role !== "Super Admin") return res.status(403).json({ error: "Super Admin only" });
  const { type, code, name } = req.body;
  if (!type || !name) return res.status(400).json({ error: "type and name required" });
  await run("INSERT INTO masters (type,code,name) VALUES (?,?,?)", [type, code||"", name]);
  await audit(req.session.user.username, "master:create", `${type}: ${name}`);
  res.json({ ok: true });
});
app.put("/api/masters/:id", auth, async (req, res) => {
  if (req.session.user.role !== "Super Admin") return res.status(403).json({ error: "Super Admin only" });
  await run("UPDATE masters SET active=0 WHERE id=?", [req.params.id]);
  await audit(req.session.user.username, "master:deactivate", `id ${req.params.id}`);
  res.json({ ok: true });
});

// ---------- dashboard ----------
app.get("/api/dashboard", auth, async (req, res) => {
  try {
    const u = req.session.user;
    let mf = "", args = [];
    if (u.role !== "Super Admin" && u.modules.length) {
      mf = ` AND module IN (${u.modules.map(()=>"?").join(",")})`;
      args.push(...u.modules);
    }

    // FY / Period / Company / Module filters
    const { fy, period, company, moduleFilter } = req.query;
    let df = "";
    if (fy) { df += " AND fy=?"; args.push(fy); }
    if (company) { df += " AND company=?"; args.push(company); }
    if (moduleFilter) { df += " AND module=?"; args.push(moduleFilter); }
    if (period) {
      if (period.startsWith("Q")) {
        const qMonths = { Q1:["04","05","06"], Q2:["07","08","09"], Q3:["10","11","12"], Q4:["01","02","03"] }[period];
        df += ` AND substr(date,6,2) IN (${qMonths.map(()=>"?").join(",")})`;
        args.push(...qMonths);
      } else if (period.length === 2) {
        df += " AND substr(date,6,2)=?"; args.push(period);
      }
    }
    const filter = `WHERE 1=1${mf}${df}`;

    const totals = await q(`SELECT module, COUNT(*) cnt, SUM(amount) total FROM transactions ${filter} GROUP BY module`, args);
    const pending = await q1(`SELECT COUNT(*) c FROM transactions WHERE status='Submitted'${mf}${df}`, args);
    const today = new Date().toISOString().slice(0,10);
    const todays = await q1(`SELECT COUNT(*) c FROM transactions WHERE date=?${mf}${df}`, [today,...args]);
    const monthly = await q(`SELECT substr(date,1,7) m, module, SUM(amount) total FROM transactions ${filter} GROUP BY m, module ORDER BY m`, args);
    const byDept = await q(`SELECT department, SUM(amount) total FROM transactions ${filter} GROUP BY department ORDER BY total DESC LIMIT 10`, args);
    const byBudget = await q(`SELECT budget_head, SUM(amount) total FROM transactions ${filter} GROUP BY budget_head ORDER BY total DESC LIMIT 10`, args);
    // return rows when any filter is applied
    const hasFilter = fy || period || company || moduleFilter;
    const rows = hasFilter ? await q(`SELECT * FROM transactions ${filter} ORDER BY date DESC, id DESC LIMIT 500`, args) : [];
    res.json({ totals, pending: Number(pending?.c||0), todays: Number(todays?.c||0), monthly, byDept, byBudget, rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get("/api/reports/pending", auth, async (req, res) => {
  res.json(await q("SELECT * FROM transactions WHERE status='Submitted' ORDER BY date DESC"));
});

app.get("/api/audit", auth, async (req, res) => {
  if (req.session.user.role !== "Super Admin") return res.status(403).json({ error: "Super Admin only" });
  res.json(await q("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500"));
});

app.get("/api/export", auth, async (req, res) => {
  try {
    const u = req.session.user;
    let sql = "SELECT * FROM transactions WHERE 1=1";
    const args = [];
    if (u.role !== "Super Admin" && u.modules.length) {
      sql += ` AND module IN (${u.modules.map(()=>"?").join(",")})`;
      args.push(...u.modules);
    }
    if (req.query.module && req.query.module !== "ALL") { sql += " AND module=?"; args.push(req.query.module); }
    const rows = await q(sql, args);
    const head = "FY,Company,Type/Cat.,Indent,Item No.,Date,Description,Reason for Req.,Qty,Indent (Amt),Budget Head,Department,Subdepartment,Location,PO No.,PO Date,Remarks,Keyword,Status,Created By,Created At";
    const lines = [head];
    for (const r of rows) {
      lines.push([
        r.fy, r.company, r.module, r.indent_ref, r.item_no, r.date,
        r.description, r.reason, r.qty, r.amount, r.budget_head,
        r.department, r.subdepartment, r.location, r.po_no, r.po_date,
        r.remarks, r.keyword, r.status, r.created_by, r.created_at
      ].map(v=>`"${String(v??"").replace(/"/g,'""')}"`).join(","));
    }
    res.setHeader("Content-Type","text/csv; charset=utf-8");
    res.setHeader("Content-Disposition","attachment; filename=vyaysetu_register.csv");
    res.send("\uFEFF"+lines.join("\n"));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- start ----------
initDb().then(() => {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VyaySetu running at:`);
    console.log(`  Local:   http://localhost:${PORT}`);
    console.log(`  Network: http://172.16.26.145:${PORT}`);
    console.log(`  DB:      Turso cloud`);
  });
}).catch(e => { console.error("DB init failed:", e.message); process.exit(1); });
