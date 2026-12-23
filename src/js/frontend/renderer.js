import { resetTeamEditing, fillLevels, longTermObj, originalCostCap, changedTeamFacilities, changedPitCrew, refreshShownTeam, teamCod } from './teams';
import {
    resetViewer, generateYearsMenu, resetYearButtons, update_logo, setEngineAllocations, engine_names, new_drivers_table, new_teams_table,
    new_load_drivers_table, new_load_teams_table, addEngineName, deleteEngineName, reloadTables,
    populateSeasonReview,
    onSessionResultsFetched, refreshRecordsAfterDataChange
} from './seasonViewer';
import { noteInstalledLook, noteThemePicked, themeToShow } from "./styleTheme.js";
import { loadSaveTracks, combined_dict, abreviations_dict, codes_dict, logos_disc, mentality_to_global_menatality, difficultyConfig, default_dict, weightDifConfig, defaultDifficultiesConfig, themeToolbarLogos } from './config';
import {
    freeDriversDiv, insert_space, place_staff, remove_drivers, add_marquees_transfers, place_drivers, sortList, update_name,
    manage_modal,
    initFreeDriversElems
} from './transfers';
import { load_calendar, updatePreviousSeasonCalendarIcon } from './calendar';
import { renderJuniorGrid, resetJuniorView } from './juniorGrid';
  import {
      load_performance, load_performance_graph, load_attributes, manage_engineStats, load_cars, load_custom_engines,
      order_by, load_car_attributes, viewingGraph, load_parts_stats, load_parts_list, update_max_design, teamsEngine, load_one_part,
      teamSelected, gather_engines_data, gather_custom_engines_data, reload_performance_graph, load_team_expertise, load_team_next_season_car, gather_team_expertise_data, performanceDetailsMode, setPerformanceCurrentSeason, load_engine_conditions, gather_engine_condition_data,
      updateEngineLabels
  } from './performance';
import {
    removeStatsDrivers, place_drivers_editStats, place_staff_editStats, typeOverall, setStatPanelShown, setTypeOverall,
    typeEdit, setTypeEdit, change_elegibles, getName, calculateOverall, listenersStaffGroups,
    initStatsDrivers, loadNumbers, loadRandomStaffDraft, isDraftProfileSelected, applyDraftForenameUpdate, applyCountryLocaleUpdate,
    getDraftCreateData, applyDraftBasicDataCreated, applyDraftRandomAttributes, selectPendingCreatedStaff
} from './stats';
import {
    resetH2H, hideComp, colors_dict, load_drivers_h2h, sprintsListeners, racePaceListener, qualiPaceListener, manage_h2h_bars, load_labels_initialize_graphs,
    reload_h2h_graphs, init_colors_dict, edit_colors_dict, onColorsDictInit, setMidGrid, setMaxRaces, setRelativeGrid
} from './head2head';
import { load_regulations, gather_regulations_data } from './regulations.js';
import { initSetupPage, loadSetupPage } from './setup.js';
import { loadRecordsList, loadTeamRecordsList, resetSessionResultsPointsInfo, restoreSessionResultsSaveButton, resetRecordsSeries } from './seasonViewer';
import { updateEditsWithModData } from '../backend/scriptUtils/modUtils.js';
import { dbWorker, handleDragEnter, handleDragLeave, handleDragOver, handleDrop, processSaveFile, reloadCurrentSave } from './dragFile';
import { Command, backendErrorReason } from "../backend/command.js";
import { readWholeNumber } from "./numberInput.js";
import { driverCodeChanged, mentalityChanged } from "./editChanges.js";
import { saveAs } from "file-saver";
import members from "../../data/members.json"
import { createTeamReplacers, logos_configs, pretty_names } from "./teamReplacements.js";
import {
    EDITOR_TEAMS, CUSTOM_STYLE, CUSTOM_TEAM_ID, initTeamCustomization, clearCustomTeamStyles, applyCustomTeamStyle,
    reapplyCustomColorsDict, logoStorageKey, getCustomTeamLogo, currentTeamColors, toHexColor
} from "./teamCustomization.js";
import { initTeamEditor, loadTeamEditor, collectTeamEditor } from "./teamEditor.js";

import bootstrap from "bootstrap/dist/js/bootstrap.bundle.min.js";
import { getRecentHandles, saveHandleToRecents, removeRecentHandle } from './recentsManager.js';
import { initSeasonMods, syncMods2025Dependencies, updateMod2025Blocking } from './seasonMods.js';
import { getDesktopTier, isDesktopApp, openDesktopSaveFile, readDesktopRecentFile, saveDesktopFile, shouldUseDesktopMode } from './desktopBridge.js';
import { markSaveDirty, markSaveClean } from "../platform/index.js";



const driverTransferPill = document.getElementById("transferpill");       
const editStatsPill = document.getElementById("statspill");
const CalendarPill = document.getElementById("calendarpill");
const regulationsPill = document.getElementById("regulationspill");
const carPill = document.getElementById("carpill");
const viewPill = document.getElementById("viewerpill");
const h2hPill = document.getElementById("h2hpill");
const setupPill = document.getElementById("setuppill");
const constructorsPill = document.getElementById("constructorspill")      
const modPill = document.getElementById("modpill")

export const editorPill = document.getElementById("editorPill")
export const gamePill = document.getElementById("gamePill")
export const settingsPill = document.getElementById("settingsPill")

const driverTransferDiv = document.getElementById("driver_transfers");
const editStatsDiv = document.getElementById("edit_stats");
const customCalendarDiv = document.getElementById("custom_calendar");
const regulationsDiv = document.getElementById("regulations");
const carPerformanceDiv = document.getElementById("car_performance");
const viewDiv = document.getElementById("season_viewer");
const h2hDiv = document.getElementById("head2head_viewer");
const setupDiv = document.getElementById("setup_viewer");
const teamsDiv = document.getElementById("edit_teams");
const seasonModsDiv = document.getElementById("season_mods")

const patchNotesBody = document.getElementById("patchNotesBody")
const userToolButton = document.getElementById('userToolButton');
const saveFileButton = document.getElementById('saveFileButton');
const reloadSaveButton = document.getElementById('reloadSaveButton');
const panicDownloadButton = document.getElementById("panicDownloadButton");
const downloadSaveIcon = document.querySelector(".bi-file-earmark-arrow-down");
const recordsSeasonExportMenu = document.getElementById("recordsSeasonExportMenu");
const recordsSeasonExportButton = document.getElementById("recordsSeasonExportButton");
const migrateResultsButton = document.getElementById("migrateResultsButton");
const migrateResultsMenu = document.getElementById("migrateResultsMenu");
const exportRecordsSeasonsButton = document.getElementById("exportRecordsSeasonsButton");
const importRecordsSeasonsButton = document.getElementById("importRecordsSeasonsButton");
const importRecordsSeasonsInput = document.getElementById("importRecordsSeasonsInput");

let recordsExportSelectedSeasons = new Set();

const scriptsArray = [setupDiv, h2hDiv, viewDiv, driverTransferDiv, editStatsDiv, teamsDiv, customCalendarDiv, regulationsDiv, carPerformanceDiv, seasonModsDiv]
initSeasonMods();
initSetupPage();

const dropDownMenu = document.getElementById("dropdownMenu");

const notificationPanel = document.getElementById("notificationPanel");

const logButton = document.getElementById("logFileButton");
const downloadSaveButton = document.querySelector(".download-save-button")      
const downloadSaveProgress = document.getElementById("downloadSaveProgress");
const downloadSaveProgressFill = document.getElementById("downloadSaveProgressFill");

const themeOptions = document.querySelector(".theme-options");

const status = document.querySelector(".status-info")
const updateInfo = document.querySelector(".update-info")


const fileInput = document.getElementById('fileInput');
const saveFileInput = document.getElementById('saveFileInput');
const noNotifications = ["Custom Engines fetched", "Cars fetched", "Part values fetched", "Parts stats fetched", "Team expertise fetched", "Team next season expertise fetched", "Expertise updated", "Next season expertise updated", "24 Year", "Game Year", "Performance fetched", "Season performance fetched", "Config", "ERROR", "Montecarlo fetched", "TeamData Fetched", "Progress", "JIC", "Calendar fetched", "Contract fetched", "Staff Fetched", "Engines fetched", "Results fetched", "Year fetched", "Numbers fetched", "H2H fetched", "DriversH2H fetched", "H2HDriver fetched", "Retirement fetched", "Prediction Fetched", "Events to Predict Fetched", "Events to Predict Modal Fetched", "Junior grid fetched"]
const glowSpot = document.querySelector('.glow-spot');
const blockDiv = document.getElementById('blockDiv');

let difficulty_dict = {
    "-2": "Custom",
    0: "default",
    1: "reduced weight",
    2: "extra-hard",
    3: "brutal",
    4: "unfair",
    5: "insane",
    6: "impossible"
}

let inverted_difficulty_dict = {
    "disabled": -1,
    "default": 0,
    "reduced weight": 1,
    "extra-hard": 2,
    "brutal": 3,
    "unfair": 4,
    "insane": 5,
    "impossible": 6
}
let difcultyCustom = "default"

export let game_version = 2023;
export let custom_team = false;
let customTeamColors = { primary: "#ffffff", secondary: "#000000" };
// Logos uploaded in the team editor, by team id (32 = the game's custom team). Stored in the save.
let teamLogos = {};
let latestSaveYear = null;
let firstShow = false;
let configCopy;

let managingTeamChanged = false;
let isSaveSelected = 0;
let scriptSelected = 0;
let divBlocking = 1;
let saveName;
let lastVisibleIndex = 0;
let viewerLoaded = false;

export const DEFAULT_THEME = "canvas-theme";
export let selectedTheme = DEFAULT_THEME;
let isNightlyHost = false;
let hasThemeAccess = false;

let versionNow;
const versionPanel = document.querySelector('.version-panel');
const heroVersionText = document.getElementById('heroVersionText');
const parchModalTitle = document.getElementById("patchModalTitle")

let notificationsQueue = [];
let isShowingNotification = false;

function applyDesktopModeUI() {
    if (!shouldUseDesktopMode()) return;

    document.body?.classList.add("desktop-app");
}


export function setSaveName(name) {
    saveName = name;
}

function getPatchNotes() {
    if (!patchNotesBody) return;
    patchNotesBody.innerHTML = `
        <h4 class="bold-font">Local Mac app</h4>
        <p>This build is maintained as a standalone local editor. Release notes for repository changes are kept in CHANGELOG.md.</p>
    `;
}

if (userToolButton) {
    userToolButton.addEventListener('click', () => {
        const userToolMenu = document.querySelector('.userToolMenu');
        if (userToolMenu) {
            userToolMenu.classList.toggle('hidden');
        }
    });
}

if (saveFileButton && saveFileInput) {
    saveFileInput.addEventListener('change', async (event) => {
        const file = event.target.files[0];
        if (file) {
            await processSaveFile(file);
        }
        saveFileInput.value = '';
    });

    saveFileButton.addEventListener('click', async () => {
        if (isDesktopApp()) {
            const file = await openDesktopSaveFile();
            if (file) {
                // Opening the save must not depend on the recents list
                try {
                    await saveHandleToRecents(file);
                } catch (error) {
                    console.error("Could not add the save to Recents:", error);
                }
                await processSaveFile(file);
            }
            return;
        }

        const ok = await confirmModal({
            title: "Warning about selecting your save file",
            body: "Selecting your save file this way (in stead of drag and drop) will not save your save in the Recents section. Are you sure you want to continue?",
            confirmText: "Continue",
            cancelText: "Cancel"
        })
        if (ok) {
            saveFileInput.click();
        }
    });
}

if (reloadSaveButton) {
    const reloadLoadedSave = async () => {
        if (reloadSaveButton.classList.contains("hidden") || reloadSaveButton.classList.contains("disabled")) return;

        reloadSaveButton.classList.add("disabled");
        reloadSaveButton.setAttribute("aria-disabled", "true");

        try {
            if (await reloadCurrentSave()) {
                new_update_notifications("Reloaded current save from disk.", "success");
            }
        } catch (error) {
            console.error("Failed to reload current save:", error);
            new_update_notifications("Could not reload the current save file.", "error");
        } finally {
            reloadSaveButton.classList.remove("disabled");
            reloadSaveButton.setAttribute("aria-disabled", "false");
        }
    };

    reloadSaveButton.addEventListener("click", reloadLoadedSave);
    reloadSaveButton.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        reloadLoadedSave();
    });
}



/**
 * Provides local feature access for the standalone app.
 * @returns {Promise<{paidMember: boolean, tier: string, tierNumber?: number, whitelisted: boolean, isLoggedIn: boolean, user: {fullName: string}}>}
 */
export async function getUserTier() {
    const tier = getDesktopTier();
    window.__USER_DATA__ = tier;
    return tier;
}

