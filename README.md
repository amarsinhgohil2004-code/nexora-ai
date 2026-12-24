# Nexora AI: AI-Powered Chat Application

## Project Overview

Nexora AI is a full-stack AI chat application. Users can create an account, have streamed conversations with Google Gemini, and return to conversations saved to their account. An optional long-term memory feature saves selected user facts and can use relevant facts in a later chat.

The frontend is a React single-page application built with Vite. A Node.js and Express API handles authentication, conversation persistence, memory management, and AI requests. MongoDB stores users, threads, memories, and memory-extraction jobs.

## Features

- Register, log in, restore an existing session, and log out.
- JWT authentication in an HTTP-only cookie; chat, thread, and memory APIs require authentication.
- Stream AI responses progressively using Google Gemini and Server-Sent Events (SSE).
- Stop generation, regenerate the latest answer, and copy responses or code blocks.
- Save user-specific conversations; load, rename, delete, search, and clear conversation history.
- Render Markdown and highlight code in assistant responses.
- Manage long-term memory: enable or disable it, add, edit, delete, and clear saved facts. Selected useful messages can be processed asynchronously for memory extraction.
- Responsive chat and sidebar layouts, with light and dark themes.
- Loading and error states, provider timeout handling, and user-facing provider/quota errors.

## Tech Stack

| Area | Technologies |
|---|---|
| Frontend | React 19, React DOM, React Router, Vite, JavaScript/JSX, CSS |
| Markdown and code | `react-markdown`, `rehype-highlight`, Highlight.js stylesheet |
| Backend | Node.js (20.3 or later), Express 5 |
| Database | MongoDB with Mongoose |
| Authentication | JWT (`jsonwebtoken`), `bcryptjs`, HTTP-only cookies (`cookie-parser`) |
| AI | Google Gemini through `@google/genai`; an optional OpenAI-compatible adapter is present in the backend |
| Cross-origin requests | `cors` with credentials and an explicit origin allowlist |
| Frontend lint/build | Oxlint and Vite |

Browser requests use the built-in `fetch` API. The UI uses Font Awesome icons through a stylesheet in `client/index.html`; loading and interaction styling is implemented in CSS. `react-spinners` is listed in the client package manifest but is not used by the current source.

## Project Structure

```text
.
├── README.md
├── client/
│   ├── package.json
│   ├── .env.example
│   ├── index.html
│   ├── vite.config.js
│   ├── vercel.json
│   ├── public/                  # Favicon and compact Nexora icon
│   └── src/
│       ├── main.jsx             # React entry point
│       ├── App.jsx              # Routes, auth restoration, shared app state
│       ├── MyContext.jsx        # Shared React context
│       ├── api.js               # Backend base URL
│       ├── ChatWindow.jsx       # Composer, fetch-based SSE reader, controls
│       ├── Chat.jsx             # Welcome view and message rendering
│       ├── Sidebar.jsx          # Conversation history and navigation
│       ├── SettingsDialog.jsx   # Theme, memory, account, and history settings
│       ├── pages/               # Login and registration pages
│       └── assets/              # Nexora logo assets
└── server/
    ├── package.json
    ├── .env.example
    ├── server.js                # Express setup, CORS, database startup
    ├── middleware/
    │   └── requireAuth.js       # JWT cookie verification
    ├── routes/
    │   ├── auth.js              # Registration, login, session, logout
    │   ├── chat.js              # Chat and conversation endpoints
    │   └── memory.js            # Memory management endpoints
    ├── models/                  # User, Thread, Memory, MemoryExtractionJob
    └── utils/
        ├── nexoraai.js          # Gemini/provider streaming and extraction
        ├── memory.js            # Memory rules, deduplication, retrieval
        └── memoryWorker.js      # Background extraction job processing
```

There is no separate controller directory: request handlers are defined in the route modules.

## Installation and Local Setup

### Requirements

- Node.js 20.3 or later.
- npm.
- A reachable MongoDB database.
- A Google Gemini API key to use the default Gemini provider.

### Install dependencies

From the repository root, install each application's dependencies:

```bash
cd server
npm install
cd ../client
npm install
```

### Configure environment files

Create `server/.env` using `server/.env.example` as a template. Set the MongoDB connection string, a long random JWT secret, and your Gemini API key. Do not commit `.env` files or expose server secrets in the frontend.

The client can use the default local API address (`http://localhost:8080`). To set it explicitly, create `client/.env` based on `client/.env.example` and set `VITE_API_URL=http://localhost:8080`.

### Start the applications

Open two terminals from the repository root.

Terminal 1:

```bash
cd server
npm run dev
```

Terminal 2:

```bash
cd client
npm run dev
```

