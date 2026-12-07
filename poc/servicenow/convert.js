/* ui/meta -> Table Schema -> loader columns. generate.js also pastes this into the loader, so no template literals here. */
var HDT_CONVERT = (function () {
  var NUMBER = { integer: "integer", longint: "integer", decimal: "number", float: "number" };
  var OTHER = { boolean: "boolean", glide_date: "date", glide_date_time: "datetime" };
  var SKIP = /^(password|password2|glide_encrypted|script|script_plain|script_server|journal|journal_input|journal_list|html|xml|translated_html|user_image|image|video)$/;
  var MAX_COLS = 30;

  // meta: result.columns of /api/now/ui/meta; names: wanted fields in order. Unknown, dot-walked and skipped types drop out.
  function toSchema(meta, names, max) {
    max = max || MAX_COLS;
    var fields = [], seen = {};
    names.forEach(function (name) {
      if (!/^[a-z0-9_]+$/.test(name) || !Object.prototype.hasOwnProperty.call(meta, name) || seen[name] || name === "src" || name === "_id") return;
      var m = meta[name], type = m.internal_type || m.type || "string";
      if (SKIP.test(type) || fields.length >= max) return;
      seen[name] = 1;
      // A number field with a choice list shows its labels, so it is text.
      var choice = type === "choice" || !!(m.choices && m.choices.length), number = choice ? null : NUMBER[type];
      var flags = {};
      if (!number) {
        if (choice || type === "reference" || type === "boolean") flags.sel = 1;
        else if (type === "string" && Number(m.max_length) >= 160) flags.wide = 1;
      }
      if (type === "reference" && /^[a-z0-9_]+$/.test(m.reference || "")) flags.ref = m.reference;
      var field = { name: name, title: String(m.label || name).replace(/[<>&"]/g, ""), type: number || OTHER[type] || "string" };
      if (Object.keys(flags).length) field["x-table"] = flags;
      fields.push(field);
    });
    return { fields: fields, primaryKey: fields.length ? [fields[0].name] : [] };
  }

  // [name, label, column flags], the form the loader uses
  function toFields(schema) {
    return schema.fields.map(function (f) {
      var flags = Object.assign({}, f["x-table"]);
      if (f.type === "integer" || f.type === "number") flags.n = 1;
      if (f.type === "integer") flags.int = 1;
      return [f.name, f.title, flags];
    });
  }
  return { toSchema: toSchema, toFields: toFields, MAX_COLS: MAX_COLS };
})();
if (typeof module !== "undefined") module.exports = HDT_CONVERT;
