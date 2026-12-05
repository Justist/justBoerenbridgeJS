// A deliberately small YAML subset: flat dotted keys, JSON-style quoted strings,
// and folded/literal blocks (>- and |-). No tags, aliases or executable content.
let messages = Object.create(null);

export function parseLocaleYaml(source) {
   const result = Object.create(null);
   const lines = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
   for (let i = 0; i < lines.length; i++) {
      if (! lines[i].trim() || lines[i].trimStart().startsWith("#")) {
         continue;
      }
      const match = /^([a-zA-Z][\w.-]*):\s*(.*?)\s*$/.exec(lines[i]);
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
         while (i + 1 < lines.length && /^  /.test(lines[i + 1])) {
            block.push(lines[++i].slice(2));
         }
         value = block.join(raw === ">-" ? " " : "\n");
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

export function setMessages(catalogue) {
   messages = catalogue;
}

export async function loadLocale(url) {
   const response = await fetch(url);
   if (! response.ok) {
      throw new Error(`Locale HTTP ${ response.status }`);
   }
   setMessages(parseLocaleYaml(await response.text()));
}

export function t(key, params = {}) {
   const message = messages[key];
   if (typeof message !== "string") {
      throw new Error(`Missing translation: ${ key }`);
   }
   return message.replace(/\{(\w+)\}/g, (_, name) => {
      if (! Object.prototype.hasOwnProperty.call(params, name)) {
         throw new Error(`Missing parameter ${ name } for ${ key }`);
      }
      return String(params[name]);
   });
}
