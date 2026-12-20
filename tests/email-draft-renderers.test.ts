import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  emailDraftSaveMessage,
  emailDraftSendMessage,
} from "../lib/json-render/reply-messages.ts";

test("email draft reply messages encode payload as JSON", () => {
  const save = emailDraftSaveMessage({
    to: "to@example.com",
    cc: "cc@example.com",
    bcc: "bcc@example.com",
    subject: "Subject",
    body: "Line 1\nLine 2",
    accountId: "acct_1",
    threadId: "thread_1",
  });
  const send = emailDraftSendMessage({
    to: "to@example.com",
    cc: null,
    bcc: null,
    subject: "Subject",
    body: "Hello",
    accountId: null,
    threadId: null,
  });

  assert.match(
    save,
    /create_gmail_draft using exactly this JSON:\n\{\n[\s\S]*"threadId": "thread_1"/,
  );
  assert.match(
    send,
    /send_gmail_message using exactly this JSON:\n\{\n[\s\S]*"body": "Hello"/,
  );
});

test("web EmailDraft renderer uses editable compose fields", async () => {
  const source = await readFile(
    "components/json-render/registry.tsx",
    "utf8",
  );

  assert.match(source, /EmailDraft:\s*\(\{\s*props\s*\}\)\s*=>\s*\{/);
  assert.match(source, /const \[to, setTo\] = useState\(props\.to\)/);
  assert.match(source, /const \[subject, setSubject\] = useState\(props\.subject\)/);
  assert.match(source, /<textarea[\s\S]*onChange=\{\(event\) => setBody\(event\.target\.value\)\}/);
  assert.match(source, /Add Cc\/Bcc/);
  assert.match(source, /emailDraftSaveMessage\(draft\)/);
  assert.match(source, /emailDraftSendMessage\(draft\)/);
});

test("mobile EmailDraft renderer uses editable compose fields", async () => {
  const source = await readFile(
    "mobile/components/json-render/registry.tsx",
    "utf8",
  );

  assert.match(source, /EmailDraft:\s*\(\{\s*element\s*\}\)\s*=>\s*\{/);
  assert.match(source, /const \[to, setTo\] = useState\(asString\(element\.props\.to\)\)/);
  assert.match(source, /<TextInput[\s\S]*onChangeText=\{setBody\}/);
  assert.match(source, /Add Cc\/Bcc/);
  assert.match(source, /emailDraftSaveMessage\(draft\)/);
  assert.match(source, /emailDraftSendMessage\(draft\)/);
});
