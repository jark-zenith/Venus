export const ISSUE_CATEGORIES = [
  "Bug or broken feature",
  "Payment or checkout",
  "Account or sign-in",
  "Meeting or call",
  "Something else",
] as const;

export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export function buildIssueReportPayload(category: IssueCategory, details: string, pathname: string): {
  message: string;
  sourcePath: string;
} {
  const rawPath = pathname.split(/[?#]/, 1)[0] || "/";
  const sourcePath = rawPath.startsWith("/") ? rawPath.slice(0, 300) : "/";
  const message = [
    "[Platform issue report]",
    "Category: " + category,
    "Page: " + sourcePath,
    "",
    details.trim(),
  ].join("\n");

  if (message.length > 3000) {
    throw new Error("The report is too long.");
  }
  return { message, sourcePath };
}
