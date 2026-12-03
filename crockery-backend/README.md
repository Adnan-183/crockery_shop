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
├── config/
├── common/
├── database/
├── modules/
│   ├── auth/
│   ├── users/
│   ├── products/
│   └── orders/
└── main.ts
```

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

Create a `.env` file in root:

```
PORT=3000

DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/db_name

JWT_SECRET=your_jwt_secret
JWT_EXPIRES_IN=1d
```

---

## 🧱 Prisma Setup

```bash
# Initialize prisma
npx prisma init

# Generate client
npx prisma generate

# Run migrations
npx prisma migrate dev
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
http://localhost:3000/api
```

---

## 🔐 Authentication Flow

* Login returns JWT access token
* Token used in headers:

```
Authorization: Bearer <token>
```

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

* Refresh Token Implementation
* Role-Based Access Control (RBAC)
* Rate Limiting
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
