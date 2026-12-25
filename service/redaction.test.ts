import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isSecretKey, redactSecretText } from './redaction.js';

// Synthetic values only. None of them is a credential.
const SHORT = 'Zq9fK2mXv7';
const LONG = 'Zq9fK2mXv7Lp4TrB8nWc3HsD6yGj1aQe';

const hidden = (line: string, secret: string): void => {
  const result = redactSecretText(line);
  assert.equal(result.includes(secret), false, `still shows in: ${result}`);
  assert.match(result, /REDACTED/);
  assert.equal(redactSecretText(result), result, 'a second pass changes the text again');
};

describe('credential redaction', () => {
  for (const [name, line] of [
    ['an Authorization bearer header', `request failed Authorization: Bearer ${SHORT}`],
    ['a basic Authorization header', `Authorization: Basic ${SHORT}`],
    ['an api_key assignment', `config api_key=${SHORT}`],
    ['a JSON apiKey', `body {"apiKey":"${SHORT}"}`],
    ['a password in a URL', `GET https://user:${SHORT}@example.invalid/v1`],
    ['a token as URL user', `GET https://${SHORT}@example.invalid/v1`],
    ['a ?key= query value', `GET https://example.invalid/v1?key=${SHORT}`],
    ['a ?sig= query value', `GET https://example.invalid/v1?sig=${SHORT}`],
    ['any other query value', `GET https://example.invalid/v1?page=2&x=${SHORT}`],
    ['a query value in a path without a host', `GET /v1/items?sig=${SHORT}`],
    ['a URL fragment', `open https://example.invalid/app#${SHORT}`],
    ['a token in a URL path', `POST https://example.invalid/hooks/${LONG}`],
    ['a Cookie header', `Cookie: sid=${SHORT}; theme=dark`],
    ['a Set-Cookie header', `set-cookie: sid=${SHORT}; Path=/`],
    ['a JSON cookie field', `headers {"cookie":"sid=${SHORT}"}`],
    ['a PEM block', `-----BEGIN PRIVATE KEY-----\n${SHORT}\n-----END PRIVATE KEY-----`],
    ['a cut-off PEM block', `-----BEGIN RSA PRIVATE KEY----- ${SHORT}`],
    ['a bare token in prose', `provider rejected credential ${LONG} with 401`],
    ['a curl -u pair', `$ curl -u admin:${SHORT} https://example.invalid`],
    ['a quoted --user pair', `$ curl --user "admin:${SHORT}" https://example.invalid`],
    ['a DB_PASS assignment', `env DB_PASS=${SHORT}`],
    ['a _PWD assignment', `env SMTP_PWD="${SHORT}"`],
    ['a _KEY assignment', `env SIGNING_KEY=${SHORT}`],
    ['a _TOKEN field with a colon', `{"npm_token": "${SHORT}"}`],
    ['a _SECRET assignment', `HOOK_SECRET: ${SHORT}`],
    ['a passphrase= assignment', `key locked passphrase=${SHORT}`],
    ['a passphrase: field', `key locked passphrase: ${SHORT}`],
    ['an upper-case _PASSPHRASE assignment', `env GPG_PASSPHRASE=${SHORT}`],
    ['a quoted passphrase of several words', `passphrase="orange ${SHORT} lamp"`],
    ['a quoted passphrase after a colon', `passphrase: 'orange ${SHORT} lamp'`],
    ['a JSON passphrase field', `auth {"passphrase":"orange ${SHORT} lamp"}`],
    ['a JSON passphrase field inside a JSON string', `body "{\\"passphrase\\":\\"${SHORT}\\"}"`],
    ['a pass: field without quotes', `smtp login user: a pass: ${SHORT}`],
    ['a quoted pass after a colon', `pass: "orange ${SHORT} lamp"`],
    ['a pass: value that ends in base64 padding', `pass: ${SHORT}==`],
    ['a passwd= assignment', `login failed user=a passwd=${SHORT}`],
    ['a pass= assignment', `dsn host=db pass=${SHORT} port=5432`],
    ['a --pass= option', `$ tool --pass=${SHORT}`],
    ['a quoted pass value with a space', `smtp pass="mail ${SHORT}"`],
    ['a cut-off quoted passwd value', `passwd='${SHORT}`],
    ['a JSON pass field', `auth {"pass":"${SHORT}"}`],
    ['a JSON passwd field', `auth {"passwd": "${SHORT}"}`],
    ['a JSON pass field inside a JSON string', `body "{\\"pass\\":\\"${SHORT}\\"}"`],
  ] as const) {
    test(`hides ${name}`, () => hidden(line, line.includes(LONG) ? LONG : SHORT));
  }

  test('keeps the identifiers and counts that the log view needs', () => {
    const lines = [
      'transform session ses_Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z pass',
      'message msg_Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z tagged',
      'tool call_Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z done, toolu_01Ab3dEf6hIj9kLm2nOp5qRs8t',
      'commit 52896d67f3a544f1a46d38d838a661225322a10c',
      'project git:2f9c1b7e4a6d8c0e2f9c1b7e4a6d8c0e2f9c1b7e',
      'model claude-sonnet-5-6 of provider anthropic',
      'slug My-Long-Branch-Name-With-Numbers-2026-v2',
      'usage input_tokens=45000 max_tokens=4096 cache.read=1200 cache_write=0 hasUsageTokens=true',
      'context 41.5% (chunkTokens=12000); primary_key=12',
      'file /tmp/opencode2/magic-context/magic-context.log',
      'GET https://example.invalid/v1/models returned 200',
    ];
    for (const line of lines) assert.equal(redactSecretText(line), line);
  });

  test('keeps the pass of a Magic Context line, and words that only contain pass', () => {
    for (const line of [
      'removed by reduction this pass; pass=defer',
      'prefix trim: boundary 12; pass=priced; no in-pass trim applied',
      '{"pass":"defer"}',
      'degraded pass=2 passes=3 if (pass == 0)',
      'compass=north bypass=manual surpass=all',
      'rust pass: sessionId=ses_abc first pass: the baseline',
    ]) assert.equal(redactSecretText(line), line);
  });

  test('hides every word of a quoted passphrase, and a short value after a colon', () => {
    for (const [line, expected] of [
      ['passphrase="orange river lamp"', 'passphrase="<REDACTED:password>"'],
      ['{"passphrase": "orange river lamp"}', '{"passphrase": "<REDACTED:password>"}'],
      ['passphrase: "orange river lamp" rejected', 'passphrase: "<REDACTED:password>" rejected'],
      ['passphrase: lamp', 'passphrase: <REDACTED:password>'],
      ['passwd: Zq9f', 'passwd: <REDACTED:password>'],
    ] as const) assert.equal(redactSecretText(line), expected);
  });

  test('keeps the prose and fields that follow "pass:", numbers, and the working directory', () => {
    for (const line of [
      'historian two-pass: running editor on draft',
      'historian two-pass: editor accepted',
      'during this pass: Stripping signed thinking',
      'rust pass: decision=defer reason=none messages=12',
      'until next priced pass: floor=4 reason=window',
      'pass: defer',
      'pass: priced;',
      'pass: 2 passphrase: 0 passwd=5',
      'pwd=/some/dir and pwd="/some/dir"',
    ]) assert.equal(redactSecretText(line), line);
  });

  // These still show. A change that hides one of them must move it to the list above.
  test('documents the cases that still show', () => {
    for (const [line, secret] of [
      [`rejected ${SHORT} with 401`, SHORT],
      ['rejected 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b with 401', '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b'],
      ['the password is hunter2', 'hunter2'],
      // Magic Context writes prose after "pass:", so a plain word there stays.
      ['pass: hunter', 'hunter'],
      ['passphrase: orange river', 'river'],
      ['secret wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'],
    ] as const) {
      assert.equal(redactSecretText(line).includes(secret), true, line);
    }
  });

  test('knows which configuration keys name a secret', () => {
    for (const key of ['api_key', 'apiKey', 'client_secret', 'password', 'access_token', 'authorization', 'key']) {
      assert.equal(isSecretKey(key), true, key);
    }
    for (const key of ['max_tokens', 'execute_threshold_tokens', 'token_budget', 'pin_key_files', 'model', 'endpoint']) {
      assert.equal(isSecretKey(key), false, key);
    }
  });
});

