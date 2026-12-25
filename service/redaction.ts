// Credential redaction for every text that leaves the service.
// The first rules are ported from Magic Context's shared/redaction.ts (the plugin already applies
// them when it writes its log). The extra rules below them cover forms that pass through it.

// Whole-segment match: the key (or its components when split on common
// separators) must BE one of these words, not merely contain them as a
// substring. Bare substring matching wrongly redacts benign fields like
// `pin_key_files`, `token_budget`, and `injection_budget_tokens`.
const SECRET_WORDS = [
    "key",
    "token",
    "secret",
    "password",
    "auth",
    "authorization",
    "bearer",
    "credential",
];
const SECRET_SEGMENT_PATTERN = new RegExp(
    `^(?:${SECRET_WORDS.map((w) => `${w}s?`).join("|")})$`,
    "i",
);
const TRAILING_DESCRIPTORS = new Set(["id", "ids", "value", "values", "header", "headers"]);

function redactionTypeForKey(key: string): string {
    const normalized = key
        // A key inside JSON-encoded text ends in the backslash of its escaped quote.
        .replace(/\\/g, "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_.-]+/g, "_");
    const suffix = normalized.split(".").filter(Boolean).at(-1) ?? normalized;
    return suffix || "secret";
}

// A bare number / boolean / null is never a secret — an API key, bearer token,
// password, or credential is always a high-entropy string. So when a key-based
// pattern (the `name=value` / `"name":"value"` forms below) matches purely on
// the KEY containing a word like "token", but the VALUE is numeric/boolean, it's
// a count or flag, not a secret. These must stay readable in logs:
// `tokens.input=45000`, `hasUsageTokens=true`, `max_tokens=4096` are diagnostics,
// not credentials. (High-entropy secret VALUES are still caught by the
// value-shaped patterns above — bearer, JWT, AKIA, gh*_, etc. — independent of
// the key name, so relaxing the key-based match for scalars loses no coverage.)
// Diagnostic placeholders a log writes where a measurement is missing
// (`proxy_tokens=unavailable`). A fixed set, so a real secret that happens to
// be a plain word is still redacted.
const NON_SECRET_PLACEHOLDERS = new Set([
    "true",
    "false",
    "null",
    "undefined",
    "unavailable",
    "unknown",
    "none",
]);

function isNonSecretScalarValue(value: string): boolean {
    const v = value.trim();
    if (NON_SECRET_PLACEHOLDERS.has(v)) return true;
    // Integer or decimal, optional sign/exponent — token counts, ports, sizes —
    // optionally followed by a duration/size unit (`tokenAccounting=0.4ms`,
    // `12s`, `3kb`, `50%`).
    return /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:ns|us|µs|ms|s|m|min|h|b|kb|mb|gb|kib|mib|gib|%)?$/i.test(
        v,
    );
}

// Structural delimiters that end a `key=value` value in prose: `count=41555;`,
// `(chunkTokens=12000)`, `[x=1]`, `a=1, b=2`. They are not part of the value, so
// they are left in place and excluded from the scalar check. A trailing backslash
// belongs to the escaped quote that follows the value in JSON-encoded text.
// A loop from the end: the expression `[…]+$` takes quadratic time on a long run
// of these characters that something else follows.
const trailingDelimiters = (value: string): string => {
    let start = value.length;
    while (start > 0 && ";,)]\\".includes(value[start - 1]!)) start -= 1;
    return value.slice(start);
};

const SECRET_QUALIFIERS = new Set([
    "api",
    "access",
    "private",
    "client",
    "auth",
    "authorization",
    "secret",
    "bearer",
    "session",
    "refresh",
    "service",
    "x",
    "openai",
    "anthropic",
    "google",
    "github",
    "huggingface",
    "aws",
    "azure",
    // OpenID Connect `id_token`.
    "id",
]);

/**
 * Words that name a secret on their own. `key` and `token` need a qualifier
 * (`api_key`, `access_token`) because `max_tokens` or `cache_key` are not
 * secrets, but `db_password`, `secret_value` or `aws_credentials` are secrets
 * whatever comes before them.
 */
const UNQUALIFIED_SECRET_SEGMENT_PATTERN =
    /^(?:password|secret|credential|bearer|authorization)s?$/;

