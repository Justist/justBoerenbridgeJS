// Intentionally limited YAML: flat keys, JSON strings, >- / |- block scalars.
let messages = Object.create(null);

/**
 * Parse the supported flat locale YAML subset.
 *
 * @param {string} source
 * @returns {Object<string, string>}
 * @throws {Error} If the locale contains unsupported or malformed syntax.
 */
export function parseLocaleYaml(source) {
   const result = Object.create(null);
   const lines = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
   for (let i = 0; i < lines.length; i++) {
      if (! lines[i].trim() || lines[i].trimStart().startsWith("#")) {
         continue;
      }
      const match = /^([a-zA-Z][\w.-]*):[ \t]*(.*?)[ \t]*$/.exec(lines[i]);
      if (! match) {
         throw new Error(`Invalid locale YAML at line ${ i + 1 }`);
      }
      const [, key, raw] = match;
      if (Object.prototype.hasOwnProperty.call(result, key)) {
         throw new Error(`Duplicate translation: ${ key }`);
      }
      let value;
      if (raw === ">-" || raw === "|-") {
         const block = [];
         while (i + 1 < lines.length) {
            const next = lines[i + 1];
            if (next.trim() && ! next.startsWith("  ")) {
               break;
            }
            i++;
            block.push(next.trim() ? next.slice(2) : "");
         }
         while (block.length && block[block.length - 1] === "") {
            block.pop();
         }
         value = block.join("\n");
         if (raw === ">-") {
            value = "";
            for (let j = 0; j < block.length; j++) {
               value += block[j];
               if (j === block.length - 1) {
                  continue;
               }
               const current = block[j], next = block[j + 1];
               if (current && next && ! /^\s/.test(current) && ! /^\s/.test(next)) {
                  value += " ";
               } else if (! current && next && ! /^\s/.test(next) && j
                  > 0) { /* paragraph break already emitted */ } else {
                  value += "\n";
               }
            }
         }
      } else {
         value = JSON.parse(raw);
      }
      if (typeof value !== "string") {
         throw new Error(`Expected string: ${ key }`);
      }
      result[key] = value;
   }
   return result;
}

/**
 * Install a translation catalogue.
 *
 * @param {Object<string, string>} catalogue
 * @returns {void}
 */
export function setMessages(catalogue) { messages = catalogue; }

/**
 * Fetch, parse, and install a locale catalogue.
 *
 * @param {string|URL} url
 * @param {{timeoutMs?: number, fetchImpl?: Function, merge?: boolean}} options
 * @returns {Promise<void>}
 */
export async function loadLocale(url, { timeoutMs = 8000, fetchImpl = globalThis.fetch, merge = false } = {}) {
   const controller = new AbortController();
   let timer;
   const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
         controller.abort();
         reject(new Error("Locale request timed out"));
      }, timeoutMs);
   });
   try {
      const catalogue = await Promise.race([timeout, (async () => {
         const response = await fetchImpl(url, { signal : controller.signal });
         if (! response.ok) {
            throw new Error(`Locale HTTP ${ response.status }`);
         }
         return parseLocaleYaml(await response.text());
      })()]);
      setMessages(merge ? Object.assign(Object.create(null), messages, catalogue) : catalogue);
   } finally { clearTimeout(timer); }
}

/**
 * Translate a message and replace its named parameters.
 *
 * @param {string} key
 * @param {Object<string, *>} params
 * @returns {string}
 */
export function t(key, params = {}) {
   const message = messages[key];
   if (typeof message !== "string") {
      throw new Error(`Missing translation: ${ key }`);
   }
   return message.replace(/\{(\w+)}/g, (_, name) => {
      if (! Object.prototype.hasOwnProperty.call(params, name)) {
         throw new Error(`Missing parameter ${ name } for ${ key }`);
      }
      return String(params[name]);
   });
}
