const $ = (id) => document.getElementById(id);
const today = new Date(),
  isoLocal = (d) =>
    [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
$("year").value = today.getFullYear();
$("reminderDate").value = isoLocal(today);
$("meetingDate").value = isoLocal(today);
const tabs = [...document.querySelectorAll('[role="tab"]')];
function activateTab(tab, focus = false) {
  tabs.forEach((item) => {
    const selected = item === tab;
    item.setAttribute("aria-selected", String(selected));
    item.tabIndex = selected ? 0 : -1;
    $(item.getAttribute("aria-controls")).hidden = !selected;
  });
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => activateTab(tab));
  tab.addEventListener("keydown", (event) => {
    let nextIndex;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    activateTab(tabs[nextIndex], true);
  });
});
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const parseDate = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};
const addDays = (date, n) => {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
};
const full = {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  },
  long = { year: "numeric", month: "long", day: "numeric" },
  short = { month: "long", day: "numeric" };
const fmt = (d, opts = full) => d.toLocaleDateString("en-US", opts);
const plain = (html) => {
  const el = document.createElement("div");
  el.innerHTML = html;
  document.body.appendChild(el);
  const text = el.innerText.replace(/\n{3,}/g, "\n\n").trim();
  el.remove();
  return text;
};
async function richCopy(html) {
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([plain(html)], { type: "text/plain" }),
    }),
  ]);
}
function mailto(
  subject,
  html,
  to = "WashingtonCCB@acs.org",
  cc = "CMT@acs.org,ChangeMgmt@cas.org",
) {
  const url = `mailto:${to}?cc=${encodeURIComponent(cc)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(plain(html))}`;
  if (url.length > 1800)
    alert(
      "Long mailto body may be truncated. Use Copy Formatted Email if needed.",
    );
  window.location.href = url;
}
function table(container, headers, rows) {
  const t = document.createElement("table"),
    h = t.createTHead().insertRow();
  headers.forEach((x) => {
    const th = document.createElement("th");
    th.textContent = x;
    h.appendChild(th);
  });
  const b = t.createTBody();
  rows.forEach((row) => {
    const tr = b.insertRow();
    row.forEach((value) => (tr.insertCell().textContent = value ?? ""));
  });
  container.replaceChildren(t);
}
let holidayObservances = [];
function setHolidays(data) {
  holidayObservances = data.holidays;
  table(
    $("results"),
    ["Date", "Day", "Holiday"],
    holidayObservances.map((holiday) => [
      holiday.date,
      holiday.weekday,
      holiday.holiday,
    ]),
  );
  $("status").textContent =
    `${data.count} U.S. holidays found${data.source ? ` (${data.source})` : ""}`;
}
async function loadStoredHolidays() {
  try {
    const response = await fetch(
      `/api/holidays/stored?year=${encodeURIComponent($("year").value)}`,
    );
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    if (data.count) setHolidays(data);
    else {
      holidayObservances = [];
      $("results").replaceChildren();
      $("status").textContent = "No stored holidays found for this year.";
    }
  } catch (error) {
    $("status").textContent = error.message;
  }
}
$("year").addEventListener("change", loadStoredHolidays);
$("showCookie").addEventListener(
  "change",
  (e) => ($("acsCookie").type = e.target.checked ? "text" : "password"),
);
$("loadBtn").addEventListener("click", async () => {
  try {
    $("status").textContent = "Loading...";
    const response = await fetch("/api/holidays", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        year: Number($("year").value),
        cookie: $("acsCookie").value,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    setHolidays(data);
  } catch (e) {
    $("status").textContent = e.message;
  }
});
$("importHolidaysBtn").addEventListener("click", () =>
  $("holidaysHtmlFile").click(),
);
$("holidaysHtmlFile").addEventListener("change", async () => {
  const file = $("holidaysHtmlFile").files[0];
  if (!file) return;
  const form = new FormData();
  form.append("year", $("year").value);
  form.append("htmlFile", file);
  try {
    $("status").textContent = "Importing holiday HTML...";
    const response = await fetch("/api/holidays/import", {
      method: "POST",
      body: form,
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    setHolidays(data);
  } catch (error) {
    $("status").textContent = `Import failed: ${error.message}`;
  } finally {
    $("holidaysHtmlFile").value = "";
  }
});
let meetings = [];
function notice(m) {
  const s = parseDate(m.startDate),
    e = parseDate(m.endDate),
    sun = addDays(s, -s.getDay()),
    soft = addDays(sun, -21),
    hard = addDays(soft, 7),
    close = addDays(s, -Math.max(0, Number($("closeDays").value) || 0));
  return `<div class="freeze-notice"><p>The ${esc(m.meeting)} Meeting will be held from <b>${fmt(s, long)} through ${fmt(e, long)}</b>.</p><p>The change freeze will go into effect beginning ${fmt(soft)} (12:00am) through ${fmt(e)} (8:30pm). The "soft" freeze will be from ${fmt(soft, short)} to ${fmt(hard, short)}. The "hard" freeze will be from ${fmt(hard, short)} to ${fmt(e, short)}.</p><p>Any Production CR entailing a major upgrade during the soft freeze requires the expedited CR process. All Production CRs during the hard freeze require the expedited CR process regardless of content. For details consult the <a href="https://americanchemicalsociety.sharepoint.com/sites/ITSM">ITSM SharePoint site</a>.</p><p><b>Change Request Closing Date and Time: ${fmt(close)} 11:59 pm Eastern Time<br>Change Request Opening Date and Time: ${fmt(e)} 8:30 pm Eastern Time</b></p></div>`;
}
function renderMeetings() {
  const c = $("meetingsResults"),
    t = document.createElement("table"),
    hr = t.createTHead().insertRow();
  [
    "Meeting",
    "Start Date",
    "End Date",
    "Location",
    "Change Freeze Notice",
  ].forEach((x) => {
    const th = document.createElement("th");
    th.textContent = x;
    hr.appendChild(th);
  });
  const b = t.createTBody();
  meetings.forEach((m) => {
    const r = b.insertRow();
    [m.meeting, m.startDate, m.endDate, m.location].forEach(
      (v) => (r.insertCell().textContent = v),
    );
    const cell = r.insertCell();
    cell.innerHTML = notice(m);
    const btn = document.createElement("button");
    btn.textContent = "Copy Notice HTML";
    btn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(
        cell.querySelector(".freeze-notice").outerHTML,
      );
      btn.textContent = "Copied!";
    });
    cell.appendChild(btn);
  });
  c.replaceChildren(t);
}
function setMeetings(data) {
  meetings = data.meetings;
  renderMeetings();
  $("meetingsStatus").textContent =
    `${data.count} meetings loaded (${data.source}).`;
}
async function loadStoredMeetings() {
  try {
    const response = await fetch("/api/future-meetings/stored"),
      data = await response.json();
    if (!response.ok) throw Error(data.error);
    if (data.count) setMeetings(data);
    else $("meetingsStatus").textContent = "No stored meetings found.";
  } catch (error) {
    $("meetingsStatus").textContent = error.message;
  }
}
$("loadMeetingsBtn").addEventListener("click", async () => {
  try {
    $("meetingsStatus").textContent = "Loading...";
    const r = await fetch("/api/future-meetings"),
      d = await r.json();
    if (!r.ok) throw Error(d.error);
    setMeetings(d);
  } catch (e) {
    $("meetingsStatus").textContent = e.message;
  }
});
$("importMeetingsBtn").addEventListener("click", () =>
  $("meetingsHtmlFile").click(),
);
$("meetingsHtmlFile").addEventListener("change", async () => {
  const file = $("meetingsHtmlFile").files[0];
  if (!file) return;
  const form = new FormData();
  form.append("htmlFile", file);
  try {
    $("meetingsStatus").textContent = "Importing HTML...";
    const r = await fetch("/api/future-meetings/import", {
        method: "POST",
        body: form,
      }),
      d = await r.json();
    if (!r.ok) throw Error(d.error);
    setMeetings(d);
  } catch (e) {
    $("meetingsStatus").textContent = `Import failed: ${e.message}`;
  } finally {
    $("meetingsHtmlFile").value = "";
  }
});
$("updateFreezeBtn").addEventListener("click", renderMeetings);
let reminderHtml = "";
function isTeamsJoinUrl(value) {
  try {
    const url = new URL(value.replace(/&amp;/gi, "&"));
    return (
      url.protocol === "https:" &&
      [
        "teams.microsoft.com",
        "teams.live.com",
        "teams.cloud.microsoft",
      ].includes(url.hostname) &&
      /\/l\/meetup-join\//i.test(url.pathname)
    );
  } catch {
    return false;
  }
}
function parseTeamsInfo(text) {
  const urls = [...text.matchAll(/https:\/\/[^\s<>\]]+/gi)].map((match) =>
      match[0].replace(/[),.;]+$/, "").replace(/&amp;/gi, "&"),
    ),
    url = urls.find(isTeamsJoinUrl),
    meetingId =
      text
        .match(/Meeting ID:\s*([0-9\u00a0 ]+)/i)?.[1]
        .replace(/\u00a0/g, " ")
        .trim() || "",
    passcode = text.match(/Passcode:\s*(\S+)/i)?.[1].trim() || "";

  return { url: url || "", meetingId, passcode };
}
async function loadStoredReminderTeamsInfo() {
  try {
    const response = await fetch("/api/reminder/teams-info"),
      data = await response.json();
    if (!response.ok) throw Error(data.error);
    if (data.teamsInfo) {
      $("reminderTeamsInfo").value = data.teamsInfo;
      $("reminderStatus").textContent = "Stored Teams information loaded.";
    }
  } catch (error) {
    $("reminderStatus").textContent = error.message;
  }
}
async function saveReminderTeamsInfo() {
  const teamsInfo = $("reminderTeamsInfo").value.trim();
  if (teamsInfo && !parseTeamsInfo(teamsInfo).url) {
    $("reminderStatus").textContent =
      "Could not find the Teams meeting link in the pasted information.";
    return;
  }
  const button = $("saveReminderTeamsInfoBtn");
  button.disabled = true;
  try {
    const response = await fetch("/api/reminder/teams-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamsInfo }),
      }),
      data = await response.json();
    if (!response.ok) throw Error(data.error);
    $("reminderStatus").textContent = teamsInfo
      ? "Teams information saved."
      : "Stored Teams information cleared.";
  } catch (error) {
    $("reminderStatus").textContent = error.message;
  } finally {
    button.disabled = false;
  }
}
$("saveReminderTeamsInfoBtn").addEventListener("click", saveReminderTeamsInfo);
$("reminderTeamsInfo").addEventListener("paste", (event) => {
  const html = event.clipboardData?.getData("text/html");
  if (!html) return;

  // Outlook's plain-text clipboard data can omit the URL behind "Join the meeting now."
  const clipboardDocument = new DOMParser().parseFromString(html, "text/html");
  const links = [...clipboardDocument.querySelectorAll("a[href]")]
    .map((anchor) => anchor.href)
    .filter(isTeamsJoinUrl);
  if (!links.length) return;

  event.preventDefault();
  const input = event.currentTarget,
    text = event.clipboardData.getData("text/plain"),
    pastedText = `${text}\n\n${links.join("\n")}`;
  input.setRangeText(
    pastedText,
    input.selectionStart,
    input.selectionEnd,
    "end",
  );
});
$("generateReminderBtn").addEventListener("click", () => {
  const date = parseDate($("reminderDate").value),
    time = $("reminderTime").value || "10:00",
    parts = time.split(":").map(Number),
    clock = `${parts[0] % 12 || 12}${parts[1] ? ":" + String(parts[1]).padStart(2, "0") : ""}${parts[0] >= 12 ? "pm" : "am"}`,
    teamsInfo = $("reminderTeamsInfo").value.trim(),
    { url, meetingId, passcode } = parseTeamsInfo(teamsInfo);
  if (teamsInfo && !url) {
    $("reminderStatus").textContent =
      "Could not find the Teams meeting link in the pasted information.";
    return;
  }
  reminderHtml = `<div class="ccb-reminder"><p>Good morning, all,</p><p>Please be reminded that the Change Control Board ${fmt(date, { weekday: "long" })} meeting will be held today, ${fmt(date)}, at ${clock}.</p><p><b><u>Please take this opportunity to close out any open CRs before the meeting.</u></b></p><p>Thank you,</p><table><thead><tr><th colspan="2">Useful Links</th></tr></thead><tbody><tr><td>ITSM SharePoint Site</td><td><a href="https://americanchemicalsociety.sharepoint.com/sites/ITSM">ITSM SharePoint Site</a></td></tr><tr><td>Ivanti ISM</td><td><a href="https://acs.saasit.com/">Ivanti ISM</a></td></tr><tr><td>CCB Meeting Link</td><td><b>Microsoft Teams</b><p>${url ? `<a href="${esc(url)}">Join the meeting now</a>` : "Meeting link to be provided"}</p><p>Meeting ID: ${esc(meetingId)}</p><p>Passcode: ${esc(passcode)}</p></td></tr></tbody></table></div>`;
  $("reminderPreview").innerHTML = reminderHtml;
  $("reminderStatus").textContent = "Reminder generated.";
});
$("copyReminderBtn").addEventListener("click", async () => {
  if (reminderHtml) await richCopy(reminderHtml);
});
$("copyReminderHtmlBtn").addEventListener("click", async () => {
  if (reminderHtml) await navigator.clipboard.writeText(reminderHtml);
});
$("createOutlookEmailBtn").addEventListener("click", () => {
  if (reminderHtml)
    mailto(
      `CCB Meeting Reminder - ${fmt(parseDate($("reminderDate").value), long)}`,
      reminderHtml,
    );
});
let minutes = null;
function pdfBlob(base64) {
  const bytes = atob(base64),
    arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: "application/pdf" });
}
$("generateMinutesBtn").addEventListener("click", async () => {
  const fd = new FormData();
  const files = [...$("minutesFiles").files];
  if (files.length !== 3) {
    $("minutesStatus").textContent =
      "Choose the change request workbook, incident workbook, and attendance file.";
    return;
  }
  files.forEach((file) => fd.append("files", file));
  for (const key of ["meetingDate", "facilitator", "minutesLibrary"])
    fd.append(key, $(key).value);
  fd.append("holidays", JSON.stringify(holidayObservances));
  $("generateMinutesBtn").disabled = true;
  $("minutesStatus").textContent = "Generating minutes...";
  try {
    const r = await fetch("/api/minutes/generate", {
        method: "POST",
        body: fd,
      }),
      d = await r.json();
    if (!r.ok) throw Error(d.error);
    d.html = addFreezeAnnouncementToMinutes(d.html, $("meetingDate").value);
    minutes = d;
    $("minutesPreview").innerHTML = d.html;
    $("minutesStatus").textContent =
      `${d.counts.changes} changes, ${d.counts.incidents} incidents, ${d.counts.attendees} attendees. ${d.warning}`;
    for (const key of [
      "downloadMinutesBtn",
      "copyMinutesRichBtn",
      "copyMinutesHtmlBtn",
      "minutesMailtoBtn",
    ])
      $(key).disabled = false;
  } catch (e) {
    minutes = null;
    $("minutesStatus").textContent = e.message;
  } finally {
    $("generateMinutesBtn").disabled = false;
  }
});
$("downloadMinutesBtn").addEventListener("click", () => {
  if (!minutes) return;
  const url = URL.createObjectURL(pdfBlob(minutes.pdfBase64)),
    a = document.createElement("a");
  a.href = url;
  a.download = minutes.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
});
$("copyMinutesRichBtn").addEventListener("click", async () => {
  if (minutes) await richCopy(minutes.html);
});
$("copyMinutesHtmlBtn").addEventListener("click", async () => {
  if (minutes) await navigator.clipboard.writeText(minutes.html);
});
$("minutesMailtoBtn").addEventListener("click", () => {
  if (!minutes) return;
  $("minutesStatus").textContent =
    "Attach the downloaded PDF manually. Long mailto bodies may be truncated.";
  mailto(minutes.subject, minutes.html, minutes.to, minutes.cc);
});

