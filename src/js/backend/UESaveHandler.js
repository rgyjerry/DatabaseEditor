import { Gvas, Serializer } from "./UESaveTool";
import pako from "pako";
import { Buffer } from "buffer";
import { md5Hex } from "./md5.js";

export const parseGvasProps = (Properties) => {
  const careerSaveMetadata = {};
  const metadataProperty = Properties.Properties.filter(x => x.Name === "MetaData")[0];
  const careerSaveMetadataProperty = metadataProperty.Properties[0];

  careerSaveMetadataProperty.Properties.forEach(prop => {
    careerSaveMetadata[prop.Name] = prop.Property || prop.Properties;
  })

  return { careerSaveMetadata };
}

export const analyzeFileToDatabase = async (file, SQL) => {
  return new Promise((resolve, reject) => {
    if (file === undefined) {
      reject(new Error("No save file was given"));
      return;
    }
    {
      let reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error("Could not read the file"));
      // Errors thrown while reading the file must reach the caller, or loading waits for ever.
      reader.onload = (e) => { try {
        const serial = new Serializer(Buffer.from(reader.result));
        const gvasMeta = new Gvas().deserialize(serial);
        const { Header, Properties } = gvasMeta;
        const { SaveGameVersion, EngineVersion } = Header;
        const { BuildId, Build } = EngineVersion;
        let version = 0, gameVersion, gameVersionWithBuild;
        switch (SaveGameVersion) {
          case 2:
            version = 2;
            gameVersion = BuildId.substring(BuildId.indexOf("22_") + 3);
            gameVersionWithBuild = `${gameVersion}.${Build & 0x7fffffff}`;
            break;
          case 3:
            if (BuildId.indexOf("volta23") !== -1) {
              version = 3;
              gameVersion = BuildId.substring(BuildId.indexOf("23+") + 3);
              gameVersionWithBuild = `${gameVersion}.${Build & 0x7fffffff}`;
            }
            if (BuildId.indexOf("volta24") !== -1) {
              version = 4;
              gameVersion = BuildId.substring(BuildId.indexOf("24+") + 8);
              gameVersionWithBuild = `${gameVersion}.${Build & 0x7fffffff}`;
            }
            break;
          default:
            version = 0;
        }


        const unk_zero = serial.readInt32();
        const total_size = serial.readInt32();
        const size_1 = serial.readInt32();
        const size_2 = serial.readInt32();
        const size_3 = serial.readInt32();

        const compressedData = serial.read(total_size);
        const output = pako.inflate(compressedData);
        const databaseFile = output.slice(0, size_1);
        // Bytes the editor doesn't know: an export would lose them, so repack refuses then
        const unknownBytes = output.length !== size_1 + size_2 + size_3 || serial.tell !== serial.Data.length;


        const text = new TextDecoder().decode(databaseFile.slice(0, 16));

        // @ts-ignore

        const db = new SQL.Database(databaseFile);

        const metadata = {
          filename: file.name, // for in-app

          version,
          fullBuildId: BuildId,
          gameVersion,
          gameVersionWithBuild,

          databaseFile,
          unknownBytes,

          gvasMeta,
          gvasHeader: Header, // read-only

          ...parseGvasProps(Properties),

          otherDatabases: [{
            size: size_2,
            file: output.slice(size_1, size_1 + size_2),
          }, {
            size: size_3,
            file: output.slice(size_1 + size_2, size_1 + size_2 + size_3),
          }]
        }

        if (process.env.NODE_ENV === 'development') {
          // saveAs(new Blob([metadata.chunk0], {type: "application/binary"}), "chunk0");
        }

        resolve({ db, metadata });
      } catch (error) {
        reject(new Error(`This file isn't an F1 Manager save the editor can read (${error?.message || error})`));
      } };
      reader.readAsArrayBuffer(file);
    }
  });
}

/**
 * The header's checksum of the main database (an MD5), or null when this header has none where
 * the game's saves keep it.
 */
