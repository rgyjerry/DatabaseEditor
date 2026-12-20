import { queryDB } from "../dbManager";
import { inverted_countries_abreviations } from "./countries.js";
import { fetchDriverCode } from "./dbUtils.js";

// Constantes para referencias en la edición de mentalidad
export const driverStats = [2, 3, 4, 5, 6, 7, 8, 9, 10];
export const mainStatsByStaffType = {
  "0": driverStats,
  "1": [0, 1, 14, 15, 16, 17],
  "2": [13, 25, 43],
  "3": [19, 20, 26, 27, 28, 29, 30, 31],
  "4": [11, 22, 23, 24]
};

export const mentalityAreas = {
  0: [5, 11, 13, 9],
  1: [0, 2, 6, 7, 8, 14],
  2: [1, 3, 4, 12, 10]
};

export const mentalityEvents = {
  0: [1, 7, 10, 13, 15, 19],
  1: [2, 11, 12, 14, 16, 20, 21],
  2: [0, 3, 4, 5, 6, 8, 9, 17, 18]
};

export const mentalityOpinions = {
  0: 10,
  1: 3,
  2: 0,
  3: -4,
  4: -10
};

export const mentalityOverall = {
  0: 95,
  1: 79,
  2: 59,
  3: 24,
  4: 5
};

// Editar estadísticas de un Staff (driver o staff general)
export function editStats(driverID, type, stats, retirement, driverNum, wants1) {
  //creat sttasParasm from stats string to an array
  const statsParams = stats.split(" ");


  if (type === "0") {
    const isStats = queryDB(`
      SELECT *
      FROM Staff_performanceStats
      WHERE StaffID = ?
    `, [driverID], 'singleRow');

    if (isStats) {
      queryDB(`
        UPDATE Staff_performanceStats
        SET Val = CASE StatID
          WHEN 2  THEN ?
          WHEN 3  THEN ?
          WHEN 4  THEN ?
          WHEN 5  THEN ?
          WHEN 6  THEN ?
          WHEN 7  THEN ?
          WHEN 8  THEN ?
          WHEN 9  THEN ?
          WHEN 10 THEN ?
          ELSE Val
        END
        WHERE StaffID = ?
      `, [
        statsParams[0],
        statsParams[1],
        statsParams[2],
        statsParams[3],
        statsParams[4],
        statsParams[5],
        statsParams[6],
        statsParams[7],
        statsParams[8],
        driverID
      ], 'run');
    } else {
      const statsArray = statsParams.slice(2, 11);
      statsArray.forEach((newStat, i) => {
        const statID = driverStats[i];
        queryDB(`
          INSERT INTO Staff_performanceStats (StaffID, StatID, Val, Max)
          VALUES (?, ?, ?, 100)
        `, [driverID, statID, newStat], 'run');
      });
    }
    queryDB(`
      UPDATE Staff_DriverData
      SET Improvability = ?, Aggression = ?
      WHERE StaffID = ?
    `, [statsParams[9], statsParams[10], driverID], 'run');
    queryDB(`
      UPDATE Staff_GameData
      SET RetirementAge = ?
      WHERE StaffID = ?
    `, [retirement, driverID], 'run');

    changeDriverNumber(driverID, driverNum);

    queryDB(`
      UPDATE Staff_DriverData
      SET WantsChampionDriverNumber = ?
      WHERE StaffID = ?
    `, [wants1, driverID], 'run');
  }
  else if (type === "1") {
    queryDB(`
      UPDATE Staff_performanceStats
      SET Val = CASE StatID
        WHEN 0  THEN ?
        WHEN 1  THEN ?
        WHEN 14 THEN ?
        WHEN 15 THEN ?
        WHEN 16 THEN ?
        WHEN 17 THEN ?
        ELSE Val
      END
      WHERE StaffID = ?
    `, [
        statsParams[0],
        statsParams[1],
        statsParams[2],
        statsParams[3],
        statsParams[4],
        statsParams[5],
        driverID
    ], 'run');
    queryDB(`
      UPDATE Staff_GameData
      SET RetirementAge = ?
      WHERE StaffID = ?
    `, [retirement, driverID], 'run');
  }
  else if (type === "2") {
    queryDB(`
      UPDATE Staff_performanceStats
      SET Val = CASE StatID
        WHEN 13 THEN ?
        WHEN 25 THEN ?
        WHEN 43 THEN ?
        ELSE Val
      END
      WHERE StaffID = ?
    `, [
        statsParams[0],
        statsParams[1],
        statsParams[2],
        driverID
    ], 'run');
    queryDB(`
      UPDATE Staff_GameData
      SET RetirementAge = ?
      WHERE StaffID = ?
    `, [retirement, driverID], 'run');
  }
  else if (type === "3") {
    queryDB(`
      UPDATE Staff_performanceStats
      SET Val = CASE StatID
        WHEN 19 THEN ?
        WHEN 20 THEN ?
        WHEN 26 THEN ?
        WHEN 27 THEN ?
        WHEN 28 THEN ?
        WHEN 29 THEN ?
        WHEN 30 THEN ?
        WHEN 31 THEN ?
        ELSE Val
      END
      WHERE StaffID = ?
    `, [
        statsParams[0],
        statsParams[1],
        statsParams[2],
        statsParams[3],
        statsParams[4],
        statsParams[5],
        statsParams[6],
        statsParams[7],
        driverID
    ], 'run');
    queryDB(`
      UPDATE Staff_GameData
      SET RetirementAge = ?
      WHERE StaffID = ?
    `, [retirement, driverID], 'run');
  }
  else if (type === "4") {
    queryDB(`
      UPDATE Staff_performanceStats
      SET Val = CASE StatID
        WHEN 11 THEN ?
        WHEN 22 THEN ?
        WHEN 23 THEN ?
        WHEN 24 THEN ?
        ELSE Val
      END
      WHERE StaffID = ?
    `, [
        statsParams[0],
        statsParams[1],
        statsParams[2],
        statsParams[3],
        driverID
    ], 'run');
    queryDB(`
      UPDATE Staff_GameData
      SET RetirementAge = ?
      WHERE StaffID = ?
    `, [retirement, driverID], 'run');
  }
}

