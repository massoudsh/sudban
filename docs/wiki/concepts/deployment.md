# Deployment (Docker)

> ساخت ایمیج چندمرحله‌ای، اجرای migration و استقرار API با Docker Compose.

## مسئولیت‌ها
- `Dockerfile` سه stage دارد: `build` (dependency کامل + `prisma generate` + `tsc`)، `migrate` (همان build با Prisma CLI برای `migrate deploy`) و `runtime` (فقط dependencyهای production، کاربر غیر روت `node`، healthcheck روی `/health`).
- `docker/entrypoint.sh` نبود `DATABASE_URL` را سریع گزارش می‌کند و با `WAIT_FOR_DB=true` تا آمادگی TCP دیتابیس صبر می‌کند.
- `docker-compose.yml` سه سرویس دارد: `db` (postgres:16-alpine با healthcheck)، `migrate` (یک‌بار، `restart: "no"`) و `app` که فقط بعد از `service_healthy` و `service_completed_successfully` بالا می‌آید.
- `DATABASE_URL` در `.env` فقط برای اجرای مستقیم روی میزبان است (`localhost`). سرویس‌های `migrate` و `app` در `docker-compose.yml` خودشان URL را با میزبان `db` و از `POSTGRES_USER/PASSWORD/DB` می‌سازند؛ `POSTGRES_PASSWORD` با `:?` گارد شده است.
- `scripts/db-check.mjs` (`npm run db:check`) پیش از مهاجرت اتصال را می‌سنجد، بدون نیاز به `node_modules` فایل `.env` را می‌خواند، رمز را چاپ نمی‌کند و اگر میزبان `db` روی خود میزبان باشد با راهنمای جایگزین خارج می‌شود.
- `scripts/db-up.mjs` (`npm run db:up`) کانتینر `db` را بالا می‌آورد و `.env` را برای اجرای میزبان آماده می‌کند: اولین پورت آزاد از `POSTGRES_PORT` تا ۵۴۴۳، ساخت یک‌بارهٔ `POSTGRES_PASSWORD` اگر خالی باشد، نوشتن `POSTGRES_PORT` و `DATABASE_URL` با `localhost`، سپس انتظار تا باز شدن پورت. `--dry-run` هیچ فایلی را تغییر نمی‌دهد و رمز را چاپ نمی‌کند.
- `src/server.ts` رویداد `error` سرور را می‌گیرد: برای `EADDRINUSE` پیام عملی (پورت اشغال، دستور آزادسازی با `lsof`، یا تغییر `PORT` در `.env`) چاپ و با کد ۱ خارج می‌شود؛ سایر خطاهای راه‌اندازی هم پیام کوتاه می‌گیرند. بدون این، ts-node-dev فقط stack trace نشان می‌داد.

## وابستگی‌ها
- [[entities/data-model]] — baseline و زنجیره migration روی همین مدل‌ها اعمال می‌شود
- [[entities/api-routes]] — healthcheck و پورت از `src/server.ts` می‌آید

## قراردادها / Edge cases
- baseline `prisma/migrations/20260101000000_init/migration.sql` از اسکیمای اولیه (`ce577e6`) تولید شده تا دیتابیس تازه کامل بالا بیاید؛ زنجیره سه migration با اسکیمای فعلی (۱۵ جدول) مطابقت دارد.
- دیتابیس قدیمیِ بدون baseline باید با `npx prisma migrate resolve --applied 20260101000000_init` علامت بخورد.
- پس از `npm prune --omit=dev`، Prisma CLI به‌عنوان optional peer باقی می‌ماند؛ به همین دلیل stage `migrate` جدا نگه داشته شد.
- `.dockerignore` مسیرهای `node_modules`، `dist`، `.env`، `uploads` و `.noqte` را از build context حذف می‌کند.
- ساخت ایمیج در کانتینر توسعه ممنوع است؛ روی سرور یا ماشین محلی اجرا شود.

## همگام‌سازی مخزن
- `scripts/safe-pull.sh [branch]` برای وقتی است که `git pull` با خطای «local changes would be overwritten» متوقف می‌شود: تغییرات uncommitted را در stash می‌گذارد، `main` را fast-forward می‌کند و بعد stash را pop می‌کند.
- فقط `--ff-only` استفاده می‌کند؛ شاخه واگرا (diverged) یا شاخه اشتباه با پیام روشن رد می‌شود و stash دست‌نخورده می‌ماند.
- اگر pop تعارض داشته باشد stash حذف نمی‌شود و مسیر رفع دستی چاپ می‌شود؛ هیچ تغییر محلی بی‌صدا دور ریخته نمی‌شود.

## منابع کد
- `Dockerfile` — stage ها و healthcheck
- `docker-compose.yml` — سرویس‌ها و شرط‌های `depends_on`
- `docker/entrypoint.sh` — گارد env و انتظار دیتابیس
- `.dockerignore`
- `scripts/safe-pull.sh` — همگام‌سازی امن با stash
- `prisma/migrations/20260101000000_init/migration.sql`
