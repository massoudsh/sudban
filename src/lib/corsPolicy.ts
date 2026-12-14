/**
 * سیاست CORS برای مرورگر.
 *
 * نکته‌ای که یک بار کل UI را شکست: مرورگر برای هر درخواست با متد غیر GET/HEAD
 * (مثلاً POST فرم ورود یا دمو) هدر `Origin` را می‌فرستد، حتی وقتی درخواست
 * same-origin است. اگر «خالی بودن CORS_ORIGINS» را به معنای «رد همه originها»
 * بگیریم، همهٔ نوشتن‌های داشبورد با خطا رد می‌شوند.
 */

/** نام‌هایی که به یک ماشین اشاره می‌کنند؛ برای مقایسه یکسان‌سازی می‌شوند. */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

type Host = { name: string; port: string };

function parseHost(value: string | undefined): Host | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return { name: url.hostname.toLowerCase(), port: url.port };
  } catch {
    return null;
  }
}

function sameHostname(a: string, b: string): boolean {
  if (LOOPBACK.has(a) && LOOPBACK.has(b)) return true;
  return a === b;
}

/**
 * درخواست از همان میزبان است؟
 * اگر هدر Host پورت صریح نداشته باشد (پروکسی/TLS termination)، هر پورتی پذیرفته می‌شود؛
 * چون در آن حالت پورت واقعی سرویس قابل استنتاج نیست.
 */
function isSameOrigin(origin: string, requestHost: string | undefined): boolean {
  const parsedOrigin = parseHost(origin);
  const parsedHost = parseHost(requestHost ? `http://${requestHost}` : undefined);
  if (!parsedOrigin || !parsedHost) return false;
  if (!sameHostname(parsedOrigin.name, parsedHost.name)) return false;
  if (!parsedHost.port) return true;
  return parsedOrigin.port === parsedHost.port;
}

function matchesAllowlist(origin: string, allowedOrigins: string[]): boolean {
  const parsedOrigin = parseHost(origin);
  if (!parsedOrigin) return false;
  return allowedOrigins.some((allowed) => {
    const parsedAllowed = parseHost(allowed);
    if (!parsedAllowed) return false;
    return sameHostname(parsedOrigin.name, parsedAllowed.name)
      && parsedOrigin.port === parsedAllowed.port;
  });
}

/**
 * @param origin هدر Origin درخواست (اگر مرورگری نبوده، undefined)
 * @param requestHost هدر Host همان درخواست
 * @param allowedOrigins فهرست صریح CORS_ORIGINS (ممکن است خالی باشد)
 */
export function isOriginAllowed(
  origin: string | undefined,
  requestHost: string | undefined,
  allowedOrigins: string[],
): boolean {
  // درخواست غیرمرورگری (curl، سرور-به-سرور، ناوبری GET) — محدودیتی لازم نیست.
  if (!origin) return true;

  // درخواست same-origin: مرورگر Origin را می‌فرستد ولی میزبان همان میزبان خودمان است.
  if (isSameOrigin(origin, requestHost)) return true;

  // origin صراحتاً مجاز (برای UI جدا یا دامنهٔ دیگر).
  return matchesAllowlist(origin, allowedOrigins);
}
