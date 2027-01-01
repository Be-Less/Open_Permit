# OpenPermit web app (beta)

A simple web interface for OpenPermit. It is meant to be usable by anyone, without training.

## Run it

The backend must be running first (see the [main README](../README.md)).

```bash
npm install
npm run dev          # open http://localhost:5173
```

In development the app talks to the API through the Vite server (`/api` is forwarded to
`http://localhost:3000`; set `VITE_API_PROXY_TARGET` to change it). The sign-in page offers
one-click **demo accounts** when the backend has been loaded with `npm run db:seed`.

| Command | What it does |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the built app locally |
| `npm test` | Unit tests |

**Production:** serve `dist/` from the same domain as the API. Alternatively, set `VITE_API_URL`
(e.g. `https://api.example.org/api/v1`) at build time and add the app's address to the backend's
`CORS_ORIGINS`.

---

## How to use it

### Everyone
- **Sign in** with your email and password. New? Choose **Create an account**, pick your
  organization, and wait for an administrator to approve you.
- **🔔 Messages** (top right) tells you when something needs you. Click a message to open it.

### Utility companies (water, electricity, telephone…)
1. Click **➕ Apply for a new permit**.
2. **What work?** Give it a name, choose the type of work, the road, and the first and last day.
3. **Where?** Click on the map along the road where you will dig, one click per point. Use
   **Undo** if you make a mistake. Other planned work shows as grey dashed lines.
4. **Check & send.** The app checks whether anyone else is digging there at the same time and
   explains what it finds. Then choose **Save and send for review**, or save it for later.

If the reviewer asks for changes, the permit shows **Changes requested**. Open it, press
**✏️ Edit application**, fix it, and send it again.

When a permit is **Approved**, open it and go to the **road work page** to **choose a contractor**.

### City reviewers
- The home page lists **new applications** (oldest first) and the ones **you are reviewing**.
- Open one, press **Start reviewing**, then **Approve**, **Ask for changes** or **Reject**.
- **Clashes** with other work are listed on the permit, with red circles on the map. A serious
  clash (same place, same time) must be handled before approving:
  - press **I'm handling it** or **Mark as resolved**
  - or write down why approving anyway is justified
- When work is finished, open the road work page and **confirm the road is restored**.

### Contractors
- **My jobs** lists the work you have been given.
- Open a job, press **Start work** on the first day, use **Report progress** as you go, and
  **Mark work as finished** with a short note on how the road was repaired.

### Administrators
- **People & organizations** shows who is **waiting for approval**: approve the people you
  recognise. Add new organizations here too.

---

## Beta limitations
- **Drawing:** routes are drawn as a single line. Areas and several separate work sites can be
  created through the API, and are shown on the map but cannot be redrawn here.
- **Sign-in:** the sign-in token is kept in the browser's local storage. A production version
  should use a secure cookie.
- **Not yet available:** password reset, file and photo uploads, and offline use.
- **Language:** the app is in English only.
