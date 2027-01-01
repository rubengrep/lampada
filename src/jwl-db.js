/* Reading the database of a JW Library® backup (sql.js). */

/** Rows of a query on the backup database, as objects. */
function dbRows(db, sql, params = []) {
  const st = db.prepare(sql);
  const out = [];
  st.bind(params);
  while (st.step()) out.push(st.getAsObject());
  st.free();
  return out;
}

/**
 * LocationId of the row with these columns, or null. Since JW Library® 26.12 two rows that differ only in the case of the
 * symbol, or that both lack a value, are the same location: an exact search would miss the row and INSERT would fail.
 */
function findLocation(db, cols) {
  const where = Object.keys(cols).map((k) => `${k} IS ?${k === 'KeySymbol' ? ' COLLATE NOCASE' : ''}`).join(' AND ');
  const r = dbRows(db, `SELECT LocationId AS id FROM Location WHERE ${where} ORDER BY LocationId LIMIT 1`, Object.values(cols))[0];
  return r ? r.id : null;
}

export { dbRows, findLocation };
