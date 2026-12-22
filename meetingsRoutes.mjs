import { Router } from "express";
import multer from "multer";
import * as cheerio from "cheerio";
import { getStoredMeetings, storeMeetings } from "./dataStore.mjs";
const router = Router();
const SOURCE = "https://www.acs.org/events/acs-meetings/future-meetings.html";
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});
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
const iso = (y, m, d) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
function dates(text, year) {
  const m = text.match(/([A-Za-z]+)\s+(\d{1,2})\s*[-–]\s*(\d{1,2})/);
  if (!m || !months[m[1].toLowerCase()]) return null;
  const month = months[m[1].toLowerCase()];
  return {
    startDate: iso(year, month, +m[2]),
    endDate: iso(year, month, +m[3]),
  };
}
export function parseMeetings(html) {
  const $ = cheerio.load(html),
    list = [];
  const table = $("table")
    .filter((i, el) => {
      const h = $(el)
        .find("thead th")
        .map((i, e) => $(e).text().trim().toLowerCase())
        .get();
      return ["meeting", "date", "location"].every((x) => h.includes(x));
    })
    .first();
  if (!table.length)
    throw Error(
      "Future ACS Meetings table not found in the HTML. Save the full page as HTML Only.",
    );
  table.find("tbody tr").each((i, row) => {
    const c = $(row).find("td");
    if (c.length < 3) return;
    const meeting = $(c[0]).text().trim(),
      dateText = $(c[1]).text().trim(),
      location = $(c[2]).text().replace(/\s+/g, " ").trim(),
      ym = meeting.match(/\b(20\d{2})\b/);
    if (!ym) return;
    const year = +ym[1],
      range = dates(dateText, year);
    if (range) list.push({ meeting, year, dateText, location, ...range });
  });
  const featured = $(".articleContent .acs-card .card-metadata .location")
    .first()
    .text()
    .replace(/\s+/g, " ")
    .trim();
  const m = featured.match(
    /([A-Za-z]+)\s+(\d{1,2})\s*[-–]\s*(\d{1,2}),?\s+(20\d{2})\s+(.+)/,
  );
  if (m && months[m[1].toLowerCase()]) {
    const year = +m[4],
      meeting = `ACS Spring ${year}`,
      month = months[m[1].toLowerCase()];
    if (!list.some((x) => x.meeting === meeting))
      list.push({
        meeting,
        year,
        dateText: `${m[1]} ${m[2]} - ${m[3]}`,
        location: m[5].trim(),
        startDate: iso(year, month, +m[2]),
        endDate: iso(year, month, +m[3]),
      });
  }
  return list.sort((a, b) => a.startDate.localeCompare(b.startDate));
}
router.get("/api/future-meetings/stored", async (req, res) => {
  try {
    const stored = await getStoredMeetings();
    res.json({
      count: stored?.meetings.length || 0,
      source: stored ? `Stored data from ${stored.source}` : "Stored data",
      meetings: stored?.meetings || [],
      updatedAt: stored?.updatedAt || null,
    });
  } catch (e) {
    console.error("Stored meetings:", e.message);
    res.status(500).json({ error: "Unable to retrieve stored meetings" });
  }
});
router.get("/api/future-meetings", async (req, res) => {
  try {
    const response = await fetch(SOURCE, {
      redirect: "manual",
      headers: { Accept: "text/html" },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status >= 300 && response.status < 400)
      return res.status(502).json({
        error: "ACS.org redirected the request. Use Import ACS Meetings HTML.",
      });
    if (!response.ok) throw Error(`ACS returned HTTP ${response.status}`);
    const meetings = parseMeetings(await response.text());
    await storeMeetings(meetings, SOURCE);
    res.json({ count: meetings.length, source: SOURCE, meetings });
  } catch (e) {
    console.error("Meetings request:", e.message);
    res.status(502).json({
      error: "Automatic ACS retrieval failed. Use Import ACS Meetings HTML.",
    });
  }
});
router.post(
  "/api/future-meetings/import",
  upload.single("htmlFile"),
  async (req, res) => {
    try {
      if (!req.file)
        return res.status(400).json({ error: "Choose an HTML file" });
      const meetings = parseMeetings(req.file.buffer.toString("utf8"));
      await storeMeetings(meetings, "Uploaded HTML");
      res.json({ count: meetings.length, source: "Uploaded HTML", meetings });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  },
);
export default router;
