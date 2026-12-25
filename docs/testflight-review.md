# TestFlight review account

Apple's Beta App Review uses one shared Pearl account. Do not put a friend's or tester's email in the demo login.

| | |
| --- | --- |
| Email | `test@tonicagentic.com` |
| Password | `pearl-test` |
| Name | Test |

The account already exists on production. Reviewers **sign in** with the demo login above. First launch also offers guest chat without an account; the review notes still tell Apple to use this shared account so they land on the free plan.

## Why this account

Signed-in users without an Apple or Stripe subscription land on the capped free plan. That is enough to send a chat. `PEARL_TRIAL_ALLOWLIST` is not what unlocks paid features, and it does not authorize App Store sandbox purchases.

To review In-App Purchases against `pearl.diy`, the reviewer’s Pearl **user id** (not their email or Apple ID) must be in production `APPLE_IAP_SANDBOX_USER_IDS` as a **Config** variable (not Secret), then production must be **rebuilt**. Instant redeploys of an old build keep an empty allowlist. The running deployment does not pick up env edits on its own. Keep Apple signature verification; do not turn on `APPLE_IAP_ALLOW_SANDBOX` in Vercel production.

Lookup:

```sql
SELECT id, email_verified FROM "user" WHERE lower(email) = 'test@tonicagentic.com';
```

Keep that id on the comma-separated production list with any other sandbox testers. The review login is `aeebba1b-eedc-4520-86a0-655a2fa2ecc7` as of 2026-12-25. Confirm `email_verified` is true so a fresh App Review sign-in succeeds. After changing `APPLE_IAP_SANDBOX_USER_IDS`, rebuild production and sandbox-purchase Pearl Monthly plus `$10 usage credits` on a release/TestFlight build (not the local StoreKit config or `/api/e2e/apple-iap`) before submitting.

## App Review reply

Give Apple this path on the submitted binary:

1. Sign in with the supplied demo account (`test@tonicagentic.com` / `pearl-test`). Stay on **Sign in**; do not continue as guest. Do not open **Demo profiles**.
2. Open the **menu** (left-edge swipe or the menu button).
3. Tap the **profile avatar** at the bottom (**Settings**).
4. Under **Subscription & usage**, tap **Subscription**.
5. Tap **Upgrade** for **Pearl Monthly** ($29.99). Wait for **Subscription active.** or **Subscribed (Apple)**. Full model selection unlocks after that.
6. Scroll to **Usage credits** and tap **$10 usage credits** (`pearl_usage_10`, $9.99 USD). Credits are an add-on and only appear after Pearl Monthly is active.

If Pearl Monthly was already purchased on this sandbox Apple ID, **Restore purchases** on the same screen is enough. Usage credits never show on the free plan.

## App Store Connect

On the Pearl app (`6834637706`), Beta App Review Information stays:

- Sign-in required
- Demo email `test@tonicagentic.com`
- Demo password `pearl-test`
- Notes tell the reviewer to stay on **Sign in**, then locate purchases as:

  1. Open the **menu** (left-edge swipe or the menu button).
  2. Tap the **profile avatar** at the bottom (**Settings**).
  3. Under **Subscription & usage**, tap **Subscription**.
  4. Tap **Upgrade** / **Subscribe** for **Pearl Monthly**. Wait for **Subscription active.** or **Subscribed (Apple)**.
  5. Scroll to **Usage credits** and tap **$10 usage credits** (`pearl_usage_10`, $9.99 USD). Credits are an add-on and only appear after Pearl Monthly is active.

The password in this file and the password in App Store Connect are the same value. Change them together. Do not rotate it to a personal account.

External testers belong on the **Friends** TestFlight group. That list is separate from this review login.
