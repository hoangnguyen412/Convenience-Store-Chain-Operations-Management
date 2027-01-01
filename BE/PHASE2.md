# Phase 2 retail operations

Run `npm.cmd --prefix BE run db:migrate` once on an existing installation. A new installation uses `db:setup`. Restart the API and frontend. The **Menu** in the header groups the new pages by workflow. Open the [local Swagger UI](http://localhost:3001/docs/) and authorize with the access token returned by the login endpoint.

| Workflow | Where to start |
| --- | --- |
| Staff access | Create an employee, then open Accounts to issue a temporary password |
| Catalog | Add brands, edit units and barcodes, upload photos, import Excel or CSV, and link packs to loose inventory |
| Receiving | Create a supplier and price offer, submit a purchase order, approve it, and receive accepted stock into lots |
| Warehouse | Set branch stock policies, review expiration, transfer stock, and approve counts |
| Register | Open a cash shift, scan or search, take payment, print the receipt, and close with the counted cash |
| Returns | Locate an order, request a partial or full return, and review it as a manager or admin |
| Customers | Register a phone number and enter it at checkout to apply member benefits or redeem points |
| Oversight | Review audit events and mark branch alerts as read |

Customer display opens in a second tab on the same browser profile and origin. It renders checkout data broadcast by the POS. Notifications refresh every 10 seconds. Print dialogs support saving receipts and purchase documents as PDF.

## Optional services

- Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `BE/.env` for product images. The API uses the public product-only bucket `retail-products` and compresses uploads to WebP. Without the keys it uses PostgreSQL for product images.
- Set `BANK_BIN` and `BANK_ACCOUNT` to display a bank transfer QR. Transfer confirmation is manual and requires the bank reference.
- Set `VNP_TMN_CODE`, `VNP_HASH_SECRET`, and `VNP_RETURN_URL` for the [VNPay Sandbox](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html). Register the merchant's reachable HTTPS IPN at `/api/vnpay/ipn`. The IPN verifies the signature and amount before updating payment. The return URL is for the customer's browser. Check payment status in Orders. For electronic refunds, complete the provider reversal and enter its reference in the review dialog.
- The original seed stock has no lot metadata. It is consumed after dated lots. Link pack inventory only after confirming the pack and base unit represent the same product.

## Verification

Create separate empty local PostgreSQL databases ending in `_test` for the API and browser suites. Set `TEST_DATABASE_URL` to the test database before running each command from the repository root. Browser smoke tests use installed Chrome and ports 3091 and 5191. Tests generate their own passwords and data.

```powershell
npm.cmd --prefix BE test
npm.cmd --prefix BE run test:browser
npm.cmd --prefix FE run lint
npm.cmd --prefix FE run build
```
