# CCB Hub

Local Change Control Board operations and communications tools.

## Setup

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:5050`.

## Features

- U.S. holiday observances with authenticated retrieval and HTML import
- Future ACS meetings and calculated change-freeze notices
- CCB meeting reminder generation from pasted Microsoft Teams information
- Minutes PDF and email generation from two Excel reports and a Teams attendance CSV or TSV

Select all three minutes report files together. The app identifies the change and incident workbooks by their columns.

## Stored data

Retrieved or imported holidays, future meetings, and saved Teams reminder information are stored locally in `data/ccb-data.json` and loaded at startup. Automated retrieval and HTML imports update this file. Uploaded minutes reports are processed in memory and are not written to disk.

Keep the app localhost-only. The stored data includes Teams meeting access information, and holiday retrieval accepts an ACS Nucleus session cookie.

## Minutes output

Minutes generation produces a tabloid landscape PDF, an HTML email preview and source, rich-text clipboard content, and a `mailto:` draft. Attach the downloaded PDF manually; `mailto:` cannot attach files or guarantee HTML formatting.
