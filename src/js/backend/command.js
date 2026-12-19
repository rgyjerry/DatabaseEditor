// Command.js
import { updateFront, new_update_notifications } from "../frontend/renderer";
import { dbWorker } from "../frontend/dragFile";
import { teamReplaceDict, prettyNames, getGlobals, setGlobals } from "./commandGlobals";


const COMMANDS_WITH_OWN_ERROR_HANDLING = new Set(["loadDB", "exportSave", "panicDownload", "devDownloadDatabase"]);

/** The short reason in an error from the worker (SQL errors carry the query too). */
export function backendErrorReason(error) {
    const text = String(error || "Unknown error");
    const original = text.match(/Original:\s*(.*)$/m);
    let reason = (original ? original[1] : text.split("\n")[0]).trim();
    if (reason.length > 160) reason = reason.slice(0, 157) + "...";
    return reason;
}

/**
 * A short message for an error from the worker. The worker undoes everything a failed command
 * changed, so the save is as it was before the command.
 */
export function describeBackendError(error) {
    return `That didn't work: ${backendErrorReason(error)}. Nothing in the save was changed.`;
}

export class Command {
    /**
     * @param {string} commandName - Name of the command to execute.
     * @param {Object} data - Data to send to the worker.
     */
    constructor(commandName, data) {
        this.commandName = commandName;
        this.data = data;
    }


    async execute() {
            // console.log(`[Command] Executing command: ${this.commandName}`);
            // console.log(`[Command] Data:`, this.data);

        dbWorker.postMessage({ command: this.commandName, data: this.data });

        dbWorker.onmessage = async (msg) => {
            const response = msg.data;
            if (response.error) {
                console.error(`[${response.command || this.commandName}] Error:`, response.error);
                // Loading and exporting have their own handlers, which report their errors
                if (!COMMANDS_WITH_OWN_ERROR_HANDLING.has(response.command)) {
                    new_update_notifications(describeBackendError(response.error), "error");
                }
            } else {
                // console.log(`[${this.commandName}] Response:`, response.responseMessage);
                await updateFront(response);
                if (this.commandName === "saveSelected") {
                    if (response.responseMessage === "Game Year") {
                        this.updateTeamsFor24(response.content[0]);
                        this.addTeam("Custom Team", response.content[1]);
                    }
                }
            }

        };
    }

    promiseExecute() {
        return new Promise((resolve, reject) => {
            const handler = (e) => {
                const resp = e.data;
                if (resp.command && resp.command !== this.commandName) return;
                dbWorker.removeEventListener("message", handler);

                if (resp.error) return reject(resp.error);
                resolve(resp);
            };

            dbWorker.addEventListener("message", handler);
            dbWorker.postMessage({ command: this.commandName, data: this.data });
        });
    }

    async updateTeamsFor24(year) {
        if (year === "24") {
            const data = {
                teams: {
                    alphatauri: "visarb",
                    alpine: "alpine",
                    alfa: "stake"
                }
            }
            this.replaceTeam("Alpha Tauri", data.teams.alphatauri);
            this.replaceTeam("Alpine", data.teams.alpine);
            this.replaceTeam("Alfa Romeo", data.teams.alfa);
            const yearResponse = { responseMessage: "24 Year", content: data };
            await updateFront(yearResponse);
        }
    }

    replaceTeam(originalTeam, newTeam) {
        teamReplaceDict[originalTeam] = prettyNames[newTeam] || newTeam;
    }

    addTeam(originalTeam, newTeam) {
        teamReplaceDict[originalTeam] = newTeam;
    }
}