export function setMainStatsForStaff(staffID, type, value) {
  const safeStaffID = Number.parseInt(String(staffID), 10);
  const statValue = Math.max(0, Math.min(100, Number.parseInt(String(value), 10)));
  const statIDs = mainStatsByStaffType[String(type)] || [];

  if (!Number.isInteger(safeStaffID) || !Number.isFinite(statValue) || statIDs.length === 0) {
    return 0;
  }

  statIDs.forEach((statID) => {
    const exists = queryDB(`
      SELECT 1
      FROM Staff_performanceStats
      WHERE StaffID = ?
        AND StatID = ?
    `, [safeStaffID, statID], "singleValue");

    if (exists) {
      queryDB(`
        UPDATE Staff_performanceStats
        SET Val = ?
        WHERE StaffID = ?
          AND StatID = ?
      `, [statValue, safeStaffID, statID], "run");
    }
    else {
      queryDB(`
        INSERT INTO Staff_performanceStats (StaffID, StatID, Val, Max)
        VALUES (?, ?, ?, 100)
      `, [safeStaffID, statID, statValue], "run");
    }
  });

  return statIDs.length;
}

export function changeDriverNumber(driverID, newNumber) {
  const oldNum = queryDB(`
    SELECT Number
    FROM Staff_DriverNumbers
    WHERE CurrentHolder = ?
  `, [driverID], 'singleValue');
  if (oldNum) {
    queryDB(`
      UPDATE Staff_DriverNumbers
      SET CurrentHolder = NULL
      WHERE Number = ?
    `, [oldNum], 'run');
  }
  const oldHolderOfNum = queryDB(`
    SELECT CurrentHolder
    FROM Staff_DriverNumbers
    WHERE Number = ?
  `, [newNumber], 'singleValue');
  if (oldHolderOfNum) {
    const emptyNumbers = queryDB(`
      SELECT Number FROM Staff_DriverNumbers 
      WHERE CurrentHolder IS NULL
    `, [], 'allRows');
    if (emptyNumbers.length) {
      const randomNum = emptyNumbers[Math.floor(Math.random() * emptyNumbers.length)][0];

      queryDB(`
        UPDATE Staff_DriverNumbers SET CurrentHolder = ? WHERE Number = ?
      `, [oldHolderOfNum, randomNum], 'run');
    }
  }
  queryDB(`
    UPDATE Staff_DriverNumbers
    SET CurrentHolder = ?
    WHERE Number = ?
  `, [driverID, newNumber], 'run');
}

