/** An RFC 9110 token: the disposition type, a parameter name or an unquoted value. */
const TOKEN = "[!#$%&'*+.^_`|~0-9A-Za-z-]+";

/** The disposition type at the start of the header, with the white space around it. */
const DISPOSITION_TYPE = new RegExp(`^[ \\t]*(${TOKEN})[ \\t]*`, 'uy');

/**
 * One `; name=value` parameter, the value a token or an RFC 9110 quoted string, with optional
 * white space around the separators.
 */
const PARAMETER = new RegExp(
  `;[ \\t]*(${TOKEN})[ \\t]*=[ \\t]*("(?:[^"\\\\\\r\\n]|\\\\[^\\r\\n])*"|${TOKEN})[ \\t]*`,
  'uy',
);

/** An optional trailing `;`, then the end of the header. */
const END = /;?[ \t]*$/uy;

/** An RFC 8187 extended value: charset, optional language, percent-encoded value. */
const EXTENDED_VALUE =
  /^([A-Za-z0-9!#$%&+^_`{}~-]+)'[A-Za-z0-9-]*'((?:%[0-9A-Fa-f]{2}|[A-Za-z0-9!#$&+.^_`|~-])*)$/u;

/**
 * Decodes the value of `filename*` (RFC 8187), UTF-8 only, the charset that RFC 6266 requires
 * recipients to support.
 *
 * @param {string} value - The token after `filename*=`.
 * @returns {string | undefined} The decoded name, or `undefined` for another charset or an
 * invalid encoding.
 */
function extendedValue(value: string): string | undefined {
  const match = EXTENDED_VALUE.exec(value);
  if (match?.[1]?.toLowerCase() !== 'utf-8' || match[2] === undefined) return undefined;
  try {
    return decodeURIComponent(match[2]);
  } catch {
    return undefined;
  }
}

/**
 * Function attachmentFileNames
 *
 * @description
 * Reads a `Content-Disposition` header (RFC 6266) semantically: the disposition type must be
 * `attachment` (any case), and every file name it gives, `filename` (a token or a quoted string,
 * unescaped) and `filename*` (UTF-8 percent-encoded), is returned decoded. Equivalent
 * serializations read the same; any syntax error, a repeated parameter or an undecodable
 * `filename*` makes the header unreadable.
 *
 * @param {string | null} header - The header, `null` when absent.
 * @returns {readonly string[] | undefined} The decoded file names, empty when the header names
 * none, or `undefined` when it is absent, unreadable or not an attachment.
 */
export function attachmentFileNames(header: string | null): readonly string[] | undefined {
  if (header === null) return undefined;
  DISPOSITION_TYPE.lastIndex = 0;
  const type = DISPOSITION_TYPE.exec(header);
  if (type?.[1]?.toLowerCase() !== 'attachment') return undefined;
  let position = DISPOSITION_TYPE.lastIndex;
  const seen = new Set<string>();
  const names: string[] = [];
  for (;;) {
    END.lastIndex = position;
    if (END.test(header)) return names;
    PARAMETER.lastIndex = position;
    const parameter = PARAMETER.exec(header);
    const name = parameter?.[1]?.toLowerCase();
    const value = parameter?.[2];
    if (name === undefined || value === undefined || seen.has(name)) return undefined;
    seen.add(name);
    position = PARAMETER.lastIndex;
    if (name === 'filename') {
      names.push(value.startsWith('"') ? value.slice(1, -1).replace(/\\(.)/gsu, '$1') : value);
    } else if (name === 'filename*') {
      const decoded = extendedValue(value);
      if (decoded === undefined) return undefined;
      names.push(decoded);
    }
  }
}
