import { describe, expect, it } from "vitest";
import { classifyDatabaseFailure, describeError } from "./dbErrors";

const withCode = (code: string, name = "PrismaClientKnownRequestError") =>
  Object.assign(new Error("boom"), { name, code });

describe("classifyDatabaseFailure", () => {
  it("treats unreachable/timed-out connections as UNAVAILABLE", () => {
    for (const code of ["P1001", "P1002", "P1008", "P1010", "P1017", "P2024"]) {
      expect(classifyDatabaseFailure(withCode(code))).toBe("UNAVAILABLE");
    }
  });

  it("treats a missing table or column as SCHEMA_OUT_OF_DATE", () => {
    expect(classifyDatabaseFailure(withCode("P2021"))).toBe("SCHEMA_OUT_OF_DATE");
    expect(classifyDatabaseFailure(withCode("P2022"))).toBe("SCHEMA_OUT_OF_DATE");
  });

  it("classifies initialization errors that carry no P code", () => {
    const error = Object.assign(new Error("Can't reach database server"), {
      name: "PrismaClientInitializationError",
    });
    expect(classifyDatabaseFailure(error)).toBe("UNAVAILABLE");
  });

  it("leaves application errors alone", () => {
    expect(classifyDatabaseFailure(withCode("P2002"))).toBeNull();
    expect(classifyDatabaseFailure(new Error("plain"))).toBeNull();
    expect(classifyDatabaseFailure("string")).toBeNull();
    expect(classifyDatabaseFailure(null)).toBeNull();
  });
});

describe("describeError", () => {
  it("includes the Prisma code so logs are diagnosable", () => {
    expect(describeError(withCode("P1001"))).toBe("PrismaClientKnownRequestError(P1001): boom");
  });

  it("collapses whitespace and truncates long messages", () => {
    const error = new Error(`line one\n\n  line two ${"x".repeat(400)}`);
    const text = describeError(error);
    expect(text).not.toContain("\n");
    expect(text.length).toBeLessThanOrEqual(320);
  });

  it("drops Prisma's code frame so the cause survives truncation", () => {
    const error = new Error(
      [
        "",
        "Invalid `prisma.seller.findUnique()` invocation in /app/dist/routes/accounts.js:35:47",
        "",
        '  32 exports.accountsRouter.post("/demo", async (_req, res) => {',
        "  33   if (!demoEnabled()) return res.status(404);",
        "→ 35   let seller = await prisma.seller.findUnique({ where: { email } });",
        "",
        "Can't reach database server at `db:5432`",
      ].join("\n"),
    );
    const text = describeError(error);
    expect(text).toContain("Can't reach database server at `db:5432`");
    expect(text).not.toContain("exports.accountsRouter");
    expect(text).not.toContain("→");
  });

  it("handles non-Error values", () => {
    expect(describeError("nope")).toBe("nope");
  });
});
