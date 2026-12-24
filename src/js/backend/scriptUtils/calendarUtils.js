import { queryDB } from "../dbManager";
import { names_full, races_names } from "../../frontend/config";
import { excelToDate } from "./eidtStatsUtils";
import { checkWhole } from "./editChecks.js";

const weatherDict = {
  "0": 1,
  "1": 2,
  "2": 4,
  "3": 8,
  "4": 16,
  "5": 32
};


export function fetchTrackMetadata() {
  return queryDB(`
    SELECT t.TrackID, t.Name, c.EnumName
    FROM Races_Tracks t
    JOIN Countries c ON c.CountryID = t.CountryID
  `).map(([trackId, name, country]) => ({ trackId, name, country }));
}

function getCurrentSeasonRow() {
  return queryDB(`
    SELECT Day, CurrentSeason
    FROM Player_State
  `, [], 'singleRow');
}

function fetchCalendarRows(seasonId) {
  return queryDB(`
    SELECT r.TrackID,
           r.WeatherStatePractice,
           r.WeatherStateQualifying,
           r.WeatherStateRace,
           r.WeekendType,
           r.State,
           t.isF2Race,
           t.IsF3Race AS isF3Race
    FROM Races r
    LEFT JOIN Races_Tracks t ON r.TrackID = t.TrackID
    WHERE r.SeasonID = ?
    ORDER BY r.Day, r.RaceID
  `, [seasonId], 'allRows') || [];
}

function mapCalendarRows(calendarRows) {
  return calendarRows.map((row) => ({
    trackId: row[0],
    weatherStatePractice: row[1],
    weatherStateQualifying: row[2],
    weatherStateRace: row[3],
    weekendType: row[4],
    state: row[5],
    isF2Race: row[6] ?? 0,
    isF3Race: row[7] ?? 0,
  }));
}

export function fetchCalendar() {
  const daySeason = getCurrentSeasonRow();

  if (!daySeason) {
    console.warn("No data found in Player_State.");
    return [];
  }

  return mapCalendarRows(fetchCalendarRows(daySeason[1]));
}

export function fetchPreviousSeasonCalendar() {
  const daySeason = getCurrentSeasonRow();

  if (!daySeason) {
    console.warn("No data found in Player_State.");
    return [];
  }

  return mapCalendarRows(fetchCalendarRows(daySeason[1] - 1));
}

// The most races a season can hold, and the weeks of the year the game's own calendars use
const CALENDARS = {
  "24": { maxRaces: 40, weeks: [11, 8, 15, 36, 24, 20, 22, 25, 26, 9, 28, 29, 34, 37, 13, 42, 41, 43, 48, 17, 33, 19, 46, 47] },
  "23": { maxRaces: 23, weeks: [12, 8, 16, 21, 20, 23, 25, 26, 10, 28, 29, 34, 36, 37, 42, 41, 43, 46, 17, 33, 19, 45, 39] },
};
const FIRST_WEEK = 8;
const LAST_WEEK = 48;
// A race that gets a new date is at least this many days away, so its weekend hasn't begun
const DAYS_BEFORE_NEW_DATE = 7;

const RACE_WAITING = 0;
const RACE_UNDER_WAY = 1;
const RACE_DONE = 2;

const SESSIONS = [
  { sent: "rainPractice", rain: "RainPractice", weather: "WeatherStatePractice", name: "Friday" },
  { sent: "rainQuali", rain: "RainQualifying", weather: "WeatherStateQualifying", name: "Saturday" },
  { sent: "rainRace", rain: "RainRace", weather: "WeatherStateRace", name: "Sunday" },
];

