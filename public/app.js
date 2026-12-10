(function () {
  "use strict";
  const $ = sel => document.querySelector(sel);
  const app = $("#app");
  let user = null;
  let masters = [];
  let cache = { module: "ALL", q: "", date: "" };

  const fmt = n => Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const today = () => new Date().toISOString().slice(0, 10);

  async function api(path, opts = {}) {
    if (opts.body && typeof opts.body === "object" && !(opts.body instanceof FormData)) {
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  }

  function toast(msg, isErr) {
    const t = document.createElement("div");
    t.className = "toast";
    if (isErr) t.style.background = "var(--bad)";
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add("show"));
    setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 3200);
  }

  function masterList(type) {
    return masters.filter(m => m.type === type);
  }
  function masterSelect(name, type, current) {
    const opts = masterList(type).map(m =>
      `<option value="${esc(m.name)}" ${m.name === current ? "selected" : ""}>${esc(m.name)}</option>`).join("");
    return `<select name="${name}"><option value="">— select ${type} —</option>${opts}</select>`;
  }
  function esc(s) { return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  // ---------- login ----------
  function renderLogin() {
    app.innerHTML = `
    <div class="login-wrap">
      <div class="login-left">
        <div class="logo"><img src="vyaysetu-logo.jpeg" alt="व्यय सेतु — Smart Expense Manager"></div>
        <p>CAPEX · OPEX · STORE · REPAIR</p>
      </div>
      <div class="login-right">
        <h2>Welcome Back</h2>
        <div class="sub">Sign in to your workspace</div>
        <form id="loginForm">
          <div class="field"><label>Username</label>
            <input name="username" autocomplete="username" required></div>
          <div class="field"><label>Password</label>
            <input name="password" type="password" autocomplete="current-password" required></div>
          <div class="login-err" id="loginErr"></div>
          <button class="btn-primary" type="submit">Sign In</button>
        </form>
        <p class="muted" style="margin-top:22px;font-size:12px;text-align:center">
          Default: <code>admin</code> / <code>admin123</code>
        </p>
      </div>
    </div>`;
    $("#loginForm").addEventListener("submit", async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const r = await api("/api/login", { method: "POST", body: { username: fd.get("username"), password: fd.get("password") } });
        user = r.user;
        await loadMasters();
        renderShell();
      } catch (err) {
        $("#loginErr").textContent = err.message;
      }
    });
  }

  async function loadMasters() {
    masters = await api("/api/masters");
  }

  // ---------- shell ----------
  const NAV = [
    ["Dashboard", "⌂"], ["CAPEX", "◈"], ["OPEX", "◉"], ["STORE", "▣"],
    ["REPAIR", "⌁"], ["Approvals", "✓"], ["Reports", "▤"], ["Masters", "⚙"], ["Users", "♙"], ["Audit", "☰"]
  ];

  function can(mod) { return user.role === "Super Admin" || (user.modules || []).includes(mod); }
  function navVisible(item) {
    if (["CAPEX", "OPEX", "STORE", "REPAIR"].includes(item)) return can(item);
    if (["Masters", "Users", "Audit"].includes(item)) return user.role === "Super Admin";
    return true;
  }

  let page = "Dashboard";

  function renderShell() {
    const navHtml = NAV.filter(n => navVisible(n[0])).map(n =>
      `<div class="nav-item ${n[0] === page ? "active" : ""}" data-page="${n[0]}"><span>${n[1]}</span> ${n[0]}</div>`).join("");
    app.innerHTML = `
    <div class="shell">
      <div class="sidebar" id="sidebar">
        <div class="brand"><div class="brand-badge"><img src="vyaysetu-logo.jpeg" alt="logo"></div><b>VyaySetu</b></div>
        ${navHtml}
        <div class="spacer"></div>
        <div class="userbox">
          <b>${esc(user.full_name || user.username)}</b>
          <span class="role-chip">${esc(user.role)}</span><br>
          <a href="#" id="logout">Sign out</a>
        </div>
      </div>
      <div class="main">
        <button class="menu-btn btn-sm" id="menuBtn">☰ Menu</button>
        <div id="page"></div>
      </div>
    </div>`;
    document.querySelectorAll(".nav-item").forEach(el =>
      el.addEventListener("click", () => { page = el.dataset.page; renderShell(); }));
    $("#logout").addEventListener("click", async e => {
      e.preventDefault();
      await api("/api/logout", { method: "POST" });
      user = null;
      renderLogin();
    });
    const mb = $("#menuBtn");
    if (mb) mb.addEventListener("click", () => $("#sidebar").classList.toggle("open"));
    renderPage();
  }

  function pageHead(title, sub, actions = "") {
    return `<div class="page-head"><div><h1>${title}</h1><div class="sub">${sub}</div></div>
      <div class="toolbar">${actions}</div></div>`;
  }

  // ---------- dashboard ----------
  async function renderDashboard() {
    // build filter options from masters
    const fyList = masters.filter(m => m.type === "FY").map(m => m.name);
    const compList = masters.filter(m => m.type === "Company").map(m => m.name);

    $("#page").innerHTML = `
      ${pageHead("Dashboard", "Overview of your expenditure and operations")}
      <div class="card" style="margin-bottom:16px">
        <div class="filterbar" id="dashFilters">
          <select id="dFY"><option value="">All FY</option>${fyList.map(f=>`<option>${esc(f)}</option>`).join("")}</select>
          <select id="dPeriod">
            <option value="">Full Year</option>
            <option value="Q1">Q1 (Apr–Jun)</option>
            <option value="Q2">Q2 (Jul–Sep)</option>
            <option value="Q3">Q3 (Oct–Dec)</option>
            <option value="Q4">Q4 (Jan–Mar)</option>
            <option value="01">January</option><option value="02">February</option>
            <option value="03">March</option><option value="04">April</option>
            <option value="05">May</option><option value="06">June</option>
            <option value="07">July</option><option value="08">August</option>
            <option value="09">September</option><option value="10">October</option>
            <option value="11">November</option><option value="12">December</option>
          </select>
          <select id="dCompany"><option value="">All Companies</option>${compList.map(c=>`<option>${esc(c)}</option>`).join("")}</select>
          <select id="dModule">
            <option value="">All Modules</option>
            ${["CAPEX","OPEX","STORE","REPAIR"].filter(can).map(m=>`<option>${m}</option>`).join("")}
          </select>
          <button class="btn-primary btn-sm" id="dApply" style="width:auto">Apply</button>
          <button class="btn-ghost btn-sm" id="dReset">Reset</button>
        </div>
      </div>
      <div id="dashContent"><div class="empty">Loading…</div></div>`;

    async function loadDash() {
      const fy = $("#dFY").value;
      const period = $("#dPeriod").value;
      const company = $("#dCompany").value;
      const module = $("#dModule").value;
      const params = new URLSearchParams();
      if (fy) params.set("fy", fy);
      if (period) params.set("period", period);
      if (company) params.set("company", company);
      if (module) params.set("moduleFilter", module);
      const d = await api("/api/dashboard?" + params.toString());
      const tot = {};
      d.totals.forEach(t => tot[t.module] = t);
      const all = ["CAPEX", "OPEX", "STORE", "REPAIR"].filter(can);
      const maxD = Math.max(1, ...d.byDept.map(x => x.total));
      const maxB = Math.max(1, ...d.byBudget.map(x => x.total));
      const filterLabel = [fy, period, company, module].filter(Boolean).join(" · ") || "All data";
      $("#dashContent").innerHTML = `
        <div class="grid kpi">
          ${all.map(m => `<div class="card kpi mod"><div class="val">₹ ${fmt(tot[m]?.total)}</div>
            <div class="lbl">${m} · ${tot[m]?.cnt || 0} entries</div></div>`).join("")}
          <div class="card kpi"><div class="val">${d.pending}</div><div class="lbl">Pending approvals</div></div>
          <div class="card kpi"><div class="val">${d.todays}</div><div class="lbl">Entries today</div></div>
        </div>
        <p class="muted" style="margin-bottom:12px;font-size:13px">Showing: <b>${esc(filterLabel)}</b></p>
        <div class="grid" style="grid-template-columns:1fr 1fr">
          <div class="card"><h3>Spend by Department</h3>
            ${d.byDept.length ? d.byDept.map(x => `<div class="bar-row"><span>${esc(x.department||"—")}</span>
              <div class="bar-track"><div class="bar-fill" style="width:${(x.total/maxD*100).toFixed(1)}%"></div></div>
              <span>₹ ${fmt(x.total)}</span></div>`).join("") : `<div class="empty">No data</div>`}
          </div>
          <div class="card"><h3>Spend by Budget Head</h3>
            ${d.byBudget.length ? d.byBudget.map(x => `<div class="bar-row"><span>${esc(x.budget_head||"—")}</span>
              <div class="bar-track"><div class="bar-fill" style="width:${(x.total/maxB*100).toFixed(1)}%;background:var(--gold)"></div></div>
              <span>₹ ${fmt(x.total)}</span></div>`).join("") : `<div class="empty">No data</div>`}
          </div>
        </div>
        ${d.rows && d.rows.length ? `
        <div class="card" id="txCard"><h3>Filtered Transactions <span class="muted" style="font-weight:400;font-size:13px">(${d.rows.length} records · ₹ ${fmt(d.rows.reduce((s,r)=>s+Number(r.amount||0),0))})</span></h3>
          <div id="txTable"></div>
          <div class="pager" id="txPager"></div>
        </div>` : ""}`;

      // paging
      if (d.rows && d.rows.length) {
        const PAGE = 20;
        let pg = 1;
        const pages = () => Math.ceil(d.rows.length / PAGE);
        function drawPage() {
          const start = (pg - 1) * PAGE;
          const slice = d.rows.slice(start, start + PAGE);
          document.getElementById("txTable").innerHTML = `<table><thead><tr>
            <th>Module</th><th>Indent</th><th>Date</th><th>Description</th>
            <th>Dept</th><th>Budget Head</th><th>Qty</th><th>Amount</th><th>Status</th>
          </tr></thead><tbody>${slice.map(r=>`<tr>
            <td><b>${esc(r.module)}</b></td><td>${esc(r.indent_ref)}</td><td>${esc(r.date)}</td>
            <td>${esc(r.description)}</td><td>${esc(r.department||"—")}</td>
            <td>${esc(r.budget_head||"—")}</td><td>${fmt(r.qty)}</td>
            <td>₹ ${fmt(r.amount)}</td><td><span class="status ${r.status}">${r.status}</span></td>
          </tr>`).join("")}</tbody></table>`;
          document.getElementById("txPager").innerHTML = `
            <button class="btn-ghost btn-sm" id="pgPrev" ${pg===1?"disabled":""}>← Prev</button>
            <span style="font-size:13px;padding:0 14px">Page <b>${pg}</b> of ${pages()} &nbsp;·&nbsp; ${start+1}–${Math.min(start+PAGE,d.rows.length)} of ${d.rows.length} rows</span>
            <button class="btn-ghost btn-sm" id="pgNext" ${pg===pages()?"disabled":""}>Next →</button>`;
          document.getElementById("pgPrev")?.addEventListener("click",()=>{pg--;drawPage();document.getElementById("txCard")?.scrollIntoView({behavior:"smooth"});});
          document.getElementById("pgNext")?.addEventListener("click",()=>{pg++;drawPage();document.getElementById("txCard")?.scrollIntoView({behavior:"smooth"});});
        }
        drawPage();
      }
    }

    loadDash();
    $("#dApply").addEventListener("click", loadDash);
    $("#dReset").addEventListener("click", () => {
      $("#dFY").value = ""; $("#dPeriod").value = ""; $("#dCompany").value = ""; $("#dModule").value = "";
      loadDash();
    });
  }

  // ---------- transaction module pages ----------
  async function renderModule(mod) {
    const list = await api(`/api/transactions?module=${mod}`);
    $("#page").innerHTML = `
      ${pageHead(mod, `${mod} register — create, submit and track entries`,
        `<button class="btn-primary btn-sm" id="newBtn" style="width:auto">+ New ${mod} Entry</button>
         <a class="btn-ghost btn-sm" style="text-decoration:none;display:inline-flex;align-items:center"
            href="/api/export?module=${mod}" download>⭳ Export Excel</a>`)}
      <div class="card">
        <div class="filterbar">
          <input id="fq" placeholder="Search description / ref / keyword…" value="${esc(cache.q)}">
          <input id="fdate" type="date" value="${cache.date}">
          <select id="fstatus">
            <option value="ALL">All status</option>
            ${["Draft","Submitted","Approved","Rejected","Returned"].map(s =>
              `<option ${cache.status === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
          <button class="btn-ghost btn-sm" id="fgo">Filter</button>
        </div>
        <div id="tlist"></div>
      </div>
      <div id="formSlot"></div>`;
    $("#fgo").addEventListener("click", () => {
      cache.q = $("#fq").value; cache.date = $("#fdate").value; cache.status = $("#fstatus").value;
      applyFilters(mod, list);
    });
    $("#newBtn").addEventListener("click", () => entryForm(mod));
    applyFilters(mod, list);
  }

  async function applyFilters(mod, list) {
    const rows = list.filter(r =>
      (!cache.status || cache.status === "ALL" || r.status === cache.status) &&
      (!cache.date || r.date === cache.date) &&
      (!cache.q || (r.description + r.indent_ref + r.keyword + r.vendor).toLowerCase().includes(cache.q.toLowerCase())));
    const sum = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
    const el = $("#tlist");
    if (!rows.length) { el.innerHTML = `<div class="empty">No ${mod} entries yet</div>`; return; }
    el.innerHTML = `
      <p class="muted" style="margin-bottom:10px">${rows.length} entries · total ₹ ${fmt(sum)}</p>
      <table><thead><tr>
        <th>Indent</th><th>Date</th><th>Description</th><th>Qty</th><th>Amount</th>
        <th>Dept</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td><b>${esc(r.indent_ref)}</b><br><span class="muted">${esc(r.item_no)}</span></td>
        <td>${esc(r.date)}</td>
        <td>${esc(r.description)}${r.remarks ? `<br><span class="muted">${esc(r.remarks)}</span>` : ""}</td>
        <td>${fmt(r.qty)}</td><td>₹ ${fmt(r.amount)}</td>
        <td>${esc(r.department || "—")}</td>
        <td><span class="status ${r.status}">${r.status}</span></td>
        <td class="toolbar">
          ${r.status === "Draft" || r.status === "Returned" || r.status === "Rejected" ? `<button class="btn-sm btn-primary" data-act="submit" data-id="${r.id}">Submit</button>` : ""}
          ${r.status === "Submitted" && (user.role === "Super Admin" || user.role === "Approver") ? `
            <button class="btn-sm btn-ok" data-act="approve" data-id="${r.id}">Approve</button>
            <button class="btn-sm btn-bad" data-act="reject" data-id="${r.id}">Reject</button>
            <button class="btn-sm btn-warn" data-act="return" data-id="${r.id}">Return</button>` : ""}
          ${r.status !== "Approved" && (r.created_by === user.username || user.role === "Super Admin") ? `
            <button class="btn-sm btn-ghost" data-act="edit" data-id="${r.id}">Edit</button>
            <button class="btn-sm btn-bad" data-act="delete" data-id="${r.id}">✕</button>` : ""}
        </td></tr>`).join("")}</tbody></table>`;
    el.querySelectorAll("button[data-act]").forEach(b => b.addEventListener("click", () => act(mod, b.dataset.act, b.dataset.id, rows)));
  }

  async function act(mod, a, id, rows) {
    const map = { submit: "Submitted", approve: "Approved", reject: "Rejected", return: "Returned" };
    try {
      if (a === "delete") {
        if (!confirm("Delete this entry?")) return;
        await api(`/api/transactions/${id}`, { method: "DELETE" });
        renderModule(mod);
      } else if (a === "edit") {
        const row = rows.find(r => r.id == id);
        if (row) entryForm(mod, row);
      } else {
        await api(`/api/transactions/${id}/status`, { method: "POST", body: { status: map[a] } });
        renderModule(mod);
      }
    } catch (e) { toast(e.message, true); }
  }

  function entryForm(mod, existing) {
    const v = existing || {};
    const slot = $("#formSlot");
    slot.innerHTML = `
    <div class="card">
      <h3>${existing ? "Edit" : "New"} ${mod} Entry</h3>
      <div class="form-section-label">Auto-generated fields</div>
      <div class="form-grid">
        <div class="field"><label>FY</label>
          <input name="fy" type="text" readonly value="${esc(v.fy || "")}" id="fyInput"
            placeholder="Auto — set from FY master" style="background:#f0f4fa;color:var(--muted)"></div>
        <div class="field readonly"><label>Indent Ref</label>
          <div class="auto-field">${esc(v.indent_ref || "Auto Generate")}</div></div>
        <div class="field readonly"><label>Item No.</label>
          <div class="auto-field">${esc(v.item_no || "Auto Generate")}</div></div>
        <div class="field readonly"><label>Type / Category</label>
          <div class="auto-field mod-badge">${esc(mod)}</div></div>
      </div>
      <div class="form-section-label">Entry fields</div>
      <form id="entryForm"><div class="form-grid">
        <div class="field"><label>Company *</label>${masterSelect("company", "Company", v.company || "")}</div>
        <div class="field"><label>Date *</label>
          <input name="date" type="date" value="${esc(v.date || today())}" required></div>
        <div class="field wide"><label>Description *</label>
          <textarea name="description" rows="2" required placeholder="Item or requirement description">${esc(v.description || "")}</textarea></div>
        <div class="field wide"><label>Reason for Req.</label>
          <textarea name="reason" rows="2" placeholder="Reason for requirement">${esc(v.reason || "")}</textarea></div>
        <div class="field"><label>Qty</label>
          <input name="qty" type="number" step="0.01" min="0" value="${esc(v.qty ?? 1)}" required></div>
        <div class="field"><label>Indent (Amt) ₹</label>
          <input name="amount" type="number" step="0.01" min="0" value="${esc(v.amount ?? "")}" required></div>
        <div class="field"><label>Budget Head</label>${masterSelect("budget_head", "Budget Head", v.budget_head || "")}</div>
        <div class="field"><label>Department</label>${masterSelect("department", "Department", v.department || "")}</div>
        <div class="field"><label>Subdepartment</label>${masterSelect("subdepartment", "Subdepartment", v.subdepartment || "")}</div>
        <div class="field"><label>Location</label>${masterSelect("location", "Location", v.location || "")}</div>
        <div class="field"><label>PO No.</label>
          <input name="po_no" placeholder="Purchase order number" value="${esc(v.po_no || "")}"></div>
        <div class="field"><label>PO Date</label>
          <input name="po_date" type="date" value="${esc(v.po_date || "")}"></div>
        <div class="field wide"><label>Remarks</label>
          <input name="remarks" placeholder="Additional notes" value="${esc(v.remarks || "")}"></div>
        <div class="field wide"><label>Keyword(s)</label>
          <input name="keyword" placeholder="Comma-separated search keywords" value="${esc(v.keyword || "")}"></div>
      </div>
      <div class="form-actions">
        <button class="btn-primary" style="width:auto" type="submit">${existing ? "Save Changes" : "Save as Draft"}</button>
        <button class="btn-ghost" type="button" id="cancelForm">Cancel</button>
      </div>
      <input type="hidden" name="module" value="${mod}">
      ${existing ? `<input type="hidden" name="_id" value="${existing.id}">` : ""}
      </form></div>`;
    $("#cancelForm").addEventListener("click", () => slot.innerHTML = "");
    // auto-fill FY from latest master
    const fyEl = document.getElementById("fyInput");
    if (fyEl && !fyEl.value) {
      const latestFY = masters.filter(m => m.type === "FY").slice(-1)[0];
      if (latestFY) fyEl.value = latestFY.name;
    }
    $("#entryForm").addEventListener("submit", async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      const editId = body._id;
      delete body._id;
      try {
        if (editId) {
          await api(`/api/transactions/${editId}`, { method: "PUT", body });
          toast("Entry updated");
        } else {
          const r = await api("/api/transactions", { method: "POST", body });
          toast(`Saved ${r.ref}`);
        }
        slot.innerHTML = "";
        renderModule(mod);
      } catch (err) { toast(err.message, true); }
    });
    slot.scrollIntoView({ behavior: "smooth" });
  }

  // ---------- approvals ----------
  async function renderApprovals() {
    const rows = await api("/api/reports/pending");
    $("#page").innerHTML = pageHead("Approvals", "Transactions submitted for your review") +
      `<div class="card">${rows.length ? `
      <table><thead><tr><th>Module</th><th>Indent</th><th>Date</th><th>Description</th><th>Amount</th><th>By</th><th>Actions</th></tr></thead>
      <tbody>${rows.map(r => `<tr>
        <td><b>${r.module}</b></td><td>${esc(r.indent_ref)}</td><td>${r.date}</td>
        <td>${esc(r.description)}</td><td>₹ ${fmt(r.amount)}</td><td>${esc(r.created_by)}</td>
        <td class="toolbar">
          <button class="btn-sm btn-ok" data-act="approve" data-id="${r.id}">Approve</button>
          <button class="btn-sm btn-bad" data-act="reject" data-id="${r.id}">Reject</button>
          <button class="btn-sm btn-warn" data-act="return" data-id="${r.id}">Return</button>
        </td></tr>`).join("")}</tbody></table>` : `<div class="empty">Nothing pending</div>`}</div>`;
    $("#page").querySelectorAll("button[data-act]").forEach(b =>
      b.addEventListener("click", async () => {
        const map = { approve: "Approved", reject: "Rejected", return: "Returned" };
        try {
          await api(`/api/transactions/${b.dataset.id}/status`, { method: "POST", body: { status: map[b.dataset.act] } });
          renderApprovals();
        } catch (e) { toast(e.message, true); }
      }));
  }

  // ---------- reports ----------
  async function renderReports() {
    const d = await api("/api/dashboard");
    const months = [...new Set(d.monthly.map(m => m.m))].sort();
    $("#page").innerHTML = pageHead("Reports", "Register summaries and exports",
      `<a class="btn-ghost btn-sm" style="text-decoration:none;display:inline-flex;align-items:center" href="/api/export?module=ALL" download>⭳ Export Full Register (Excel)</a>`) +
      `<div class="card"><h3>Monthly Expenditure by Module</h3>
      ${months.length ? `<table><thead><tr><th>Month</th>${["CAPEX","OPEX","STORE","REPAIR"].filter(can).map(m => `<th>${m}</th>`).join("")}<th>Total</th></tr></thead>
      <tbody>${months.map(mo => {
        const row = ["CAPEX","OPEX","STORE","REPAIR"].filter(can).map(m => d.monthly.find(x => x.m === mo && x.module === m)?.total || 0);
        return `<tr><td><b>${mo}</b></td>${row.map(v => `<td>₹ ${fmt(v)}</td>`).join("")}<td><b>₹ ${fmt(row.reduce((a,b)=>a+b,0))}</b></td></tr>`;
      }).join("")}</tbody></table>` : `<div class="empty">No data yet</div>`}</div>
      <div class="card"><h3>Pending Approvals</h3><p>${d.pending} transaction(s) awaiting action. See the Approvals page.</p></div>`;
  }

  // ---------- masters ----------
  const MTYPES = ["FY", "Company", "Type", "Budget Head", "Department", "Subdepartment", "Location", "Vendor", "Item"];
  async function renderMasters() {
    $("#page").innerHTML = pageHead("Masters", "Shared master data (add / deactivate)") + `
      <div class="grid" style="grid-template-columns:320px 1fr">
        <div class="card"><h3>Add Master Entry</h3>
          <form id="mForm">
            <div class="field"><label>Type</label><select name="type">${MTYPES.map(t => `<option>${t}</option>`).join("")}</select></div>
            <div class="field"><label>Code</label><input name="code" placeholder="e.g. BH05"></div>
            <div class="field"><label>Name *</label><input name="name" required></div>
            <button class="btn-primary" style="width:auto">Add</button>
          </form></div>
        <div class="card"><h3>Existing Masters</h3><div id="mlist"></div></div>
      </div>`;
    const draw = () => {
      $("#mlist").innerHTML = MTYPES.map(t => {
        const rows = masterList(t);
        return `<h4 style="margin:12px 0 6px;font-size:13px;color:var(--muted)">${t}</h4>
        ${rows.map(m => `<div class="bar-row"><span>${esc(m.code || "—")}</span><span>${esc(m.name)}</span>
          <button class="btn-sm btn-ghost" data-del="${m.id}">Deactivate</button></div>`).join("") || `<div class="muted" style="font-size:13px">none</div>`}`;
      }).join("");
      $("#mlist").querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", async () => {
        if (!confirm("Deactivate this master entry?")) return;
        try { await api(`/api/masters/${b.dataset.del}`, { method: "PUT" }); await loadMasters(); renderMasters(); }
        catch (e) { toast(e.message, true); }
      }));
    };
    draw();
    $("#mForm").addEventListener("submit", async e => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try { await api("/api/masters", { method: "POST", body }); await loadMasters(); renderMasters(); }
      catch (err) { toast(err.message, true); }
    });
  }

  // ---------- users ----------
  const ROLES = ["Super Admin", "Administrator", "Approver", "CAPEX User", "OPEX User", "Store User", "Repair User", "Viewer"];
  async function renderUsers() {
    const rows = await api("/api/users");
    const draw = () => {
      $("#ulist").innerHTML = `<table><thead><tr><th>User</th><th>Role</th><th>Modules</th><th>Active</th><th>Actions</th></tr></thead>
      <tbody>${rows.map(u => `<tr>
        <td><b>${esc(u.username)}</b><br><span class="muted">${esc(u.full_name || "")}</span></td>
        <td>${esc(u.role)}</td>
        <td>${(JSON.parse(u.modules) || []).join(", ") || "—"}</td>
        <td>${u.active ? "✔" : "✕"}</td>
        <td class="toolbar">
          <button class="btn-sm btn-ghost" data-edit="${u.id}">Edit</button>
          <button class="btn-sm btn-ghost" data-toggle="${u.id}" data-active="${u.active}">${u.active ? "Deactivate" : "Activate"}</button>
          <button class="btn-sm btn-ghost" data-pw="${u.id}">Reset PW</button>
          ${u.username !== user.username ? `<button class="btn-sm btn-bad" data-del="${u.id}">✕</button>` : ""}
        </td></tr>`).join("")}</tbody></table>`;
      bindUserActions();
    };
    $("#page").innerHTML = pageHead("Users", "Accounts, roles and module access") + `
      <div class="grid" style="grid-template-columns:360px 1fr">
        <div class="card"><h3>Add User</h3>
          <form id="uForm">
            <div class="field"><label>Username *</label><input name="username" required></div>
            <div class="field"><label>Full name</label><input name="full_name"></div>
            <div class="field"><label>Password *</label><input name="password" type="password" required></div>
            <div class="field"><label>Role</label><select name="role">${ROLES.map(r => `<option>${r}</option>`).join("")}</select></div>
            <div class="field"><label>Modules</label><div class="chips" id="modChips">
              ${["CAPEX","OPEX","STORE","REPAIR"].map(m => `<span class="chip" data-m="${m}">${m}</span>`).join("")}
            </div></div>
            <button class="btn-primary" style="width:auto">Create User</button>
          </form></div>
        <div class="card"><h3>All Users</h3><div id="ulist"></div></div>
      </div>`;
    $("#modChips").querySelectorAll(".chip").forEach(c => c.addEventListener("click", () => c.classList.toggle("on")));
    draw();

    $("#uForm").addEventListener("submit", async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const modules = [...$("#modChips").querySelectorAll(".chip.on")].map(c => c.dataset.m);
      try {
        await api("/api/users", { method: "POST", body: {
          username: fd.get("username"), password: fd.get("password"),
          full_name: fd.get("full_name"), role: fd.get("role"), modules
        }});
        rows = await api("/api/users"); draw(); toast("User created");
      } catch (err) { toast(err.message, true); }
    });

    async function bindUserActions() {
      $("#ulist").querySelectorAll("[data-toggle]").forEach(b => b.addEventListener("click", async () => {
        try { await api(`/api/users/${b.dataset.toggle}`, { method: "PUT", body: { active: b.dataset.active == "1" ? 0 : 1 } });
          rows = await api("/api/users"); draw(); } catch (e) { toast(e.message, true); }
      }));
      $("#ulist").querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", async () => {
        if (!confirm("Delete this user?")) return;
        try { await api(`/api/users/${b.dataset.del}`, { method: "DELETE" });
          rows = await api("/api/users"); draw(); } catch (e) { toast(e.message, true); }
      }));
      $("#ulist").querySelectorAll("[data-pw]").forEach(b => b.addEventListener("click", async () => {
        const pw = prompt("New password (min 5 chars):");
        if (!pw) return;
        try { await api(`/api/users/${b.dataset.pw}`, { method: "PUT", body: { password: pw } }); toast("Password reset"); }
        catch (e) { toast(e.message, true); }
      }));
      $("#ulist").querySelectorAll("[data-edit]").forEach(b => b.addEventListener("click", async () => {
        const u = rows.find(x => x.id == b.dataset.edit);
        const role = prompt("Role: " + ROLES.join(", "), u.role);
        if (role === null) return;
        const mods = prompt("Modules (comma separated, e.g. CAPEX,OPEX):", (JSON.parse(u.modules) || []).join(","));
        if (mods === null) return;
        try { await api(`/api/users/${u.id}`, { method: "PUT", body: {
          role, modules: mods.split(",").map(s => s.trim().toUpperCase()).filter(Boolean)
        }});
        rows = await api("/api/users"); draw(); toast("User updated"); } catch (e) { toast(e.message, true); }
      }));
    }
  }

  // ---------- audit ----------
  async function renderAudit() {
    const rows = await api("/api/audit");
    $("#page").innerHTML = pageHead("Audit Log", "Who did what, when") +
      `<div class="card"><table><thead><tr><th>When</th><th>User</th><th>Action</th><th>Detail</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${r.at}</td><td><b>${esc(r.username)}</b></td>
        <td>${esc(r.action)}</td><td>${esc(r.detail)}</td></tr>`).join("")}</tbody></table></div>`;
  }

  async function renderPage() {
    try {
      if (page === "Dashboard") return await renderDashboard();
      if (["CAPEX", "OPEX", "STORE", "REPAIR"].includes(page)) return await renderModule(page);
      if (page === "Approvals") return await renderApprovals();
      if (page === "Reports") return await renderReports();
      if (page === "Masters") return await renderMasters();
      if (page === "Users") return await renderUsers();
      if (page === "Audit") return await renderAudit();
    } catch (e) { toast(e.message, true); }
  }

  // ---------- boot ----------
  (async function boot() {
    try { user = await api("/api/me"); } catch (e) { user = null; }
    if (!user) return renderLogin();
    await loadMasters();
    renderShell();
  })();
})();
