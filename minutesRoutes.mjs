import { Router } from "express";
import multer from "multer";
import XLSX from "xlsx";
import PDFDocument from "pdfkit";
import { parse as csvParse } from "csv-parse/sync";
const router = Router(),
  upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 3 },
  });
const CR = [
  "Change ID",
  "Change Type",
  "Status",
  "Status (Secondary)",
  "Summary",
  "Team",
  "Owner",
  "Scheduled Start Date/Time",
  "Scheduled End Date/Time",
  "Location",
  "Environment",
  "ACS_CCBReviewDate",
  "Risk Level",
];
const INC = [
  "Incident ID",
  "Team",
  "Status",
  "Owner",
  "Summary",
  "Start Date/Time",
  "ResolvedDateTime",
  "ACS_ServiceDeskTicketIndicator",
  "ACS_BusinessLocation",
  "CreatedDateTime",
];
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function workbook(file) {
  const book = XLSX.read(file.buffer, { type: "buffer", cellDates: true }),
    sheet = book.Sheets[book.SheetNames[0]],
    rows = XLSX.utils.sheet_to_json(sheet, {
      defval: "",
      raw: false,
      dateNF: "m/d/yyyy h:mm",
    });
  return {
    headers: Object.keys(rows[0] || {}).map((x) => x.trim()),
    rows: rows.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [k.trim(), String(v ?? "").trim()]),
      ),
    ),
  };
}
export function classifyMinutesFiles(files) {
  if (!Array.isArray(files)) throw Error("Invalid meeting report uploads");
  const extension = (file) =>
      file.originalname.slice(file.originalname.lastIndexOf(".")).toLowerCase(),
    attendanceFiles = files.filter((file) =>
      [".csv", ".tsv"].includes(extension(file)),
    ),
    excelFiles = files.filter((file) =>
      [".xlsx", ".xls"].includes(extension(file)),
    );
  if (attendanceFiles.length > 1)
    throw Error("Select no more than one CSV or TSV attendance file");
  if (excelFiles.length + attendanceFiles.length !== files.length)
    throw Error("Meeting reports must be Excel, CSV, or TSV files");

  // Identify reports by required columns because downloaded filenames are not stable.
  const books = excelFiles.map(workbook),
    hasHeaders = (book, required) =>
      required.every((header) => book.headers.includes(header)),
    changesBook = books.find((book) => hasHeaders(book, CR)),
    incidentHeaders = ["Incident ID", "Summary", "Team", "Owner", "Status"],
    incidentsBook = books.find((book) => hasHeaders(book, incidentHeaders));
  if (excelFiles.length && !changesBook && !incidentsBook)
    throw Error(
      "Could not identify an uploaded workbook by its columns",
    );
  if (books.length > 1 && (!changesBook || !incidentsBook))
    throw Error("Select no more than one change and one incident workbook");

  return {
    changes: changesBook?.rows || [],
    incidents: incidentsBook?.rows || [],
    attendanceFile: attendanceFiles[0] || null,
  };
}
function attendees(file) {
  let text;
  if (file.buffer[0] === 255 && file.buffer[1] === 254)
    text = file.buffer.toString("utf16le").replace(/^\uFEFF/, "");
  else text = file.buffer.toString("utf8").replace(/^\uFEFF/, "");
  const delimiter = text.split(/\r?\n/)[0].includes("\t") ? "\t" : ",",
    rows = csvParse(text, {
      columns: true,
      delimiter,
      bom: true,
      skip_empty_lines: true,
      relax_quotes: true,
    }),
    seen = new Set();
  return rows
    .filter(
      (r) =>
        String(r["User Action"] || "")
          .trim()
          .toLowerCase() === "joined",
    )
    .map((r) => String(r["Full Name"] || "").trim())
    .filter((n) => {
      if (!n || seen.has(n.toLowerCase())) return false;
      seen.add(n.toLowerCase());
      return true;
    })
    .sort((a, b) => a.localeCompare(b))
    .map((n) => {
      const p = n.split(",").map((x) => x.trim());
      return p.length === 2 ? `${p[1]} ${p[0]}` : n;
    });
}
const fmt = (d) =>
  d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