const trackName = (trackId) => names_full[races_names[trackId]] || `Track ${trackId}`;
const sundayOf = (day) => day + ((8 - (day % 7)) % 7);
const dayText = (day) => excelToDate(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** The Sunday of a week of a season, as the game counts days. */
function sundayOfWeek(season, week) {
  const years = season - 2023;
  const firstOfJanuary = 44927 + years * 365 + Math.floor((2 + years) / 4);
  return sundayOf(firstOfJanuary) + (week + 1) * 7;
}

function fetchSeasonRaces(season) {
  const columns = ["RaceID", "Day", "TrackID", "State", "WeekendType", ...SESSIONS.map((session) => session.weather)];
  return (queryDB(`SELECT ${columns.join(", ")} FROM Races WHERE SeasonID = ? ORDER BY Day, RaceID`, [season], 'allRows') || [])
    .map((row) => Object.fromEntries(row.map((value, i) => [columns[i], value])));
}

/** The races the page sent, each with the save's own race at that track, all checked. */
function checkRequestedRaces(racesData, stored) {
  const unused = [...stored];
  const requested = racesData.map((race) => {
    const trackId = Number(race.trackId);
    const name = trackName(trackId);
    if (!queryDB(`SELECT COUNT(*) FROM Races_Tracks WHERE TrackID = ?`, [trackId], 'singleValue')) throw new Error(`Track ${race.trackId} isn't in this save`);
    const at = unused.findIndex((candidate) => candidate.TrackID === trackId);
    const [own = null] = at < 0 ? [] : unused.splice(at, 1);
    if (!own && stored.some((candidate) => candidate.TrackID === trackId)) throw new Error(`${name} is in the calendar twice`);

    const weather = {};
    for (const { sent, weather: column, name: dayName } of SESSIONS) {
      const value = weatherDict[race[sent]];
      // A stored state the page has no picture for comes back as no value: it stays
      if (value === undefined && (!own || Object.values(weatherDict).includes(own[column]))) throw new Error(`${name}: ${dayName}'s weather isn't valid`);
      weather[column] = value ?? own[column];
    }
    const flags = [race.isF2Race, race.isF3Race].map((flag) => Number(flag) || 0);
    return { trackId, name, own, weather, flags, type: checkWhole(race.type, { label: `${name}'s format`, min: 0, max: 2 }) };
  });
  const newTracks = requested.filter((race) => !race.own).map((race) => race.trackId);
  if (new Set(newTracks).size !== newTracks.length) throw new Error("A race is in the calendar twice");
  return { requested, removed: unused };
}

/** Refuses changes to what has already happened, or to anything but weather during a weekend. */
function checkCalendarChange(requested, stored, removed) {
  const sameList = !removed.length && requested.every((race, i) => race.own === stored[i]);
  const changesFormat = (race) => race.own && race.own.WeekendType !== race.type;
  if (stored.some((race) => race.State === RACE_UNDER_WAY) && (!sameList || requested.some(changesFormat))) {
    throw new Error("A race weekend is under way: finish it in the game before changing the calendar. Only the weather can change now");
  }
  const done = stored.filter((race) => race.State === RACE_DONE);
  if (done.some((race, i) => requested[i]?.own !== race)) throw new Error("The races already run must stay first, in their own order");
  const reformatted = requested.find((race) => race.own?.State === RACE_DONE && changesFormat(race));
  if (reformatted) throw new Error(`${reformatted.name} has already been run, so its format can't change`);
  return sameList;
}

/**
 * Gives each race still to run a weekend of its own, in the order asked for. Races keep their
 * dates; as few as possible get a new one, on a weekend the calendar already used if there is
 * one, else on one the game's calendars use, else on any other, and near the old date.
 */
function chooseSundays(races, { season, today, after, weeks }) {
  const used = new Set(races.used.map(sundayOf));
  const standard = new Set(weeks.map((week) => sundayOfWeek(season, week)));
  const all = Array.from({ length: LAST_WEEK - FIRST_WEEK + 1 }, (_, i) => sundayOfWeek(season, FIRST_WEEK + i));
  const sundays = [...new Set([...all, ...used])].filter((day) => day > after).sort((a, b) => a - b);

  const cost = (race, sunday) => {
    const own = race.own && sundayOf(race.own.Day);
    if (own === sunday) return 0;
    if (sunday < today + DAYS_BEFORE_NEW_DATE) return Infinity;
    const kind = used.has(sunday) ? 0 : standard.has(sunday) ? 1 : 2;
    return (own ? 1e8 + Math.abs(sunday - own) / 7 : 0) + kind * 1e4;
  };
  const nowhere = { cost: Infinity, days: [] };
  // placed[i]: the cheapest way to place the races so far with the last of them on Sunday i
  let placed = [];
  races.waiting.forEach((race, r) => {
    let before = r === 0 ? { cost: 0, days: [] } : nowhere; // the cheapest with all on Sundays before i
    placed = sundays.map((sunday, i) => {
      const here = { cost: before.cost + cost(race, sunday), days: [...before.days, sunday] };
      if (r > 0 && placed[i].cost < before.cost) before = placed[i];
      return here;
    });
  });
  const chosen = placed.reduce((a, b) => (b.cost < a.cost ? b : a), nowhere);
  if (chosen.cost === Infinity) throw new Error("There aren't enough free weekends left this season for these races");
  return chosen.days;
}

function writeWeatherAndFormat({ own, weather, type }) {
  const set = [];
  for (const { rain, weather: column } of SESSIONS) {
    if (weather[column] !== own[column]) set.push([column, weather[column]], [rain, weather[column] >= 8 ? 1 : 0]);
  }
  if (type !== own.WeekendType) set.push(["WeekendType", type]);
  if (!set.length) return;
  queryDB(`UPDATE Races SET ${set.map(([column]) => `${column} = ?`).join(", ")} WHERE RaceID = ?`,
    [...set.map(([, value]) => value), own.RaceID], 'run');
}

function insertRace(raceId, season, day, { trackId, weather, type }) {
  // Modded tracks (e.g. Paul Ricard) have no template in the base game
  const [min, max] = queryDB(`SELECT TemperatureMin, TemperatureMax FROM Races_Templates WHERE TrackID = ?`, [trackId], 'singleRow') || [15, 30];
  const values = { RaceID: raceId, SeasonID: season, Day: day, TrackID: trackId, State: RACE_WAITING, WeekendType: type };
  for (const { rain, weather: column } of SESSIONS) {
    values[rain] = weather[column] >= 8 ? 1 : 0;
    values[column] = weather[column];
    values[rain.replace("Rain", "Temperature")] = randomInt(min, max);
  }
  queryDB(`INSERT INTO Races (${Object.keys(values).join(", ")}) VALUES (${Object.keys(values).map(() => "?").join(", ")})`, Object.values(values), 'run');
}

/**
 * Writes the calendar the page sends. A race that is moved keeps its weather, temperatures and
 * format; races that aren't moved keep their dates. Returns what changed, in words.
 */
export function editCalendar(yearIteration, racesData) {
  const { maxRaces, weeks } = CALENDARS[yearIteration] ?? { maxRaces: 0, weeks: [] };
  if (!Array.isArray(racesData) || !racesData.length) throw new Error("The calendar needs at least one race");
  if (racesData.length > maxRaces) {
    throw new Error(`The calendar supports a maximum of ${maxRaces} races.`);
  }

  const [today, season] = getCurrentSeasonRow();
  const stored = fetchSeasonRaces(season);
  const { requested, removed } = checkRequestedRaces(racesData, stored);
  const sameList = checkCalendarChange(requested, stored, removed);

  for (const race of requested) {
    if (race.own) writeWeatherAndFormat(race);
    const [f2, f3] = queryDB(`SELECT isF2Race, IsF3Race FROM Races_Tracks WHERE TrackID = ?`, [race.trackId], 'singleRow');
    if ((f2 ?? 0) !== race.flags[0] || (f3 ?? 0) !== race.flags[1]) {
      queryDB(`UPDATE Races_Tracks SET isF2Race = ?, IsF3Race = ? WHERE TrackID = ?`, [...race.flags, race.trackId], 'run');
    }
  }
  if (sameList) return "Successfully updated the calendar";

  const waiting = requested.filter((race) => race.own?.State !== RACE_DONE);
  const waitingBefore = stored.filter((race) => race.State !== RACE_DONE);
  const sundays = chooseSundays({ waiting, used: waitingBefore.map((race) => race.Day) }, {
    season, today, weeks,
    after: Math.max(0, ...stored.filter((race) => race.State === RACE_DONE).map((race) => sundayOf(race.Day))),
  });
  // A Saturday race stays on Saturday
  const days = waiting.map(({ own }, i) => sundays[i] + (own ? own.Day - sundayOf(own.Day) : 0));

  // The game numbers a season's races by date
  const ids = waitingBefore.map((race) => race.RaceID).sort((a, b) => a - b);
  let highest = queryDB(`SELECT MAX(RaceID) FROM Races`, [], 'singleValue') ?? 0;
  while (ids.length < waiting.length) ids.push(++highest);

  for (const race of removed) queryDB(`DELETE FROM Races WHERE RaceID = ?`, [race.RaceID], 'run');
  // Through negative numbers, because a race's new number may still belong to another
  for (const { own } of waiting) if (own) queryDB(`UPDATE Races SET RaceID = ? WHERE RaceID = ?`, [-own.RaceID, own.RaceID], 'run');
  waiting.forEach((race, i) => {
    if (race.own) queryDB(`UPDATE Races SET RaceID = ?, Day = ? WHERE RaceID = ?`, [ids[i], days[i], -race.own.RaceID], 'run');
    else insertRace(ids[i], season, days[i], race);
  });

  const written = fetchSeasonRaces(season);
  if (written.length !== requested.length || written.some((race, i) => race.TrackID !== requested[i].trackId)
    || new Set(written.map((race) => sundayOf(race.Day))).size !== written.length) {
    throw new Error("The save didn't keep the new calendar, so nothing was changed");
  }
  const dated = waiting.flatMap(({ own, name }, i) => (own?.Day === days[i] ? [] : [`${name} on ${dayText(days[i])}`]));
  return [
    "Successfully updated the calendar",
    dated.length > 4 ? `${dated.length} races have new dates` : dated.length && `new dates: ${dated.join(", ")}`,
  ].filter(Boolean).join("; ");
}

// Helpers

function randomInt(min, max) {
  const mn = parseInt(min, 10);
  const mx = parseInt(max, 10);
  return Math.floor(Math.random() * (mx - mn + 1)) + mn;
}
