import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const storePath = process.env.CCB_DATA_FILE
  ? resolve(process.env.CCB_DATA_FILE)
  : join(dirname(fileURLToPath(import.meta.url)), "data", "ccb-data.json");
const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/$/, ""),
  redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim(),
  redisKey = "ccb-hub:data",
  useRedis = Boolean(redisUrl && redisToken);

if (Boolean(redisUrl) !== Boolean(redisToken))
  throw Error(
    "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must both be configured",
  );
if (useRedis && new URL(redisUrl).protocol !== "https:")
  throw Error("UPSTASH_REDIS_REST_URL must use HTTPS");

const emptyStore = () => ({
  holidaysByYear: {},
  meetings: null,
  reminderTeamsInfo: null,
});

// Serialize read-modify-write operations so simultaneous updates cannot overwrite each other.
let updateQueue = Promise.resolve();

function normalizeStore(data) {
  return {
    holidaysByYear: data.holidaysByYear || {},
    meetings: data.meetings || null,
    reminderTeamsInfo: data.reminderTeamsInfo || null,
  };
}

async function redisCommand(command) {
  const response = await fetch(redisUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redisToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json();
  if (!response.ok || data.error)
    throw Error(data.error || `Upstash returned HTTP ${response.status}`);
  return data.result;
}

async function readLocalStore() {
  try {
    return normalizeStore(JSON.parse(await readFile(storePath, "utf8")));
  } catch (error) {
    if (error.code === "ENOENT") return emptyStore();
    throw Error(`Unable to read stored application data: ${error.message}`);
  }
}

async function readStore() {
  if (!useRedis) return readLocalStore();
  const stored = await redisCommand(["GET", redisKey]);
  if (stored === null) return emptyStore();
  try {
    return normalizeStore(JSON.parse(stored));
  } catch (error) {
    throw Error(`Unable to parse stored Upstash data: ${error.message}`);
  }
}

async function writeStore(data) {
  if (useRedis) {
    await redisCommand(["SET", redisKey, JSON.stringify(data)]);
    return;
  }
  await mkdir(dirname(storePath), { recursive: true });
  await writeFile(storePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function updateStore(update) {
  const operation = updateQueue.then(async () => {
    const data = await readStore();
    update(data);
    await writeStore(data);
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
