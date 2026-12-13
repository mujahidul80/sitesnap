# Site Cloner

A full-stack web application that lets you enter the URL of a public website and generate a clean, offline-capable copy of its frontend (`HTML`, `CSS`, `JS`, `images`, `fonts`), complete with a sandboxed live preview, file tree & code viewer, and ZIP export.

> **Disclaimer:** Only clone sites you own or have permission to copy.

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS, Lucide Icons
- **Backend:** Node.js, Express
- **Rendering & Fetching:** Playwright (headless Chromium)
- **HTML Parsing & Rewriting:** Cheerio
- **ZIP Packaging:** Archiver

## Project Structure

```text
├── package.json              # Root scripts (npm run dev starts client + server)
├── client/                   # React + Vite + Tailwind CSS frontend
│   ├── src/
│   │   ├── components/
│   │   │   ├── CodeViewer.jsx
│   │   │   ├── FileTree.jsx
│   │   │   └── LivePreview.jsx
│   │   ├── App.jsx
│   │   └── main.jsx
│   └── vite.config.js        # Proxies /api and /preview to backend
└── server/                   # Node.js + Express backend
    └── src/
        ├── routes/clone.js   # Clone API, SSE progress stream, file & ZIP endpoints
        ├── services/
        │   ├── cloner.js     # Playwright + Cheerio crawler & asset rewriter
        │   └── jobManager.js # Job state, SSE broadcasting, 1-hour temp cleanup
        ├── utils/
        │   ├── robots.js     # robots.txt parser and checker
        │   └── ssrf.js       # SSRF protection (blocks localhost, private IPs, DNS checks)
        └── index.js
```

## Setup & Installation

1. **Install dependencies** (root, server, and client):
   ```bash
   npm run install:all
   ```

2. **Install Playwright Chromium browser** (if not already installed):
   ```bash
   npx --prefix server playwright install chromium
   ```

## Running the App

Start both the backend server (`http://localhost:3001`) and the frontend dev server (`http://localhost:5173`) with a single command:

```bash
npm run dev
```

Then open [http://localhost:5173](http://localhost:5173) in your browser.

## Safety & Ethics Features

- **SSRF Protection:** Blocks `localhost`, `.local`/`.internal` hostnames, private IPv4/IPv6 ranges, cloud metadata IPs, and validates resolved DNS addresses on both initial requests and redirects.
- **Rate Limiting & Timeouts:** Limits clone requests per IP and enforces per-page and per-asset timeouts.
- **robots.txt Compliance:** Checks `robots.txt` before crawling and displays a notice if a site or path disallows crawling.
- **Auto-Cleanup:** Temporary cloned files in `server/tmp-clones/` are automatically deleted after 1 hour.
