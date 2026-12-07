/* Table definition and read-only loader for the incident proof of concept. Only GET requests. */
(function () {
  var TABLE = "incident", PAGE = 1000, MAX = 10000;
  var FIELDS = [
    ["number", "Number"], ["short_description", "Short description", { wide: 1 }],
    ["priority", "Priority", { sel: 1 }], ["state", "State", { sel: 1 }], ["category", "Category", { sel: 1 }],
    ["assignment_group", "Assignment group", { sel: 1 }], ["assigned_to", "Assigned to", { sel: 1 }],
    ["opened_at", "Opened"], ["reassignment_count", "Reassignments", { n: 1, int: 1 }]
  ];
  var status = function (text) { (document.getElementById("hdt_load") || document.body).textContent = text; };
  var names = FIELDS.map(function (f) { return f[0]; });

  function page(offset, rows) {
    var url = "/api/now/table/" + TABLE + "?sysparm_display_value=all&sysparm_exclude_reference_link=true" +
      "&sysparm_query=ORDERBYnumber&sysparm_fields=sys_id," + names.join(",") +
      "&sysparm_limit=" + PAGE + "&sysparm_offset=" + offset;
    return fetch(url, { credentials: "same-origin", headers: { Accept: "application/json", "X-UserToken": window.g_ck } })
      .then(function (r) {
        if (!r.ok) throw new Error("Table API returned HTTP " + r.status);
        var total = Number(r.headers.get("X-Total-Count"));
        return r.json().then(function (body) {
          rows = rows.concat(body.result);
          var next = offset + PAGE;
          return next < total && next < MAX ? page(next, rows) : { rows: rows, total: total };
        });
      });
  }

  // Hosted-page layout: fill the window, one scrollbar, notes collapsed, no empty freshness line.
  function tidy() {
    var css = document.createElement("style");
    css.textContent = "body>:not(header):not(main):not(.mspop):not(.histpop){display:none!important}" +
      "#fresh{display:none}#hdt_notes{margin:0 24px 8px}#hdt_notes summary{cursor:pointer;color:var(--mute);font-size:12px}" +
      "#hdt_notes .hint{padding:6px 0 0;max-height:30vh;overflow:auto}" +
      "@media screen{:root:not(.cards),:root:not(.cards) body{height:100%!important;margin:0!important;padding:0!important;overflow:hidden!important}" +
      ":root:not(.cards) body,:root:not(.cards) main{display:flex;flex-direction:column}" +
      ":root:not(.cards) main{flex:1;min-height:0}:root:not(.cards) .wrap{flex:1;min-height:0;max-height:none;margin-bottom:8px}}" +
      "@media print{#hdt_notes summary{display:none}}";
    document.head.appendChild(css);
    var hint = document.querySelector(".hint");
    var notes = document.createElement("details");
    notes.id = "hdt_notes";
    notes.innerHTML = "<summary>Notes and how to use</summary>";
    hint.parentNode.insertBefore(notes, hint);
    notes.appendChild(hint);
    window.addEventListener("beforeprint", function () { notes.open = true; });
    window.addEventListener("afterprint", function () { notes.open = false; });
  }

  function toRow(rec) {
    var row = {};
    FIELDS.forEach(function (f) {
      var v = rec[f[0]] || {};
      if (f[2] && f[2].n) row[f[0]] = v.value === "" || v.value == null ? null : Number(v.value);
      else row[f[0]] = v.display_value || "—";
    });
    row.src = [{ n: "Open", u: "/" + TABLE + ".do?sys_id=" + encodeURIComponent(rec.sys_id.value) }];
    return row;
  }

  var ready = new Promise(function (done) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", done); else done();
  });
  ready.then(function () { return page(0, []); }).then(function (res) {
    var cols = FIELDS.map(function (f) { return Object.assign({ k: f[0], l: f[1] }, f[2] || {}); });
    cols.push({ k: "src", l: "Record", src: 1 });
    var loaded = new Date().toLocaleString();
    var count = res.rows.length === 0 ? "No records are visible to your account (the table may not be empty)"
      : res.rows.length < res.total ? res.rows.length + " of " + res.total + " matching records returned"
      : res.rows.length + " records visible to your account";
    window.HDT = {
      title: "Incidents (live)",
      subtitle: count + " · loaded " + loaded + " · read-only",
      notes: "Read live from the <b>incident</b> table with your session. Access rules can remove rows or blank fields " +
        "without an error, so another user may see a different table. Blank values show as —. Reload the page to refresh.",
      DATA: res.rows.map(toRow),
      META: { asOf: new Date().toLocaleDateString("en-CA"), sources: {} },
      CONFIG: { key: "hdt_poc_incident_", idCols: ["number"], fileName: "incidents", rowNoun: "incidents", freeze: 1,
        status: { col: "", colors: [] } },
      COLS: cols
    };
    var s = document.createElement("script");
    s.src = "/hdt_engine.jsdbx?v=__ENGINE_VERSION__"; // set by deploy.ts
    // The page uses none of the platform UI, so drop its styles before the template adds its own.
    Array.prototype.forEach.call(document.querySelectorAll('link[rel="stylesheet"], style'), function (el) { el.disabled = true; });
    s.onload = tidy;
    document.body.appendChild(s);
  }).catch(function (err) { status("Could not load the table: " + err.message); });
})();
