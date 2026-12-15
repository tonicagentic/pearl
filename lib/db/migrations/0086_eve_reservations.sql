-- Reservations for simultaneous turns must see each other. The HTTP driver
-- cannot hold a transaction open over a read-check-insert sequence.
CREATE FUNCTION reserve_pearl_spend(
  uid text, rid text, period_at timestamp, amount integer, ceiling_cents integer,
  label text, ttl_ms integer
) RETURNS boolean LANGUAGE plpgsql VOLATILE SET timezone = 'UTC' AS $$
DECLARE
  spent bigint;
  reserved bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(uid, 157));
  IF EXISTS (SELECT 1 FROM usage_reservation
    WHERE id = rid AND user_id = uid AND expires_at > now()) THEN
    RETURN true;
  END IF;
  SELECT coalesce(sum(cents), 0) INTO reserved FROM usage_reservation
    WHERE user_id = uid AND period_start = period_at AND expires_at > now();
  SELECT ceil(coalesce(sum(CASE WHEN cost_micros > 0 THEN cost_micros
    ELSE cost_cents::bigint * 10000 END), 0) / 10000.0)
    INTO spent FROM usage_event WHERE user_id = uid AND period_start = period_at;
  IF amount < 0 OR spent + reserved + amount > ceiling_cents THEN RETURN false; END IF;
  INSERT INTO usage_reservation (id, user_id, period_start, cents, reason, expires_at)
    VALUES (rid, uid, period_at, amount, label, now() + ttl_ms * interval '1 millisecond')
    ON CONFLICT (id) DO UPDATE SET expires_at = excluded.expires_at,
      cents = excluded.cents, period_start = excluded.period_start
      WHERE usage_reservation.user_id = uid;
  RETURN FOUND;
END;
$$;
