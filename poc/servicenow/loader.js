/* Read-only loader for a hosted table. Only GET requests. generate.js fills it from a table spec. */
(function () {
  var SPEC = __SPEC__; // set by generate.js
  var TABLE = SPEC.table, FIELDS = SPEC.fields, PAGE = 1000, MAX = 10000;
  var names, query = SPEC.query, idCols = SPEC.idCols, record = "";
  __CONVERT__
  var status = function (text) { (document.getElementById("hdt_load") || document.body).textContent = text; };

  function get(url) {
    return fetch(url, { credentials: "same-origin", headers: { Accept: "application/json", "X-UserToken": window.g_ck } });
  }

  // A reference can point at a base table (task, cmdb_ci), so a card uses the record's own class when it can be read.
  function recordClass() {
    return get("/api/now/table/" + TABLE + "?sysparm_fields=sys_class_name&sysparm_limit=1&sysparm_query=sys_id%3D" + record)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) {
        var name = b && b.result && b.result[0] && b.result[0].sys_class_name;
        if (!/^[a-z0-9_]+$/.test(name || "") || name === TABLE) return;
        return get("/api/now/ui/meta/" + name).then(function (r) { return r.ok ? r.json() : null; }).then(function (m) {
          if (m && m.result && Object.keys(m.result.columns || {}).length) TABLE = name;
        });
      });
  }

  // Generic page: ?table= (required), ?query= (encoded query), ?fields= (comma separated), ?record= (one record as a card).
  function setup() {
    if (!SPEC.generic) return Promise.resolve();
    var params = new URLSearchParams(location.search);
    TABLE = params.get("table") || "";
    if (!/^[a-z0-9_]+$/.test(TABLE)) return Promise.reject(new Error("add ?table=<table name> to the address"));
    var json = function (r) {
      if (!r.ok) throw new Error("Field list for " + TABLE + " returned HTTP " + r.status);
      return r.json();
    };
    record = params.get("record") || "";
    if (record && !/^[0-9a-f]{32}$/.test(record)) return Promise.reject(new Error("record= must be a sys_id"));
    return (record ? recordClass() : Promise.resolve()).then(function () { return columns(params, json); });
  }

  function columns(params, json) {
    var wanted = (params.get("fields") || "").split(",").filter(Boolean);
    // The list layout only picks default columns, so a failure there is not fatal.
    var layout = wanted.length ? Promise.resolve(wanted) : get("/api/now/ui/table_layout/" + TABLE)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (b) { return ((b && b.result && b.result.columns) || []).map(function (c) { return c.name; }); });
    return Promise.all([get("/api/now/ui/meta/" + TABLE).then(json), layout]).then(function (res) {
      var meta = (res[0].result && res[0].result.columns) || {};
      // A card shows the list columns first, then the other fields, up to the column limit.
      // System (sys_) fields are on a card only when the list layout or fields= names them.
      // A card asks for every field, and is cut to the limit after the blank ones are gone.
      var schema = HDT_CONVERT.toSchema(meta, record && !wanted.length ? res[1].concat(Object.keys(meta).filter(function (n) { return n.indexOf("sys_") !== 0; })) : res[1], record ? Infinity : 0);
      if (!schema.fields.length && !wanted.length) schema = HDT_CONVERT.toSchema(meta, ["number", "name", "sys_updated_on", "sys_created_on"]);
      if (!schema.fields.length) throw new Error("no fields of " + TABLE + " are available to your account");
      FIELDS = HDT_CONVERT.toFields(schema);
      idCols = schema.primaryKey;
      var q = record ? "sys_id=" + record : params.get("query") || "";
      query = q.indexOf("ORDERBY") >= 0 ? q : [q, "ORDERBY" + idCols[0]].filter(Boolean).join("^");
    });
  }

  function page(offset, rows) {
    var url = "/api/now/table/" + TABLE + "?sysparm_display_value=all&sysparm_exclude_reference_link=true" +
      "&sysparm_query=" + encodeURIComponent(query) + "&sysparm_fields=sys_id," + names.join(",") +
      "&sysparm_limit=" + PAGE + "&sysparm_offset=" + offset;
    return get(url)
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
      "@media print{#hdt_notes summary{display:none}}" +
      (record ? ":root.cards #q,:root.cards #fbtn,:root.cards #reset,:root.cards .count,:root.cards #chipbar,:root.cards #t thead,:root.cards .cmpb{display:none!important}" +
        ":root.cards #t tbody{grid-template-columns:minmax(0,900px)}" : "");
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
    if (SPEC.generic) {
      row._id = rec.sys_id.value;
      FIELDS.forEach(function (f) {
        var id = (rec[f[0]] || {}).value;
        if (f[2].ref && /^[0-9a-f]{32}$/.test(id || "")) row["_ref_" + f[0]] = location.pathname + "?table=" + f[2].ref + "&record=" + id;
      });
    }
    row.src = [{ n: "Open", u: "/" + TABLE + ".do?sys_id=" + encodeURIComponent(rec.sys_id.value) }];
    return row;
  }

  var ready = new Promise(function (done) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", done); else done();
  });
  ready.then(setup).then(function () {
    names = FIELDS.map(function (f) { return f[0]; });
    return page(0, []);
  }).then(function (res) {
    // The field list includes fields the user can't read; the Table API leaves those out of every record.
    if (SPEC.generic && res.rows.length) {
      FIELDS = FIELDS.filter(function (f) { return res.rows.some(function (r) { return f[0] in r; }); });
      if (!FIELDS.length) throw new Error("none of the columns of " + TABLE + " are readable by your account");
      // Title and sort by the first column filled in most rows: access rules can blank a column for all but a few records.
      var rows = res.rows.map(toRow);
      var title = FIELDS.filter(function (f) {
        return rows.filter(function (r) { return r[f[0]] !== "—" && r[f[0]] !== null; }).length * 2 > rows.length;
      })[0] || FIELDS[0];
      idCols = [title[0]];
    }
    // A card leaves out blank fields.
    if (record && res.rows.length) {
      var one = toRow(res.rows[0]);
      var filled = FIELDS.filter(function (f) { return one[f[0]] !== "—" && one[f[0]] !== null; });
      if (filled.length) {
        FIELDS = filled;
        if (!FIELDS.some(function (f) { return f[0] === idCols[0]; })) idCols = [FIELDS[0][0]];
      }
    }
    if (record) FIELDS = FIELDS.slice(0, HDT_CONVERT.MAX_COLS);
    var cols = FIELDS.map(function (f) {
      var col = Object.assign({ k: f[0], l: f[1] }, f[2] || {});
      if (col.ref) col.link = "_ref_" + f[0];
      return col;
    });
    cols.push({ k: "src", l: "Record", src: 1 });
    var loaded = new Date().toLocaleString();
    var count = res.rows.length === 0 ? "No records are visible to your account (the table may not be empty)"
      : res.rows.length < res.total ? res.rows.length + " of " + res.total + " matching records returned"
      : res.rows.length + (res.rows.length === 1 ? " record" : " records") + " visible to your account";
    window.HDT = {
      title: SPEC.generic ? TABLE : SPEC.title,
      subtitle: count + " · loaded " + loaded + " · read-only",
      notes: "Read live from the <b>" + TABLE + "</b> table with your session. Access rules can remove rows or blank fields " +
        "without an error, so another user may see a different table. Blank values show as —. Reload the page to refresh." +
        (SPEC.generic ? " Columns come from the list layout, or from <b>fields=</b> in the address (" + HDT_CONVERT.MAX_COLS +
          " at most). ServiceNow may ignore an invalid part of <b>query=</b> and return more rows than expected." : ""),
      DATA: res.rows.map(toRow),
      META: { asOf: new Date().toLocaleDateString("en-CA"), sources: {} },
      CONFIG: { key: SPEC.name + "_" + (SPEC.generic ? TABLE + "_" + (record ? "card_" : "") : ""), layout: record ? "cards" : "", idCols: idCols, keyCol: SPEC.generic ? "_id" : "",
        fileName: SPEC.generic ? TABLE : SPEC.fileName, rowNoun: SPEC.rowNoun || "records", freeze: 1,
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