Vite serves the frontend at `http://localhost:5173`; the backend defaults to port `8080`. The server connects to MongoDB before it starts listening. Check `http://localhost:8080/healthz` to see whether the backend reports its database connection as ready.

The client scripts are `dev`, `build`, `lint`, and `preview`. The server scripts are `start` and `dev`.

## Environment Variables

Variable names and defaults below are from `client/.env.example`, `server/.env.example`, and the server source. Never put a secret value in this README or in a `VITE_` variable.

### Frontend (`client/.env`)

| Variable | Required | Purpose |
|---|---:|---|
| `VITE_API_URL` | No for local default | Backend base URL. Defaults in `client/src/api.js` to `http://localhost:8080`. Set this to the backend HTTPS URL for a deployed frontend. |

### Backend (`server/.env`)

| Variable | Required | Purpose |
|---|---:|---|
| `MONGO_URI` | Yes | MongoDB connection string. The server does not start listening if the connection fails. |
| `JWT_SECRET` | Yes | Secret used to sign and verify authentication JWTs. Use a long, private random value. |
| `GEMINI_API_KEY` | Yes for Gemini | Server-side credential used by the Google Gemini SDK. Do not expose it to the frontend. |
| `PORT` | No | HTTP port; defaults to `8080`. The hosting platform may provide this value. |
| `NODE_ENV` | Production setting | Set to `production` in deployment so auth cookies use `SameSite=None` and `Secure`. |
| `CLIENT_URL` | Recommended in deployment | Comma-separated list of allowed frontend origins. Source also includes localhost and named Vercel origins. |
| `AI_PROVIDER` | No | Provider selection; defaults to `gemini`. The source also supports `openai-compatible`. |
| `AI_MODEL` | No | Primary model ID. Defaults to `gemini-3.8-flash` for Gemini. Availability depends on provider account/configuration. |
| `AI_FALLBACK_MODEL` | No | Optional fallback model. With the default Gemini model, source defaults to `gemini-3.5-flash-lite`; set to `none` to disable fallback. |
| `AI_TIMEOUT_MS` | No | Overall AI request timeout in milliseconds; defaults to `60000`. |
| `AI_FIRST_TOKEN_TIMEOUT_MS` | No | Deadline for the first nonempty text response in milliseconds; defaults to `15000`. |
| `GEMINI_THINKING_LEVEL` | No | Thinking-level setting used for supported Gemini 3 model names. Defaults are selected by the backend. |
| `OPENAI_COMPATIBLE_API_KEY` | Only for alternate adapter | Credential for the configured OpenAI-compatible provider. Keep it server-side. |
| `OPENAI_COMPATIBLE_BASE_URL` | No for alternate adapter | Provider API base URL; defaults to the Groq OpenAI-compatible endpoint in the source. |

The fallback model is only attempted for selected transient failures (provider unavailable/503 or first-token timeout). It is not a fallback for every provider error. The environment examples show configuration defaults, not proof that a particular model or provider is available to a deployed account.

## API Documentation

Unless marked public, endpoints require the `nexora_token` authentication cookie. JSON request bodies use `Content-Type: application/json`. The API is mounted by `server/server.js`.

### Health

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/healthz` | Public health check. Returns `200` when Mongoose reports a ready connection, otherwise `503`. |

### Authentication (`/api/auth`)

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/auth/register` | Create an account. Body: `{ "name": "...", "email": "...", "password": "..." }`. Returns `201` and sets the session cookie. |
| `POST` | `/api/auth/login` | Authenticate. Body: `{ "email": "...", "password": "..." }`. Returns the user and sets the session cookie. |
| `GET` | `/api/auth/me` | Return the current authenticated user without the password hash. |
| `POST` | `/api/auth/logout` | Clear the authentication cookie. |

### Conversations and chat (`/api`)

All routes in this group require authentication.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/thread` | List the current user's conversation IDs, titles, and update times. |
| `DELETE` | `/api/thread` | Clear the current user's conversation history. |
| `GET` | `/api/thread/:threadId` | Load one owned conversation and its messages. |
| `PATCH` | `/api/thread/:threadId` | Rename an owned conversation. Body: `{ "title": "..." }`. |
| `DELETE` | `/api/thread/:threadId` | Delete one owned conversation. |
| `POST` | `/api/chat` | Generate a response. Body: `{ "threadId": "...", "message": "...", "regenerate": false }`; `regenerate` is optional. Returns an SSE stream. |

Chat stream events are JSON payloads after `data:` lines. `delta` events contain generated text, `done` marks successful completion, and `error` contains a safe error for a failure after streaming has started. The client uses `fetch` and reads the response stream because the request is a credentialed POST.

### Memory (`/api/memory`)

All routes in this group require authentication and operate only on the current user's records.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/memory` | Read memory enabled state and up to 100 saved memories. |
| `PATCH` | `/api/memory/settings` | Enable or disable memory. Body: `{ "enabled": true }`. |
| `POST` | `/api/memory` | Add a memory. Body: `{ "content": "...", "category": "personal" }`; category is optional. |
| `PATCH` | `/api/memory/:memoryId` | Update a memory's content and category. |
| `DELETE` | `/api/memory/:memoryId` | Delete one memory. |
| `DELETE` | `/api/memory` | Clear all memories for the current user. |