// The game stores typed names as [STRING_LITERAL:Value=|...|], so these characters would break them
const NAME_FORBIDDEN_CHARACTERS = /[|\[\]]/;

function checkNameText(text, what) {
  if (NAME_FORBIDDEN_CHARACTERS.test(text)) {
    throw new Error(`${what} can't contain |, [ or ]`);
  }
}

export function editName(driverID, newName) {
  const parts = String(newName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    throw new Error("Enter a first and a last name");
  }
  const newFirstName = parts[0];
  const newLastName = parts.slice(1).join(" ");
  checkNameText(newFirstName, "A name");
  checkNameText(newLastName, "A name");
  const stringLiteralFirstName = `[STRING_LITERAL:Value=|${newFirstName}|]`;
  const stringLiteralLastName = `[STRING_LITERAL:Value=|${newLastName}|]`;
  queryDB(`
    UPDATE Staff_BasicData
    SET FirstName = ?,
        LastName = ?
    WHERE StaffID = ?
  `, [stringLiteralFirstName, stringLiteralLastName, driverID], 'run');
}

export function editCode(driverID, newCode) {
  const code = String(newCode ?? "").trim();
  if (!code) {
    throw new Error("Enter a driver code");
  }
  checkNameText(code, "A driver code");
  // The same code as shown (the game's [DriverCode_Nor] shows as NOR) is no change: keep the
  // game's own form rather than storing it as a literal
  if (code.toUpperCase() === fetchDriverCode(driverID)) return;
  const stringLiteralCode = `[STRING_LITERAL:Value=|${code}|]`;
  queryDB(`
    UPDATE Staff_DriverData
    SET DriverCode = ?
    WHERE StaffID = ?
  `, [stringLiteralCode, driverID], 'run');
}

function fetchCountryIdFromNationalityCode(codeRaw) {
  const code = String(codeRaw || "").trim().toUpperCase();
  if (!code) return null;

  const nationalityName = inverted_countries_abreviations[code] || "";
  if (!nationalityName) return null;

  const key = nationalityName.replace(/\s+/g, "");
  return queryDB(`
    SELECT CountryID
    FROM Countries
    WHERE Name LIKE ?
    LIMIT 1
  `, [`%[Nationality_${key}]%`], 'singleValue');
}

export function editGeneratedStaffBasicData(driverID, countryId, nationalityCode, faceType, faceIndex, ageType) {
  const resolvedCountryId = fetchCountryIdFromNationalityCode(nationalityCode) ?? countryId;

  if (resolvedCountryId === "" || resolvedCountryId === null || resolvedCountryId === undefined) {
    queryDB(`
    UPDATE Staff_BasicData
    SET FaceType = ?,
        FaceIndex = ?,
        AgeType = ?
    WHERE StaffID = ?
  `, [faceType, faceIndex, ageType, driverID], 'run');
    return;
  }

  queryDB(`
    UPDATE Staff_BasicData
    SET CountryID = ?,
        FaceType = ?,
        FaceIndex = ?,
        AgeType = ?
    WHERE StaffID = ?
  `, [resolvedCountryId, faceType, faceIndex, ageType, driverID], 'run');
}

// Helpers de fechas
export function excelToDate(excelDate) {
  const baseUTC = Date.UTC(1899, 11, 30); // 1899-12-30 UTC
  return new Date(baseUTC + excelDate * 86400000);
}

export function dateToExcel(date) {
  const baseUTC = Date.UTC(1899, 11, 30);
  const utcMidnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return Math.floor((utcMidnight - baseUTC) / 86400000);
}

export function excelFromYMD(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return dateToExcel(d);
}

export function changeYearsInExcelDate(excelDate, years) {
  // Excel days count from midnight UTC, so the calendar date is read in UTC too.
  const oldDate = excelToDate(excelDate);
  const newYear = oldDate.getUTCFullYear() + years;
  let newDate = new Date(Date.UTC(newYear, oldDate.getUTCMonth(), oldDate.getUTCDate()));
  if (newDate.getUTCMonth() !== oldDate.getUTCMonth()) {
    // 29 February in a year without one
    newDate = new Date(Date.UTC(newYear, 1, 28));
  }
  const newExcelDate = dateToExcel(newDate);
  return { newDate, newExcelDate };
}

