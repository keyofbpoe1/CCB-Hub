import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const storePath = process.env.CCB_DATA_FILE
  ? resolve(process.env.CCB_DATA_FILE)
  : join(dirname(fileURLToPath(import.meta.url)), "data", "ccb-data.json");

const emptyStore = () => ({
  holidaysByYear: {},
  meetings: null,
  reminderTeamsInfo: null,
});

// Serialize read-modify-write operations so simultaneous updates cannot overwrite each other.
let updateQueue = Promise.resolve();

async function readStore() {
  try {
    const data = JSON.parse(await readFile(storePath, "utf8"));
    return {
      holidaysByYear: data.holidaysByYear || {},
      meetings: data.meetings || null,
      reminderTeamsInfo: data.reminderTeamsInfo || null,
    };
  } catch (error) {
    if (error.code === "ENOENT") return emptyStore();
    throw Error(`Unable to read stored application data: ${error.message}`);
  }
}

async function updateStore(update) {
  const operation = updateQueue.then(async () => {
    const data = await readStore();
    update(data);
    await mkdir(dirname(storePath), { recursive: true });
    await writeFile(storePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  });
  updateQueue = operation.catch(() => {});
  return operation;
}

export async function getStoredHolidays(year) {
  await updateQueue;
  const entry = (await readStore()).holidaysByYear[String(year)];
  return entry || null;
}

export function storeHolidays(year, holidays, source) {
  return updateStore((data) => {
    data.holidaysByYear[String(year)] = {
      holidays,
      source,
      updatedAt: new Date().toISOString(),
    };
  });
}

export async function getStoredMeetings() {
  await updateQueue;
  return (await readStore()).meetings;
}

export function storeMeetings(meetings, source) {
  return updateStore((data) => {
    data.meetings = {
      meetings,
      source,
      updatedAt: new Date().toISOString(),
    };
  });
}

export async function getStoredReminderTeamsInfo() {
  await updateQueue;
  return (await readStore()).reminderTeamsInfo;
}

export function storeReminderTeamsInfo(teamsInfo) {
  return updateStore((data) => {
    data.reminderTeamsInfo = {
      teamsInfo,
      updatedAt: new Date().toISOString(),
    };
  });
}