// ============================================================
// Drag-and-Drop File Uploads
// ============================================================

function initializeDragAndDropUploads() {
  const uploadFields = [
    {
      id: "holidaysHtmlFile",
      label: "ACS Holiday HTML",
      extensions: [".html", ".htm"],
    },
    {
      id: "meetingsHtmlFile",
      label: "ACS Meetings HTML",
      extensions: [".html", ".htm"],
    },
    {
      id: "minutesFiles",
      label: "All Three Meeting Reports",
      extensions: [".xlsx", ".xls", ".csv", ".tsv"],
      maxFiles: 3,
    },
  ];

  uploadFields.forEach((config) => {
    const input = document.getElementById(config.id);

    if (!input) return;

    // Create drop zone
    const dropZone = document.createElement("div");

    dropZone.className = "file-drop-zone";
    dropZone.tabIndex = 0;
    dropZone.setAttribute("role", "button");
    dropZone.setAttribute("aria-label", `Upload ${config.label}`);

    dropZone.innerHTML = `
            <div class="drop-icon">📁</div>

            <div class="drop-title">
                ${config.label}
            </div>

            <div class="drop-instructions">
                Drag and drop ${input.multiple ? "the files" : "a file"} here
                <br>
                or click to browse
            </div>

            <div class="drop-extensions">
                ${config.extensions.join(", ")}
            </div>

            <div class="drop-filename"></div>
        `;

    // Insert drop zone after the file input's label,
    // if it has one, otherwise after the input.
    const parentLabel = input.closest("label");

    if (parentLabel) {
      parentLabel.insertAdjacentElement("afterend", dropZone);
    } else {
      input.insertAdjacentElement("afterend", dropZone);
    }

    // Keep the existing input available to JavaScript
    input.hidden = true;

    const filenameDisplay = dropZone.querySelector(".drop-filename");

    function updateFilename() {
      const files = [...input.files];

      if (files.length) {
        filenameDisplay.textContent = `✓ ${files
          .map((file) => file.name)
          .join(", ")}`;

        dropZone.classList.add("has-file");
      } else {
        filenameDisplay.textContent = "";

        dropZone.classList.remove("has-file");
      }
    }

    // Click to browse
    dropZone.addEventListener("click", () => {
      input.click();
    });

    // Keyboard accessibility
    dropZone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        input.click();
      }
    });

    // Highlight drop zone
    dropZone.addEventListener("dragover", (event) => {
      event.preventDefault();

      event.dataTransfer.dropEffect = "copy";

      dropZone.classList.add("drag-over");
    });

    dropZone.addEventListener("dragleave", (event) => {
      if (!dropZone.contains(event.relatedTarget)) {
        dropZone.classList.remove("drag-over");
      }
    });

    // Handle dropped file
    dropZone.addEventListener("drop", (event) => {
      event.preventDefault();

      dropZone.classList.remove("drag-over");

      const files = [...event.dataTransfer.files];

      if (!files.length) return;

      if (config.maxFiles && files.length > config.maxFiles) {
        alert(`Select no more than ${config.maxFiles} files.`);
        return;
      }
      const invalidFile = files.find((file) => {
        const extension = "." + file.name.split(".").pop().toLowerCase();
        return !config.extensions.includes(extension);
      });
      if (invalidFile) {
        alert(
          `Invalid file type: ${invalidFile.name}\n\n` +
            `Accepted: ${config.extensions.join(", ")}`,
        );

        return;
      }

      // Assign dropped file to existing input
      const transfer = new DataTransfer();

      (input.multiple ? files : files.slice(0, 1)).forEach((file) =>
        transfer.items.add(file),
      );

      input.files = transfer.files;

      // Trigger existing upload handlers
      input.dispatchEvent(
        new Event("change", {
          bubbles: true,
        }),
      );

      updateFilename();
    });

    // Handle files selected using browse
    input.addEventListener("change", updateFilename);

    updateFilename();
  });
}

