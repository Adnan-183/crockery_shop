# 🚀 NestJS Backend API

A scalable backend built with **NestJS**, **Prisma**, and **JWT Authentication**.

---

## 📦 Tech Stack

* **Framework:** NestJS
* **Database ORM:** Prisma
* **Database:** PostgreSQL
* **Authentication:** JWT (Access + Refresh Tokens)
* **Validation:** class-validator
* **API Docs:** Swagger

---

## 📁 Project Structure

```
src/
├── config/      CORS, JWT, mail, Swagger config
├── core/        Guards, decorators, validation
├── database/    Prisma seeds (roles/user, demo stores, crockery store)
├── modules/     auth, store, category, product, cart, order,
│                inventory, product-media, customer, mail, …
└── main.ts      Listens on PORT (default 4000), no global /api prefix
```

Full local run (Postgres + seed + frontend): see `../RUNBOOK.md`.

---

## ⚙️ Installation

```bash
# Clone repo
git clone <your-repo-url>

# Go into project
cd <project-name>

# Install dependencies
npm install
```

---

## 🔐 Environment Variables

Create a `.env` file from `.env.example` (placeholders only — never
commit `.env`):

```
PORT=4000

DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/db_name

JWT_SECRET_KEY=your_long_random_jwt_secret
JWT_EXPIRES_IN=15m

CORS_ORIGINS=http://localhost:3000

DEFAULT_USER_EMAIL=owner@example.com
DEFAULT_USER_PASSWORD=your_password
DEMO_OWNER_EMAILS=owner@example.com
```

See `.env.example` for every variable the code reads (SMTP, Stripe,
invitation base URL) and `../RUNBOOK.md` for the full local setup.

---

## 🧱 Prisma Setup

```bash
# Generate client (also runs as part of `npm run build`)
npx prisma generate

# Apply existing migrations to your database
npx prisma migrate deploy
```

---

## ▶️ Running the App

```bash
# Development
npm run start:dev

# Production
npm run build
npm run start:prod
```

---

## 📚 API Documentation (Swagger)

After running the app:

```
http://localhost:4000/docs
```

---

## 🔐 Authentication Flow

* `POST /auth/login` sets httpOnly `accessToken` / `refreshToken`
  cookies. No token is returned in the body and none is stored in
  browser storage.
* Browsers must send requests with credentials (`credentials: 'include'`)
  and the frontend origin must be listed in `CORS_ORIGINS`.
* `GET /auth/me` returns the user and their stores; `POST /auth/logout`
  clears the cookies.

---

## 📦 Installed Packages

### Core

```bash
@nestjs/common
@nestjs/core
@nestjs/config
```

### Authentication

```bash
@nestjs/jwt
@nestjs/passport
passport
passport-jwt
bcrypt
cookie-parser
```

### Database

```bash
prisma
@prisma/client
```

### Validation

```bash
class-validator
class-transformer
```

### API Docs

```bash
@nestjs/swagger
swagger-ui-express
```

---

## 🛠 Useful Commands

```bash
# Generate module
nest g module users

# Generate resource (CRUD)
nest g resource users

# Prisma studio
npx prisma studio
```

---

## 🔒 Best Practices

* Use DTOs for validation
* Keep controllers thin
* Use services for business logic
* Use guards for auth
* Use interceptors for logging/response formatting

---

## 🚀 Future Improvements

* Caching (Redis)
* Queue System (BullMQ)
* File Upload (S3 / Supabase)

---

## 👨‍💻 Author

Your Name

---

## ✅ Checks before merging to `main`

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request into `main` and again after the merge: typecheck, unit/HTTP tests, migrations + seed on a throwaway Postgres, the real-database tests, the build, and a check for critical advisories in production dependencies. Lint is reported but doesn't block yet.

Run the same thing locally:

```bash
npm run verify                     # typecheck + unit tests + build
createdb ecommerce_test            # once
DATABASE_URL=postgresql://localhost:5432/ecommerce_test npx prisma migrate deploy
DATABASE_URL=postgresql://localhost:5432/ecommerce_test npm run seed
DATABASE_URL=postgresql://localhost:5432/ecommerce_test npm run test:db
```

The real-database tests refuse to run unless `DATABASE_URL` is a local database whose name contains `test`, so they can never touch the production database in `.env`.
