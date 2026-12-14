import "dotenv/config";
import "express-async-errors";
import express, { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { sellersRouter } from "./routes/sellers";
import { productsRouter } from "./routes/products";
import { costsRouter } from "./routes/costs";
import { pricingRulesRouter } from "./routes/pricingRules";
import { competitorsRouter } from "./routes/competitors";
import { salesRouter } from "./routes/sales";
import { pricingRouter } from "./routes/pricing";
import { accountsRouter } from "./routes/accounts";
import { merchantRouter } from "./routes/merchant";
import { importsRouter } from "./routes/imports";
import { bulkImportRouter } from "./routes/bulkImport";
import { integrationsRouter } from "./routes/integrations";
import { economicSignalsRouter } from "./routes/economicSignals";
import { dashboardRouter } from "./routes/dashboard";
import { billingRouter } from "./routes/billing";
import { prisma } from "./lib/prisma";
import { classifyDatabaseFailure, describeError, DATABASE_MESSAGES } from "./lib/dbErrors";
import { isOriginAllowed } from "./lib/corsPolicy";

/** خواندن مقدار عددی از env؛ مقدار خالی/نامعتبر/غیرمثبت نادیده گرفته می‌شود و fallback برمی‌گردد. */
function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const app = express();

app.set("trust proxy", 1);
app.use(helmet());

// سیاست CORS: مرورگر برای POST/PATCH/DELETE حتی روی همین دامنه هدر Origin می‌فرستد،
// پس same-origin همیشه مجاز است؛ CORS_ORIGINS فقط origin های اضافی (UI جدا/دامنه دیگر) را باز می‌کند.
const allowedOrigins = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// رد origin غیرمجاز یک خطای ۴۰۳ است، نه ۵۰۰: قبلاً اینجا Error پرتاب می‌شد و
// هندلر مرکزی آن را «خطای داخلی سرور» برمی‌گرداند.
app.use((req, res, next) => {
  const origin = req.get("Origin");
  if (isOriginAllowed(origin, req.get("Host"), allowedOrigins)) return next();
  res.status(403).json({ error: "این origin توسط CORS مجاز نیست" });
});

// هدرهای CORS فقط برای origin های مجاز؛ خودِ دسترسی در میدل‌ور بالا کنترل شد.
app.use(cors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)) }));

// محافظت پایه در برابر بار زیاد/brute-force؛ اعداد از env قابل تنظیم‌اند
const globalLimiter = rateLimit({
  windowMs: envInt("RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000),
  limit: envInt("RATE_LIMIT_MAX", 300),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "تعداد درخواست‌ها بیش از حد مجاز است؛ کمی بعد دوباره تلاش کنید" },
});
app.use(globalLimiter);

// محدودیت اندازه بدنه (پیش‌فرض ۱ مگابایت)؛ بدنه بزرگ‌تر از حد، پیش از رسیدن به route با ۴۱۳ رد می‌شود
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || "1mb" }));

app.get("/", (_req, res) => res.redirect("/dashboard.html"));
app.get("/health", (_req, res) => res.json({ status: "ok", service: "sudban" }));

// بررسی عمیق: /health فقط می‌گوید پروسه بالاست؛ این مسیر واقعاً به دیتابیس کوئری می‌زند.
// برای healthcheck داکر عمداً از /health استفاده می‌شود تا قطعی موقت دیتابیس کانتینر را ری‌استارت نکند.
app.get("/health/db", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", database: "reachable" });
  } catch (error) {
    console.error("Database health check failed:", describeError(error));
    const failure = classifyDatabaseFailure(error) ?? "UNAVAILABLE";
    res.status(503).json({ status: "error", database: "unreachable", code: `DATABASE_${failure}`, error: DATABASE_MESSAGES[failure] });
  }
});
app.use(express.static("public"));

app.use("/accounts", accountsRouter);
app.use("/merchant", merchantRouter);
app.use("/imports", importsRouter);
app.use("/billing", billingRouter);
app.use("/economic", economicSignalsRouter);
app.use("/dashboard", dashboardRouter);
app.use("/integrations", integrationsRouter);
app.use("/sellers", sellersRouter);
app.use("/products", productsRouter);
// این روترها همگی زیر پیشوند /products هستند و مسیر خودشان را با /:id/... تعریف می‌کنند
app.use("/products", costsRouter);
app.use("/products", pricingRulesRouter);
app.use("/products", competitorsRouter);
app.use("/products", salesRouter);
app.use("/products", pricingRouter);
app.use("/products", bulkImportRouter);