describe('redaction time on long input', () => {
  const KIB = 1024;
  const fill = (unit: string, size: number): string => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  // The service redacts on its only thread, so a slow rule holds every request. Linear rules take
  // some ten milliseconds here. The limits leave room for a slow machine and still fail on a rule
  // whose time grows with the square of the input.
  const timed = (text: string, limit: number): void => {
    const started = performance.now();
    redactSecretText(text);
    const milliseconds = Math.round(performance.now() - started);
    assert.ok(milliseconds < limit, `${milliseconds} ms for ${text.length} characters, limit ${limit} ms`);
  };

  for (const [name, text, limit] of [
    ['closing brackets inside a password= value', `password=a${fill(')', 128 * KIB)}x`, 2_000],
    ['closing brackets inside an SMTP_PWD= value', `SMTP_PWD=a${fill(')', 128 * KIB)}x`, 2_000],
    ['semicolons inside an authorization=Bearer value', `authorization=Bearer ${fill(';', 128 * KIB)}x`, 2_000],
    ['eyJ again and again without a dot', fill('eyJ-', 128 * KIB), 2_000],
    ['a quoted value full of the word REDACTED', `token="<${fill('REDACTED', 384 * KIB)}x`, 2_000],
    // This one scans at most 2,048 characters from each start, so it needs the full size to show.
    ['URL starts without a fragment', fill('x://', 512 * KIB), 500],
  ] as const) {
    test(`stays quick with ${name}`, () => timed(text, limit));
  }

  test('finds the same tokens and fragments as before', () => {
    for (const [line, expected] of [
      ['jwt eyJhbGci.eyJzdWIi.c2ln end', 'jwt <JWT_REDACTED> end'],
      ['a.eyJa.b.c.d', 'a.<JWT_REDACTED>.d'],
      ['x-eyJa.b.c-eyJd.e.f', 'x-<JWT_REDACTED>.e.f'],
      ['eyJ-eyJ-a.b.c', '<JWT_REDACTED>'],
      ['xeyJa.b.c and x_eyJa.b.c', 'xeyJa.b.c and x_eyJa.b.c'],
      ['eyJ.b.c then eyJa..c', 'eyJ.b.c then eyJa..c'],
      ['see https://example.invalid/a#part#two now', 'see https://example.invalid/a#<REDACTED:fragment> now'],
      ['a#b then x://h#f', 'a#b then x://h#<REDACTED:fragment>'],
      ['c# is not a fragment: see x://h then #f', 'c# is not a fragment: see x://h then #f'],
      [`x://${'a'.repeat(2_048)}#frag`, `x://${'a'.repeat(2_048)}#<REDACTED:fragment>`],
      [`x://${'/'.repeat(2_049)}#f`, `x://${'/'.repeat(2_049)}#f`],
    ] as const) assert.equal(redactSecretText(line), expected, line.slice(0, 60));
  });
});
