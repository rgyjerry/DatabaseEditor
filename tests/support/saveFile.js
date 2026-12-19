// Reading F1 Manager saves in tests: split a .sav into its parts and snapshot a database.
const crypto = require("node:crypto");
const zlib = require("node:zlib");

/**
 * A .sav is a GVAS header, four int32 sizes (compressed size, then the sizes of the main
 * database and two more parts) and one zlib stream holding the three parts.
 */
function unpackSave(bytes) {
  for (let i = bytes.indexOf(0x78); i >= 16; i = bytes.indexOf(0x78, i + 1)) {
    let inflated;
    try {
      inflated = zlib.inflateSync(bytes.subarray(i));
    } catch {
      continue;
    }
    const sizes = [12, 8, 4].map((back) => bytes.readInt32LE(i - back));
    return {
      header: bytes.subarray(0, i - 16),
      database: inflated.subarray(0, sizes[0]),
      part2: inflated.subarray(sizes[0], sizes[0] + sizes[1]),
      part3: inflated.subarray(sizes[0] + sizes[1]),
    };
  }
  throw new Error("No save data found in the file");
}

/** Every sqlite_master entry and a digest of every table's rows (in any order). */
function snapshot(SQL, databaseBytes) {
  const db = new SQL.Database(databaseBytes);
  try {
    const rows = (sql) => {
      const result = db.exec(sql);
      return result.length ? result[0].values : [];
    };
    const master = rows("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")
      .map((row) => JSON.stringify(row));
    const tables = {};
    for (const [name] of rows("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")) {
      const lines = rows(`SELECT * FROM "${name.replace(/"/g, '""')}"`).map((row) => JSON.stringify(row)).sort();
      tables[name] = crypto.createHash("sha256").update(lines.join("\n")).digest("hex");
    }
    return { master, tables };
  } finally {
    db.close();
  }
}

/** What changed from a to b: sqlite_master entries added or removed, tables whose rows differ. */
function differences(a, b) {
  const masterA = new Set(a.master);
  const masterB = new Set(b.master);
  return {
    addedEntries: b.master.filter((entry) => !masterA.has(entry)).map((entry) => JSON.parse(entry)[1]),
    removedEntries: a.master.filter((entry) => !masterB.has(entry)).map((entry) => JSON.parse(entry)[1]),
    changedTables: Object.keys(a.tables).filter((name) => name in b.tables && a.tables[name] !== b.tables[name]),
  };
}

module.exports = { unpackSave, snapshot, differences };
