# Top Human

A polished, responsive proof-of-concept for **tophuman.lol**: one global throne, claimed by paying at least one dollar more than the current Top Human.

## Run locally

```bash
python3 -m http.server 4173
```

Then open [http://localhost:4173](http://localhost:4173).

The claim flow is a front-end demo. Submitted profiles persist in `localStorage`; no payment is taken.

## Product shape

- The top spot centers the person, their place, and a short proof-of-human story.
- A transparent bid and live reign timer create urgency without extra mechanics.
- Former titleholders enter the Hall of Humans.
- A production release would add authentication, image moderation, Stripe Checkout, webhooks, a database, and rate limiting.
