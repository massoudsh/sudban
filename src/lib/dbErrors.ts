/**
 * دسته‌بندی خطاهای Prisma که به زیرساخت دیتابیس مربوط‌اند، نه به منطق درخواست.
 * این‌ها باید ۵۰۳ برگردانند تا ۵۰۰ مبهم؛ و پیامشان باید کاربر را به اقدام درست ببرد.
 */

export type DatabaseFailure = "UNAVAILABLE" | "SCHEMA_OUT_OF_DATE";

/** کدهایی که یعنی سرور دیتابیس در دسترس نیست (شبکه/اعتبار/اتصال). */
const UNAVAILABLE_CODES = new Set([
  "P1001", // Can't reach database server
  "P1002", // Timed out
  "P1008", // Operation timed out
  "P1010", // Access denied
  "P1017", // Server closed the connection
  "P2024", // Timed out fetching a connection from the pool
]);

/** کدهایی که یعنی اتصال برقرار است ولی جدول/ستون مورد انتظار وجود ندارد. */
const SCHEMA_CODES = new Set([
  "P2021", // Table does not exist
  "P2022", // Column does not exist
]);

export const DATABASE_MESSAGES: Record<DatabaseFailure, string> = {
  UNAVAILABLE: "اتصال به دیتابیس برقرار نشد. وضعیت سرویس دیتابیس را بررسی کنید.",
  SCHEMA_OUT_OF_DATE: "ساختار دیتابیس با این نسخه هم‌خوان نیست. مهاجرت‌ها را اجرا کنید (npx prisma migrate deploy).",
};

function field(error: object, key: string): unknown {
  return (error as Record<string, unknown>)[key];
}

/** دسته‌بندی خطای Prisma؛ برای خطاهای غیرمرتبط `null` برمی‌گرداند. */
export function classifyDatabaseFailure(error: unknown): DatabaseFailure | null {
  if (typeof error !== "object" || error === null) return null;

  const code = field(error, "code");
  if (typeof code === "string") {
    if (UNAVAILABLE_CODES.has(code)) return "UNAVAILABLE";
    if (SCHEMA_CODES.has(code)) return "SCHEMA_OUT_OF_DATE";
  }

  // خطاهای راه‌اندازی (اتصال اولیه/engine) کد P ندارند و همیشه از نوع Initialization هستند.
  if (field(error, "name") === "PrismaClientInitializationError") return "UNAVAILABLE";

  return null;
}

/**
 * Prisma پیام خطای خود را با قطعه کد محل فراخوانی می‌فرستد (سطرهای شماره‌دار و `→`).
 * اگر این‌ها را حذف نکنیم، برش پیام علت واقعی را از لاگ بیرون می‌اندازد.
 */
const CODE_FRAME_LINE = /^\s*(?:→\s*)?\d+\s/;

function condense(message: string): string {
  return message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !CODE_FRAME_LINE.test(line) && !/^[|│]/.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * خلاصهٔ تک‌خطی و بدون داده حساس برای لاگ سرور.
 * پیام Prisma شامل رشته اتصال یا رمز نیست؛ فقط میزبان/پورت و علت.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = field(error, "code");
  const prefix = typeof code === "string" ? `${error.name}(${code})` : error.name;
  const message = condense(error.message).slice(0, 300);
  return message ? `${prefix}: ${message}` : prefix;
}
