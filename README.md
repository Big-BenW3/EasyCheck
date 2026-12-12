# EasyCheck
that iswhack told youto show me pictures ofwhathappened after uploading the 3 pdfs wat was the result and the user journey and all those stuff no proof you ran thosetests

## Features

- Name and 11-digit registration-number authentication
- Bcrypt password-equivalent credential protection
- HTTP-only signed JWT sessions
- Drag-and-drop multi-image upload
- Client-side resize, contrast, grayscale, and Laplacian blur detection
- Five-image Gemini scan batches with two-batch concurrency
- Verified, math-error, and blurry-image result states
- Source-photo review modal
- Deduplicated result auditing
- 5.0 and 4.0 CGPA scales
- Editable course grades and credit units
- Neon PostgreSQL persistence
- Desktop and mobile-native responsive layout
- Motion, toasts, validation feedback, loading states, and empty states

## Technology

- Next.js 15 App Router
- React 19
- TypeScript
- Tailwind CSS 4
- Motion
- Lucide React
- Neon PostgreSQL
- Drizzle ORM
- bcryptjs
- Jose JWT
- Google Gemini `gemini-2.5-flash`
- Zod
- Playwright

## Prerequisites

- Node.js 20 or newer
- npm
- A Neon PostgreSQL database
- A Google Gemini API key

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Set:

```env
DATABASE_URL=postgresql://...
GEMINI_API_KEY=...
AUTH_SECRET=replace-with-a-random-secret-at-least-32-characters
```

Generate a secure auth secret:

```bash
openssl rand -base64 32
```

### 3. Run Neon migrations

```bash
npm run db:migrate
```

The migration creates:

- `users`
- `upload_batches`
- `result_matches`
- `gpa_settings`

### 4. Start development

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

If another process occupies port 3000, Next.js selects another port and prints the exact URL.

## Database architecture

### users

Stores the student's full name, unique 11-digit registration number, and bcrypt password hash.

The registration number is also used as the login credential. It is never stored as plaintext after hashing.

### upload_batches

Tracks scan batches, page count, status, and the owning user.

### result_matches

Stores extracted courses, scores, grades, credit units, clarity, math validity, verification status, audit notes, image index, and source filename.

### gpa_settings

Stores selected GPA scale, added courses, and course overrides.

## Authentication

- `POST /api/auth/register`: create workspace
- `POST /api/auth/login`: verify name and registration number
- `POST /api/auth/logout`: clear signed session
- `GET /api/auth/me`: read current session

Session cookies are HTTP-only, signed, same-site, and expire after seven days.

## Scan pipeline

1. Student selects up to 60 images.
2. Browser resizes each image to a maximum 1600px dimension.
3. Browser applies contrast, luminance normalization, and grayscale processing.
4. Canvas pixels are tested with Laplacian variance blur detection.
5. Frontend splits enhanced images into batches of five.
6. Two batch requests run concurrently.
7. Gemini receives a registration number and enhanced batch images.
8. Structured JSON is returned using a strict response schema.
9. Frontend deduplicates matching course names.
10. Neon stores each verified or unverified match.
11. Blurry and math-invalid matches cannot enter verified CGPA automatically.

## Source photos

Source photos remain browser-local during the active upload session. Their metadata and extracted results persist in Neon.

For cross-device or refresh-persistent source-photo review, add private object storage in a later implementation phase.

## Verification rules

A result is verified only when:

- Registration number matches
- Image is clear
- CA plus exam equals total when all three values exist
- AI audit does not identify conflicting or unreadable extraction

Blurry and unreadable rows remain visible for review but are excluded from verified GPA.

## Scripts

```bash
npm run dev
npm run build
npm run start
npm run db:generate
npm run db:migrate
npm run test:e2e
npm run test:e2e:ui
```

## Testing

Run Playwright browser tests:

```bash
npm run test:e2e
```

Tests cover:

- Authentication validation
- Neon registration and login
- Session reload
- Logout
- Desktop tab navigation
- Empty result states
- CGPA scale switching
- Modal behavior
- Desktop auth-card overflow bounds

Screenshots and Playwright traces are stored under `test-results/`.

## Test PDFs

Test result sheets are available under:

```text
../test-results/result-sheet-1.pdf
../test-results/result-sheet-2.pdf
../test-results/test-data.csv
```

Sample registration numbers:

```text
20241434122
20230876154
```

## Deployment

Deploy to Vercel or another Node hosting platform.

Configure in production:

- `DATABASE_URL`
- `GEMINI_API_KEY`
- `AUTH_SECRET`

Run `npm run db:migrate` once against the production database before starting the application.

Recommended production settings:

- HTTPS enabled
- Secure session cookies enabled automatically in production
- Gemini key kept server-side only
- Database access restricted to server routes
- API rate limiting enabled
- Upload size and batch limits enforced

## Security

- Password-equivalent registration numbers are bcrypt-hashed
- Session values are signed and stored in HTTP-only cookies
- User-owned Neon records must be queried with server-verified `userId`
- Gemini API key is never exposed to browser code
- Registration numbers are validated as exactly 11 digits
- Do not commit `.env`

## Production roadmap

- Add real batch Gemini upload concurrency UI
- Persist extracted result records across refresh
- Save source photos with private object storage
- Add result editing and conflict resolution
- Add server-side upload rate limiting
- Add CSV/PDF export
- Add refresh-persistent scan history
- Add account recovery