// Initialize after page loads
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeDragAndDropUploads);
} else {
  initializeDragAndDropUploads();
}

loadStoredHolidays();
loadStoredMeetings();
loadStoredReminderTeamsInfo();

// ============================================================
// Change Freeze Announcement for Meeting Minutes
// ============================================================

function getMinutesFreezeAnnouncement(meetingDate) {
  const selectedDate = parseDate(meetingDate);

  if (!selectedDate || Number.isNaN(selectedDate.getTime())) {
    return "";
  }

  const today = new Date(
    selectedDate.getFullYear(),
    selectedDate.getMonth(),
    selectedDate.getDate(),
  );

  const eligible = meetings
    .map((meeting) => {
      const start = parseDate(meeting.startDate);
      const end = parseDate(meeting.endDate);

      // Sunday three weeks before meeting week
      const meetingWeekSunday = new Date(start);
      meetingWeekSunday.setDate(start.getDate() - start.getDay());

      const softFreeze = new Date(meetingWeekSunday);
      softFreeze.setDate(softFreeze.getDate() - 21);

      const daysUntilFreeze = Math.round((softFreeze - today) / 86400000);

      return {
        meeting,
        softFreeze,
        end,
        daysUntilFreeze,
      };
    })
    // Include an approaching freeze within 30 days or any freeze currently in effect.
    .filter((item) => today <= item.end && item.daysUntilFreeze <= 30)
    .sort((a, b) => a.softFreeze - b.softFreeze);

  if (!eligible.length) {
    return "";
  }

  const freeze = eligible[0];

  const isCurrent = today >= freeze.softFreeze && today <= freeze.end;

  const heading = isCurrent
    ? "Change Freeze is Here"
    : "Change Freeze is Approaching";

  // Reuse the existing freeze notice formatter.
  const announcementBody = notice(freeze.meeting);

  return `
        <div class="minutes-freeze-announcement">
            <hr>
            <h3>${heading}</h3>
            <div class="freeze-announcement-body" style="margin-left: 20px">
                ${announcementBody}
            </div>
        </div>
    `;
}

function addFreezeAnnouncementToMinutes(html, meetingDate) {
  const announcement = getMinutesFreezeAnnouncement(meetingDate);
  if (!announcement) return html;

  const document = new DOMParser().parseFromString(html, "text/html");
  const notesRow = [...document.querySelectorAll("tr")].find(
    (row) => row.cells[0]?.textContent.trim().toLowerCase() === "notes:",
  );
  if (!notesRow) return html;

  notesRow.cells[1].insertAdjacentHTML("beforeend", announcement);
  return document.body.innerHTML;
}
