# Collaborative Drawing Board

A real-time collaborative drawing application where multiple users can join shared boards, draw together, move objects, and manage their own undo/redo history independently.

## Live Demo

**Frontend:** https://canvas-board-beta.vercel.app/

⚠️ **Important — Wake up the backend before using the live demo!**

The backend is hosted on Render's free tier and may go to sleep after inactivity.

1. First, visit https://canvas-board-230v.onrender.com/
2. Wait for the backend to wake up. The first request may take a little while.
3. Once the backend responds, open the frontend link above.
4. Enter a nickname and create or join a board.

If the application initially fails to load, wait for the backend to start and refresh the frontend.

## Features

### Collaboration
- Join anonymously using a nickname.
- Create and join shared drawing boards.
- See other participants' drawing actions in real time.
- Live collaborator cursors and drawing previews.
- See object movement trails.

### Drawing Tools
- Freehand pen
- Rectangle
- Circle
- Text
- Eraser
- Object selection and movement

### History Management
- Independent undo and redo for each participant.
- Conflict-aware history management.
- Activity history with titled actions.
- Persistent drawing data stored in PostgreSQL.

### Canvas
- Full-window drawing workspace.
- Zoom and scrolling support.
- Grid-based drawing area.

## Tech Stack

### Frontend
- Next.js
- React
- TypeScript
- Tailwind CSS
- React Konva
- Socket.IO Client

### Backend
- NestJS
- TypeScript
- Prisma ORM
- PostgreSQL (Neon)
- Socket.IO

### Deployment
- Vercel (Frontend)
- Render (Backend)
- Neon (Database)

## Architecture

The application uses a separate frontend and backend.

- Next.js handles the user interface and proxies REST API requests.
- NestJS provides REST API endpoints and real-time communication.
- Socket.IO broadcasts drawing and collaboration events.
- PostgreSQL stores participants, boards, elements, and action history.

## Running Locally

### Prerequisites
- Node.js
- npm
- PostgreSQL database

### Backend Setup

Navigate to the backend directory:

```bash
cd api
npm install
```

Configure `api/.env` with your database connection strings:

```env
DATABASE_URL="YOUR_DATABASE_URL"
DATABASE_URL_UNPOOLED="YOUR_DIRECT_DATABASE_URL"
WEB_ORIGIN="http://localhost:3000"
```

Generate Prisma Client and run migrations:

```bash
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
```

Start the backend:

```bash
npm run start:dev
```

The backend runs at:

`http://localhost:3001`

### Frontend Setup

From the project root, install dependencies:

```bash
npm install
```

Create `.env.local` in the project root:

```env
API_SERVER_URL=http://localhost:3001
NEXT_PUBLIC_REALTIME_URL=http://localhost:3001
```

Start the frontend:

```bash
npm run dev
```

Open:

`http://localhost:3000`

## Repository

**GitHub:** https://github.com/ShakibHossain124/canvas-board

## Author

**Shakib Hossain**
