import { oidcPlugin } from "./plugin.ts";

export const messages = oidcPlugin.messages({
  en: { provider: (title: string) => title, idle: "Not set up" },
});
