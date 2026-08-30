# TaskBoard — Collaborative Project Management Tool

A Trello/Asana-style project management tool, built for an internship project.

**Backend:** Node.js + Express.js
**Database:** SQLite (file-based, zero setup — via `better-sqlite3`)
**Real-time:** Socket.io (live board updates + notifications, no page refresh needed)
**Frontend:** Plain HTML, CSS, JavaScript (no framework, no build step)
**Auth:** JWT tokens stored in `localStorage`

## Features

1. **User registration/login** — bcrypt password hashing, JWT-based sessions
2. **Group projects** — create a project, invite existing users by email, remove members
3. **Project boards** — three columns (To Do / In Progress / Done), drag-and-drop task cards between columns
4. **Task assignment** — assign any task to a project member, with a due date
5. **Comments** — discuss a task with your team right on the task card
6. **Notifications** — get notified when you're added to a project, assigned a task, or someone comments on your task
7. **Real-time updates (bonus)** — Socket.io pushes task/comment changes to everyone viewing the same board live, and notifications appear instantly without refreshing

## Project structure

```
project-tool/
├── server.js                  # Express + HTTP server + Socket.io wiring
├── config/db.js                # SQLite connection, schema (6 tables)
├── middleware/
│   ├── auth.js                 # JWT verification
│   └── project.js              # Checks the user is a member of the project being accessed
├── utils/notify.js             # Creates a notification row + pushes it live over the socket
├── sockets/socket.js           # Socket.io auth + room joining (per-user, per-project rooms)
├── routes/
│   ├── auth.js                  # register, login
│   ├── projects.js              # create/list/detail, invite, remove member
│   ├── tasks.js                  # board listing, create, update (status/assignee), delete
│   ├── comments.js               # view/add comments on a task
│   └── notifications.js          # list, mark read
├── database/app.db             # created automatically on first run
└── public/                     # frontend (static files)
    ├── login.html / register.html
    ├── dashboard.html           # project list + create
    ├── project.html             # the board itself
    ├── css/style.css
    └── js/
        ├── common.js             # shared API helper, navbar, socket connection, notifications
        ├── auth.js
        ├── dashboard.js
        └── project.js            # board rendering, drag-and-drop, task modal, comments, invites
```

## Database schema (6 tables)

- **users** — accounts
- **projects** — one row per project, has an `owner_id`
- **project_members** — join table: who belongs to which project, and their role (`owner`/`member`)
- **tasks** — belongs to a project, has a `status` (`todo` / `in_progress` / `done`), optional `assignee_id` and `due_date`
- **comments** — belongs to a task
- **notifications** — belongs to a user, optionally links back to a project/task

## How to run it locally

You need **Node.js** (v18+). From inside the `project-tool` folder:

```bash
npm install
cp .env.example .env
npm start
```

Open **http://localhost:5000**. SQLite creates `database/app.db` automatically on first run — no separate database server needed.

To try the real-time features and collaboration, open the app in **two different browsers** (or one normal + one incognito window), register two different accounts, have one create a project and invite the other's email, then open the same project board in both — moving/assigning/commenting on a task in one window updates the other instantly.

## How the pieces fit together (for your report / viva)

- **Auth:** `bcryptjs` hashes passwords; `jsonwebtoken` issues a JWT on login/register. The frontend stores it in `localStorage` and sends it as `Authorization: Bearer <token>` on every request. `middleware/auth.js` verifies it on the server.
- **Membership checks:** almost every route below the project level (tasks, comments, invites) goes through `middleware/project.js`, which checks the `project_members` table before allowing access — so you can't see or touch a project you're not part of, purely by knowing its ID.
- **Board / drag-and-drop:** each task has a `status` column. The three board columns are just three filtered views of the same task list. Dragging a card fires the native HTML5 drag events (`dragstart` / `dragover` / `drop`) in `public/js/project.js`, which calls `PUT /api/tasks/:id` with the new status — the UI updates optimistically, then confirms with the server.
- **Real-time (Socket.io):** the server wraps Express in a plain `http.Server` so Socket.io can share the same port (see `server.js`). On connect, each browser tab joins a personal room (`user:<id>`) for notifications, and joins a `project:<id>` room when it opens a board. Route handlers (`routes/tasks.js`, `routes/comments.js`) emit events like `task:updated` or `comment:added` to that project's room right after writing to the database — every open tab on that board receives the change immediately.
- **Notifications:** `utils/notify.js` is a small shared helper — it writes a `notifications` row and, if Socket.io is available, emits it straight to that user's personal room. This is called from three places: inviting someone to a project, assigning them a task, and commenting on a task they're involved in.

## Suggested plan if you're short on time

**Day 1** — get it running, click through as two separate users (open in two windows) to see real-time updates and notifications working. Read `config/db.js` and the route files to understand each table and endpoint.

**Day 2** — read through `public/js/project.js` (the biggest file) to understand the drag-and-drop and socket-event handling. Make a small change of your own — e.g. add a 4th column, add task priority levels, or add email-style @mentions in comments — so you can speak to something you personally built.

## Notes

- This uses a **file-based SQLite database**, which is fine for a project/demo. For production you'd swap in PostgreSQL, but the route/query structure would look almost identical.
- Change `JWT_SECRET` in `.env` to a long random string before treating this as anything beyond a demo.
- Only registered users can be invited to a project (by email) — there's no open invite-by-link flow, to keep the permission model simple.
