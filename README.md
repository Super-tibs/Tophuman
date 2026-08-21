# Top Human

A polished, responsive proof-of-concept for **tophuman.lol**: one global throne, claimed by paying at least one currency unit more than the current Top Human.

## Run locally

```bash
npm install
npm start
```

Then open [http://localhost:4173](http://localhost:4173).

The local server fetches public website metadata safely, serves the frontend, and stores verified paid profiles in SQLite. Without Razorpay keys, checkout is disabled so unpaid or fake profiles cannot enter the shared leaderboard.

## Database

The app creates `.data/tophuman.db` automatically using Node's built-in SQLite support. The database starts empty—there are no seeded humans.

- `payment_orders` stores the immutable Razorpay order, submitted profile snapshot, amount, currency, status, and payment identifiers.
- `humans` stores only profiles tied to a captured payment.
- Payment IDs and order IDs are unique, making fulfillment idempotent.
- The public `GET /api/leaderboard` endpoint returns the ranked paid humans.

SQLite is appropriate for the first single-server launch. Before deploying across multiple application instances, migrate the same schema to managed Postgres.

## Enable payments

Create a Razorpay account, generate Test Mode API keys, and start the app with them:

```bash
RAZORPAY_KEY_ID=rzp_test_... \
RAZORPAY_KEY_SECRET=... \
RAZORPAY_WEBHOOK_SECRET=... \
PAYMENT_CURRENCY=INR \
npm start
```

`npm start` loads `.env` automatically. The server creates an immutable Razorpay Order through `POST /api/create-order` and stores its profile snapshot in SQLite. The browser then opens Razorpay Standard Checkout. UPI/card details never touch this app. After checkout, `POST /api/verify-payment` verifies the HMAC signature, confirms that the payment is captured, and commits the paid human and order status together in a database transaction.

Before production, configure a signed `payment.captured` webhook to `/api/razorpay/webhook` as the authoritative global leaderboard update. The browser callback is useful UX, but webhooks are required for reliable fulfillment and idempotency. Move the SQLite schema to managed Postgres when you deploy multiple app instances.

## Product shape

- The top spot centers the person, their place, and a short proof-of-human story.
- A transparent bid and live reign timer create urgency without extra mechanics.
- Former titleholders enter the Hall of Humans.
- A single identity field accepts personal websites, X, Instagram, LinkedIn, `@handles`, or plain names.
- Personal website metadata can prefill the name, optional description, optional location, image, and favicon.
- Social profiles and websites become clickable links in the leaderboard.
- A production release would add authentication, image moderation, rate limiting, backups, and a managed database when horizontal scaling is needed.
