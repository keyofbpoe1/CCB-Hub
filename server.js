import express from "express";
import multer from "multer";
import * as cheerio from "cheerio";
import {
  getStoredHolidays,
  getStoredReminderTeamsInfo,
  storeHolidays,
  storeReminderTeamsInfo,
} from "./dataStore.mjs";
import meetingsRouter from "./meetingsRoutes.mjs";
import minutesRouter from "./minutesRoutes.mjs";
const app = express(),
  PORT = Number(process.env.PORT) || 5050,
  HOST = process.env.HOST || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});
app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use(express.static("public"));
const HOLIDAY_URL =
  "https://nucleus.acs.org/api/content/4699/portlets?culture=en";
const months = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};
function findHtml(data) {
  // The Nucleus response nests portlet HTML at different depths across releases.
  if (!data || typeof data !== "object") return null;
  if (
    typeof data.htmlContent === "string" &&
    data.htmlContent.includes("Holiday Observance")
  )
    return data.htmlContent;
  for (const v of Object.values(data)) {
    const html = findHtml(v);
    if (html) return html;
  }
  return null;
}
function holidays(html, year) {
  const $ = cheerio.load(html),
    h = $("h2")
      .filter((i, e) => {
        const t = $(e).text().replace(/\s+/g, " ");
        return (
          t.includes(String(year)) && /Holiday Observance\s*\(U\.S\.\)/i.test(t)
        );
      })
      .first();
  if (!h.length) return [];
  const li = h.closest("li"),
    items = li.length ? li.nextAll("li") : h.next("ul").children("li"),
    out = [];
  items.each((i, e) => {
    const t = $(e).text().replace(/\s+/g, " ").trim(),
      m = t.match(
        /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\s+([A-Za-z]+)\s+(\d{1,2})\s*:\s*(.+)$/i,
      );
    if (m && months[m[2].toLowerCase()])
      out.push({
        date: `${year}-${String(months[m[2].toLowerCase()]).padStart(2, "0")}-${m[3].padStart(2, "0")}`,
        weekday: m[1],
        holiday: m[4].trim(),
        year,
      });
  });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
app.get("/api/holidays/stored", async (req, res) => {
  try {
    const year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100)
      return res.status(400).json({ error: "Invalid year" });
    const stored = await getStoredHolidays(year);
    res.json({
      year,
      count: stored?.holidays.length || 0,
      holidays: stored?.holidays || [],
      source: stored ? `Stored data from ${stored.source}` : "Stored data",
      updatedAt: stored?.updatedAt || null,
    });
  } catch (e) {
    console.error("Stored holidays:", e.message);
    res.status(500).json({ error: "Unable to retrieve stored holidays" });
  }
});
app.post("/api/holidays", async (req, res) => {
  try {
    const year = Number(req.body.year),
      cookie = req.body.cookie;
    if (!Number.isInteger(year) || year < 2000 || year > 2100)
      return res.status(400).json({ error: "Invalid year" });
    if (typeof cookie !== "string" || !cookie.trim())
      return res.status(400).json({ error: "ACS Nucleus cookie required" });
    const r = await fetch(HOLIDAY_URL, {
      redirect: "manual",
      headers: { Accept: "application/json", Cookie: cookie.trim() },
      signal: AbortSignal.timeout(15000),
    });
    if (r.status === 401 || r.status === 403)
      return res.status(401).json({ error: "Nucleus authentication failed" });
    if (!r.ok) throw Error(`Nucleus HTTP ${r.status}`);
    const html = findHtml(await r.json());
    if (!html) throw Error("Holiday HTML not found");
    const list = holidays(html, year);
    if (!list.length)
      throw Error(`No U.S. holiday observances found for ${year}`);
    await storeHolidays(year, list, "ACS Nucleus");
    res.json({
      year,
      count: list.length,
      holidays: list,
      source: "ACS Nucleus",
    });
  } catch (e) {
    console.error("Holidays:", e.message);
    res.status(502).json({ error: "Unable to retrieve holidays" });
  }
});
app.post(
  "/api/holidays/import",
  upload.single("htmlFile"),
  async (req, res) => {
    try {
      const year = Number(req.body.year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100)
        return res.status(400).json({ error: "Invalid year" });
      if (!req.file)
        return res.status(400).json({ error: "Choose an HTML file" });
      const list = holidays(req.file.buffer.toString("utf8"), year);
      if (!list.length)
        throw Error(`No U.S. holiday observances found for ${year}`);
      await storeHolidays(year, list, "Uploaded HTML");
      res.json({
        year,
        count: list.length,
        holidays: list,
        source: "Uploaded HTML",
      });
    } catch (e) {
      console.error("Holiday import:", e.message);
      res.status(400).json({ error: e.message });
    }
  },
);
app.get("/api/reminder/teams-info", async (req, res) => {
  try {
    const stored = await getStoredReminderTeamsInfo();
    res.json({
      teamsInfo: stored?.teamsInfo || "",
      updatedAt: stored?.updatedAt || null,
    });
  } catch (e) {
    console.error("Stored Teams information:", e.message);
    res
      .status(500)
      .json({ error: "Unable to retrieve stored Teams information" });
  }
});
app.post("/api/reminder/teams-info", async (req, res) => {
  try {
    const teamsInfo = req.body.teamsInfo;
    if (typeof teamsInfo !== "string" || teamsInfo.length > 30000)
      return res.status(400).json({ error: "Invalid Teams information" });
    await storeReminderTeamsInfo(teamsInfo.trim());
    res.json({ saved: true });
  } catch (e) {
    console.error("Store Teams information:", e.message);
    res.status(500).json({ error: "Unable to store Teams information" });
  }
});
app.use(meetingsRouter);
app.use(minutesRouter);
const server = app.listen(PORT, HOST, () =>
  console.log(`CCB Hub running at http://${HOST}:${PORT}`),
);
server.on("error", (e) => console.error("Server error:", e.message));
