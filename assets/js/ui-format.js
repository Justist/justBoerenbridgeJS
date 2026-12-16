import { t } from "./i18n.js";

/** Format a stored date using the current UI language without changing invalid-date behaviour. */
export function formatDateTime(value, locale = t("meta.language")) {
   return new Date(value).toLocaleString(locale);
}