function updateLocalFeatureAccess(tier) {
    hasThemeAccess = !!tier.paidMember;
    init_colors_dict(selectedTheme)

    console.log("Updating local feature access:", tier);

    hasThemeAccess = true;
    themeOptions?.classList.remove("d-none");
    document.querySelector(".user-name-and-logout-tool")?.classList.add("d-none");
    loadTheme();
    syncNightlyThemeVisibility();
}

getUserTier().then(updateLocalFeatureAccess);




function editModeHandler() {
    if (isDraftProfileSelected()) {
        const command = new Command("createDraftStaff", getDraftCreateData());
        command.execute();
        return;
    }

    if (!document.querySelector(".clicked")) {
        new_update_notifications("Select a driver or staff member first.", "error");
        return;
    }

    let stats = "";
    for (const elem of document.querySelectorAll(".elegible")) {
        const value = readWholeNumber(elem.value, { label: "Stats", min: 0, max: 100 });
        if (value === null) return;
        stats += value + " ";
    }
    stats = stats.slice(0, -1);

    let id;
    if (document.querySelector(".clicked").dataset.driverid) {
        id = document.querySelector(".clicked").dataset.driverid;
    }
    let driverName = getName(document.querySelector(".clicked .name-div-edit-stats"));
    driverName = make_name_prettier(driverName);
    document.querySelector(".clicked").dataset.stats = stats;
    // Mentality is sent only when the user changed a level: writing it rewrites the person's
    // mentality events and statuses and their overall mentality
    let mentality = "-1"
    const clickedData = document.querySelector(".clicked").dataset
    if (clickedData.mentality0) {
        const levels = [...document.querySelectorAll(".mentality-level-indicator")].map((elem) => elem.dataset.value)
        const loaded = levels.map((_, index) => clickedData["mentality" + index])
        if (mentalityChanged(levels, loaded)) {
            mentality = levels.join(" ")
            levels.forEach((value, index) => { clickedData["mentality" + index] = value })
            clickedData.globalMentality = Math.floor(levels.reduce((sum, value) => sum + parseInt(value), 2) / 3)
        }
    }
    let new_ovr = calculateOverall(stats, typeOverall);
    document.querySelector(".clicked").childNodes[1].childNodes[0].textContent = new_ovr

    let retirement = document.querySelector(".actual-retirement").textContent
    let age = document.querySelector(".actual-age").textContent
    document.querySelector(".clicked").dataset.retirement = retirement;
    let ageGap = parseInt(document.querySelector(".clicked").dataset.age - age);
    document.querySelector(".clicked").dataset.age = age;
    let newName = document.querySelector("#driverStatsTitle textarea")?.value ?? document.querySelector("#driverStatsTitle").textContent;
    if (newName === document.querySelector(".clicked").dataset.name) {
        newName = "-1"
    }
    else {
        update_name(id, newName)
    }
    let newCode = document.querySelector("#driverCode textarea")?.value ?? document.querySelector("#driverCode").textContent;
    // Compare with the code shown for the person, so an untouched code keeps the game's own form
    if (!driverCodeChanged(newCode, document.querySelector(".clicked").dataset.driverCode)) {
        newCode = "-1"
    }
    else {
        document.querySelector(".clicked").dataset.driverCode = newCode
    }
    let driverNum = document.querySelector(".number-holder").textContent;
    let wants1, superLicense, isRetired;
    document.querySelector(".clicked").dataset.number = driverNum;
    if (document.querySelector("#driverNumber1").checked) {
        wants1 = 1;
        document.querySelector(".clicked").dataset.numWC = 1;
    }
    else {
        wants1 = 0;
        document.querySelector(".clicked").dataset.numWC = 0;
    }
    if (document.querySelector("#retiredInput").checked) {
        isRetired = 1;
        document.querySelector(".clicked").dataset.isRetired = 1;
    }
    else {
        isRetired = 0;
        document.querySelector(".clicked").dataset.isRetired = 0;
    }
    document.querySelector(".clicked").dataset.numWC = wants1;
    if (document.getElementById("superLicense").checked) {
        superLicense = 1;
        document.querySelector(".clicked").dataset.superLicense = 1;
    }
    else {
        superLicense = 0;
        document.querySelector(".clicked").dataset.superLicense = 0;
    }
    let marketability = document.getElementById("marketabilityInput").value;
    let dataStats = {
        driverID: id,
        driver: driverName,
        statsArray: stats,
        typeStaff: typeEdit,
        retirement: retirement,
        age: ageGap,
        isRetired: isRetired,
        driverNum: driverNum,
        wants1: wants1,
        mentality: mentality,
        superLicense: superLicense,
        marketability: marketability,
        newName: newName,
        newCode: newCode,
        isGeneratedStaff: document.querySelector(".clicked").dataset.isGeneratedStaff,
        nationality: document.querySelector(".clicked").dataset.nationality ?? "",
        gender: document.querySelector(".clicked").dataset.gender ?? "",
        countryId: document.querySelector(".clicked").dataset.countryId ?? "",
        faceType: document.querySelector(".clicked").dataset.faceType ?? "",
        faceIndex: document.querySelector(".clicked").dataset.faceIndex ?? "",
        ageType: document.querySelector(".clicked").dataset.ageType ?? "",
    };


    const command = new Command("editStats", dataStats);
    command.execute();
}

function calendarModeHandler() {
    const raceArray = [];

    document.querySelectorAll(".race-calendar").forEach((race) => {
        let raceData = {
            trackId: race.dataset.trackid.toString(),
            rainPractice: race.dataset.rainP.toString(),
            rainQuali: race.dataset.rainQ.toString(),
            rainRace: race.dataset.rainR.toString(),
            type: race.dataset.type.toString(),
            state: race.dataset.state.toString(),
            isF2Race: race.dataset.isf2 ? Number(race.dataset.isf2) : 0,
            isF3Race: race.dataset.isf3 ? Number(race.dataset.isf3) : 0,
        };
        raceArray.push(raceData);
    });

    let dataCalendar = {
        racesData: raceArray
    };

    const command = new Command("editCalendar", dataCalendar);
    command.execute();
}

function regulationsModeHandler() {
    const data = gather_regulations_data();
    if (data === false) return;
    if (!data) {
        new_update_notifications("Regulations not loaded", "error");
        return;
    }
    const command = new Command("editRegulations", data);
    command.execute();
}

function teamsModeHandler() {

    // Check every typed number first; nothing is sent if one isn't valid
    const seasonObjData = readWholeNumber(document.querySelector("#seasonObjectiveInput").value, { label: "Season objective", min: 1, max: 11 });
    if (seasonObjData === null) return;
    let longTermData = longTermObj;
    const longTermYearData = readWholeNumber(document.querySelector("#longTermInput").value, { label: "Long-term objective year", min: 2000, max: 2100 });
    if (longTermYearData === null) return;
    const teamBudgetData = readWholeNumber(document.querySelector("#teamBudgetInput").value, { label: "Budget", money: true, min: -1e12, max: 1e12 });
    if (teamBudgetData === null) return;
    const costCapSpent = readWholeNumber(document.querySelector("#costCapInput").value, { label: "Cost cap spending", money: true, min: -1e12, max: 1e12 });
    if (costCapSpent === null) return;
    const costCapTransactionData = originalCostCap - costCapSpent;
    let confidenceData = document.querySelector("#confidenceInput").value;
    if (confidenceData !== "-1" && readWholeNumber(confidenceData, { label: "Board confidence", min: 0, max: 100 }) === null) return;
    // Only the facilities and pit-crew stats the user changed, so the others aren't rounded
    let facilitiesData = changedTeamFacilities()
    let pitCrew = changedPitCrew()
    if (!pitCrew) return;
    let engine = document.querySelector("#engineButton").dataset.value
    let data = {
        teamID: teamCod,
        facilities: facilitiesData,
        seasonObj: seasonObjData,
        longTermObj: longTermData,
        longTermYear: longTermYearData,
        teamBudget: teamBudgetData,
        costCapEdit: costCapTransactionData,
        confidence: confidenceData,
        pitCrew: pitCrew,
        engine: engine,
        teamName: default_dict[teamCod],
    }

    const command = new Command("editTeam", data);
    command.execute();
}

function performanceModeHandler() {
    let data;
    if (teamsEngine === "teams") {
        if (performanceDetailsMode === "expertise") {
            data = {
                teamID: teamSelected,
                expertise: gather_team_expertise_data(),
                teamName: document.querySelector(".selected").dataset.teamname
            }
            const command = new Command("editExpertise", data);
            command.execute();
            return;
        }
        if (performanceDetailsMode === "nextSeasonCar") {
            data = {
                teamID: teamSelected,
                expertise: gather_team_expertise_data(),
                teamName: document.querySelector(".selected").dataset.teamname
            }
            const command = new Command("editNextSeasonExpertise", data);
            command.execute();
            return;
        }
        let parts = {};
        let n_parts_designs = {};
        let loadouts = {}
        document.querySelectorAll(".part-performance[data-partid]").forEach(function (elem) {
            let part = elem.dataset.part;
            let partID = elem.dataset.partid;
            let loadout1 = elem.dataset.loadout1;
            let loadout2 = elem.dataset.loadout2;
            let stats = {};
            elem.querySelectorAll(".part-performance-stat").forEach(function (stat) {
                if (stat.dataset.attribute !== "-1") {
                    let statNum = stat.dataset.attribute;
                    let value = stat.querySelector("input").value.split(" ")[0];
                    stats[statNum] = value;
                }
            });
            stats["designEditing"] = elem.querySelector(".part-subtitle").dataset.editing
            parts[part] = stats;
            loadouts[partID] = [loadout1, loadout2]
        })
        document.querySelectorAll(".one-part").forEach(function (elem) {
            let designID = elem.querySelector(".one-part-name").dataset.designId
            let number = elem.querySelector(".n-parts").innerText.split("x")[1]
            n_parts_designs[designID] = number
        })
        data = {
            teamID: teamSelected,
            parts: parts,
            n_parts_designs: n_parts_designs,
            loadouts: loadouts,
            teamName: document.querySelector(".selected").dataset.teamname
        }

        const command = new Command("editPerformance", data);
        command.execute();
    }
    else if (teamsEngine === "engines") {
        if (document.getElementById("teamEngineConditionEditor") && !document.getElementById("teamEngineConditionEditor").classList.contains("d-none")) {
            data = {
                teamID: teamSelected,
                items: gather_engine_condition_data(),
                teamName: document.querySelector(".selected").dataset.teamname
            }
            const command = new Command("editEngineCondition", data);
            command.execute();
            return;
        }

        const engineData = gather_engines_data()
        const officialEngines = {}
        for (let engineId in engineData) {
            if (Number(engineId) <= 10) {
                officialEngines[engineId] = engineData[engineId]
            }
        }

        if (Object.keys(officialEngines).length) {
            const command = new Command("editEngine", { engines: officialEngines })
            command.execute()
        }

        const customEnginesData = gather_custom_engines_data()
        if (Object.keys(customEnginesData).length) {
            const command = new Command("customEngines", { enginesData: customEnginesData })
            command.execute()
        }
    }

}

export function first_show_animation() {
    let button = document.querySelector(".save-button")
    if (!firstShow) {
        firstShow = true;
        button.classList.add("first-show")
        setTimeout(function () {
            button.classList.remove('first-show');
        }, 3000);
    }
}

var saveButtonCustomHandler = null;

export function manageSaveButton(show, mode, customHandler) {
    let button = document.querySelector(".save-button")
    button.removeEventListener("click", editModeHandler);
    button.removeEventListener("click", calendarModeHandler);
    button.removeEventListener("click", regulationsModeHandler);
    button.removeEventListener("click", teamsModeHandler);
    button.removeEventListener("click", performanceModeHandler);
    if (saveButtonCustomHandler) {
        button.removeEventListener("click", saveButtonCustomHandler);
        saveButtonCustomHandler = null;
    }

    if (!show) {
        button.classList.add("d-none")
    }
    else {
        button.classList.remove("d-none")
        first_show_animation()
    }
    if (mode === "stats") {
        button.addEventListener("click", editModeHandler);
    }
    else if (mode === "calendar") {
        button.addEventListener("click", calendarModeHandler);
    }
    else if (mode === "regulations") {
        button.addEventListener("click", regulationsModeHandler);
    }
    else if (mode === "teams") {
        button.addEventListener("click", teamsModeHandler);
    }
    else if (mode === "performance") {
        button.addEventListener("click", performanceModeHandler);
    }
    else if (mode === "custom" && typeof customHandler === "function") {
        saveButtonCustomHandler = customHandler;
        button.addEventListener("click", saveButtonCustomHandler);
    }
}

export async function updateFront(data) {
    let responseTyppe = data.responseMessage
    let message = data.content
    let handler = messageHandlers[responseTyppe];
    if (handler) {
        handler(message);
    }
    if (data.noti_msg !== undefined) {
        const isError = data.noti_type === "error" || responseTyppe === "Error";
        new_update_notifications(data.noti_msg, isError ? "error" : "success");
    }
    if (data.unlocksDownload !== undefined) {
        downloadSaveButton.classList.remove("hidden")
        // Only edits the user made count as unsaved changes. Work the editor does by itself
        // (generating news, automatic fixes) and errors don't, so reloading the save when
        // the game writes it never asks about changes the user didn't make.
        if (!data.autoChange && responseTyppe !== "Error") {
            markSaveDirty();
        }
    }
}