export function isSecretKey(key: string): boolean {
    const segments = key
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .split(/[._-]+/)
        .filter(Boolean);
    if (segments.length === 0) return false;

    if (segments.length === 1) {
        const first = segments[0];
        return Boolean(first && SECRET_SEGMENT_PATTERN.test(first));
    }

    for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (!seg || !SECRET_SEGMENT_PATTERN.test(seg)) continue;

        let trailingOk = true;
        for (let j = i + 1; j < segments.length; j++) {
            const tail = segments[j];
            if (!tail) continue;
            if (TRAILING_DESCRIPTORS.has(tail)) continue;
            if (SECRET_SEGMENT_PATTERN.test(tail)) continue;
            trailingOk = false;
            break;
        }
        if (!trailingOk) continue;
        if (UNQUALIFIED_SECRET_SEGMENT_PATTERN.test(seg)) return true;

        for (let k = i - 1; k >= 0; k--) {
            const lead = segments[k];
            if (lead && SECRET_QUALIFIERS.has(lead)) return true;
        }
    }
    return false;
}

type SecretTextPattern = {
    pattern: RegExp;
    replacement: string | ((match: string, ...groups: string[]) => string);
};

// A value an earlier rule or pass already replaced: `<…REDACTED…>` with no bracket inside.
// Plain string checks, because an expression for this takes quadratic time on many such words.
function isRedactionPlaceholder(value: string): boolean {
    const v = value.trim();
    return v.startsWith("<") && v.indexOf("<", 1) === -1 && v.indexOf(">") === v.length - 1 && v.includes("REDACTED");
}

// A quoted value on one line. A backslash escape does not end it, and a missing
// closing quote (a cut-off log line) extends it to the end of the line. The second
// form is the same value inside JSON-encoded text, where its quotes are `\"` and a
// quote within it is `\\\"`; a bare `"` there ends the enclosing string.
const QUOTED_VALUE_SOURCES = [
    String.raw`(?<open>["'])(?<value>(?:\\[^\r\n]?|(?!\k<open>)[^\\\r\n])*)(?<close>\k<open>?)`,
    String.raw`(?<open>\\")(?<value>(?:\\{4}|\\{3}"|\\(?!")|[^"\\\r\n])*)(?<close>(?:\\")?)`,
];

/**
 * Builds the rules for `prefixSource` (which must capture `key`) before a quoted
 * value. Prefixes find the secret word with a lookahead and take the key in one
 * piece, so a long run of key characters is scanned once.
 */
function quotedValuePatterns(
    prefixSource: string,
    typeFor: (key: string, separator: string | undefined) => string | null,
): SecretTextPattern[] {
    return QUOTED_VALUE_SOURCES.map((valueSource) => ({
        pattern: new RegExp(`(?<prefix>${prefixSource})${valueSource}`, "gi"),
        replacement: (full: string, ...args: unknown[]) => {
            const { prefix, key, separator, open, value, close } = args.at(-1) as Record<
                "prefix" | "key" | "open" | "value" | "close",
                string
            > & {
                // Only the unquoted-key prefix captures its separator.
                separator?: string;
            };
            const type = typeFor(key, separator);
            if (
                type === null ||
                value.trim() === "" ||
                isNonSecretScalarValue(value) ||
                // Keep the label an earlier rule or pass gave. A quoted key always
                // sets its own label, which is the same on every pass.
                (separator !== undefined && isRedactionPlaceholder(value))
            ) {
                return full;
            }
            return `${prefix}${open}<REDACTED:${type}>${close}`;
        },
    }));
}

// Like the unquoted `key=value` rule, any key that contains a secret word counts,
// so secrets under unlisted names are caught. Two shapes are not credentials: a
// bare `key: "x"` (`Unknown key: "embedding"`) and `pwd="/some/dir"`, the working
// directory. The unquoted rules keep both too.
function quotedCredentialType(key: string, separator: string | undefined): string | null {
    if (separator === "=") return /^(?:.*[_.-])?pwd$/i.test(key) ? null : redactionTypeForKey(key);
    return /^keys?$/i.test(key) ? null : "credential";
}

// Words after "bearer" in prose ("Bearer authentication failed"). A token has a
// digit, mixed case or a longer run of letters.
const BEARER_PROSE = /^(?:[A-Z]?[a-z]{1,14}|[A-Z]{1,14})(?:[-_/.](?:[A-Z]?[a-z]{1,14})?)*$/;