const findChecksum = (gvasMeta) => {
  const properties = gvasMeta.Properties?.Properties?.find((property) => property.Name === "MetaData")?.Properties?.[0]?.Properties;
  const checksums = Array.isArray(properties) ? properties.filter((property) => property.Name === "Checksum") : [];
  const [checksum] = checksums;
  return checksums.length === 1 && checksum.Type === "StrProperty" && /^[0-9a-f]{32}$/i.test(checksum.Property) ? checksum : null;
};

const sameBytes = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/**
 * Reads the finished file from its bytes alone, as the game would, and throws when anything in
 * it isn't what was meant to be written.
 */
const checkRepacked = (finalData, { gvasMeta, parts, Database, tables }) => {
  const fail = (what) => { throw new Error(`The new save didn't read back the same (${what}), so nothing was exported.`); };
  const serial = new Serializer(Buffer.from(finalData));
  const header = new Gvas().deserialize(serial);
  if (JSON.stringify(header) !== JSON.stringify(gvasMeta)) fail("its header");
  const zero = serial.readInt32();
  const compressedSize = serial.readInt32();
  const sizes = [serial.readInt32(), serial.readInt32(), serial.readInt32()];
  if (zero !== 0 || serial.tell + compressedSize !== finalData.length) fail("its length");
  if (sizes.some((size, i) => size !== parts[i].length)) fail("its sizes");

  const output = pako.inflate(serial.read(compressedSize));
  if (output.length !== sizes[0] + sizes[1] + sizes[2]) fail("its contents");
  let start = 0;
  for (const part of parts) {
    if (!sameBytes(output.subarray(start, start + part.length), part)) fail("its contents");
    start += part.length;
  }
  const database = output.subarray(0, sizes[0]);
  const checksum = findChecksum(header);
  if (checksum && checksum.Property !== md5Hex(database)) fail("its checksum");

  const reopened = new Database(database);
  try {
    if (reopened.exec("PRAGMA quick_check")[0]?.values[0][0] !== "ok") fail("its database");
    if (JSON.stringify(countRows(reopened)) !== JSON.stringify(tables)) fail("its tables");
  } finally {
    reopened.close();
  }
};

/** [table, rows] for every table of a database's main schema. */
const countRows = (db) => (db.exec("SELECT name FROM main.sqlite_master WHERE type = 'table' ORDER BY name")[0]?.values ?? [])
  .map(([name]) => [name, db.exec(`SELECT COUNT(*) FROM main."${name.replace(/"/g, '""')}"`)[0].values[0][0]]);

/**
 * Builds the .sav file of the open save, reads it back and returns it. checksumWritten is false
 * when the header has no checksum where the game's saves keep it; the header is then left alone.
 */
export const repack = (db, metadata) => {
  const { otherDatabases, gvasMeta } = metadata;
  if (metadata.unknownBytes || otherDatabases.some(({ size, file }) => file.length !== size)) {
    throw new Error("This save holds data the editor doesn't know and would lose, so nothing was exported.");
  }

  // No PRAGMA optimize: it adds SQLite's statistics table (sqlite_stat1), which the game's
  // own saves never have.
  db.exec(`
    PRAGMA journal_mode = OFF;
    PRAGMA temp_store = MEMORY;
    PRAGMA synchronous = OFF;
    VACUUM;
  `);
  const tables = countRows(db);
  const parts = [db.export(), ...otherDatabases.map(({ file }) => file)];
  const checksum = findChecksum(gvasMeta);
  if (checksum) checksum.Property = md5Hex(parts[0]);

  const compressed = pako.deflate(Buffer.concat(parts.map((part) => Buffer.from(part))), { level: 9 });
  const serialized = gvasMeta.serialize();
  const sizes = Buffer.alloc(16);
  [compressed.length, ...parts.map((part) => part.length)].forEach((size, i) => sizes.writeInt32LE(size, i * 4));
  const finalData = Buffer.concat([serialized, sizes, Buffer.from(compressed)]);

  checkRepacked(finalData, { gvasMeta, parts, Database: db.constructor, tables });
  return { finalData, metadata, checksumWritten: Boolean(checksum) };
}
