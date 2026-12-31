# CS Chain

A retail operations app for a convenience store chain. Cashiers sell products, managers replenish inventory, and administrators compare sales across branches.

This personal fork builds on a team coursework project. Phase 1 moves the active app to a single React client and Express API, with a reproducible PostgreSQL dataset, role-based access and a redesigned storefront interface. The original contributions remain in Git history. Files under `docs/` describe the original coursework.

## What you can try

| Role | Workflow |
| --- | --- |
| Staff | Search by SKU, build a cart, check out and print a receipt at the assigned store |
| Manager | Receive stock, check alerts and review sales for the assigned store |
| Admin | Manage branches, employees and products, compare revenue across stores |

The sample dataset includes 5 stores, 200 SKUs, 30 employees and 180 days of simulated sales. Product illustrations are shared across variants. Orders and stock movements are recorded together in PostgreSQL. Checkout records a sale without processing a payment through an external provider.

## Run locally

Use Node.js 24, npm and a dedicated Supabase PostgreSQL project. Run commands from the repository root in PowerShell.

```powershell
npm.cmd --prefix BE ci
npm.cmd --prefix FE ci
npm.cmd --prefix BE run setup
```

Set `DATABASE_URL` in `BE/.env` to the Session pooler URI on port 5432. Keep generated secrets local. See the [database setup guide](BE/README.md) for connection details, test accounts and schema.

```powershell
npm.cmd --prefix BE run db:setup
npm.cmd --prefix BE start
```

In a second terminal run `npm.cmd --prefix FE run dev`. Open [CS Chain](http://localhost:5173) and sign in with `admin@example.test` and the initial `SEED_ADMIN_PASSWORD` from `BE/.env`. Choose **Change password** in the header to replace it. This signs out all sessions for that account. Changing the seed setting later does not reset an existing password.

## Architecture

- [FE](FE/README.md) uses React, Vite and React Router. It calls the API on `http://localhost:3001/api` by default.
- [BE](BE/README.md) uses Express, bcrypt, JWT and rotating refresh sessions. Application accounts live in `retail.users`.
- [Database](BE/schema.sql) uses the private `retail` schema. Versioned [migrations](BE/db/migrations) extend the base schema.

## Verification

```powershell
npm.cmd --prefix BE run db:status
npm.cmd --prefix BE run db:verify
npm.cmd --prefix FE run lint
npm.cmd --prefix FE run build
```

Both `bad_totals` and `bad_stock` should be zero. For API integration tests, set `TEST_DATABASE_URL` to an empty local PostgreSQL database ending in `_test` and run `npm.cmd --prefix BE test`. The test skips when the variable is absent. See [test instructions](BE/README.md) before running it.