function pdfValue(value, header) {
  const text = String(value ?? "").trim();
  if (!text || !/(date|time)/i.test(header)) return text;
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text;
  const options = /\d{1,2}:\d{2}/.test(text)
    ? {
        month: "numeric",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }
    : { month: "numeric", day: "numeric", year: "numeric" };
  return parsed.toLocaleString("en-US", options);
}
function sortDateValue(value) {
  const time = new Date(String(value ?? "")).getTime();
  return Number.isNaN(time) ? Number.MAX_SAFE_INTEGER : time;
}
function parseHolidayObservances(value) {
  if (!value) return [];
  let holidays;
  try {
    holidays = JSON.parse(value);
  } catch {
    throw Error("Invalid holiday observance data");
  }
  if (
    !Array.isArray(holidays) ||
    holidays.some(
      (holiday) =>
        !holiday ||
        !/^\d{4}-\d{2}-\d{2}$/.test(holiday.date) ||
        typeof holiday.holiday !== "string" ||
        !holiday.holiday.trim(),
    )
  )
    throw Error("Invalid holiday observance data");
  return holidays;
}
const isoLocal = (date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
export function getNextMeeting(date, holidays) {
  const scheduledDate = new Date(date);
  do {
    scheduledDate.setDate(scheduledDate.getDate() + 1);
  } while (![1, 4].includes(scheduledDate.getDay()));

  const holiday =
    holidays.find((item) => item.date === isoLocal(scheduledDate)) || null;
  const nextDate = new Date(scheduledDate);
  // Monday and Thursday holidays move the meeting to Tuesday and Friday.
  if (holiday) nextDate.setDate(nextDate.getDate() + 1);

  return { date: nextDate, holiday, scheduledDate };
}
function email(date, next, names, facilitator, library) {
  const links = [
      ["CCB Minutes Library", /^https:\/\//.test(library) ? library : null],
      [
        "ITSM SharePoint Site",
        "https://americanchemicalsociety.sharepoint.com/sites/ITSM",
      ],
      ["Ivanti ISM", "https://acs.saasit.com/"],
    ],
    holidayAnnouncement = next.holiday
      ? `<hr><h3>Holiday Schedule Change</h3><div style="margin-left:20px"><p>${escape(next.holiday.holiday)} falls on ${fmt(next.scheduledDate)}, so the next CCB meeting will be held on ${fmt(next.date)}.</p></div>`
      : "";
  const cells = [
    ["Meeting Date:", fmt(date)],
    ["Location:", "Microsoft Teams"],
    ["Facilitator:", escape(facilitator)],
    [`Attendees (${names.length}):`, escape(names.join(", "))],
    ["Next Meeting:", fmt(next.date)],
    [
      "Notes:",
      `Production Outages. Any Change Request that will cause an outage or interruption of PRODUCTION systems should be scheduled during an agreed System Maintenance Window.<ul><li>Externally-facing Production: first weekend, Saturday 5 p.m. to Sunday 1 a.m.; other weekends, Saturday 9 p.m. to Sunday 1 a.m.</li><li>Internal Production: Saturday 7 p.m. to Sunday 1 a.m.</li></ul>Emergency exceptions require management approval.${holidayAnnouncement}`,
    ],
    [
      "Useful Links:",
      `<ul>${links.map(([label, url]) => `<li>${url ? `<a href="${escape(url)}">${escape(label)} can be found here</a>` : `${escape(label)} URL not configured`}</li>`).join("")}</ul>`,
    ],
  ];
  return `<div style="font-family:Arial,sans-serif;font-size:13px"><p>Greetings all,</p><p>Please find the minutes for this week's ${date.toLocaleDateString("en-US", { weekday: "long" })} CCB meeting attached.</p><table style="border-collapse:collapse;width:100%">${cells.map(([k, v]) => `<tr><td style="border:1px solid #333;padding:6px;width:130px">${escape(k)}</td><td style="border:1px solid #333;padding:6px">${v}</td></tr>`).join("")}</table><p>Thanks,</p></div>`;
}
function pdf(changes, incidents, date, names, facilitator) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
        size: [1224, 792],
        margin: 18,
        bufferPages: true,
      }),
      parts = [];
    doc.on("data", (c) => parts.push(c));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
    doc
      .font("Helvetica-Bold")
      .fontSize(14)
      .text(`Washington CCB Minutes - ${fmt(date)}`, 18, 12);
    let y = 34;
    const left = 18;
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor("#526477")
      .text(
        `Facilitator: ${facilitator} | Attendees: ${names.length} | Change Requests: ${changes.length} | Incidents: ${incidents.length}`,
        left,
        y,
      );
    y += 18;
    function sectionTitle(title) {
      if (y + 18 > 750) {
        doc.addPage();
        y = 20;
      }
      doc
        .rect(left, y, 1188, 16)
        .fill("#1f4e78")
        .fillColor("white")
        .font("Helvetica-Bold")
        .fontSize(9)
        .text(title, left + 6, y + 3);
      y += 21;
    }
    function grid(section, headers, rows, weights, font) {
      const widths = weights.map(
        (w) => (w * 1188) / weights.reduce((a, b) => a + b, 0),
      );
      const draw = (values, head = false, rowIndex = 0) => {
        doc.font(head ? "Helvetica-Bold" : "Helvetica").fontSize(font);
        const height = Math.max(
          font + 5,
          ...values.map(
            (v, i) =>
              doc.heightOfString(String(v ?? ""), { width: widths[i] - 5 }) + 4,
          ),
        );
        if (y + height > 768) {
          doc.addPage();
          y = 20;
          if (!head) {
            sectionTitle(section);
            draw(headers, true);
          }
        }
        let x = left;
        values.forEach((v, i) => {
          doc
            .rect(x, y, widths[i], height)
            .fillAndStroke(
              head ? "#4472c4" : rowIndex % 2 ? "#ffffff" : "#f2f6fb",
              "#b8c5d2",
            );
          doc
            .fillColor(head ? "white" : "#15263b")
            .text(String(v ?? ""), x + 2, y + 2, { width: widths[i] - 4 });
          x += widths[i];
        });
        y += height;
      };
      draw(headers, true);
      rows.forEach((r, rowIndex) =>
        draw(
          headers.map((h) => pdfValue(r[h], h)),
          false,
          rowIndex,
        ),
      );
    }
    const order = ["PreApproved", "Normal", "Informational", "Expedited"];
    changes.sort(
      (a, b) =>
        (order.indexOf(a["Change Type"]) + 1 || 99) -
          (order.indexOf(b["Change Type"]) + 1 || 99) ||
        String(a["Change ID"]).localeCompare(
          String(b["Change ID"]),
          undefined,
          { numeric: true },
        ),
    );
    incidents.sort(
      (a, b) =>
        String(a.Status).localeCompare(String(b.Status)) ||
        sortDateValue(a["Start Date/Time"]) -
          sortDateValue(b["Start Date/Time"]) ||
        String(a["Incident ID"]).localeCompare(
          String(b["Incident ID"]),
          undefined,
          { numeric: true },
        ),
    );
    sectionTitle("Change Requests");
    grid(
      "Change Requests",
      CR,
      changes,
      [52, 65, 62, 96, 230, 107, 91, 94, 94, 63, 92, 93, 45],
      changes.length > 70 ? 4.6 : 5.5,
    );
    y += 8;
    if (y > 735) {
      doc.addPage();
      y = 20;
    }
    sectionTitle("Incidents");
    grid(
      "Incidents",
      INC,
      incidents,
      [70, 130, 75, 105, 305, 120, 120, 85, 95, 75],
      6,
    );
    const pages = doc.bufferedPageRange();
    for (let page = pages.start; page < pages.start + pages.count; page += 1) {
      doc.switchToPage(page);
      doc
        .font("Helvetica")
        .fontSize(7)
        .fillColor("#667788")
        .text(
          `Washington CCB Minutes | Page ${page - pages.start + 1} of ${pages.count}`,
          left,
          775,
          { width: 1188, align: "right" },
        );
    }
    doc.end();
  });
}
router.post(
  "/api/minutes/generate",
  upload.array("files", 3),
  async (req, res) => {
    try {
      const { changes, incidents, attendanceFile } = classifyMinutesFiles(
        req.files,
      );
      const raw = String(req.body.meetingDate || ""),
        date = new Date(`${raw}T12:00:00`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(date.getTime()))
        throw Error("Invalid meeting date");
      const names = attendanceFile ? attendees(attendanceFile) : [];
      if (attendanceFile && !names.length)
        throw Error("No Joined attendees found in the attendance file");
      const holidays = parseHolidayObservances(req.body.holidays),
        next = getNextMeeting(date, holidays);
      const html = email(
          date,
          next,
          names,
          String(req.body.facilitator || "Max Ross"),
          String(req.body.minutesLibrary || ""),
        ),
        buffer = await pdf(
          changes,
          incidents,
          date,
          names,
          String(req.body.facilitator || "Max Ross"),
        );
      res.json({
        filename: `CCBMins_${raw.replace(/-/g, "")}.pdf`,
        pdfBase64: buffer.toString("base64"),
        html,
        subject: `Meeting Minutes - ${fmt(date)}`,
        to: "WashingtonCCB@acs.org",
        cc: "CMT@acs.org,ChangeMgmt@cas.org",
        counts: {
          changes: changes.length,
          incidents: incidents.length,
          attendees: names.length,
        },
        warning:
          "Verify attendance date, report statuses and meeting details before sending.",
      });
    } catch (e) {
      console.error("Minutes:", e.message);
      res.status(400).json({ error: e.message });
    }
  },
);
export default router;