## AI Integration

AI requests are made by the backend in `server/utils/nexoraai.js` using the `@google/genai` SDK. The browser sends a chat request to `POST /api/chat`; it does not call Gemini directly and does not receive the Gemini API key.

The backend maps stored user/assistant messages to Gemini roles, limits the conversation context, adds a system instruction, and calls Gemini's streaming generation method. It forwards text chunks to the browser as SSE, then saves the complete assistant response to the user's thread after successful generation. The code also includes first-token and overall request deadlines, client-disconnect cancellation, safe provider error handling, and the limited fallback behavior described above. A memory extraction call can run in the background after selected messages; relevant saved memories may be included in later prompts.

The source defaults to model IDs `gemini-3.8-flash` and `gemini-3.5-flash-lite`. Check current provider documentation and account access before deploying model IDs; source configuration alone does not verify model availability or quota.

## Authentication and Security

- Passwords are hashed with `bcryptjs` (cost 12); login compares the submitted password with the stored hash.
- `jsonwebtoken` signs a one-day JWT containing the user ID. `requireAuth` verifies it from the `nexora_token` cookie and sets `req.userId`.
- The session cookie is HTTP-only. In production it uses `SameSite=None` and `Secure`; local development uses `SameSite=Lax` and does not require HTTPS.
- Credentialed CORS uses an explicit origin allowlist, including `http://localhost:5173`, known Vercel origins, and comma-separated origins from `CLIENT_URL`. It does not use wildcard origin with credentials.
- Chat and memory routes derive ownership from the authenticated user ID and include it in database queries. A user ID supplied by the frontend is not used to authorize access.
- Route handlers check input types and lengths. The JSON request body limit is 64 KB; chat text is limited to 12,000 characters and conversation titles to 100 characters.
- Mongoose schemas define field constraints and indexes, including unique email and per-user memory deduplication constraints.
- Provider credentials are read only by server-side code. Errors returned to the browser are sanitized.

The React root route is not wrapped in a dedicated protected-route component. The chat UI checks sign-in state, while authorization is enforced by backend middleware. No dedicated CSRF-token or request-rate-limiting middleware was found in the current source; CORS is not a replacement for those controls.

## Deployment

### Frontend on Vercel

The Vite frontend is in `client/`. `client/vercel.json` rewrites frontend paths to `index.html` for the single-page application. Build the client with:

```bash
cd client
npm install
npm run build
```

The Vite output is `client/dist`. Configure the deployed frontend's `VITE_API_URL` to the backend's HTTPS base URL.

### Backend on Render

The Express server is in `server/`. The package start command is `npm start` (`node server.js`). Configure the server environment variables in Render, including `MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `CLIENT_URL`, and `NODE_ENV=production`. Set `CLIENT_URL` to the frontend origin and keep credentials private. The app connects to MongoDB before listening and uses Render's `PORT` when provided.

MongoDB is configured through `MONGO_URI`; MongoDB Atlas is the intended hosted database. Atlas connectivity and Render/Vercel dashboard settings must be checked in those services; they cannot be confirmed from the repository alone.

## Screenshots

Add genuine screenshots of the current application in this section when available. No screenshot files are currently included in the repository.

- Desktop chat: _screenshot placeholder_
- Conversation sidebar: _screenshot placeholder_
- Mobile layout: _screenshot placeholder_

## Live Demo

- Frontend: [https://nexora-ai-2026.vercel.app](https://nexora-ai-2026.vercel.app)
- Backend health endpoint: [https://nexora-ai-server-4u5y.onrender.com/healthz](https://nexora-ai-server-4u5y.onrender.com/healthz)

These are the existing deployment URLs supplied for the project, and the frontend origin is also allowed by the backend source. Live reachability could not be confirmed from the current workspace environment.

## Author

- GitHub: [amarsinhgohil2004-code](https://github.com/amarsinhgohil2004-code)
- LinkedIn: [Amarsinh Gohil](https://in.linkedin.com/in/amarsinh-gohil)

## License

No root license file or existing license statement is present in the repository, so this project does not currently declare a license here.
