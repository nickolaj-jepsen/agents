// What Roam calls the browser someone signs in with, in their list of sign-ins: its product names, as Roam's own links
// say them ("Firefox · Linux"). Roam doesn't export its own.

/** The first that matches counts: Edge and Opera also say Chrome, and Chrome says Safari. */
const BROWSERS = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(CriOS|Chrome)\//, "Chrome"],
  [/\bSafari\//, "Safari"],
] as const;

/** Android also says Linux, and an iPhone Mac OS X. */
const SYSTEMS = [
  [/\bAndroid\b/, "Android"],
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bMac OS X\b/, "Mac"],
  [/\bWindows\b/, "Windows"],
  [/\bLinux\b/, "Linux"],
] as const;

export const browserLabel = (userAgent: string | null): string =>
  [BROWSERS, SYSTEMS]
    .map((names) => names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1])
    .filter((name) => name !== undefined)
    .join(" · ");