const NOTIFICATION_DURATION_MS = { success: 4000, error: 9000 };
let notificationTimer = null;

/**
 * Shows a message in the footer. Messages queue with their own type, and every message,
 * errors included, goes away after a while or when clicked, so a later one is never stuck.
 * A string is shown as plain text, never as HTML: messages carry names and other text read
 * from the save. A message that needs a link passes a DOM node instead.
 */
export function new_update_notifications(message, type = "success") {
    notificationsQueue.push({ message, type: type === "error" ? "error" : "success" });
    showNextNotification();
}

/** Hides the message on screen now and moves on to the next one. */
export function dismissNotification() {
    if (!isShowingNotification) return;
    clearTimeout(notificationTimer);
    notificationTimer = null;
    document.querySelector('.footer-notification')?.classList.remove('show');
    isShowingNotification = false;
    setTimeout(showNextNotification, 550);
}

function showNextNotification() {
    if (isShowingNotification || notificationsQueue.length === 0) {
        return;
    }

    const footerNotification = document.querySelector('.footer-notification');
    if (!footerNotification) return;

    isShowingNotification = true;

    const { message, type } = notificationsQueue.shift();

    footerNotification.replaceChildren(message);
    footerNotification.classList.toggle('error', type === "error");
    footerNotification.classList.add('show');

    notificationTimer = setTimeout(dismissNotification, NOTIFICATION_DURATION_MS[type]);
}

document.querySelector('.footer-notification')?.addEventListener('click', () => dismissNotification());

let numberPromptModal = null;
let numberPromptElements = null;
let activeNumberPrompt = null;

function getNumberPromptLimit(input, attr) {
    const rawValue = input.getAttribute(attr);
    if (rawValue === null || rawValue === "") return null;

    const value = Number(rawValue);
    return Number.isFinite(value) ? value : null;
}

function getNumberPromptStep(input) {
    const value = Number(input.getAttribute("step"));
    return Number.isFinite(value) && value > 0 ? value : 1;
}

function getDecimalPlaces(value) {
    const valueText = String(value);
    if (valueText.includes("e-")) {
        return Number(valueText.split("e-")[1]) || 0;
    }

    const decimalIndex = valueText.indexOf(".");
    return decimalIndex === -1 ? 0 : valueText.length - decimalIndex - 1;
}

function formatNumberPromptValue(value, step) {
    const decimals = Math.min(getDecimalPlaces(step), 6);
    if (decimals === 0) {
        return String(Math.round(value));
    }

    return value.toFixed(decimals);
}

function adjustNumberPromptValue(direction) {
    const input = numberPromptElements?.input;
    if (!input) return;

    const step = getNumberPromptStep(input);
    const min = getNumberPromptLimit(input, "min");
    const max = getNumberPromptLimit(input, "max");
    let value = Number.parseFloat(input.value);

    if (!Number.isFinite(value)) {
        value = min ?? 0;
    }

    let nextValue = value + (direction * step);
    if (min !== null) nextValue = Math.max(min, nextValue);
    if (max !== null) nextValue = Math.min(max, nextValue);

    const decimals = Math.min(getDecimalPlaces(step), 6);
    const factor = 10 ** decimals;
    nextValue = Math.round(nextValue * factor) / factor;

    input.value = formatNumberPromptValue(nextValue, step);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
}

function resolveNumberPrompt(value) {
    if (!activeNumberPrompt) return;

    const resolve = activeNumberPrompt.resolve;
    activeNumberPrompt = null;
    resolve(value);
}

function initNumberPromptModal() {
    if (numberPromptElements) return numberPromptElements;

    const modalElement = document.getElementById("numberPromptModal");
    const title = document.getElementById("numberPromptTitle");
    const label = document.getElementById("numberPromptLabel");
    const input = document.getElementById("numberPromptInput");
    const meta = document.getElementById("numberPromptMeta");
    const incrementButton = document.getElementById("numberPromptUpButton");
    const decrementButton = document.getElementById("numberPromptDownButton");
    const cancelButton = document.getElementById("numberPromptCancelButton");
    const confirmButton = document.getElementById("numberPromptConfirmButton");

    if (!modalElement || !title || !label || !input || !meta || !incrementButton || !decrementButton || !cancelButton || !confirmButton) {
        return null;
    }

    numberPromptModal = bootstrap.Modal.getOrCreateInstance
        ? bootstrap.Modal.getOrCreateInstance(modalElement)
        : new bootstrap.Modal(modalElement);

    confirmButton.addEventListener("click", function () {
        const value = input.value;
        resolveNumberPrompt(value);
        numberPromptModal.hide();
    });

    cancelButton.addEventListener("click", function () {
        resolveNumberPrompt(null);
        numberPromptModal.hide();
    });

    incrementButton.addEventListener("click", function () {
        adjustNumberPromptValue(1);
    });

    decrementButton.addEventListener("click", function () {
        adjustNumberPromptValue(-1);
    });

    input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            event.preventDefault();
            const value = input.value;
            resolveNumberPrompt(value);
            numberPromptModal.hide();
        }
        else if (event.key === "Escape") {
            event.preventDefault();
            resolveNumberPrompt(null);
            numberPromptModal.hide();
        }
        else if (event.key === "ArrowUp") {
            event.preventDefault();
            adjustNumberPromptValue(1);
        }
        else if (event.key === "ArrowDown") {
            event.preventDefault();
            adjustNumberPromptValue(-1);
        }
    });

    modalElement.addEventListener("hidden.bs.modal", function () {
        resolveNumberPrompt(null);
    });

    modalElement.addEventListener("shown.bs.modal", function () {
        input.focus();
        input.select();
    });

    numberPromptElements = { modalElement, title, label, input, meta };
    return numberPromptElements;
}

export function showNumberPrompt({ title, label, defaultValue = "", min, max, step = "1", placeholder = "", description = "" } = {}) {
    const elements = initNumberPromptModal();
    if (!elements || !numberPromptModal) {
        new_update_notifications("Editor prompt is unavailable.", "error");
        return Promise.resolve(null);
    }

    if (activeNumberPrompt) {
        resolveNumberPrompt(null);
    }

    elements.title.textContent = title || "Edit value";
    elements.label.textContent = label || "Value";
    elements.input.value = defaultValue;
    elements.input.placeholder = placeholder;
    elements.meta.textContent = description || (
        min !== undefined && min !== null && max !== undefined && max !== null
            ? `Allowed range: ${min}-${max}. Use the arrows or type a value.`
            : "Use the arrows or type a value."
    );

    if (min === undefined || min === null) {
        elements.input.removeAttribute("min");
    }
    else {
        elements.input.setAttribute("min", String(min));
    }

    if (max === undefined || max === null) {
        elements.input.removeAttribute("max");
    }
    else {
        elements.input.setAttribute("max", String(max));
    }

    if (step === undefined || step === null) {
        elements.input.removeAttribute("step");
    }
    else {
        elements.input.setAttribute("step", String(step));
    }

    return new Promise((resolve) => {
        activeNumberPrompt = { resolve };
        numberPromptModal.show();
    });
}

export function make_name_prettier(text) {
    const words = text.trim().split(/\s+/);

    if (words.length < 2) {
        return "";
    }

    const lastWord = words.pop();

    return lastWord.charAt(0).toUpperCase() + lastWord.slice(1).toLowerCase();  
}

function orderTeamTemplatesByStandings(standingsRows) {
    const parent = document.querySelector(".main-columns-drag-section.teams-columns");
    if (!parent) return;

    const templates = Array.from(parent.querySelectorAll(":scope > .team-template"));
    if (templates.length === 0) return;

    const positionByTeamId = new Map();
    if (Array.isArray(standingsRows)) {
        standingsRows.forEach((row) => {
            if (!Array.isArray(row) || row.length < 2) return;
            const teamId = Number(row[0]);
            const position = Number(row[1]);
            if (position <= 0) return;
            const prev = positionByTeamId.get(teamId);
            if (prev === undefined || position < prev) {
                positionByTeamId.set(teamId, position);
            }
        });
    }

    const decorated = templates.map((el, index) => {
        const staffSection = el.querySelector(".staff-section[data-teamid]");
        const teamId = staffSection ? Number(staffSection.dataset.teamid) : NaN;
        const position = positionByTeamId.get(teamId);
        return { el, index, teamId, position };
    });

    decorated.sort((a, b) => {
        const aPos = a.position ?? 999;
        const bPos = b.position ?? 999;
        return aPos - bPos || a.index - b.index;
    });

    const frag = document.createDocumentFragment();
    decorated.forEach(({ el }) => frag.appendChild(el));
    parent.appendChild(frag);
}


const messageHandlers = {
    "ERROR": (message) => {
        new_update_notifications(message[1], "error");
    },
    "Save loaded successfully": (message) => {
        resetSessionResultsPointsInfo();
        isSaveSelected = 1;
        resetJuniorView();
        viewerLoaded = false;
        resetRecordsSeries();
        remove_drivers();
        removeStatsDrivers();
        listenersStaffGroups();
        place_drivers(message);
        sortList("free-drivers");
        place_drivers_editStats(message);
        // After a reload or another save, the Teams page shows the team as the save now has it
        refreshShownTeam();
    },
    "Junior grid fetched": (message) => {
        renderJuniorGrid(message);
    },
    "Drivers fetched": (message) => {
        remove_drivers();
        removeStatsDrivers();
        listenersStaffGroups();
        place_drivers(message);
        sortList("free-drivers");
        place_drivers_editStats(message);
        initFreeDriversElems();
        initStatsDrivers();
        selectPendingCreatedStaff();
    },
    "Staff fetched": (message) => {
        remove_drivers(true);
        removeStatsDrivers(true);
        place_staff(message);
        sortList("free-staff")
        place_staff_editStats(message);
        initFreeDriversElems();
        initStatsDrivers();
        selectPendingCreatedStaff();
    },
    "Random staff draft fetched": (message) => {
        loadRandomStaffDraft(message);
    },
    "Random draft forename fetched": (message) => {
        applyDraftForenameUpdate(message);
    },
    "Random staff attributes fetched": (message) => {
        applyDraftRandomAttributes(message);
    },
    "Draft country locale fetched": (message) => {
        applyCountryLocaleUpdate(message);
    },
    "Draft basic data created": (message) => {
        applyDraftBasicDataCreated(message);
    },
    "Tracks fetched": (message) => {
        loadSaveTracks(message);
    },
    "Calendar fetched": (message) => {
        load_calendar(message)
    },
    "Regulations fetched": (message) => {
        resetSessionResultsPointsInfo();
        load_regulations(message)
    },
    "Engines fetched": (message) => {
        manage_engineStats(message[0]);
        update_engine_allocations(message);
    },
    "Contract fetched": (message) => {
        manage_modal(message);
    },
    "Year fetched": (message) => {
        latestSaveYear = Number(message);
        setPerformanceCurrentSeason(message);
        updatePreviousSeasonCalendarIcon(latestSaveYear);
        generateYearsMenu(message);
    },
    "Previous year teams standings fetched": (message) => {
        const standings = message?.standings || message;
        orderTeamTemplatesByStandings(standings);
    },
    "Numbers fetched": (message) => {
        loadNumbers(message);
    },
    "H2H fetched": (message) => {
        sprintsListeners();
        racePaceListener();
        qualiPaceListener()
        manage_h2h_bars(message);
    },
    "DriversH2H fetched": (message) => {
        load_drivers_h2h(message);
    },
    "H2HDriver fetched": (message) => {
        load_labels_initialize_graphs(message);
    },
    "Results fetched": (message) => {
        new_drivers_table(message[0]);
        new_load_drivers_table(message.slice(1));
        new_teams_table(message[0]);
        new_load_teams_table(message.slice(1));
    },
    "TeamData fetched": (message) => {
        fillLevels(message)
    },
    "Team updated": () => {
        // Show what the save now holds, which is also what the next save compares with
        refreshShownTeam()
    },
    "Events to Predict Fetched": (message) => {
        placeRaces(message.slice(1))
    },
    "Events to Predict Modal Fetched": (message) => {
        placeRacesInModal(message.slice(1))
    },
    "Prediction Fetched": (message) => {
        predictDrivers(message.slice(1))
    },
    "Montecarlo Fetched": (message) => {
        loadMontecarlo(message.slice(1))
    },
    "Progress": (message) => {
        manageProgress(message.slice(1))
    },
    "Config": (message) => {
        manage_config(message)
        document.querySelector("#transferpill").click();
    },
    "24 Year": (message) => {
        manage_config(message, true)
    },
    "Performance fetched": (message) => {
        load_performance(message[0])
        load_attributes(message[1])
        if (message[2]) {
            load_attributes(message[2], "expertise")
        }
        if (message[3]) {
            load_attributes(message[3], "nextSeasonCar")
        }
        //wait 100 ms
        setTimeout(function () {
            order_by("overall")
        }, 100)

    },
    "Season performance fetched": (message) => {
        load_performance_graph(message)
    },
    "Parts stats fetched": (message) => {
        load_parts_stats(message[0])
        load_parts_list(message[1])
        update_max_design(message[2])
        if (message[3]) {
            load_team_expertise(message[3])
        }
        if (message[4]) {
            load_team_next_season_car(message[4])
        }
    },
    "Engine conditions fetched": (message) => {
        load_engine_conditions(message)
    },
    "Game Year": (message) => {
        manage_game_year(message)
    },
    "Game edition": (edition) => {
        manage_game_edition(edition)
    },
    "Part values fetched": (message) => {
        load_one_part(message)
    },
    "Team expertise fetched": (message) => {
        load_team_expertise(message)
    },
    "Team next season expertise fetched": (message) => {
        load_team_next_season_car(message)
    },
    "Cars fetched": (message) => {
        load_cars(message[0])
        load_car_attributes(message[1])
        if (message[2]) {
            load_car_attributes(message[2], "expertise")
        }
        if (message[3]) {
            load_car_attributes(message[3], "nextSeasonCar")
        }
        order_by("overall")
    },
    "Setup fetched": (message) => {
        loadSetupPage(message)
    },
    "Custom Engines fetched": (message) => {
        load_custom_engines(message.slice(1))
    },
    "Mod data fetched": (message) => {
      updateEditsWithModData(message)
      syncMods2025Dependencies();
    },
    "Mod compatibility": (message) => {
        updateMod2025Blocking(message)
    },
    "Save selected finished": async (message) => {
    },
    "Record fetched": (message) => {
        loadRecordsList(message)
    },
    "Team record fetched": (message) => {
        loadTeamRecordsList(message)
    },
    "Season review data fetched": (message) => {
        populateSeasonReview(message)
    },
    "Session results fetched": (message) => {
        onSessionResultsFetched(message);
    }
};

