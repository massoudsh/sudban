# Deployment

> mirror از `docs/wiki/concepts/deployment.md` — منبع حقیقت همان‌جاست.

## مسئولیت‌ها
- `Dockerfile` سه stage: `build` (dependency کامل + `prisma generate` + `tsc`)، `migrate` (Prisma CLI برای `migrate deploy`) و `runtime` (فقط dependencyهای production، کاربر غیر روت `node`، healthcheck روی `/health`).
- `docker/entrypoint.sh`: بررسی `DATABASE_URL` و انتظار TCP برای دیتابیس با `WAIT_FOR_DB=true`.
- `docker-compose.yml`: `db` (postgres:16-alpine)، `migrate` (یک‌بار، `restart: "no"`) و `app` با `depends_on` شرطی.
- `DATABASE_URL` در `.env` فقط برای اجرای روی میزبان است (`localhost`)؛ compose خودش URL را با میزبان `db` از `POSTGRES_USER/PASSWORD/DB` می‌سازد (`POSTGRES_PASSWORD` با `:?` گارد شده).
- `scripts/db-check.mjs` (`npm run db:check`): پیش‌بررسی اتصال بدون نیاز به `node_modules`، بدون چاپ رمز؛ میزبان `db` روی خود میزبان را با راهنمای اصلاح رد می‌کند.
- `scripts/db-up.mjs` (`npm run db:up`): کانتینر `db` را بالا می‌آورد، پورت آزاد (از `POSTGRES_PORT` تا ۵۴۴۳) را انتخاب می‌کند و `POSTGRES_PASSWORD`/`POSTGRES_PORT`/`DATABASE_URL` را در `.env` می‌نویسد؛ `--dry-run` بدون تغییر فایل.
- `src/server.ts`: خطای `EADDRINUSE` با پیام عملی (دستور `lsof -ti :PORT | xargs kill` یا تغییر `PORT`) گزارش می‌شود، نه stack trace.

## قراردادها / Edge cases
- baseline `prisma/migrations/20260101000000_init/migration.sql` از اسکیمای اولیه تولید شده؛ زنجیره سه migration با اسکیمای فعلی (۱۵ جدول) مطابقت دارد.
- دیتابیس قدیمی بدون baseline: `npx prisma migrate resolve --applied 20260101000000_init`.
- `.dockerignore` شامل `node_modules`, `dist`, `.env`, `uploads`, `.noqte` است.
- ساخت ایمیج در کانتینر توسعه ممنوع است؛ روی سرور یا ماشین محلی اجرا شود.

## همگام‌سازی مخزن
- `scripts/safe-pull.sh [branch]`: وقتی `git pull` به‌خاطر تغییرات uncommitted متوقف می‌شود، تغییرات را stash می‌کند، `main` را fast-forward می‌کند و بعد pop می‌کند.
- فقط `--ff-only`؛ شاخه واگرا یا شاخه اشتباه با پیام روشن رد می‌شود و stash حفظ می‌ماند.
- در صورت تعارض هنگام pop، stash حذف نمی‌شود و مسیر رفع دستی چاپ می‌شود.
