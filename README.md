# CCB Hub

Local Change Control Board operations and communications tools.

## Setup

```powershell
npm install
npm run dev
```

Open `http://127.0.0.1:5050`.

On Render, the app automatically listens on `0.0.0.0` and uses Render's
`PORT` environment variable. For other hosting providers, set `HOST=0.0.0.0`
and provide the platform's port through `PORT`.

## Features

- U.S. holiday observances with authenticated retrieval and HTML import
- Future ACS meetings and calculated change-freeze notices
- CCB meeting reminder generation from pasted Microsoft Teams information
- Minutes PDF and email generation with optional Excel reports and Teams attendance CSV or TSV

Select any combination of the three minutes report files, or generate minutes without uploads. File names do not matter; the app identifies change and incident workbooks by their columns.

## Stored data

When the following environment variables are configured, retrieved or imported holidays, future meetings, and saved Teams reminder information are stored in Upstash Redis under the `ccb-hub:data` key:

```text
UPSTASH_REDIS_REST_URL
UPSTASH_REDIS_REST_TOKEN
```

Without those variables, the app uses `data/ccb-data.json` for local development. Never expose the Redis token to browser code or commit it to the repository. Uploaded minutes reports are processed in memory and are not written to disk.

Restrict access to trusted users when deploying the app. The stored data includes Teams meeting access information, and holiday retrieval accepts an ACS Nucleus session cookie.

## Minutes output

Minutes generation produces a tabloid landscape PDF, an HTML email preview and source, rich-text clipboard content, and a `mailto:` draft. Attach the downloaded PDF manually; `mailto:` cannot attach files or guarantee HTML formatting.