if (glowSpot && blockDiv) {
    const defaultPosition = {
        left: '50%',
        top: '0',
        transform: 'translateX(-50%)',
    };

    let restoreTimeout;

    const isLandingVisible = () => !blockDiv.classList.contains('disappear');

    const rootStyle = document.documentElement.style;
    const setGlowVars = (x, y) => {
        rootStyle.setProperty('--glow-x', x);
        rootStyle.setProperty('--glow-y', y);
    };

    const syncGlowVarsToGlowSpotCenter = () => {
        const rect = glowSpot.getBoundingClientRect();
        setGlowVars(`${rect.left + rect.width / 2}px`, `${rect.top + rect.height / 2}px`);
    };

    const resetGlowSpotPosition = () => {
        glowSpot.style.left = defaultPosition.left;
        glowSpot.style.top = defaultPosition.top;
        glowSpot.style.transform = defaultPosition.transform;
        syncGlowVarsToGlowSpotCenter();
    };

    const updateGlowSpotPosition = (event) => {
        if (!isLandingVisible()) {
            return;
        }

        glowSpot.classList.remove('glow-spot--off');
        const x = `${event.clientX}px`;
        const y = `${event.clientY}px`;
        glowSpot.style.left = x;
        glowSpot.style.top = y;
        glowSpot.style.transform = 'translate(-50%, -50%)';
        setGlowVars(x, y);
    };

    const fadeToDefaultPosition = () => {
        glowSpot.classList.add('glow-spot--off');

        clearTimeout(restoreTimeout);
        restoreTimeout = setTimeout(() => {
            resetGlowSpotPosition();
            glowSpot.classList.remove('glow-spot--off');
        }, 200);
    };

    const observer = new MutationObserver(() => {
        if (isLandingVisible()) {
            glowSpot.classList.remove('glow-spot--off');
        } else {
            fadeToDefaultPosition();
        }
    });

    observer.observe(blockDiv, { attributes: true, attributeFilter: ['class'] });

    resetGlowSpotPosition();
    window.addEventListener('mousemove', updateGlowSpotPosition);
}

function update_engine_allocations(message) {
    let engine_map = {}
    message[1].forEach(function (team) {
        engine_map[team[0]] = team[1]
    })
    setEngineAllocations(engine_map)
    window.__ENGINE_ALLOCATIONS__ = engine_map

    for (let key in engine_names) {
        if (key > 10) {
            deleteEngineName(key)
        }
    }

    message[0].forEach(function (engine) {
        const engineId = Number(engine?.[0]);
        if (engineId > 10 || engineId === 10) {
            addEngineName(engineId, engine[2])
        }
    })
    window.__ENGINE_NAMES__ = { ...engine_names }

    reloadTables()
    updateEngineLabels()
}


function resizeWindowToHeight(mode) {
    if (mode === "11teams") {
        document.querySelectorAll(".main-resizable").forEach(function (elem) {
            elem.style.height = "720.5px"
            if (elem.id === "enginesPerformance") {
                elem.style.maxHeight = "720px"
            }
        })
        document.querySelectorAll(".staff-list").forEach(function (elem) {
            elem.style.height = "672px"
        })
        document.querySelectorAll(".parts-list").forEach(function (elem) {
            elem.classList.remove("noCustom")
        })
        document.getElementById("free-drivers").style.height = "672px"
        document.getElementById("free-staff").style.height = "672px"
    }
    else if (mode === "10teams") {
        document.querySelectorAll(".main-resizable").forEach(function (elem) {
            elem.style.height = "660px"
            if (elem.id === "enginesPerformance") {
                elem.style.maxHeight = "660px"
            }
        })
        document.querySelectorAll(".parts-list").forEach(function (elem) {
            elem.classList.add("noCustom")
        })
        document.querySelectorAll(".staff-list").forEach(function (elem) {
            elem.style.height = "612px"
        })
        document.getElementById("free-drivers").style.height = "612px"
        document.getElementById("free-staff").style.height = "612px"
    }
}

function manage_game_year(info) {
    let year = info[0]
    if (year === "24") {
        document.getElementById("year23").classList.remove("activated")
        document.getElementById("year24").classList.add("activated")
        document.getElementById("drs24").classList.remove("d-none")
        document.getElementById("drs24").dataset.attribute = "3"
        game_version = 2024
        setMaxRaces(40)
        manage_custom_team(info)
        document.querySelectorAll(".brake-cooling-replace").forEach(function (elem) {
            elem.textContent = "Tyre preservation"
        })
        document.querySelectorAll(".engine24").forEach(function (elem) {
            elem.classList.add("d-none")
        })
        document.querySelector(".only-mentality").classList.remove("d-none")

    }
    else if (year === "23") {
        resizeWindowToHeight("10teams")
        document.getElementById("year24").classList.remove("activated")
        document.getElementById("year23").classList.add("activated")
        document.getElementById("drs24").classList.add("d-none")
        document.getElementById("drs24").dataset.attribute = "-1"
        if (32 in combined_dict) {
            delete combined_dict[32]
        }
        game_version = 2023
        setMidGrid(10)
        setMaxRaces(23)
        setRelativeGrid(5)
        manage_custom_team([null, null])
        document.querySelectorAll(".brake-cooling-replace").forEach(function (elem) {
            elem.textContent = "Brake cooling"
        })
        document.querySelectorAll(".engine24").forEach(function (elem) {
            elem.classList.remove("d-none")
        })
        document.querySelector(".only-mentality").classList.add("d-none")
    }
}

// The footer shows the game the save is from. F1 Manager 2022 saves use the 2023 setup
// (manage_game_year) and hide what 2022 can't do (elements with .game22-hidden).
function manage_game_edition(edition) {
    const is22 = edition === "22"
    document.body.classList.toggle("game-22", is22)
    document.getElementById("year22").classList.toggle("activated", is22)
    if (is22) {
        document.getElementById("year23").classList.remove("activated")
        document.getElementById("year24").classList.remove("activated")
        // Leave a tab that is hidden for this save
        if (document.getElementById("modpill").classList.contains("active")) {
            document.getElementById("transferpill")?.click()
        }
    }
}

function manage_custom_team(nameColor) {
    if (nameColor[1] !== null) {
        resizeWindowToHeight("11teams")
        custom_team = true
        combined_dict[32] = nameColor[1]
        abreviations_dict[32] = nameColor[1].slice(0, 3).toUpperCase()
        document.querySelectorAll(".ct-teamname").forEach(function (elem) {
            elem.dataset.teamshow = nameColor[1]
        })
        const command = new Command("updateCombinedDict", { teamID: 32, newName: nameColor[1] });
        command.execute();

        document.getElementById("customTeamTransfers").classList.remove("d-none")
        document.getElementById("customTeamPerformance").classList.remove("d-none")
        document.getElementById("customTeamDropdown").classList.remove("d-none")
        document.getElementById("customTeamComparison").classList.remove("d-none")
        document.getElementById("customTeamContract").classList.remove("d-none")
        document.querySelectorAll(".ct-replace").forEach(function (elem) {
            elem.textContent = nameColor[1]
            elem.classList.add("caps")
        })
        document.querySelectorAll(".custom-car-performance").forEach(function (elem) {
            elem.classList.remove("d-none")
        })
        replace_custom_team_color(nameColor[2], nameColor[3])
        setMidGrid(11)
        setRelativeGrid(4.54)
    }
    else {
        resizeWindowToHeight("10teams")
        custom_team = false
        document.getElementById("customTeamTransfers").classList.add("d-none")
        document.getElementById("customTeamPerformance").classList.add("d-none")
        document.getElementById("customTeamDropdown").classList.add("d-none")
        document.getElementById("customTeamComparison").classList.add("d-none")
        document.getElementById("customTeamContract").classList.add("d-none")
        document.querySelectorAll(".custom-car-performance").forEach(function (elem) {
            elem.classList.add("d-none")
        })
        setMidGrid(10)
        setRelativeGrid(5)
        if (32 in combined_dict) {
            delete combined_dict[32]
        }
    }
}

function replace_custom_team_color(primary, secondary) {
    let root = document.documentElement;
    root.style.setProperty('--custom-team-primary', primary);
    root.style.setProperty('--custom-team-secondary', secondary);
    root.style.setProperty('--custom-team-primary-transparent', primary + "30");
    root.style.setProperty('--custom-team-secondary-transparent', secondary + "30");
    edit_colors_dict("320", primary)
    edit_colors_dict("321", secondary)
    customTeamColors = { primary, secondary }
}


export function replace_custom_team_logo(path) {
    //if not image selected, return
    if (!path) {
        return;
    }
    // Si el string base64 no tiene el prefijo, se lo agregamos.
    if (!path.startsWith("data:image/") && !path.startsWith("../")) {
        // Ajusta el tipo de imagen ("png", "jpeg", etc.) según corresponda.
        path = "data:image/png;base64," + path;
    }

    logos_disc[32] = path;
    document.querySelectorAll(".custom-replace").forEach(function (elem) {
        elem.src = path;
    });
}



document.querySelector(".gear-container").addEventListener("click", function () {
    let configDetailModal = new bootstrap.Modal(document.getElementById('configDetailModal'), {
        keyboard: false
    })
    configDetailModal.show()
})

function manage_config(info, year_config = false) {
    document.querySelector(".bi-gear-fill#settingsIcon").classList.remove("hidden")
    configCopy = info
    manage_config_content(info, year_config)
}

// Applies the teams' looks: presets (Alpine -> Andretti, ...) and custom styles from the team editor.
// info = { teams: { key: preset | "custom" }, teamStyles: { id: { name, primary, secondary } } }
function replace_all_teams(info) {
    const teams = info["teams"] || {}
    const teamStyles = info["teamStyles"] || {}
    const styleOf = (key, fallback) => {
        const value = teams[key] || fallback
        return value === CUSTOM_STYLE ? fallback : value
    }

    // Custom styles sit on top of the base preset, so undo them before the presets run again
    clearCustomTeamStyles()

    const alphatauri = styleOf("alphatauri", "alphatauri")
    const alpine = styleOf("alpine", "alpine")
    const alfa = styleOf("alfa", "alfa")
    const redbull = styleOf("redbull", "redbull")
    const aston = styleOf("aston", "aston")
    const williams = styleOf("williams", "williams")
    const haas = styleOf("haas", "haas")

    alphaTauriReplace(alphatauri)
    alpineReplace(alpine)
    williamsReplace(williams)
    haasReplace(haas)
    alfaReplace(alfa)
    redbullReplace(redbull)
    astonReplace(aston)

    for (const team of EDITOR_TEAMS) {
        if (teams[team.key] !== CUSTOM_STYLE) continue
        const style = teamStyles[team.id] || {}
        applyCustomTeamStyle(team.id, { ...style, logo: teamLogos[team.id] || null })
    }

    const logoOf = (id, preset) => getCustomTeamLogo(id) || logos_configs[preset]
    update_logo("alpine", logoOf(5, alpine), alpine)
    update_logo("williams", logoOf(6, williams), williams)
    update_logo("haas", logoOf(7, haas), haas)
    update_logo("alfa", logoOf(9, alfa), alfa)
    update_logo("alphatauri", logoOf(8, alphatauri), alphatauri)
    update_logo("redbull", logoOf(3, redbull), redbull)
    update_logo("aston", logoOf(10, aston), aston)

    // Notify other screens (e.g. transfers lineups circle) that team names/logos changed.
    document.dispatchEvent(new CustomEvent("teamsReplaced", { detail: { teams } }));
}