app.use((_req, res) => {
  res.status(404).json({ error: "مسیر یافت نشد" });
});

// خطاهای سطح کلاینت (JSON نامعتبر، بدنه بزرگ‌تر از حد مجاز، محتوای ناپشتیبان‌شده) توسط
// body-parser با کد وضعیت همراه می‌شوند؛ این‌ها نباید به ۵۰۰ تبدیل شوند.
const CLIENT_ERROR_MESSAGES: Record<number, string> = {
  400: "بدنه درخواست نامعتبر است (JSON نامعتبر)",
  413: "حجم بدنه درخواست بیش از حد مجاز است",
  415: "نوع محتوای درخواست پشتیبانی نمی‌شود",
};

function clientErrorStatus(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown };
  const code = typeof status === "number" ? status : typeof statusCode === "number" ? statusCode : null;
  return code !== null && CLIENT_ERROR_MESSAGES[code] ? code : null;
}

// هندلر خطای مرکزی
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // کد و پیام واقعی لاگ می‌شود؛ قبلاً فقط نام کلاس چاپ می‌شد و عیب‌یابی کانتینر ممکن نبود.
  console.error("Request failed:", describeError(err));

  const status = clientErrorStatus(err);
  if (status !== null) {
    res.status(status).json({ error: CLIENT_ERROR_MESSAGES[status] });
    return;
  }

  // خطای زیرساخت دیتابیس ۵۰۳ است، نه ۵۰۰: مشکل در درخواست کاربر نیست و دوباره تلاش بی‌فایده است.
  const dbFailure = classifyDatabaseFailure(err);
  if (dbFailure) {
    res.status(503).json({ error: DATABASE_MESSAGES[dbFailure], code: `DATABASE_${dbFailure}` });
    return;
  }

  res.status(500).json({ error: "خطای داخلی سرور" });
});

if (require.main === module) {
const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
  console.log(`سودبان API روی پورت ${port} در حال اجراست`);
  // یک بررسی واقعی در لحظه راه‌اندازی: healthcheck داکر فقط /health را می‌زند و
  // بدون این خط، کانتینر «healthy» گزارش می‌شود در حالی که کوئری‌ها شکست می‌خورند.
  void prisma.$queryRaw`SELECT 1`
    .then(() => console.log("Database connection OK"))
    .catch((error: unknown) => {
      const failure = classifyDatabaseFailure(error) ?? "UNAVAILABLE";
      console.error(`Database check failed (${failure}): ${describeError(error)}`);
      console.error(`مسیرهای وابسته به دیتابیس تا رفع مشکل ۵۰۳ برمی‌گردانند. ${DATABASE_MESSAGES[failure]}`);
    });
});

// اگر پورت اشغال باشد، به‌جای stack trace پیام عملی چاپ می‌شود.
// رایج‌ترین علت: یک `npm run dev` قبلی هنوز در حال اجراست.
server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`\nPort ${port} is already in use.`);
    console.error(`Another Sudban instance is probably still running from an earlier "npm run dev".\n`);
    console.error("Free the port, then start again:");
    console.error(`  lsof -ti :${port} | xargs kill     # macOS / Linux`);
    console.error("");
    console.error(`Or pick another port by setting PORT in .env (e.g. PORT=${port + 1}).`);
    process.exit(1);
  }
  console.error(`Server failed to start: ${error.message}`);
  process.exit(1);
});

// تایم‌اوت‌های محافظتی: جلوگیری از اشغال اتصال توسط کلاینت کند/ناتمام (مقادیر از env قابل تنظیم‌اند)
// requestTimeout عمداً سخاوتمندانه است چون bulk-import تا ۵۰۰۰ ردیف را در یک درخواست پردازش می‌کند؛
// headersTimeout سخت‌گیرانه می‌ماند چون هدرهای درخواست باید سریع برسند (محافظت پایه در برابر slowloris).
server.requestTimeout = envInt("REQUEST_TIMEOUT_MS", 120_000);
server.headersTimeout = envInt("HEADERS_TIMEOUT_MS", 15_000);
server.keepAliveTimeout = envInt("KEEP_ALIVE_TIMEOUT_MS", 5_000);
}
