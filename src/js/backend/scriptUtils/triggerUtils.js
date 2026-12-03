import { queryDB } from "../dbManager";

const mailCleanupTriggerNames = [
  "cleanup_invalid_mail_inbox_insert",
  "cleanup_invalid_mail_inbox_update",
  "cleanup_invalid_mail_section_insert",
  "cleanup_invalid_mail_section_update"
];

const brokenMailTextPatterns = [
  "%invalid senderStaffID%",
  "%Sender=Gender={0}%",
  "%Sender={Gender={0}}%"
];

const inboxTextColumns = [
  "Subject",
  "SenderName",
  "SenderSubLabel",
  "SenderIcon"
];

const sectionTextColumns = [
  "Title",
  "Text"
];

const difficultyDict = {
  0: {
    name: "default",
    perc: 0,
    "7and8": 0,
    "9": 0,
    reduction: 0,
    research: 0
  },
  1: {
    name: "extraHard",
    perc: 0.5,
    "7and8": 0.01,
    "9": 0.005,
    reduction: 0,
    research: 8
  },
  2: {
    name: "brutal",
    perc: 0.8,
    "7and8": 0.016,
    "9": 0.008,
    reduction: 0.05,
    research: 14
  },
  3: {
    name: "unfair",
    perc: 1.5,
    "7and8": 0.03,
    "9": 0.015,
    reduction: 0.11,
    research: 30
  },
  4: {
    name: "insane",
    perc: 2,
    "7and8": 0.04,
    "9": 0.02,
    reduction: 0.16,
    research: 45
  },
  5: {
    name: "impossible",
    perc: 3,
    "7and8": 0.06,
    "9": 0.03,
    reduction: 0.2,
    research: 65
  }
};

function tableExists(tableName) {
  return !!queryDB(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
    [tableName],
    "singleValue"
  );
}

function quoteIdentifier(identifier) {
  return `"${String(identifier).replace(/"/g, '""')}"`;
}

function quoteSqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function tableColumns(tableName) {
  if (!tableExists(tableName)) return [];

  const safeTableName = String(tableName).replace(/"/g, '""');
  const rows = queryDB(`PRAGMA table_info("${safeTableName}")`, [], "allRows") || [];
  return rows.map((row) => row?.[1]).filter(Boolean);
}

function hasMailInboxTable() {
  return tableExists("Mail_Inbox");
}

function hasMailSectionsTable() {
  return tableExists("Mail_Inbox_Sections");
}

function mailTextConditions(alias, columns, candidateColumns) {
  const presentColumns = candidateColumns.filter((columnName) => columns.includes(columnName));
  const conditions = [];

  for (const columnName of presentColumns) {
    for (const pattern of brokenMailTextPatterns) {
      conditions.push(`${alias}.${quoteIdentifier(columnName)} LIKE ${quoteSqlString(pattern)}`);
    }
  }

  return conditions;
}

function invalidSenderStaffIDConditions(alias, columns) {
  if (!tableExists("Staff_BasicData")) return [];

  return columns
    .filter((columnName) => columnName.toLowerCase() === "senderstaffid")
    .map((columnName) => {
      const column = `${alias}.${quoteIdentifier(columnName)}`;
      return `(
        ${column} IS NOT NULL
        AND CAST(${column} AS INTEGER) > 0
        AND NOT EXISTS (
          SELECT 1
          FROM Staff_BasicData sbd
          WHERE sbd.StaffID = CAST(${column} AS INTEGER)
        )
      )`;
    });
}

function brokenInboxWhereClause() {
  if (!hasMailInboxTable()) return null;

  const inboxColumns = tableColumns("Mail_Inbox");
  const sectionColumns = tableColumns("Mail_Inbox_Sections");
  const conditions = [
    ...mailTextConditions("mi", inboxColumns, inboxTextColumns),
    ...invalidSenderStaffIDConditions("mi", inboxColumns)
  ];

  if (hasMailSectionsTable()) {
    conditions.push(...mailTextConditions("mis", sectionColumns, sectionTextColumns));
  }

  return conditions.length ? conditions.join("\n      OR ") : null;
}

function brokenInboxTriggerCondition(tableName, alias, candidateTextColumns) {
  const columns = tableColumns(tableName);
  const conditions = [
    ...mailTextConditions(alias, columns, candidateTextColumns)
  ];

  if (tableName === "Mail_Inbox") {
    conditions.push(...invalidSenderStaffIDConditions(alias, columns));
  }

  return conditions.length ? conditions.join("\n      OR ") : null;
}

function deleteMailRows(mailIDs) {
  const ids = Array.from(new Set((mailIDs || []).map(Number)))
    .filter((mailID) => Number.isInteger(mailID) && mailID > 0);

  if (!ids.length || !hasMailInboxTable()) {
    return 0;
  }

  const idList = ids.join(", ");

  if (
    tableExists("Mail_Inbox_AttachmentStats_StringValues") &&
    tableExists("Mail_Inbox_AttachmentStats") &&
    tableExists("Mail_Inbox_Attachments")
  ) {
    queryDB(`
      DELETE FROM Mail_Inbox_AttachmentStats_StringValues
      WHERE AttachmentStatID IN (
        SELECT mas.AttachmentStatID
        FROM Mail_Inbox_AttachmentStats mas
        JOIN Mail_Inbox_Attachments mia ON mia.AttachmentID = mas.AttachmentID
        WHERE mia.MailID IN (${idList})
      )
    `, [], "run");
  }

  if (
    tableExists("Mail_Inbox_AttachmentStats_Values") &&
    tableExists("Mail_Inbox_AttachmentStats") &&
    tableExists("Mail_Inbox_Attachments")
  ) {
    queryDB(`
      DELETE FROM Mail_Inbox_AttachmentStats_Values
      WHERE AttachmentStatID IN (
        SELECT mas.AttachmentStatID
        FROM Mail_Inbox_AttachmentStats mas
        JOIN Mail_Inbox_Attachments mia ON mia.AttachmentID = mas.AttachmentID
        WHERE mia.MailID IN (${idList})
      )
    `, [], "run");
  }

  if (
    tableExists("Mail_Inbox_AttachmentStats") &&
    tableExists("Mail_Inbox_Attachments")
  ) {
    queryDB(`
      DELETE FROM Mail_Inbox_AttachmentStats
      WHERE AttachmentID IN (
        SELECT AttachmentID
        FROM Mail_Inbox_Attachments
        WHERE MailID IN (${idList})
      )
    `, [], "run");
  }

  if (tableExists("Mail_Inbox_Attachments")) {
    queryDB(`DELETE FROM Mail_Inbox_Attachments WHERE MailID IN (${idList})`, [], "run");
  }
  if (tableExists("Mail_Inbox_Links")) {
    queryDB(`DELETE FROM Mail_Inbox_Links WHERE MailID IN (${idList})`, [], "run");
  }
  if (hasMailSectionsTable()) {
    queryDB(`DELETE FROM Mail_Inbox_Sections WHERE MailID IN (${idList})`, [], "run");
  }
  queryDB(`DELETE FROM Mail_Inbox WHERE MailID IN (${idList})`, [], "run");

  return ids.length;
}

function mailCleanupStatements(mailIDExpression) {
  const statements = [];

  if (
    tableExists("Mail_Inbox_AttachmentStats_StringValues") &&
    tableExists("Mail_Inbox_AttachmentStats") &&
    tableExists("Mail_Inbox_Attachments")
  ) {
    statements.push(`
      DELETE FROM Mail_Inbox_AttachmentStats_StringValues
      WHERE AttachmentStatID IN (
        SELECT mas.AttachmentStatID
        FROM Mail_Inbox_AttachmentStats mas
        JOIN Mail_Inbox_Attachments mia ON mia.AttachmentID = mas.AttachmentID
        WHERE mia.MailID = ${mailIDExpression}
      );
    `);
  }

  if (
    tableExists("Mail_Inbox_AttachmentStats_Values") &&
    tableExists("Mail_Inbox_AttachmentStats") &&
    tableExists("Mail_Inbox_Attachments")
  ) {
    statements.push(`
      DELETE FROM Mail_Inbox_AttachmentStats_Values
      WHERE AttachmentStatID IN (
        SELECT mas.AttachmentStatID
        FROM Mail_Inbox_AttachmentStats mas
        JOIN Mail_Inbox_Attachments mia ON mia.AttachmentID = mas.AttachmentID
        WHERE mia.MailID = ${mailIDExpression}
      );
    `);
  }

  if (
    tableExists("Mail_Inbox_AttachmentStats") &&
    tableExists("Mail_Inbox_Attachments")
  ) {
    statements.push(`
      DELETE FROM Mail_Inbox_AttachmentStats
      WHERE AttachmentID IN (
        SELECT AttachmentID
        FROM Mail_Inbox_Attachments
        WHERE MailID = ${mailIDExpression}
      );
    `);
  }

  if (tableExists("Mail_Inbox_Attachments")) {
    statements.push(`DELETE FROM Mail_Inbox_Attachments WHERE MailID = ${mailIDExpression};`);
  }
  if (tableExists("Mail_Inbox_Links")) {
    statements.push(`DELETE FROM Mail_Inbox_Links WHERE MailID = ${mailIDExpression};`);
  }
  if (hasMailSectionsTable()) {
    statements.push(`DELETE FROM Mail_Inbox_Sections WHERE MailID = ${mailIDExpression};`);
  }
  if (hasMailInboxTable()) {
    statements.push(`DELETE FROM Mail_Inbox WHERE MailID = ${mailIDExpression};`);
  }

  return statements.join("\n");
}

function dropBrokenInboxCleanupTriggers() {
  for (const triggerName of mailCleanupTriggerNames) {
    queryDB(`DROP TRIGGER IF EXISTS ${triggerName}`, [], "run");
  }
}

function installBrokenInboxCleanupTriggers() {
  dropBrokenInboxCleanupTriggers();

  if (!hasMailInboxTable()) {
    return false;
  }

  const inboxBrokenCondition = brokenInboxTriggerCondition("Mail_Inbox", "NEW", inboxTextColumns);
  const sectionBrokenCondition = brokenInboxTriggerCondition("Mail_Inbox_Sections", "NEW", sectionTextColumns);

  if (inboxBrokenCondition) {
    for (const [triggerName, action] of [
      ["cleanup_invalid_mail_inbox_insert", "INSERT"],
      ["cleanup_invalid_mail_inbox_update", "UPDATE"]
    ]) {
      queryDB(`
        CREATE TRIGGER ${triggerName}
        AFTER ${action} ON Mail_Inbox
        FOR EACH ROW
        WHEN ${inboxBrokenCondition}
        BEGIN
          ${mailCleanupStatements("NEW.MailID")}
        END;
      `, [], "run");
    }
  }

  if (hasMailSectionsTable() && sectionBrokenCondition) {
    for (const [triggerName, action] of [
      ["cleanup_invalid_mail_section_insert", "INSERT"],
      ["cleanup_invalid_mail_section_update", "UPDATE"]
    ]) {
      queryDB(`
        CREATE TRIGGER ${triggerName}
        AFTER ${action} ON Mail_Inbox_Sections
        FOR EACH ROW
        WHEN ${sectionBrokenCondition}
        BEGIN
          ${mailCleanupStatements("NEW.MailID")}
        END;
      `, [], "run");
    }
  }

  return !!(inboxBrokenCondition || sectionBrokenCondition);
}

export function cleanupBrokenInboxMessages({ installTriggers = true } = {}) {
  if (!hasMailInboxTable()) {
    return { removed: 0, triggersInstalled: false };
  }

  const whereClause = brokenInboxWhereClause();
  if (!whereClause) {
    return {
      removed: 0,
      triggersInstalled: installTriggers ? installBrokenInboxCleanupTriggers() : false
    };
  }

  const brokenRows = queryDB(`
    SELECT DISTINCT mi.MailID
    FROM Mail_Inbox mi
    ${hasMailSectionsTable() ? "LEFT JOIN Mail_Inbox_Sections mis ON mis.MailID = mi.MailID" : ""}
    WHERE ${whereClause}
  `, [], "allRows") || [];

  const removed = deleteMailRows(brokenRows.map((row) => row[0]));
  const triggersInstalled = installTriggers ? installBrokenInboxCleanupTriggers() : false;

  return { removed, triggersInstalled };
}


const invertedDifficultyDict = Object.fromEntries(
  Object.entries(difficultyDict).map(([key, entry]) => [entry.name, Number(key)])
);

export function manageDifficultyTriggers(triggerList) {
  if (triggerList.statDif !== undefined) manageDesignBoostTriggers(triggerList.statDif);
  if (triggerList.designTimeDif !== undefined) manageDesignTimeTriggers(triggerList.designTimeDif);
  if (triggerList.lightDif !== undefined) manageWeightTrigger(triggerList.lightDif);
  if (triggerList.buildDif !== undefined) manageInstantBuildTriggers(triggerList.buildDif);
  if (triggerList.researchDif !== undefined) manageResearchTriggers(triggerList.researchDif);
}

export function manageWeightTrigger(triggerLevel) {
  queryDB("DROP TRIGGER IF EXISTS reduced_weight_reducedWeight", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS reduced_weight_normal", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS reduced_weight_extraHard", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS reduced_weight_extreme", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS reduced_weight_impossible", [], 'run');
  triggerLevel = parseInt(triggerLevel);
  let triggerSQL = "";
  if (triggerLevel > 0) {
    if (triggerLevel === 1) {
      triggerSQL = `
          CREATE TRIGGER reduced_weight_extraHard
          AFTER INSERT ON Parts_Designs_StatValues
          FOR EACH ROW
          WHEN (
            SELECT TeamID FROM Parts_Designs WHERE DesignID = NEW.DesignID
          ) != (SELECT TeamID FROM Player)
          AND NEW.PartStat = 15
          BEGIN
            UPDATE Parts_Designs_StatValues
            SET 
              Value = 200,
              unitValue = (
                SELECT CASE PD.PartType
                  WHEN 3 THEN 4340
                  WHEN 4 THEN 1800
                  WHEN 5 THEN 2240
                  WHEN 6 THEN 3300
                  WHEN 7 THEN 2680
                  WHEN 8 THEN 2180
                  ELSE value
                END
                FROM Parts_Designs PD
                WHERE PD.DesignID = NEW.DesignID
              )
            WHERE DesignID = NEW.DesignID
            AND PartStat = 15;
          END;
        `;
    } else if (triggerLevel === 5) {
      triggerSQL = `
          CREATE TRIGGER reduced_weight_impossible
          AFTER INSERT ON Parts_Designs_StatValues
          FOR EACH ROW
          WHEN (
            SELECT TeamID FROM Parts_Designs WHERE DesignID = NEW.DesignID
          ) != (SELECT TeamID FROM Player)
          AND NEW.PartStat = 15
          BEGIN
            UPDATE Parts_Designs_StatValues
            SET 
              Value = 0,
              unitValue = (
                SELECT CASE PD.PartType
                  WHEN 3 THEN 3800
                  WHEN 4 THEN 1250
                  WHEN 5 THEN 1650
                  WHEN 6 THEN 2750
                  WHEN 7 THEN 2100
                  WHEN 8 THEN 1700
                  ELSE value
                END
                FROM Parts_Designs PD
                WHERE PD.DesignID = NEW.DesignID
              )
            WHERE DesignID = NEW.DesignID
            AND PartStat = 15;
          END;
        `;
    }
    if (triggerSQL) queryDB(triggerSQL, [], 'run');
  }
}

export function manageDesignTimeTriggers(triggerLevel) {
  queryDB("DROP TRIGGER IF EXISTS designTime_extraHard", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS designTime_brutal", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS designTime_unfair", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS designTime_insane", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS designTime_impossible", [], 'run');
}

export function manageDesignBoostTriggers(triggerLevel) {
  triggerLevel = parseInt(triggerLevel);
  queryDB("DROP TRIGGER IF EXISTS difficulty_reducedWeight", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS difficulty_extraHard", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS difficulty_reducedWeight", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS difficulty_brutal", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS difficulty_unfair", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS difficulty_insane", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS difficulty_impossible", [], 'run');
  let triggerSQL = "";
  if (triggerLevel > 0) {
    const triggerName = `difficulty_${difficultyDict[triggerLevel].name}`;
    const increase_perc = difficultyDict[triggerLevel].perc;
    const increase_7and8 = difficultyDict[triggerLevel]["7and8"];
    const increase_9 = difficultyDict[triggerLevel]["9"];
    triggerSQL = `
        CREATE TRIGGER ${triggerName}
        AFTER INSERT ON Parts_Designs_StatValues
        FOR EACH ROW
        WHEN (
          SELECT TeamID FROM Parts_Designs WHERE DesignID = NEW.DesignID
          AND ValidFrom = (SELECT CurrentSeason FROM Player_State)
        ) != (SELECT TeamID FROM Player)
        AND NEW.PartStat != 15
        BEGIN
          UPDATE Parts_Designs_StatValues
          SET 
            unitValue = CASE
              WHEN NEW.PartStat IN (7, 8) THEN unitValue + ${increase_7and8}
              WHEN NEW.PartStat = 9 THEN unitValue + ${increase_9}
              ELSE unitValue + ${increase_perc}
            END,
            Value = CASE
              WHEN NEW.PartStat IN (0, 1, 2, 3, 4, 5) THEN (unitValue + ${increase_perc}) * 10
              WHEN NEW.PartStat = 6 THEN ((unitValue + ${increase_perc}) - 90) * 1000 / 10
              WHEN NEW.PartStat = 7 THEN (unitValue + ${increase_7and8} - 3) / 0.002
              WHEN NEW.PartStat = 8 THEN (unitValue + ${increase_7and8} - 5) / 0.002
              WHEN NEW.PartStat = 9 THEN (unitValue + ${increase_9} - 7) / 0.001
              WHEN NEW.PartStat = 10 THEN ((unitValue + ${increase_perc}) - 90) * 1000 / 10
              WHEN NEW.PartStat = 11 THEN (85 - (unitValue + ${increase_perc})) * 1000 / 20
              WHEN NEW.PartStat = 12 THEN ((unitValue + ${increase_perc}) - 70) * 1000 / 15
              WHEN NEW.PartStat = 13 THEN (unitValue + ${increase_perc}) * 10
              WHEN NEW.PartStat = 14 THEN (85 - (unitValue + ${increase_perc})) * 1000 / 15
              WHEN NEW.PartStat = 15 THEN ((unitValue + ${increase_perc}) - 40) * 1000 / 30
              WHEN NEW.PartStat = 18 THEN ((unitValue + ${increase_perc}) - 40) * 1000 / 30
              WHEN NEW.PartStat = 19 THEN ((unitValue + ${increase_perc}) - 40) * 1000 / 30
              ELSE NULL
            END
          WHERE DesignID = NEW.DesignID
          AND PartStat = NEW.PartStat AND PartStat != 15;
          
          UPDATE Parts_TeamExpertise
          SET Expertise = Expertise * (
              (SELECT Value
              FROM Parts_Designs_StatValues
              WHERE DesignID = NEW.DesignID
                AND PartStat = NEW.PartStat)
              /
              COALESCE(
                (SELECT Value
                FROM Parts_Designs_StatValues
                WHERE PartStat = NEW.PartStat
                  AND DesignID = (
                      SELECT MAX(DesignID)
                      FROM Parts_Designs
                      WHERE DesignID < NEW.DesignID
                        AND PartType = (SELECT PartType 
                                        FROM Parts_Designs 
                                        WHERE DesignID = NEW.DesignID)
                        AND TeamID = (SELECT TeamID 
                                      FROM Parts_Designs 
                                      WHERE DesignID = NEW.DesignID)
                  )
                ),
                (SELECT Value 
                FROM Parts_Designs_StatValues 
                WHERE DesignID = NEW.DesignID 
                  AND PartStat = NEW.PartStat
                )
              )
          )
          WHERE TeamID = (SELECT TeamID FROM Parts_Designs WHERE DesignID = NEW.DesignID)
            AND PartType = (SELECT PartType FROM Parts_Designs WHERE DesignID = NEW.DesignID)
            AND PartStat = NEW.PartStat;

        END;
      `;
    queryDB(triggerSQL, [], 'run');
  }
}

export function manageInstantBuildTriggers(triggerLevel) {
  queryDB("DROP TRIGGER IF EXISTS instant_build_insane", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS instant_build_impossible", [], 'run');
}

export function manageResearchTriggers(triggerLevel) {
  queryDB("DROP TRIGGER IF EXISTS research_reducedWeight", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS research_extraHard", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS research_brutal", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS research_unfair", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS research_insane", [], 'run');
  queryDB("DROP TRIGGER IF EXISTS research_impossible", [], 'run');
  triggerLevel = parseInt(triggerLevel);
  let triggerSQL = "";
  if (triggerLevel > 0) {
    const triggerName = `research_${difficultyDict[triggerLevel].name}`;
    const researchExp = difficultyDict[triggerLevel].research;
    triggerSQL = `
        CREATE TRIGGER ${triggerName}
        AFTER UPDATE ON Parts_Designs
        FOR EACH ROW
        WHEN NEW.DesignWork >= NEW.DesignWorkMax
        AND NEW.TeamID != (SELECT TeamID FROM Player)
        AND NEW.ValidFrom = (SELECT CurrentSeason FROM Player_State) + 1
        BEGIN
          UPDATE Parts_Designs_StatValues
          SET ExpertiseGain = ExpertiseGain + ${researchExp}
          WHERE DesignID = NEW.DesignID;
          
          UPDATE Parts_TeamExpertise
          SET NextSeasonExpertise = NextSeasonExpertise + ${researchExp / 2}
          WHERE TeamID = NEW.TeamID
          AND PartType = NEW.PartType;
        END;
      `;
    queryDB(triggerSQL, [], 'run');
  }
}

export function upgradeFactories(triggerLevel) {
  if (triggerLevel === 4) {
    queryDB("UPDATE Buildings_HQ SET BuildingID = 34, DegradationValue = 1 WHERE BuildingType = 3 AND TeamID != (SELECT TeamID FROM Player) AND BuildingID < 34", [], 'run');
  } else if (triggerLevel === 6) {
    queryDB("UPDATE Buildings_HQ SET BuildingID = 35, DegradationValue = 1 WHERE BuildingType = 3 AND TeamID != (SELECT TeamID FROM Player) AND BuildingID < 35", [], 'run');
  } else if (triggerLevel === -1) {
    queryDB("UPDATE Buildings_HQ SET BuildingID = 33, DegradationValue = 1 WHERE BuildingType = 3 AND TeamID != (SELECT TeamID FROM Player) AND BuildingID >= 34", [], 'run');
  }
}

export function manageRefurbishTrigger(type) {
  queryDB("DROP TRIGGER IF EXISTS refurbish_fix", [], 'run');
  if (type === 1) {
    const triggerSQL = `
        CREATE TRIGGER refurbish_fix
        AFTER UPDATE ON Buildings_HQ
        FOR EACH ROW
        BEGIN
          UPDATE Buildings_HQ
          SET DegradationValue = 1
          WHERE DegradationValue < 0.7
          AND TeamID != (SELECT TeamID FROM Player);
        END;
      `;
    queryDB(triggerSQL, [], 'run');
  }
}

export function fetchExistingTriggers() {
  let highest_difficulty = 0;
  const triggerList = {
    lightDif: -1,
    researchDif: -1,
    buildDif: -1,
    statDif: -1,
    designTimeDif: -1
  };
  let refurbish = 0;
  let frozenMentality = 0;
  let freezeDevelopment = 0;
  const triggers = queryDB("SELECT name FROM sqlite_master WHERE type='trigger';", [], "allRows");
  if (triggers && triggers.length) {
    triggers.forEach(row => {
      const triggerName = row[0];
      if (triggerName === "freeze_development") {
        freezeDevelopment = 1;
      }
      const parts = triggerName.split("_");
      const dif = parts[parts.length - 1];
      const dif_level = invertedDifficultyDict[dif] !== undefined ? invertedDifficultyDict[dif] : 0;
      const type_trigger = parts[0];

      if (type_trigger === "difficulty") {
        triggerList.statDif = dif_level;
      } else if (type_trigger === "designTime") {
        triggerList.designTimeDif = dif_level;
      } else if (type_trigger === "instant") {
        triggerList.buildDif = dif_level;
      } else if (type_trigger === "research") {
        triggerList.researchDif = dif_level;
      } else if (type_trigger === "reduced") {
        if (dif_level === 6) {
          triggerList.lightDif = 2;
        }
        else{
          triggerList.lightDif = dif_level;
        }
      } else if (type_trigger === "refurbish") {
        refurbish = 1;
      } else if (type_trigger === "clear") {
        frozenMentality = 1;
      }
      
      if (dif_level > highest_difficulty) highest_difficulty = dif_level;
    });
  }
  return { highest_difficulty, triggerList, refurbish, frozenMentality, freezeDevelopment };
}


export function deleteProblematicTriggers() {
  const triggerStartNames = ["trg_injury_revert"];
  for (const startName of triggerStartNames) {
    const triggers = queryDB("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE ?;", [`${startName}%`], "allRows") || [];
    triggers.forEach(row => {
      const triggerName = row?.[0];
      if (!triggerName) return;
      const escaped = String(triggerName).replace(/"/g, '""');
      queryDB(`DROP TRIGGER IF EXISTS "${escaped}"`, [], 'run');
    });
  }

  queryDB("DROP TABLE IF EXISTS Custom_Injury_Swaps;", [], 'run');
}


export function editFreezeMentality(state) {
  if (state === 0) {
    queryDB("DROP TRIGGER IF EXISTS update_Opinion_After_Insert;", [], 'run');
    queryDB("DROP TRIGGER IF EXISTS update_Opinion_After_Update;", [], 'run');
    queryDB("DROP TRIGGER IF EXISTS clear_Staff_Mentality_Statuses;", [], 'run');
    queryDB("DROP TRIGGER IF EXISTS clear_Staff_Mentality_AreaOpinions;", [], 'run');
    queryDB("DROP TRIGGER IF EXISTS clear_Staff_Mentality_Events;", [], 'run');
    queryDB("DROP TRIGGER IF EXISTS reset_Staff_State;", [], 'run');
  } else {
    queryDB(`
      CREATE TRIGGER IF NOT EXISTS update_Opinion_After_Insert
      AFTER INSERT ON Staff_Mentality_AreaOpinions
      BEGIN
        UPDATE Staff_Mentality_AreaOpinions
        SET Opinion = 2
        WHERE Opinion != 2;
      END;
    `, [], 'run');
    queryDB(`
      CREATE TRIGGER IF NOT EXISTS update_Opinion_After_Update
      AFTER UPDATE OF Opinion ON Staff_Mentality_AreaOpinions
      BEGIN
        UPDATE Staff_Mentality_AreaOpinions
        SET Opinion = 2
        WHERE Opinion != 2;
      END;
    `, [], 'run');
    queryDB(`
      CREATE TRIGGER IF NOT EXISTS clear_Staff_Mentality_Statuses
      AFTER INSERT ON Staff_Mentality_Statuses
      BEGIN
        DELETE FROM Staff_Mentality_Statuses;
      END;
    `, [], 'run');
    queryDB(`
      CREATE TRIGGER IF NOT EXISTS clear_Staff_Mentality_Events
      AFTER INSERT ON Staff_Mentality_Events
      BEGIN
        DELETE FROM Staff_Mentality_Events;
      END;
    `, [], 'run');
    queryDB(`
      CREATE TRIGGER IF NOT EXISTS reset_Staff_State
      AFTER UPDATE ON Staff_State
      BEGIN
        UPDATE Staff_State
        SET Mentality = 50, MentalityOpinion = 2;
      END;
    `, [], 'run');
  }
}

const FREEZE_DEVELOPMENT_TRIGGERS = [
  "freeze_development",
  // Triggers from upstream's stats-snapshot freeze (3.6.x). This app uses the design-work freeze below,
  // so they are always dropped together with the snapshot table.
  "freeze_development_stats_update",
  "freeze_development_expertise_insert",
  "freeze_development_expertise_update",
  "freeze_development_design_complete"
];

// Freezing stops AI design work altogether: any change to an AI design's progress or dates is reverted,
// so AI teams cannot finish or start new car parts while the freeze is on.
export function editFreezeDevelopment(state) {
  FREEZE_DEVELOPMENT_TRIGGERS.forEach(name => queryDB(`DROP TRIGGER IF EXISTS ${name}`, [], 'run'));
  queryDB("DROP TABLE IF EXISTS Custom_Frozen_Car_Development", [], 'run');

  if (parseInt(state) !== 1) return;

  queryDB(`
      CREATE TRIGGER freeze_development
      AFTER UPDATE ON Parts_Designs
      FOR EACH ROW
      WHEN NEW.TeamID != (SELECT TeamID FROM Player)
      AND NEW.PartType BETWEEN 3 AND 8
      AND (
        NEW.DesignWork != OLD.DesignWork OR
        NEW.DayCompleted != OLD.DayCompleted OR
        NEW.ValidFrom != OLD.ValidFrom OR
        NEW.DayCreated != OLD.DayCreated
      )
      BEGIN
        UPDATE Parts_Designs
        SET 
          DesignWork = OLD.DesignWork,
          DayCompleted = OLD.DayCompleted,
          ValidFrom = OLD.ValidFrom,
          DayCreated = OLD.DayCreated
        WHERE rowid = NEW.rowid;
      END;
    `, [], 'run');
}

export function isFreezeDevelopmentActive() {
  return !!queryDB(
    "SELECT name FROM sqlite_master WHERE type='trigger' AND name='freeze_development'",
    [], 'singleValue'
  );
}

// Saves frozen by upstream's editor use a stats snapshot that still lets AI teams build parts.
// Convert them to this app's design-work freeze, and drop any leftover upstream triggers or table.
export function normalizeFreezeDevelopment() {
  const freezeTable = queryDB(
    "SELECT tbl_name FROM sqlite_master WHERE type='trigger' AND name='freeze_development'",
    [], 'singleValue'
  );
  const hasUpstreamParts = !!queryDB(
    `SELECT name FROM sqlite_master
     WHERE (type='trigger' AND name LIKE 'freeze_development_%')
        OR (type='table' AND name='Custom_Frozen_Car_Development')
     LIMIT 1`,
    [], 'singleValue'
  );

  if (freezeTable === "Parts_Designs" && !hasUpstreamParts) return "unchanged";
  if (!freezeTable && !hasUpstreamParts) return "unchanged";

  editFreezeDevelopment(freezeTable ? 1 : 0);
  return freezeTable ? "converted" : "cleaned";
}