function loadTeamEditorFromConfig(info) {
    let customTeam = null
    if (custom_team) {
        customTeam = {
            name: combined_dict[32] || "Custom Team",
            primary: customTeamColors.primary,
            secondary: customTeamColors.secondary,
            logo: teamLogos[CUSTOM_TEAM_ID] || null,
        }
    }
    loadTeamEditor(info, {
        logos: teamLogos,
        minimapSupported: game_version === 2024 && !document.body.classList.contains("game-22"),
        customTeam,
    })
}

// Where older versions kept uploaded logos (the browser, not the save)
function legacyLogoKey(teamId) {
    return Number(teamId) === CUSTOM_TEAM_ID ? `${saveName}_image` : logoStorageKey(saveName, teamId)
}

// Logos an older version left in the browser go into the save, so they travel with it
function moveLegacyLogosToSave() {
    if (!saveName) return
    const moved = {}
    for (const id of [...EDITOR_TEAMS.map((t) => t.id), CUSTOM_TEAM_ID]) {
        const legacy = localStorage.getItem(legacyLogoKey(id))
        if (legacy && !teamLogos[id] && /^data:image\//.test(legacy)) moved[id] = legacy
    }
    if (!Object.keys(moved).length) return
    Object.assign(teamLogos, moved)
    new Command("moveTeamLogosToSave", { logos: moved }).execute()
}

function forgetLegacyLogos() {
    if (!saveName) return
    for (const id of [...EDITOR_TEAMS.map((t) => t.id), CUSTOM_TEAM_ID]) localStorage.removeItem(legacyLogoKey(id))
}

function manage_config_content(info, year_config = false) {
    if (!year_config && info?.logos) {
        teamLogos = { ...info.logos }
        moveLegacyLogosToSave()
        info.logos = { ...teamLogos }
    }
    if (info["renaultEngine"] === "honda") {
        setRenaultEnginePresentation("honda");
    }
    else {
        setRenaultEnginePresentation("renault");
    }
    replace_all_teams(info)
    if (!year_config) {
        let image = teamLogos[CUSTOM_TEAM_ID];
        if (image) {
            replace_custom_team_logo(image);
        }
        if (info["primaryColor"]) {
            replace_custom_team_color(info["primaryColor"], info["secondaryColor"])
        }
        if (info["frozenMentality"] === 1) {
            document.getElementById("freezeMentalityToggle").checked = true
        }
        else {
            document.getElementById("freezeMentalityToggle").checked = false
        }
        if (info["refurbish"] === 1) {
            document.getElementById("refurbishingToggle").checked = true
        }
        else {
            document.getElementById("refurbishingToggle").checked = false
        }
        if (info["freezeDevelopment"] === 1) {
            document.getElementById("freezeDevelopmentToggle").checked = true
        }
        else {
            document.getElementById("freezeDevelopmentToggle").checked = false
        }

        document.querySelector(`.team-logo-container[data-teamid="${info["playerTeam"]}"]`).classList.add("active")
        update_difficulty_info(info["triggerList"])
        update_mentality_span(info["frozenMentality"])
        update_refurbish_span(info["refurbish"])
        update_development_span(info["freezeDevelopment"])
        loadTeamEditorFromConfig(info)

    }
}

export function setRenaultEnginePresentation(engineMode) {
    const engineMenuItem = document.querySelector(".renault-engine-menu-item");
    const engineTitleText = document.querySelector(".renault-engine-title-text");
    const renaultLogo = document.querySelector(".renault-engine-logo");

    if (engineMode === "honda") {
        if (engineMenuItem) {
            engineMenuItem.textContent = "Honda";
        }
        if (engineTitleText) {
            engineTitleText.textContent = "HONDA";
        }
        if (renaultLogo) {
            renaultLogo.src = "../assets/images/logos/honda.png";
            renaultLogo.alt = "Honda logo";
        }
    }
    else {
        if (engineMenuItem) {
            engineMenuItem.textContent = "Renault";
        }
        if (engineTitleText) {
            engineTitleText.textContent = "RENAULT";
        }
        if (renaultLogo) {
            renaultLogo.src = "../assets/images/logos/renault.png";
            renaultLogo.alt = "Renault logo";
        }
    }

    const renaultEngineTitle = document.querySelector(".renault-engine-title");
    if (renaultEngineTitle) {
        renaultEngineTitle.classList.remove("engine-re", "engine-ho");
        renaultEngineTitle.classList.add(engineMode === "honda" ? "engine-ho" : "engine-re");
    }

    if (renaultLogo) {
        renaultLogo.style.display = "inline-block";
    }

}

document.querySelectorAll(".color-picker").forEach(function (elem) {
    let reader = elem.parentNode.querySelector(".color-reader")
    elem.addEventListener("input", function () {
        reader.value = elem.value.toUpperCase()
    })
    reader.value = elem.value.toUpperCase();
})

document.querySelectorAll(".color-reader").forEach(function (elem) {
    elem.addEventListener("input", function () {
        let picker = elem.parentNode.querySelector(".color-picker")
        picker.value = elem.value.toLowerCase()
    })
})

function update_difficulty_info(triggerList) {
    //iterate through the objetc
    for (let key in triggerList) {
        let value = triggerList[key];
        let nameSpan = document.getElementById(key)
        if (!nameSpan) continue;
        let status = nameSpan.parentNode.querySelector(".dif-status")
        let options;
        if (key === "lightDif"){
            options = weightDifConfig
        }
        else{
            options = defaultDifficultiesConfig
        }
        if (value < 0) {
            value = 0;
        }
        status.dataset.value = value;
        status.textContent = options[value].text;
        status.className = `dif-status ${options[value].className}`;
    }
}


function change_css_variables(oldVar, newVar) {
    let root = document.documentElement;
    let newVal = getComputedStyle(root).getPropertyValue(newVar).trim();
    root.style.setProperty(oldVar, newVal);
}

const { alphaTauriReplace, alpineReplace, williamsReplace, haasReplace, alfaReplace, redbullReplace, astonReplace } = createTeamReplacers({
    combined_dict,
    abreviations_dict,
    edit_colors_dict,
    change_css_variables
});

initTeamCustomization({ edit_colors_dict });
initTeamEditor();
onColorsDictInit(reapplyCustomColorsDict);

export function applyConfigFromEditorUI(overrides = {}) {
    const teamEditor = collectTeamEditor()
    const teams = { ...teamEditor.teams }
    if (overrides && typeof overrides === "object") {
        for (const team of EDITOR_TEAMS) {
            if (typeof overrides[team.key] === "string") teams[team.key] = overrides[team.key];
        }
    }

    let mentalityFrozen = 0;
    if (document.getElementById("freezeMentalityToggle").checked) {
        mentalityFrozen = 1;
    }
    let refurbish = 0;
    if (document.getElementById("refurbishingToggle").checked) {
        refurbish = 1;
    }
    let freezeDevelopment = 0;
    if (document.getElementById("freezeDevelopmentToggle").checked) {
        freezeDevelopment = 1;
    }
    let difficulty = 0;
    let disabledList = {}
    let triggerList = {}
    let playerTeam = managingTeamChanged ? document.querySelector(".team-logo-container.active").dataset.teamid : -1
    document.querySelectorAll(".dif-status").forEach(function (elem) {
        let id = elem.parentNode.querySelector(".dif-name").id
        triggerList[id] = elem.dataset.value
    })
    let data = {
        ...teams,
        teamStyles: teamEditor.teamStyles,
        frozenMentality: mentalityFrozen,
        refurbish: refurbish,
        freezeDevelopment: freezeDevelopment,
        disabled: disabledList,
        triggerList: triggerList,
        playerTeam: playerTeam
    }

    changeTheme()
    if (custom_team && teamEditor.customTeam) {
        data["primaryColor"] = toHexColor(teamEditor.customTeam.primary)
        data["secondaryColor"] = toHexColor(teamEditor.customTeam.secondary, "#000000")
        replace_custom_team_color(data["primaryColor"], data["secondaryColor"])
    }
    reload_performance_graph()
    reload_h2h_graphs()

    if (isSaveSelected === 1) {
        // Logos are stored in the save (sent with the config below)
        teamLogos = {}
        for (const team of EDITOR_TEAMS) {
            if (teamEditor.logos[team.id]) teamLogos[team.id] = teamEditor.logos[team.id]
        }
        if (custom_team && teamEditor.customTeam) {
            if (teamEditor.customTeam.logo) teamLogos[CUSTOM_TEAM_ID] = teamEditor.customTeam.logo
            replace_custom_team_logo(teamEditor.customTeam.logo || "../assets/images/logos/placeholder.png")
        }
        data.logos = {}
        for (const team of EDITOR_TEAMS) data.logos[team.id] = teamLogos[team.id] || null
        if (custom_team && teamEditor.customTeam) data.logos[CUSTOM_TEAM_ID] = teamLogos[CUSTOM_TEAM_ID] || null
        forgetLegacyLogos()

        replace_all_teams({ teams, teamStyles: teamEditor.teamStyles })

        // The minimap colour is the one the editor shows now (preset or custom)
        if (teamEditor.minimapSupported) {
            data.minimap = teamEditor.minimap
            data.minimapColors = {}
            for (const team of EDITOR_TEAMS) {
                if (teamEditor.minimap[team.id] === 1) {
                    data.minimapColors[team.id] = currentTeamColors(team.id).primary
                }
            }
        }
        const command = new Command("configUpdate", data);
        command.execute();
        reloadTables()
        reload_performance_graph()
        reload_h2h_graphs()

        if (!configCopy || typeof configCopy !== "object") {
            configCopy = {};
        }
        if (!configCopy.teams || typeof configCopy.teams !== "object") {
            configCopy.teams = {};
        }
        Object.assign(configCopy.teams, teams);
        configCopy.teamStyles = teamEditor.teamStyles;
        configCopy.logos = { ...teamLogos };
        if (data.minimap) configCopy.minimap = data.minimap;
        configCopy.frozenMentality = mentalityFrozen;
        configCopy.refurbish = refurbish;
        configCopy.freezeDevelopment = freezeDevelopment;
        configCopy.triggerList = triggerList;
        if (data.primaryColor) {
            configCopy.primaryColor = data.primaryColor;
            configCopy.secondaryColor = data.secondaryColor;
        }
        if (playerTeam !== -1) {
            configCopy.playerTeam = Number(playerTeam);
        }
    }
}

document.querySelector("#configDetailsButton").addEventListener("click", function () {
    applyConfigFromEditorUI();
})

let isDownloadingSave = false;
let downloadSaveProgressStartedAt = 0;
let downloadSaveProgressValue = 0;
let downloadSaveProgressIntervalId = null;
let downloadSaveProgressTimeoutId = null;
let downloadSaveWorkerHandler = null;

function setDownloadSaveProgress(percent) {
    if (!downloadSaveProgressFill) return;
    const clamped = Math.max(0, Math.min(100, percent));
    downloadSaveProgressFill.style.width = `${clamped}%`;
}

function clearDownloadSaveWorkerHandler() {
    if (!downloadSaveWorkerHandler) return;
    dbWorker.removeEventListener("message", downloadSaveWorkerHandler);
    downloadSaveWorkerHandler = null;
}

function clearDownloadSaveProgressTimers() {
    if (downloadSaveProgressIntervalId !== null) {
        window.clearInterval(downloadSaveProgressIntervalId);
        downloadSaveProgressIntervalId = null;
    }
    if (downloadSaveProgressTimeoutId !== null) {
        window.clearTimeout(downloadSaveProgressTimeoutId);
        downloadSaveProgressTimeoutId = null;
    }
}

function resetDownloadSaveProgress() {
    clearDownloadSaveProgressTimers();
    clearDownloadSaveWorkerHandler();
    isDownloadingSave = false;
    downloadSaveProgressValue = 0;
    setDownloadSaveProgress(0);
    if (downloadSaveProgress) downloadSaveProgress.classList.add("hidden");
}

function startDownloadSaveProgressSimulation() {
    if (!downloadSaveProgress || !downloadSaveProgressFill) return;

    clearDownloadSaveProgressTimers();

    isDownloadingSave = true;
    downloadSaveProgressStartedAt = performance.now();
    downloadSaveProgressValue = 0;

    setDownloadSaveProgress(0);
    downloadSaveProgress.classList.remove("hidden");

    downloadSaveProgressIntervalId = window.setInterval(() => {
        if (!isDownloadingSave) return;

        const elapsed = performance.now() - downloadSaveProgressStartedAt;
        const fastPhase = Math.min(elapsed / 500, 1) * 45; // 0 -> 45 quickly
        const slowPhase = Math.min(Math.max(elapsed - 500, 0) / 4500, 1) * 50; // 45 -> 95 slower
        const target = Math.min(95, fastPhase + slowPhase);

        if (target > downloadSaveProgressValue) {
            downloadSaveProgressValue = target;
            setDownloadSaveProgress(downloadSaveProgressValue);
        }
    }, 100);

    downloadSaveProgressTimeoutId = window.setTimeout(() => {
        if (!isDownloadingSave) return;
        resetDownloadSaveProgress();
        new_update_notifications("Save export timed out.", "error");
    }, 20000);
}

function finishDownloadSaveProgress() {
    if (!downloadSaveProgress || !downloadSaveProgressFill) return;

    const elapsed = performance.now() - downloadSaveProgressStartedAt;
    const minVisibleMs = 700;
    const hideDelayMs = Math.max(250, minVisibleMs - elapsed);

    clearDownloadSaveProgressTimers();
    clearDownloadSaveWorkerHandler();
    isDownloadingSave = false;

    setDownloadSaveProgress(100);
    window.setTimeout(() => resetDownloadSaveProgress(), hideDelayMs);
}



function refreshRecordsExportCheckIcons() {
    if (!recordsSeasonExportMenu) return;

    recordsSeasonExportMenu.querySelectorAll(".redesigned-dropdown-item").forEach((item) => {
        const isSelected = recordsExportSelectedSeasons.has(Number(item.dataset.year));
        item.classList.toggle("active", isSelected);
        item.querySelector("i.bi-check")?.classList.toggle("unactive", !isSelected);
    });
}

function updateRecordsExportButtonLabel() {
    if (!recordsSeasonExportButton) return;

    const selected = Array.from(recordsExportSelectedSeasons).sort((a, b) => Number(b) - Number(a));
    const label = recordsSeasonExportButton.querySelector(".dropdown-label");
    if (!label) return;

    label.textContent = selected.length ? selected.join(", ") : "Select seasons";
}

function renderRecordsExportSeasonOptions(seasons) {
    if (!recordsSeasonExportMenu) return;

    recordsSeasonExportMenu.innerHTML = "";
    recordsExportSelectedSeasons = new Set();
    updateRecordsExportButtonLabel();

    seasons.forEach((season) => {
        const item = document.createElement("a");
        item.className = "redesigned-dropdown-item";
        item.href = "#";
        item.style.cursor = "pointer";
        item.dataset.year = String(season);
        const text = document.createElement("span");
        text.textContent = String(season);
        const icon = document.createElement("i");
        icon.classList.add("bi", "bi-check", "unactive");
        item.append(text, icon);

        item.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();

            if (recordsExportSelectedSeasons.has(season)) {
                recordsExportSelectedSeasons.delete(season);
            }
            else {
                recordsExportSelectedSeasons.add(season);
            }
            updateRecordsExportButtonLabel();
            refreshRecordsExportCheckIcons();
        });

        recordsSeasonExportMenu.appendChild(item);
    });

    refreshRecordsExportCheckIcons();
}

