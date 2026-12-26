-- A consumed server-create key outlives the short-lived preparation receipt
-- and the chat. It carries no transcript, fingerprint, or session ID.
CREATE TABLE chat_create_key (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  request_digest text NOT NULL,
  PRIMARY KEY (user_id, request_digest)
);
--> statement-breakpoint
-- Reserve IDs for any server prepares made before this fence was installed.
INSERT INTO chat_create_key (user_id, request_digest)
SELECT user_id, encode(sha256(convert_to(request_id, 'UTF8')), 'hex')
FROM chat_preparation WHERE fingerprint LIKE 'server:%'
ON CONFLICT DO NOTHING;
