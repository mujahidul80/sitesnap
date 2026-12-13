<div align="center">

# ⚡ SiteSnap

**Clone any public website into a clean, offline-capable frontend bundle with live preview and ZIP export.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-sitesnap--taupe.vercel.app-6366F1?style=for-the-badge&logo=vercel&logoColor=white)](https://sitesnap-taupe.vercel.app/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Playwright](https://img.shields.io/badge/Playwright-Chromium-2EAD33?style=for-the-badge&logo=playwright&logoColor=white)](https://playwright.dev/)
[![Express](https://img.shields.io/badge/Express-4-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)

> ⚠️ **Disclaimer:** Only clone sites you own or have permission to copy.

</div>

---

## ✨ Features

- **JavaScript-Rendered Capture:** Uses Playwright (headless Chromium) and waits for network idle so React, Vue, and SPA sites are captured after hydration.
- **Full Asset Extraction:** Downloads CSS (including recursive `@import` and `url()` references), JS, images, fonts, and favicons.
- **Offline-Ready Path Rewriting:** Rewrites all internal links and asset URLs to relative local paths organized cleanly:
  ```text
  /index.html
  /pages/*.html
  /css/
  /js/
  /images/
  /fonts/
  ```
- **Multi-Page Crawler:** Configurable crawl depth (`1–3`), max pages (default `10`), and same-domain-only toggle with duplicate avoidance.
- **Live Sandboxed Preview:** Inspect cloned pages in an isolated `<iframe>` with a page switcher dropdown and Desktop / Tablet / Mobile viewport toggles.
- **File Tree & Code Viewer:** Browse the generated folder structure and inspect HTML, CSS, and JS source files directly in the browser.
- **Real-Time Progress (SSE):** Live step-by-step updates (`Fetching page 3/10`, `Downloading assets`, etc.).
- **1-Click ZIP Export:** Package and download the entire offline-ready site as a `.zip` archive.

---

## 🛡️ Safety & Ethics

- **SSRF Protection:** Blocks `localhost`, `.local` / `.internal` hostnames, private/reserved IPv4 & IPv6 ranges, cloud metadata IPs, and validates resolved DNS records on initial requests and redirects.
- **`robots.txt` Compliance:** Checks `robots.txt` before crawling and displays a clear notice if a site or path disallows crawling.
- **Rate Limiting & Timeouts:** Protects the server against abuse with IP rate limiting and per-request timeouts.
- **Auto-Cleanup:** Automatically deletes temporary clone files after **1 hour**.

---

## 🧱 Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, Vite 6, Tailwind CSS 4, Lucide Icons |
| **Backend** | Node.js, Express, `express-rate-limit` |
| **Browser Engine** | Playwright (Headless Chromium) |
| **HTML Parsing** | Cheerio |
| **ZIP Packaging** | Archiver |

---

## 🚀 Getting Started

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Install Playwright Chromium
```bash
npx --prefix server playwright install chromium
```

### 3. Run in Development
Start both the backend (`http://localhost:3001`) and frontend (`http://localhost:5173`) with a single command:
```bash
npm run dev
```

### 4. Production / Docker Deploy
Includes a ready-to-use [`Dockerfile`](Dockerfile) and [`render.yaml`](render.yaml) for **Render**, **Railway**, or **Fly.io**:
```bash
npm run build
npm start
```

---

## 👨‍💻 Author & Support

- **Developer:** Mujahidul Islam ([@mujahidul80](https://github.com/mujahidul80))
- **WhatsApp:** [Chat on WhatsApp](https://wa.me/8801571432927)
- **Website / Blog:** [mujahidulib.blogspot.com](https://mujahidulib.blogspot.com/)
- **Live Demo:** [sitesnap-taupe.vercel.app](https://sitesnap-taupe.vercel.app/)
- **Repository:** [mujahidul80/sitesnap](https://github.com/mujahidul80/sitesnap)