function loadRecordsExportOptions() {
    const command = new Command("recordsExportOptions", {});
    command.promiseExecute()
        .then((response) => {
            renderRecordsExportSeasonOptions(response.content || []);
        })
        .catch(() => {
            renderRecordsExportSeasonOptions([]);
        });
}

if (migrateResultsButton && migrateResultsMenu) {
    migrateResultsButton.addEventListener("click", function () {
        // Runs before the generic dropdown toggle, so "open" is not set yet when opening
        if (!this.classList.contains("open")) loadRecordsExportOptions();
    });
    migrateResultsMenu.addEventListener("click", function (event) {
        event.stopPropagation();
    });
}

if (exportRecordsSeasonsButton) {
    exportRecordsSeasonsButton.addEventListener("click", function () {
        const selectedSeasons = Array.from(recordsExportSelectedSeasons).sort((a, b) => Number(b) - Number(a));
        if (!selectedSeasons.length) {
            new_update_notifications("Select at least one season to export", "error");
            return;
        }

        const command = new Command("exportRecordsSeasons", { seasons: selectedSeasons });
        command.promiseExecute().then((response) => {
            const filename = `records-seasons-${new Date().toISOString().slice(0, 10)}.json`;
            const blob = new Blob([JSON.stringify(response.content, null, 2)], { type: "application/json" });
            saveAs(blob, filename);
            new_update_notifications("Seasons records exported", "success");
            migrateResultsButton.classList.remove("open");
        }).catch((error) => {
            // The worker's error is already shown by the shared message handler
            console.error("Could not export the records:", error);
        });
    });
}

if (importRecordsSeasonsButton && importRecordsSeasonsInput) {
    importRecordsSeasonsButton.addEventListener("click", function () {
        importRecordsSeasonsInput.click();
    });

    importRecordsSeasonsInput.addEventListener("change", function () {
        const file = this.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = () => {
            let archive;
            try {
                archive = JSON.parse(String(reader.result || "{}"));
            } catch (error) {
                new_update_notifications(`${file.name} isn't a records file (not valid JSON).`, "error");
                return;
            }
            const command = new Command("importRecordsSeasons", { archive });
            command.promiseExecute().then(() => {
                new Command("saveSelected", {}).execute();
                migrateResultsButton.classList.remove("open");
            }).catch((error) => {
                // The worker's error is already shown by the shared message handler
                console.error("Could not import the records:", error);
            });
        };
        reader.readAsText(file);
        this.value = "";
    });
}

function downloadExportedSave(command) {
    if (isDownloadingSave) return;

    startDownloadSaveProgressSimulation();

    downloadSaveWorkerHandler = async (msg) => {
        if (!isDownloadingSave) return;

        const response = msg?.data;
        if (!response) return;
        // Only this export's replies: other commands' errors aren't the export failing
        if (response.command && response.command !== command) return;

        if (response.error) {
            console.error("Error exporting save:", response.error);
            resetDownloadSaveProgress();
            new_update_notifications(`Error exporting save: ${backendErrorReason(response.error)}`, "error");
            return;
        }

        if (response.responseMessage !== "Database exported") return;

        try {
            const finalData = response?.content?.finalData;
            const metadata = response?.content?.metadata;
            const filename = metadata?.filename || saveName || "save.sav";

            if (finalData == null) {
                throw new Error("Missing exported data");
            }

            if (isDesktopApp()) {
                const result = await saveDesktopFile(filename, finalData);
                if (result?.canceled) {
                    resetDownloadSaveProgress();
                    return;
                }
            } else {
                saveAs(new Blob([finalData], { type: "application/binary" }), filename);
            }
            markSaveClean();
            finishDownloadSaveProgress();
        } catch (e) {
            console.error("Failed to download exported save:", e);
            resetDownloadSaveProgress();
            // Errors from the Mac app's main process arrive wrapped in Electron's own text
            const reason = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, "");
            new_update_notifications(`Error exporting save: ${reason}`, "error");
        }
    };

    dbWorker.addEventListener("message", downloadSaveWorkerHandler);
    dbWorker.postMessage({ command, data: {} });
}

if (downloadSaveIcon) {
    downloadSaveIcon.addEventListener("click", function () {
        downloadExportedSave("exportSave");
    })
}

if (panicDownloadButton) {
    panicDownloadButton.addEventListener("click", function () {
        downloadExportedSave("panicDownload");
    })
}



/**
 * checks if a save and a script have been selected to unlock the tool
 */
function check_selected() {
    if (isSaveSelected == 1 && scriptSelected == 1 && divBlocking == 1) {
        document.getElementById("blockDiv").classList.add("disappear")
        divBlocking = 0;
    }

}