const SECRET_TEXT_PATTERNS: SecretTextPattern[] = [
    {
        pattern: /\bsk-ant-(?:api03-)?[A-Za-z0-9_-]{32,}/g,
        replacement: "<ANTHROPIC_API_KEY_REDACTED>",
    },
    {
        pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{12,}/g,
        replacement: "<OPENAI_API_KEY_REDACTED>",
    },
    {
        pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
        replacement: "<GITHUB_PAT_REDACTED>",
    },
    {
        pattern: /\b(?:gh[opsu]|ghr)_[A-Za-z0-9_-]{30,}/g,
        replacement: "<GITHUB_TOKEN_REDACTED>",
    },
    {
        pattern: /\bhf_[A-Za-z0-9]{30,}/g,
        replacement: "<HUGGINGFACE_TOKEN_REDACTED>",
    },
    {
        pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
        replacement: "<AWS_ACCESS_KEY_ID_REDACTED>",
    },
    {
        pattern: /\bxox[abprsuvc]-[A-Za-z0-9-]{10,}/g,
        replacement: "<SLACK_TOKEN_REDACTED>",
    },
    {
        pattern: /\bAIza[A-Za-z0-9_-]{35}\b/g,
        replacement: "<GOOGLE_API_KEY_REDACTED>",
    },
    {
        pattern: /\b(Authorization\s*:\s*Bearer\s+)([A-Za-z0-9._~+/=-]{8,})/gi,
        replacement: (_full: string, prefix: string) => `${prefix}<REDACTED:bearer>`,
    },
    {
        // Other Authorization schemes carry credentials too; Basic is just
        // base64 of user:password.
        pattern:
            /\b((?:Proxy-)?Authorization\s*:\s*(?:Basic|Digest|Token|Negotiate|NTLM)\s+)([A-Za-z0-9._~+/=-]{4,})/gi,
        replacement: (_full: string, prefix: string) => `${prefix}<REDACTED:authorization>`,
    },
    {
        // Digest credentials are a comma-separated `name=value` list.
        pattern:
            /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]*authorization\s*=\s*)Digest[ \t]+[\w-]+=(?:\\?"[^"\\\r\n]*\\?"|[^\s,"'\\]+)(?:[ \t]*,[ \t]*[\w-]+=(?:\\?"[^"\\\r\n]*\\?"|[^\s,"'\\]+))*/gi,
        replacement: (_full: string, prefix: string) => `${prefix}<REDACTED:authorization>`,
    },
    {
        // `authorization=Bearer <token>`: the scheme and its credential are one
        // value. A following `name=value` pair is a separate field, but `=` before a
        // delimiter or a closing quote is Base64 padding.
        pattern:
            /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]*authorization\s*=\s*)(?:Bearer|Basic|Digest|Token|Negotiate|NTLM)[ \t]+(?![A-Za-z_][\w.-]*=(?:[^\s=.;,)\]}"'<>\\]|["'][^\s.;,)\]}]))([^\s'"`<>\\]+)/gi,
        replacement: (_full: string, prefix: string, value: string) =>
            `${prefix}<REDACTED:authorization>${trailingDelimiters(value)}`,
    },
    {
        // A bearer token without the `Authorization:` prefix. Challenge parameters
        // (`Bearer resource_metadata="..."`) and `name=value` fields are not tokens.
        pattern:
            /\b((?:[Bb]earer|BEARER)[ \t]+)(?![A-Za-z_]+=\w|[a-z]+(?:_[a-z]+)*="[^"\s,\]}])([A-Za-z0-9._~+/-]{6,}=*)/g,
        replacement: (full: string, prefix: string, value: string) =>
            BEARER_PROSE.test(value) || isNonSecretScalarValue(value)
                ? full
                : `${prefix}<REDACTED:bearer>`,
    },
    {
        // API-key style headers (`x-api-key: ...`), which the `name=value`
        // pattern below does not reach because of the colon separator.
        pattern:
            /\b((?:x-)?(?:api-?key|api-?token|auth-?token|access-?token)\s*:\s*)([^\s'"`,;<>]{6,})/gi,
        replacement: (full: string, prefix: string, value: string) =>
            isNonSecretScalarValue(value) ? full : `${prefix}<REDACTED:api_key>`,
    },
    {
        // Unquoted diagnostic prose also uses colon-delimited credentials.
        pattern:
            /\b((?:api[_-]?key|client[_-]?secret|access[_-]?token|token|secret|password|passwd|pwd)\s*:\s*)([^\s'"`,;<>]{6,})/gi,
        replacement: (full: string, prefix: string, value: string) =>
            isNonSecretScalarValue(value) ? full : `${prefix}<REDACTED:credential>`,
    },
    {
        // Credentials embedded in a URL: scheme://user:password@host.
        pattern: /\b([a-z][a-z0-9+.-]{0,63}:\/\/[^\s/:@]+:)([^\s/@]+)(@)/gi,
        replacement: (_full: string, prefix: string, _password: string, at: string) =>
            `${prefix}<REDACTED:password>${at}`,
    },
    {
        // Tries only the first `eyJ` of each run of token characters: the lookahead and
        // back-reference keep it from going on to the later ones, which end at the same
        // place. So a long run of `eyJ-` is read once.
        pattern: /(?<![A-Za-z0-9_-])(?=([A-Za-z0-9_-]*?\beyJ))\1[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
        replacement: (_full: string, head: string) => `${head.slice(0, -3)}<JWT_REDACTED>`,
    },
    {
        // A quoted value that spans lines, such as a PEM key. Its closing quote is
        // followed by space, punctuation or the end; a quote followed by anything
        // else opens a string on a later line, so the value was cut off and the next
        // rules handle it. The end is checked first, so a long value is scanned once.
        pattern:
            /(["'])(?=[^"']*(?:key|token|secret|password|auth|bearer|credential))([^"']*)\1(\s*:\s*)(["'])(?=[^"'\r\n]*[\r\n])(?=(?:\\[\s\S]|[^"'\\])*\4(?:[\s,;.!?)}\]]|$))((?:\\[\s\S]|[^"'\\])*)\4/gi,
        replacement: (
            full: string,
            quote: string,
            key: string,
            separator: string,
            valueQuote: string,
            value: string,
        ) =>
            isNonSecretScalarValue(value)
                ? full
                : `${quote}${key}${quote}${separator}${valueQuote}<REDACTED:${redactionTypeForKey(key)}>${valueQuote}`,
    },
    // A numeric/boolean value matched only because the KEY contains a secret word
    // (e.g. "max_tokens": "4096") is a count, not a secret.
    ...quotedValuePatterns(
        String.raw`(?<keyQuote>["'])(?=[^"']*(?:key|token|secret|password|auth|bearer|credential))(?<key>[^"']*)\k<keyQuote>\s*:\s*`,
        (key) => redactionTypeForKey(key),
    ),
    ...quotedValuePatterns(
        String.raw`(?=[A-Za-z0-9_])(?<![A-Za-z0-9_][.-]*)(?=[A-Za-z0-9_.-]*(?:key|token|secret|password|passwd|pwd|auth|bearer|credential))(?<key>[A-Za-z0-9_][A-Za-z0-9_.-]*)\s*(?<separator>[:=])\s*`,
        quotedCredentialType,
    ),
    {
        // A JSON object value (`tokens={"input":1}`, `{}`) is structure, not one
        // secret: the quoted-pair rule above already redacts any secret field
        // inside it, so the object is left intact. Only `{"` and `{}` count as an
        // object; any other brace-led value (`password={hunter2}`) is redacted.
        pattern:
            /(?=[A-Za-z0-9_])(?<![A-Za-z0-9_][.-]*)(?=[A-Za-z0-9_.-]*(?:key|token|secret|password|auth|bearer|credential))([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*=\s*(?!\{\s*["}]|\\")([^\s'"`]+)/gi,
        replacement: (full: string, key: string, value: string) => {
            const delimiters = trailingDelimiters(value);
            const core = value.slice(0, value.length - delimiters.length);
            // tokens.input=45000 / hasUsageTokens=true are diagnostics, not
            // secrets — keep them readable. Real secret values are still caught
            // by the value-shaped patterns above.
            if (core === "" || isNonSecretScalarValue(core)) return full;
            return `${key}=<REDACTED:${redactionTypeForKey(key)}>${delimiters}`;
        },
    },
];

// Forms that pass through the rules above. A missed credential costs more than a hidden word,
// so these rules prefer to hide.
const PEM_BLOCK = /-----BEGIN [A-Z0-9 ]{0,40}-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,40}-----|$)/g;

// `passphrase`, `passwd` and `pass` as a name of its own, before `=`, `:` or as a quoted JSON key.
// Magic Context writes `pass=defer` and `pass=priced` about its own passes.
const PASS_PREFIX = String.raw`(?<key>passphrase|passwd|(?<![A-Za-z0-9])pass)(?:\\?["'][ \t]*:|[ \t]*=(?![=>])|[ \t]*:(?!:))(?![ \t]*\\?["']?(?:<REDACTED|(?:defer|priced)(?![^\s"',;<>.)\]}\\])))[ \t]*`;

// It also writes prose and fields after "pass:", such as "two-pass: editor accepted" and
// "rust pass: decision=defer". There a plain word or a `name=value` field stays.
const PASS_COLON = /^pass[ \t]*:/i;
const NAMED_FIELD = /^[A-Za-z_][\w.]*=(?!=*$)/;
// The start of a JSON value: the quoted text inside it is checked on its own.
const ONLY_OPENERS = /^[[{]+$/;

/** A plain word of prose or a `name=value` field. A loop, so that a long run of marks costs linear time. */
const isPassProse = (value: string): boolean => {
    let end = value.length;
    while (end > 0 && ".:!?".includes(value[end - 1]!)) end -= 1;
    return NAMED_FIELD.test(value) || BEARER_PROSE.test(value.slice(0, end));
};

const EXTRA_PATTERNS: SecretTextPattern[] = [
    ...quotedValuePatterns(PASS_PREFIX, () => "password"),
    {
        pattern: new RegExp(`(${PASS_PREFIX})([^\\s"'\`,;<>\\\\]+)`, "gi"),
        replacement: (full: string, prefix: string, _key: string, value: string) => {
            const delimiters = trailingDelimiters(value);
            const core = value.slice(0, value.length - delimiters.length);
            const readable = core === "" || ONLY_OPENERS.test(core) || isNonSecretScalarValue(core) || (PASS_COLON.test(prefix) && isPassProse(core));
            return readable ? full : `${prefix}<REDACTED:password>${delimiters}`;
        },
    },
    {
        // The whole value of a Cookie or Set-Cookie header or field.
        pattern: /\b((?:set-)?cookie["']?[ \t]*[:=])(?![ \t]*["']?<REDACTED)([ \t]*["']?)[^"'\r\n]+/gi,
        replacement: (_full: string, prefix: string, quote: string) => `${prefix}${quote}<REDACTED:cookie>`,
    },
    {
        // `curl -u user:password`.
        pattern: /((?:^|\s)(?:-u|--user)(?:[ \t]*=[ \t]*|[ \t]+)?["']?[^\s"':]{1,128}:)(?!<REDACTED)[^\s"']+/g,
        replacement: (_full: string, prefix: string) => `${prefix}<REDACTED:password>`,
    },
    {
        // A token given as the URL user, without a password.
        pattern: /\b([a-z][a-z0-9+.-]{0,63}:\/\/)(?!<REDACTED)[^\s/?#@:<>]+@/gi,
        replacement: (_full: string, prefix: string) => `${prefix}<REDACTED_USERINFO>@`,
    },
    {
        pattern: /([?&][A-Za-z0-9_.~%[\]-]{1,64}=)[^&#\s"'<>\\`]+/g,
        replacement: (_full: string, prefix: string) => `${prefix}<REDACTED:query>`,
    },
    {
        // A URL fragment. It starts at the `#` and looks back for the URL, which ends at an
        // earlier `#`. Looking forward from every `://` reads up to 2,048 characters from each.
        pattern: /#(?<=\b[a-z][a-z0-9+.-]{0,63}:\/\/(?:[^\s"'<>#]|<REDACTED:[^<>\s]{0,64}>){0,2048}#)(?!<REDACTED)[^\s"'<>]+/gi,
        replacement: "#<REDACTED:fragment>",
    },
    {
        // Environment-style assignments such as DB_PASS=.
        pattern:
            /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]*_(?:PASS|PASSWD|PWD|KEY|TOKEN|SECRET)["']?[ \t]*[:=])(?![ \t]*["']?<REDACTED)([ \t]*["']?)([^\s"',;<>]+)/gi,
        replacement: (full: string, prefix: string, quote: string, value: string) => {
            const delimiters = trailingDelimiters(value);
            const core = value.slice(0, value.length - delimiters.length);
            return core === "" || isNonSecretScalarValue(core) ? full : `${prefix}${quote}<REDACTED:credential>${delimiters}`;
        },
    },
];

// A long string without a label that mixes upper case, lower case and digits. Magic Context and
// OpenCode IDs and hyphenated slugs are not credentials.
const LONG_STRING = /[A-Za-z0-9_+-]{32,}/g;
const KNOWN_ID = /^(?:ses|msg|prt|toolu|call|evt)_/;

const hideLongString = (value: string): string =>
    KNOWN_ID.test(value) || value.split("-").length > 3 || !/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/[0-9]/.test(value)
        ? value
        : "<REDACTED:long-string>";

const applyPatterns = (value: string, patterns: SecretTextPattern[]): string =>
    patterns.reduce(
        (text, { pattern, replacement }) =>
            typeof replacement === "string"
                ? text.replace(pattern, replacement)
                : text.replace(pattern, replacement as (match: string, ...groups: string[]) => string),
        value,
    );

export function redactSecretText(value: string): string {
    const withoutBlocks = value.replace(PEM_BLOCK, "<REDACTED:pem>");
    return applyPatterns(applyPatterns(withoutBlocks, SECRET_TEXT_PATTERNS), EXTRA_PATTERNS).replace(LONG_STRING, hideLongString);
}