export function editAge(driverID, ageGap) {
  const gap = Number(ageGap);
  if (!Number.isInteger(gap)) {
    throw new Error("The age change must be a whole number of years");
  }
  // Saving the stats always sends the age; leave the date of birth alone when it didn't change.
  if (gap === 0) return;
  const driverBirthdate = queryDB(`
    SELECT DOB
    FROM Staff_BasicData
    WHERE StaffID = ?
  `, [driverID], 'singleValue');
  const { newDate, newExcelDate } = changeYearsInExcelDate(driverBirthdate, gap);
  // The game writes DOB_ISO as YYYY-MM-DD with zero padding
  const pad = (value) => String(value).padStart(2, "0");
  const dobIso = `${newDate.getUTCFullYear()}-${pad(newDate.getUTCMonth() + 1)}-${pad(newDate.getUTCDate())}`;
  queryDB(`
    UPDATE Staff_BasicData
    SET DOB = ?,
        DOB_ISO = ?
    WHERE StaffID = ?
  `, [newExcelDate, dobIso, driverID], 'run');
}

export function editMentality(driverID, mentalityStr) {
  if (mentalityStr == null || String(mentalityStr) === "-1") return;
  const mentalityArray = String(mentalityStr).trim().split(/\s+/);
  // Writing the levels rewrites every mentality event and status of the person and their
  // overall mentality, so levels equal to the stored ones are no change and write nothing
  const stored = queryDB(`
    SELECT Category, Opinion
    FROM Staff_Mentality_AreaOpinions
    WHERE StaffID = ?
  `, [driverID], 'allRows') || [];
  const storedByArea = new Map(stored.map(([category, opinion]) => [Number(category), Number(opinion)]));
  if (mentalityArray.every((value, area) => storedByArea.get(area) === Number(value))) return;
  let sum = 0;
  mentalityArray.forEach((value, area) => {
    queryDB(`
    UPDATE Staff_Mentality_AreaOpinions
    SET Opinion = ?
    WHERE StaffID = ?
      AND Category = ?
  `, [value, driverID, area], 'run');
    const statuses = mentalityAreas[area];
    const events = mentalityEvents[area];
    sum += parseInt(value, 10);
    statuses.forEach(status => {
      queryDB(`
      UPDATE Staff_Mentality_Statuses
      SET Opinion = ?,
          Value = ?
      WHERE StaffID = ?
        AND Status = ?
    `, [value, mentalityOpinions[value], driverID, status], 'run');
    });
    events.forEach(ev => {
      queryDB(`
      UPDATE Staff_Mentality_Events
      SET Opinion = ?,
          Value = ?
      WHERE StaffID = ?
        AND Event = ?
    `, [value, mentalityOpinions[value], driverID, ev], 'run');
    });
  });
  const average = Math.floor(sum / 3);
  queryDB(`
  UPDATE Staff_State
  SET Mentality = ?,
      MentalityOpinion = ?
  WHERE StaffID = ?
`, [mentalityOverall[average], average, driverID], 'run');
}

export function editRetirement(driverID, value) {
  queryDB(`
    UPDATE Staff_GameData
    SET Retired = ?
    WHERE StaffID = ?
  `, [value, driverID], 'run');
}

export function editSuperlicense(driverID, value) {
  queryDB(`
    UPDATE Staff_DriverData
    SET HasSuperLicense = ?,
        HasRacedEnoughToJoinF1 = ?
    WHERE StaffID = ?
  `, [value, value, driverID], 'run');
}

export function editMarketability(driverID, value) {
  queryDB(`
    UPDATE Staff_DriverData
    SET Marketability = ?
    WHERE StaffID = ?
  `, [value, driverID], 'run');
}

export function setAllDriversStatsTo85() {
  queryDB(`
    UPDATE Staff_performanceStats
    SET Val = 85
    WHERE StaffID IN (SELECT StaffID FROM Staff_DriverData)
  `, [], 'run');
}