h2hPill.addEventListener("click", function () {

    manageScripts("show", "hide", "hide", "hide", "hide", "hide", "hide", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(false)
})

setupPill?.addEventListener("click", async function () {
    manageScripts("show", "hide", "hide", "hide", "hide", "hide", "hide", "hide", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(false)
    try {
        const response = await new Command("setupRequest", {}).promiseExecute();
        await updateFront(response);
    } catch (error) {
        console.error("Failed to fetch setup data", error);
        new_update_notifications("Could not fetch setup data.", "error");
    }
})

document.addEventListener("optimiseSetupRequested", async function () {
    try {
        const response = await new Command("optimiseSetup", {}).promiseExecute();
        await updateFront(response);
    } catch (error) {
        console.error("Failed to optimise setup", error);
        new_update_notifications("Could not optimise setup.", "error");
    }
});

viewPill.addEventListener("click", function () {
    if (!viewerLoaded) {
        viewerLoaded = true
        document.getElementById("reviewpill").click();
    }
    manageScripts("hide", "show", "hide", "hide", "hide", "hide", "hide", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(false)
    restoreSessionResultsSaveButton()
})

driverTransferPill.addEventListener("click", function () {
    manageScripts("hide", "hide", "show", "hide", "hide", "hide", "hide", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(false)
})

editStatsPill.addEventListener("click", function () {
    manageScripts("hide", "hide", "hide", "show", "hide", "hide", "hide", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(true, "stats")
})

constructorsPill.addEventListener("click", function () {
    manageScripts("hide", "hide", "hide", "hide", "show", "hide", "hide", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(true, "teams")
})


CalendarPill.addEventListener("click", function () {
    manageScripts("hide", "hide", "hide", "hide", "hide", "show", "hide", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(true, "calendar")
})

regulationsPill.addEventListener("click", function () {
    manageScripts("hide", "hide", "hide", "hide", "hide", "hide", "show", "hide", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(true, "regulations")
})

carPill.addEventListener("click", function () {
    manageScripts("hide", "hide", "hide", "hide", "hide", "hide", "hide", "show", "hide")
    scriptSelected = 1
    check_selected()
    manageSaveButton(!viewingGraph, "performance")
})

modPill.addEventListener("click", function () {
    manageScripts("hide", "hide", "hide", "hide", "hide", "hide", "hide", "hide", "show")
    scriptSelected = 1
    check_selected()
    manageSaveButton(false)
})

document.querySelector(".toolbar-logo-and-title").addEventListener("click", function () {
    manageScripts("hide", "hide", "hide", "hide", "hide", "hide", "hide", "hide", "hide")
    scriptSelected = 0
    document.getElementById("blockDiv").classList.remove("disappear")    
    if (document.querySelector(".scriptPills.active")) {
        document.querySelector(".scriptPills.active").classList.remove("active")
    }
    divBlocking = 1;
    check_selected()
})

gamePill.addEventListener("click", function () {
    document.querySelector("#editorChanges").classList.add("d-none")
    document.querySelector("#gameChanges").classList.remove("d-none")
    document.querySelector("#appearanceChanges").classList.add("d-none")
})

editorPill.addEventListener("click", function () {
    document.querySelector("#editorChanges").classList.remove("d-none")
    document.querySelector("#gameChanges").classList.add("d-none")
    document.querySelector("#appearanceChanges").classList.add("d-none")
})

settingsPill?.addEventListener("click", function () {
    document.querySelector("#appearanceChanges").classList.remove("d-none")
    document.querySelector("#editorChanges").classList.add("d-none")
    document.querySelector("#gameChanges").classList.add("d-none")
})

document.getElementById("freezeMentalityToggle").addEventListener("change", function () {
    let value = this.checked;
    update_mentality_span(value)
});

function update_mentality_span(value) {
    let span = document.querySelector("#mentalitySpan")
    if (value) {
        span.className = "option-state frozen"
        span.textContent = "Frozen"
    } else {
        span.className = "option-state default"
        span.textContent = "Unfrozen"
    }
}

document.getElementById("refurbishingToggle").addEventListener("change", function () {
    let value = this.checked;
    update_refurbish_span(value)
});

function update_refurbish_span(value) {
    let span = document.querySelector("#refurbishSpan")
    if (value) {
        span.className = "option-state fixed"
        span.textContent = "Fixed"
    } else {
        span.className = "option-state default"
        span.textContent = "Default"
    }
}

document.getElementById("freezeDevelopmentToggle").addEventListener("change", function () {
    let value = this.checked;
    update_development_span(value)
    new Command("editFreezeDevelopment", { state: value ? 1 : 0 }).execute()
});

document.getElementById("freezeDevelopmentButton")?.addEventListener("click", function () {
    const toggle = document.getElementById("freezeDevelopmentToggle");
    if (!toggle) return;
    toggle.checked = !toggle.checked;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
});

function update_development_span(value) {
    let span = document.querySelector("#developmentSpan")
    if (value) {
        span.className = "option-state frozen"
        span.textContent = "Frozen"
    } else {
        span.className = "option-state inactive"
        span.textContent = "Inactive"
    }
    update_development_button(value)
}

function update_development_button(value) {
    const button = document.getElementById("freezeDevelopmentButton");
    if (!button) return;
    const text = button.querySelector(".button-text");
    const icon = button.querySelector("i");
    if (text) text.textContent = value ? "Unfreeze" : "Freeze";
    if (icon) icon.className = value ? "bi bi-play-fill" : "bi bi-snow";
}

function manage_difficulty_warnings(level, triggerList) {
    const elements = [
        "defaultDif", "lightDif", "researchDif", "statDif", "designTimeDif", "buildDif"
    ];
    const selectedConfig = difficultyConfig[level] || difficultyConfig["default"];

    elements.forEach(id => {
        document.getElementById(id).classList.add("d-none");
    });

    selectedConfig.visible.forEach(id => {
        document.getElementById(id).classList.remove("d-none");
    });

    elements.forEach(id => {
        if (selectedConfig[id] && triggerList[id] !== -1) {
            const elementConfig = selectedConfig[id];
            const element = document.getElementById(id);
            element.className = elementConfig.className;
            element.textContent = elementConfig.text;
        }
        else if (triggerList[id] === -1) {
            document.getElementById(id).classList.add("disabled")
        }
    });

}

function load_difficulty_warnings(triggerList) {
    for (let id in triggerList) {
        let warn = document.getElementById(id)
        let difName = difficulty_dict[triggerList[id]]
        if (triggerList[id] !== -1) {
            warn.className = difficultyConfig[difName][id].className
            warn.textContent = difficultyConfig[difName][id].text
        }
        else {
            warn.classList.add("disabled")
        }
    }
}



document.querySelectorAll(".one-difficulty .bi-plus").forEach(function (elem) { 
    const title = elem.parentNode.parentNode
    const status = title.querySelector(".dif-status")
    const name = title.querySelector(".dif-name")
    let options;
    if (name.id === "lightDif") {
        options = weightDifConfig
    }
    else{
        options = defaultDifficultiesConfig
    }
    const optionKeys = Object.keys(options).map(Number).sort((a, b) => a - b);
    elem.addEventListener("click", function () {
        const actualValue = Number(status.dataset.value);
        const actualIndex = optionKeys.indexOf(actualValue);
        const safeIndex = actualIndex === -1 ? 0 : actualIndex;
        const newKeyIndex = (safeIndex + 1) % optionKeys.length;
        const newValue = optionKeys[newKeyIndex];
        status.dataset.value = newValue;
        status.textContent = options[newValue].text;
        status.className = `dif-status ${options[newValue].className}`;
    });
});

document.querySelectorAll(".one-difficulty .bi-dash").forEach(function (elem) { 
    const title = elem.parentNode.parentNode
    const status = title.querySelector(".dif-status")
    const name = title.querySelector(".dif-name")
    let options;
    if (name.id === "lightDif"){
        options = weightDifConfig
    }
    else{
        options = defaultDifficultiesConfig
    }
    const optionKeys = Object.keys(options).map(Number).sort((a, b) => a - b);
    elem.addEventListener("click", function () {
        const actualValue = Number(status.dataset.value);
        const actualIndex = optionKeys.indexOf(actualValue);
        const safeIndex = actualIndex === -1 ? 0 : actualIndex;
        const newKeyIndex = (safeIndex - 1 + optionKeys.length) % optionKeys.length;
        const newValue = optionKeys[newKeyIndex];
        status.dataset.value = newValue;
        status.textContent = options[newValue].text;
        status.className = `dif-status ${options[newValue].className}`;
    });
});


/**
 * Manages the stats of the divs associated with the pills
 * @param  {Array} divs array of state of the divs
 */
function manageScripts(...divs) {
    if (divs.length < scriptsArray.length) {
        divs = ["hide", ...divs];
    }

    const newIndex = divs.findIndex(s => s === "show");
    const prevIndex = lastVisibleIndex;


    scriptsArray.forEach((div, i) => {

        div.ontransitionend = null;
        div.onanimationend = null;
        div.classList.remove("enter-from-right", "enter-from-left");

        if (i === newIndex) {
            div.classList.remove("unloaded");

            requestAnimationFrame(() => {
                div.classList.remove("hide");

                const enterClass = newIndex > prevIndex
                    ? "enter-from-right"
                    : "enter-from-left";


                div.classList.add(enterClass);

                div.onanimationend = () => {
                    div.classList.remove(enterClass);
                    div.onanimationend = null;
                };
            });

        } else {

            requestAnimationFrame(() => {
                div.classList.add("hide");
            });

            div.ontransitionend = (e) => {
                if (e.propertyName === "opacity" && div.classList.contains("hide")) {
                    div.classList.add("unloaded");
                    div.ontransitionend = null;
                }
            };
        }
    });

    lastVisibleIndex = newIndex >= 0 ? newIndex : lastVisibleIndex;
}

document.querySelector("#cancelDetailsButton").addEventListener("click", function () {
    manage_config_content(configCopy, false)
})






init_colors_dict()
document.addEventListener('DOMContentLoaded', async () => {
    applyDesktopModeUI();

    const hostname = window.location.hostname;
    const isNightly = hostname.includes("nightly");
    isNightlyHost = isNightly;
    versionNow = APP_VERSION;

    syncNightlyIndicator();

    if (isNightly) {
        const favicon = document.querySelector('link[rel="icon"]'); //testing
        if (favicon) favicon.href = "../assets/images/logoNightly.png";

        const now = new Date();
        const day = String(now.getDate()).padStart(2, '0');
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const year = String(now.getFullYear());
        const shortBuildId = BUILD_ID.startsWith("dpl_")

            ? BUILD_ID.replace("dpl_", "").slice(0, 7)
            : BUILD_ID.slice(0, 7);
        versionNow = `${APP_VERSION.replace("-dev", "")}.nightly.${day}-${month}-${year}.${shortBuildId}`;
        //remove -dev from APP_VERSION

        versionPanel.classList.add("nightly");
    }

    updateToolbarThemeLogo();
    syncNightlyThemeVisibility();

    const storedVersion = localStorage.getItem('lastVersion'); // Última versión guardada
    versionPanel.textContent = `${versionNow}`;
    heroVersionText.textContent = `v${versionNow}`;
    parchModalTitle.textContent = "Version " + versionNow + " patch notes"
    getPatchNotes()

    if (shouldShowPatchModal(storedVersion, versionNow)) {
        localStorage.setItem('lastVersion', versionNow); // Guardar nueva versión
        const patchModal = new bootstrap.Modal(document.getElementById('patchModal'));
        patchModal.show();
    }

    let recents = await getRecentHandles();
    populateRecentHandles(recents);


    let phrases = [
        "Open and edit F1 Manager save files locally",
        "Use native Mac file dialogs for your saves",
        "Tune teams, drivers, staff, calendars, regulations, and performance",
        "Export edited saves from this Mac",
        "Keep your editor workflow offline and local",
        "Change contracts for drivers and staff",
        "Customize your calendar however you want it",
        "Edit each driver and staff profile",
        "Create your own custom engines",
        "Compare drivers and teams with detailed graphs",
        "Modify car performance to your liking"
    ];

    //reorder them randomly
    phrases = phrases.sort(() => Math.random() - 0.5);

    const animatedText = document.getElementById('animatedText');
    const fakeText = document.querySelector('.fake-text');
    let phraseIndex = 0;

    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    async function animateTextLoop() {
        while (true) {
            const currentPhrase = phrases[phraseIndex];
            fakeText.textContent = currentPhrase;

            // Typing phase
            for (let i = 0; i < currentPhrase.length; i++) {
                const char = currentPhrase[i];
                const span = document.createElement('span');
                span.className = 'char';
                span.textContent = char;
                animatedText.appendChild(span);
                await sleep(10); // Typing speed
            }

            // Wait phase (read time)
            await sleep(5000);

            // Deleting phase
            while (animatedText.firstChild) {
                if (animatedText.lastChild) {
                    animatedText.removeChild(animatedText.lastChild);
                }
                await sleep(8); // Deleting speed
            }

            // Move to next phrase
            phraseIndex = (phraseIndex + 1) % phrases.length;

            // Small pause before typing next one
            await sleep(200);
        }
    }

    // Clear initial text and start animation loop
    animatedText.innerHTML = '';
    animateTextLoop();
});


const MS_PER_DAY = 24 * 60 * 60 * 1000;

function getRecentsTimeLabel(openedDate, now = new Date()) {
    const startNow = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOpened = new Date(openedDate.getFullYear(), openedDate.getMonth(), openedDate.getDate());
    let diffDays = Math.round((startNow - startOpened) / MS_PER_DAY);
    if (diffDays < 0) diffDays = 0;

    if (diffDays === 0) {
        return "Today";
    }
    if (diffDays === 1) {
        return "Yesterday";
    }
    return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
}

function populateRecentHandles(recents) {
    if (recents.length === 0) {
        const recentsContainer = document.querySelector(".recents-container");
        if (recentsContainer) recentsContainer.classList.add("d-none");
        return;
    }
    const recentList = document.getElementById("recentsList");
    recentList.innerHTML = ""; // Clear existing items

    recents.forEach(handle => {
        const listItem = document.createElement("div");
        listItem.className = "recent-file";

        const fileName = document.createElement("span");
        fileName.classList.add("file-name");
        fileName.textContent = handle.name;
        fileName.addEventListener("click", async () => {
            if (isDesktopApp()) {
                try {
                    const file = await readDesktopRecentFile(handle.id);
                    if (!file) return;
                    handle.lastOpened = new Date();
                    updateTimeLabel();
                    await processSaveFile(file);
                } catch (error) {
                    console.error("Failed to open recent file:", error);
                    await removeRecentHandle(handle.id);
                    listItem.remove();
                    if (recentList.children.length === 0) {
                        const recentsContainer = document.querySelector(".recents-container");
                        if (recentsContainer) recentsContainer.classList.add("d-none");
                    }
                }
                return;
            }

            const fileHandle = handle.handle;
            let file;
            try {
                const hasPermission = await verifyPermission(fileHandle);
                if (!hasPermission) {
                    console.error("No permission to access the file:", handle.name);
                    return;
                }
                file = await withTimeout(fileHandle.getFile(), 3000);
            } catch (e) {
                console.error("Could not open recent file:", handle.name, e);
                new_update_notifications("Couldn't open this recent save. Drag and drop the file or select it manually.", "error");
                return;
            }
            processSaveFile(file, { fileHandle });
            handle.lastOpened = new Date();
            updateTimeLabel();
            saveHandleToRecents(fileHandle).catch(e => console.error("Could not save file to recents:", e));
        });

        const lastOpened = document.createElement("span");
        lastOpened.classList.add("last-opened-time");
        const updateTimeLabel = () => {
            const openedDate = new Date(handle.lastOpened);
            lastOpened.textContent = getRecentsTimeLabel(openedDate);
        };

        updateTimeLabel();

        lastOpened.addEventListener("mouseenter", () => {
            lastOpened.textContent = "Remove";
        });

        lastOpened.addEventListener("mouseleave", () => {
            updateTimeLabel();
        });

        lastOpened.addEventListener("click", async () => {
            await removeRecentHandle(isDesktopApp() ? handle.path : handle.name);
            listItem.remove();
            if (recentList.children.length === 0) {
                const recentsContainer = document.querySelector(".recents-container");
                if (recentsContainer) recentsContainer.classList.add("d-none");
            }
        });

        listItem.appendChild(fileName);
        listItem.appendChild(lastOpened);
        recentList.appendChild(listItem);
    });
}

// File System Access calls can hang without ever resolving in some Chrome versions
function withTimeout(promise, ms) {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error("File System Access call timed out")), ms))
    ]);
}

async function verifyPermission(fileHandle) {
    const options = { mode: 'read' };

    if ((await withTimeout(fileHandle.queryPermission(options), 3000)) === 'granted') {
        return true;
    }

    if ((await fileHandle.requestPermission(options)) === 'granted') {
        return true;
    }

    return false;
}

function createMarqueeItem(name, tier) {
    const span = document.createElement("span");
    span.textContent = name;
    span.classList.add(tier);
    return span;
}

function updateToolbarThemeLogo() {
    const logoImg = document.querySelector(".toolbar-logo");
    if (!logoImg) return;

    const titleSpans = document.querySelectorAll(".toolbar-title > span");
    const setToolbarTitle = (lines = ["DB", "EDITOR"]) => {
        titleSpans.forEach((span, index) => {
            span.textContent = lines[index] || "";
        });
    };

    const bodyThemeClass = Array.from(document.body.classList).find(className => className.endsWith("-theme"));
    const appliedTheme = (bodyThemeClass || selectedTheme || "").toLowerCase();
    setToolbarTitle();

    Object.values(themeToolbarLogos).forEach((meta) => {
        if (meta?.className) logoImg.classList.remove(meta.className);
    });

    if (!hasThemeAccess) {
        logoImg.src = "../assets/images/logoVector.svg";
        return;
    }

    const themeKey = Object.keys(themeToolbarLogos).find((key) => appliedTheme.includes(key.replace("-theme", "")));
    if (themeKey) {
        const meta = themeToolbarLogos[themeKey];
        logoImg.src = meta.src;
        if (meta.className) logoImg.classList.add(meta.className);
        if (meta.titleLines) setToolbarTitle(meta.titleLines);
        return;
    }

    logoImg.src = "../assets/images/logoVector.svg";
}

function syncNightlyIndicator() {
    const titleEl = document.querySelector(".toolbar-title");
    if (!titleEl) return;

    const shouldShow = isNightlyHost;
    titleEl.classList.toggle("nightly", shouldShow);

    const existingIcon = titleEl.querySelector(".nightly-icon");
    if (shouldShow) {
        if (!existingIcon) {
            const moonIcon = document.createElement("i");
            moonIcon.className = "bi bi-moon-fill nightly-icon";
            titleEl.appendChild(moonIcon);
        }
    } else {
        if (existingIcon) existingIcon.remove();
    }
}

function syncNightlyThemeVisibility() {
    const nightlyCard = document.querySelector('.one-theme[data-theme="nightly-theme"]');
    if (!nightlyCard) return;

    const showNightlyTheme = isNightlyHost && hasThemeAccess;
    nightlyCard.classList.toggle("d-none", !showNightlyTheme);

    if (!showNightlyTheme && selectedTheme === "nightly-theme") {
        selectedTheme = DEFAULT_THEME;
        localStorage.removeItem("theme");
        applyThemeClass(selectedTheme);
        init_colors_dict(selectedTheme);
        updateToolbarThemeLogo();
    }
}


document.querySelectorAll(".one-theme").forEach(function (elem) {
    elem.addEventListener("click", function () {
        if (!hasThemeAccess) return;
        if (elem.dataset.theme === "nightly-theme" && !isNightlyHost) return;
        noteThemePicked(localStorage, elem.dataset.theme)
        showTheme(elem.dataset.theme)
    })
});

/** Follows the look of the game's interface that is installed (see styleTheme.js). */
export function followInstalledLook(look, options) {
    noteInstalledLook(localStorage, look, options);
    const theme = themeForLook(ownTheme());
    if (theme !== selectedTheme) showTheme(theme);
}

function themeForLook(own) {
    const theme = themeToShow(localStorage, own);
    return themeCard(theme) ? theme : own;
}

// The user's own theme, or the default if it is unknown
function ownTheme() {
    const theme = localStorage.getItem("theme");
    return theme && themeCard(theme) ? theme : DEFAULT_THEME;
}

function themeCard(theme) {
    return document.querySelector(`.one-theme[data-theme="${theme}"]`);
}

function markActiveTheme() {
    document.querySelector(".one-theme.active")?.classList.remove("active");
    themeCard(selectedTheme)?.classList.add("active");
}

function showTheme(theme) {
    selectedTheme = theme;
    markActiveTheme();
    changeTheme();
}

// Swap only the theme class, so other body classes (such as desktop-app) survive a theme change.
function applyThemeClass(theme) {
    const body = document.body;
    Array.from(body.classList).filter(className => className.endsWith("-theme")).forEach(className => body.classList.remove(className));
    body.classList.add("font", theme);
}

function changeTheme() {
    applyThemeClass(selectedTheme)
    init_colors_dict(selectedTheme)
    updateToolbarThemeLogo()
    syncNightlyIndicator()
    reload_performance_graph()
    reload_h2h_graphs()

}

function loadTheme() {
    let theme = localStorage.getItem("theme")
    // One-time move from the old default theme to the new default; later choices of "Classic" are kept.
    if (theme === "default-theme" && !localStorage.getItem("canvasDefaultMigrated")) {
        theme = DEFAULT_THEME;
        localStorage.setItem("theme", theme);
    }
    localStorage.setItem("canvasDefaultMigrated", "1");
    const savedThemeButton = theme ? document.querySelector(`.one-theme[data-theme="${theme}"]`) : null;

    if (!theme && isNightlyHost && hasThemeAccess) {
        theme = "nightly-theme"
    }

    if (theme === "nightly-theme" && !isNightlyHost) {
        theme = null;
        localStorage.removeItem("theme");
    }

    selectedTheme = savedThemeButton ? theme : (theme === "nightly-theme" ? "nightly-theme" : DEFAULT_THEME)
    // The look found last time, so the window opens in the right theme; interfaceStyles.js then reads the folder.
    selectedTheme = themeForLook(selectedTheme)
    applyThemeClass(selectedTheme)
    markActiveTheme()

    if (theme && !savedThemeButton) {
        localStorage.removeItem("theme")
    }
    init_colors_dict(selectedTheme)
    updateToolbarThemeLogo()
    syncNightlyIndicator()
    syncNightlyThemeVisibility()
    reload_performance_graph()
    reload_h2h_graphs()
}

/**
 * Verifies if the patch modal should be shown
 * @param {string|null} storedVersion - Version stored in localStorage
 * @param {string} versionNow - Current version of the app
 * @returns {boolean} - True if the modal should be shown, false otherwise
 */
function shouldShowPatchModal(storedVersion, versionNow) {
    if (!storedVersion) return true; // Si no hay una versión guardada, mostrar el modal

    const storedParts = storedVersion.split('.').map(Number);
    const currentParts = versionNow.split('.').map(Number);

    return storedParts[0] < currentParts[0] || storedParts[1] < currentParts[1];
}

document.querySelectorAll(".team-logo-container").forEach(function (elem) {
    elem.addEventListener("click", function () {
        let active = document.querySelector(".team-logo-container.active")
        managingTeamChanged = true
        if (active) {
            active.classList.remove("active")
        }
        elem.classList.add("active")
    })
});


export async function confirmModal({
    title,
    body,
    confirmText,
    cancelText
}) {
    const modalEl = document.getElementById('confirmModal');
    const bsModal = new bootstrap.Modal(modalEl, { keyboard: false });

    // Elementos
    const confirmTitle = modalEl.querySelector('.modal-title');
    const confirmBody = modalEl.querySelector('.modal-body p');
    const confirmBtn = modalEl.querySelector('.confirm-modal');
    const cancelBtn = modalEl.querySelector('.close-modal');

    if (confirmTitle) confirmTitle.textContent = title;
    if (confirmBody) confirmBody.textContent = body;

    if (confirmBtn) {
        if (confirmText) {
            confirmBtn.textContent = confirmText;
            confirmBtn.classList.remove('d-none');
        } else {
            confirmBtn.classList.add('d-none');
        }
    }

    if (cancelBtn) {
        if (cancelText) {
            cancelBtn.textContent = cancelText;
            cancelBtn.classList.remove('d-none');
        } else {
            cancelBtn.classList.add('d-none');
        }
    }

    return new Promise((resolve) => {
        let clicked = false;
        const controller = new AbortController();
        const { signal } = controller;

        confirmBtn?.addEventListener('click', () => {
            clicked = true;
            resolve(true);
            bsModal.hide();
        }, { once: true, signal });

        cancelBtn?.addEventListener('click', () => {
            clicked = true;
            resolve(false);
            bsModal.hide();
        }, { once: true, signal });

        modalEl.addEventListener('hidden.bs.modal', () => {
            if (!clicked) resolve(false);
            controller.abort();
        }, { once: true });

        bsModal.show();
    });
}

document.querySelectorAll(".redesigned-dropdown").forEach(dropdown => {
    dropdown.addEventListener("click", function (e) {
        e.stopPropagation();

        document.querySelectorAll(".redesigned-dropdown.open").forEach(openDropdown => {
            // Keep a parent dropdown open when the clicked dropdown lives inside its menu
            if (openDropdown !== dropdown && !openDropdown.parentElement.contains(dropdown)) {
                openDropdown.classList.remove("open");
            }
        });

        dropdown.classList.toggle("open");
    });
});

document.addEventListener("click", function () {
    document.querySelectorAll(".redesigned-dropdown.open").forEach(openDropdown => {
        openDropdown.classList.remove("open");
    });
});

export function attachHold(btn, el, step = 1, opts = {}) {
    // min/max can be functions when the limit depends on the loaded save
    const getMin = () => (typeof opts.min === 'function' ? opts.min() : (opts.min ?? -Infinity));
    const getMax = () => (typeof opts.max === 'function' ? opts.max() : (opts.max ?? Infinity));
    const progressEl = opts.progressEl ?? null;
    const values = Array.isArray(opts.values) && opts.values.length ? opts.values.slice() : null;
    const loop = !!opts.loop;
    const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => { };
    const getStep = typeof opts.getStep === 'function' ? opts.getStep : (() => step);

    // NUEVO: Permitimos pasar una función de formateo
    const format = opts.format || ((v) => v);

    const initialDelay = opts.initialDelay ?? 400;
    const tiers = opts.tiers ?? [
        [0, 250],
        [750, 150],
        [1500, 80],
        [3000, 40],
    ];

    let timer, start;

    const getText = () => (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? (el.value ?? '') : (el.innerText ?? '');

    const setText = (txt) => {
        // NUEVO: Aplicamos el formato si es un número
        const valToDisplay = (typeof txt === 'number') ? format(txt) : txt;

        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
            el.value = String(valToDisplay);
            el.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
            const current = el.innerText || '';
            if (/-?\d+(\.\d+)?/.test(current) && typeof txt === 'number') {
                // Nota: Aquí el replace es delicado con formatos, 
                // para tu caso de Input suele bastar con la línea de arriba (el.value = ...)
                // pero si usas span, reemplazamos todo para evitar romper el formato parcial.
                el.innerText = String(valToDisplay);
            } else {
                el.innerText = String(valToDisplay);
            }
        }
    };

    const getNum = () => {
        if (values) return NaN;
        let raw = getText();

        // NUEVO: Eliminamos las comas antes de intentar parsear el número
        // Esto permite que "100,000" se convierta en "100000" para el cálculo
        raw = String(raw).replace(/,/g, '');

        const m = raw.match(/-?\d+(\.\d+)?/);
        return m ? parseFloat(m[0]) : 0;
    };

    const setNum = (val) => {
        const clamped = Math.max(getMin(), Math.min(getMax(), val));
        setText(clamped);
        updateProgress(clamped);
        onChange(clamped, currentPercent(clamped)); // Devuelve el valor numérico limpio
    };

    // ... El resto de funciones (findCurrentIndex, setIndex, etc.) se mantienen igual ...
    // Solo asegúrate de copiar el resto de tu lógica original aquí abajo.

    const findCurrentIndex = () => {
        const raw = String(getText()).trim();
        let idx = values.findIndex(v => String(v) === raw);
        if (idx === -1) {
            const numMatch = raw.replace(/,/g, '').match(/-?\d+(\.\d+)?/); // Ajuste aquí también por si acaso
            if (numMatch) {
                const num = parseFloat(numMatch[0]);
                idx = values.findIndex(v => Number(v) === num);
            }
        }
        return idx === -1 ? 0 : idx;
    };

    const setIndex = (i) => {
        const len = values.length;
        let next = i;
        if (loop) {
            next = ((i % len) + len) % len;
        } else {
            next = Math.max(0, Math.min(len - 1, i));
        }
        const val = values[next];
        setText(val);
        updateProgress(next, true);
        onChange(val, currentPercent(val, true));
        return next;
    };

    const pickInterval = (heldMs) => {
        let ms = tiers[0][1];
        for (const [t, interval] of tiers) {
            if (heldMs >= t) ms = interval; else break;
        }
        return ms;
    };

    const currentPercent = (valOrIdx, isIndex = false) => {
        if (values) {
            const len = values.length;
            if (len <= 1) return 100;
            const idx = isIndex ? valOrIdx : values.findIndex(v => String(v) === String(valOrIdx));
            const i = idx < 0 ? 0 : idx;
            return Math.round((i / (len - 1)) * 100);
        }
        const min = getMin();
        const max = getMax();
        if (max > min) {
            const v = Number(valOrIdx);
            const p = ((v - min) / (max - min)) * 100;
            return Math.round(Math.max(0, Math.min(100, p)));
        }
        return 0;
    };

    const updateProgress = (valOrIdx, isIndex = false) => {
        if (!progressEl) return;
        const p = currentPercent(valOrIdx, isIndex);
        progressEl.style.width = p + '%';
        progressEl.ariaValueNow = String(p);
    };

    const tick = (heldMs = 0) => {
        if (values) {
            const cur = findCurrentIndex();
            setIndex(cur + (step >= 0 ? +1 : -1));
        } else {
            const cur = getNum();
            setNum(cur + getStep(heldMs, step));
        }
    };

    const startLoop = () => {
        start = performance.now();
        tick(0);
        const loopFn = () => {
            const held = performance.now() - start;
            timer = setTimeout(() => {
                tick(held);
                loopFn();
            }, pickInterval(held));
        };
        timer = setTimeout(loopFn, initialDelay);
    };

    const stopLoop = () => {
        clearTimeout(timer);
        timer = null;
    };

    const downEv = 'onpointerdown' in window ? 'pointerdown' : 'mousedown';
    const upEv = 'onpointerup' in window ? 'pointerup' : 'mouseup';
    const leaveEv = 'onpointerleave' in window ? 'pointerleave' : 'mouseleave';
    const cancelEv = 'pointercancel';

    btn.addEventListener(downEv, (e) => { e.preventDefault(); startLoop(); });
    document.addEventListener(upEv, stopLoop, true);
    document.addEventListener(cancelEv, stopLoop, true);
    btn.addEventListener(leaveEv, stopLoop, true);
}
