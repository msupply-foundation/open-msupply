# Procurement test data

[`seed-evaluate.mjs`](./seed-evaluate.mjs) fills a local open mSupply server with fictional tenders at the Evaluate step, in several states, so the step can be tried without planning a tender, inviting suppliers and loading their quotes by hand. It works through the server's API, so it needs no database access and works on SQLite or Postgres.

## Run it

Node 18 or later, no packages. The server must be running, and the user must be able to create tenders in the store.

```sh
OMS_USER=… OMS_PASS=… node scripts/procurement/seed-evaluate.mjs
```

- `OMS_URL` is the server, `http://localhost:8000` by default.
- `OMS_STORE` is the store id. By default it is the user's default store.

Each run adds a new set of tenders named "Seed · …" and prints a link to each one's Evaluate step. It changes and removes nothing.

The store needs four visible stock items and at least one supplier it can invite. It invites up to four; with fewer, the last one invited sends the remaining quotes, so every line still has each kind below. The second currency is the first active one besides the home currency; without one, those quotes are in the home currency.

## What it makes

| Tender                                               | State                                      | For trying                                                                                                        |
| ---------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Seed · Essential medicines, bids to judge            | RFT, responses received, nothing judged    | Judging price blind, the "bid" wording, Show prices becoming the next step                                        |
| Seed · Lab and clinic supplies, evaluation under way | RFQ, in evaluation                         | Line 1 judged with comments and the dearest acceptable quote preferred; line 2 part judged; line 3 ranked by hand |
| Seed · Vaccines, quotes in before the deadline       | Responses received, deadline five days off | The notice that evaluation opens at the deadline, with judging closed until then                                  |
| Seed · Insulin, direct contract                      | Direct contracting, one supplier           | Acceptable as the only decision                                                                                   |
| Seed · Syringes and needles, finalised               | Finalised after judging                    | Everything read only                                                                                              |

Each competitive line has four quotes:

- one as the line asks
- one in another pack size, short of the quantity asked for
- one in the second currency, with less shelf life than the line's supply conditions ask
- one with an expiry date and a long road delivery

A fourth line on the first three tenders has no quotes, so the pager passes over it.
