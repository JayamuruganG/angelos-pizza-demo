# Angelo’s Pizza ordering demo

An independent collection-ordering demonstration for Angelo’s Pizza in Waterford. Use fictional customer details. Customers choose a visible pickup shop, order as guests and use their reference to collect. Administrators can show or hide Phoenix Yard Market and Ardkeen Shopping Centre under **Pickup settings** at `/admin/?view=branches`. Ardkeen starts hidden. A hidden shop keeps its existing orders and staff access. Guest checkout opens a separate test payment step. Only approved payments create an order, issue a pickup reference, and send the order to the selected shop.

## Run locally

Requires Node.js 22.16 or newer.

```sh
npm ci
npm run build
ALLOW_LOCAL_STORE=1 npm start
```

Open [the storefront](http://127.0.0.1:4000/), [restaurant dashboard](http://127.0.0.1:4000/admin/) and [DX8000 simulator](http://127.0.0.1:4000/terminal/) in separate tabs. The local file-backed database is created in `.data/demo.json`. For hot reload, run `npm run dev` and open `http://localhost:3000` instead. The development API and Socket.IO server listen on port 4000.

| View | Local username | Local password |
| --- | --- | --- |
| Restaurant dashboard | `admin` | `angelo-demo-2026` |
| Phoenix Yard simulator | `phoenix` | `angelo-demo-2026` |
| Ardkeen simulator | `ardkeen` | `angelo-demo-2026` |

For a full walkthrough, sign into the Phoenix Yard terminal and the dashboard in separate browser tabs. Place an order at Phoenix Yard and confirm it appears in the queue. Open the tracking link, then accept, prepare, mark ready, and mark collected in the terminal. Check the admin history and use the report export.

## Verify

```sh
npm run typecheck
npm test
```

The integration suite starts a temporary loopback HTTP server and checks menu images, real WebSocket traffic, both branch queues, server-side prices, concurrent checkout retries, permissions, workflow transitions, menu and branch settings, and signed webhook deduplication. Set `TEST_MONGODB_URI` to an isolated empty MongoDB test database to repeat the suite against Mongoose. Tests write documents to that database. The GitHub workflow runs both storage variants and builds the site.

## Application and data

| Location | Purpose |
| --- | --- |
| `app/`, `components/` | Next.js storefront, menu, tracking, dashboard and simulator |
| `shared/` | Published menu seed, branches, status transitions and shared types |
| `server/index.mjs` | Express REST API, JWT sessions, validation and branch-scoped Socket.IO |
| `server/store.mjs` | Mongoose in hosted environments and a loopback file store for the local demo |
| `server/payments.mjs` | Simulated payment adapter and Worldline webhook signature verifier |

Branches store collection hours, lead time, address and assigned terminal ID. Products have a base price in euro cents and optional branch overrides. Orders record immutable priced line items, the demo payment reference, a private tracking credential and status history. User records store scrypt password digests and role assignments. The separate webhook journal records accepted provider event IDs without copying payment payloads. Order code and staff username have unique indexes.

| API | Use |
| --- | --- |
| `GET /api/catalog?branch=…`, `GET /api/health` | Branch menu and health |
| `POST /api/orders`, `POST /api/checkout/:checkoutId/payment`, `GET /api/tracking/:code` | Start checkout, approve or decline a test payment, and track confirmed orders |
| `POST /api/session`, `GET /api/session` | Staff or terminal JWT and session validation |
| `GET/PATCH /api/ops/orders[/:id]` | Role-scoped order queue and transitions |
| `GET /api/ops/branches`, `PATCH /api/ops/branches/:id` | Collection settings and terminal assignment |
| `GET /api/ops/products`, `PATCH /api/ops/products/:id`, `PATCH /api/ops/products/:id/details`, `DELETE /api/ops/products/:id` | Administrator-only menu management |
| `GET/POST /api/ops/staff`, `PATCH /api/ops/staff/:id` | Account management |
| `POST /api/payments/worldline/webhook` | Optional signed test-webhook journal |

Express re-prices orders before storage. A unique checkout key prevents duplicate orders, and a conditional status update prevents concurrent operators from overwriting each other. Terminals join their assigned branch room after authorization. Customer sockets join a private tracking room, and the public tracking response excludes customer details. Clients retrieve current state after reconnecting. The dashboard displays and exports up to the 500 most recent orders in the selected scope.

## Deploy a demonstration

### Render and MongoDB Atlas

1. Push this directory to an authorized GitHub repository. The included `.github/workflows/verify.yml` runs the build and tests, and Render auto-deploys when the linked branch’s checks pass.
2. Create a demo Atlas database and a database user scoped to it. Add the Render service’s outbound IP ranges to the Atlas project access list. Use the Atlas SRV URI with the database name. [Atlas connection troubleshooting](https://www.mongodb.com/docs/atlas/troubleshoot-connection/).
3. Connect the repository in Render as a Blueprint using `render.yaml`. Set `MONGODB_URI` in the deployment environment. Render generates `JWT_SECRET` and `ADMIN_PASSWORD` on first provision. Retrieve the generated dashboard password from the Render service’s Environment tab. [Render Blueprint reference](https://render.com/docs/blueprint-spec).
4. Open the HTTPS `onrender.com` URL. Check `/api/health` returns `storage: mongodb`. Sign in as the seeded administrator and add separate terminal accounts for each configured branch. Run the two-branch walkthrough over HTTPS. The bootstrap password is read when the account is first created. Use a controlled MongoDB administrator procedure to rotate it.
5. The same-origin deployment serves the Next.js export, API and WebSockets from one Render service. For an optional Vercel frontend, import the repository using the included settings, set `NEXT_PUBLIC_API_ORIGIN` and `NEXT_PUBLIC_SOCKET_URL` to the Render HTTPS origin and set Render’s `FRONTEND_ORIGIN` to the exact Vercel origin, with no trailing slash. Rebuild after environment changes. [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs).

### Hosting and operations

The free Render service can sleep and has temporary local disk. It uses Atlas for durable data. For an authorized restaurant rollout, use an always-on service, Atlas backups with a tested restore procedure, HTTPS and restricted database network access. Monitor `/api/health`, database connectivity and storage, failed logins, rejected checkouts and WebSocket reconnects. Prepare an order-data retention policy and a staff access review before handling restaurant customer data. Multiple API instances would need a shared Socket.IO adapter, coordinated rate limits and a review of delivery guarantees. [Render free service limits](https://render.com/docs/free), [Render WebSockets](https://render.com/docs/websocket), [Atlas backup options](https://www.mongodb.com/docs/atlas/backup/cloud-backup/free-cluster-backup/).

## Brand, menu and hardware sources

- The official homepage CSS defines primary red `#c93424` and Inter. The homepage markup also uses `#c84432`, adopted here as the secondary token. Cream, ink, border and application status colors are design tokens for this demo. The display face is Georgia. Angelo’s logo, wing mark, slogan and food photography are sourced from the restaurant site. [Official homepage](https://angelospizza.ie/), [Official stylesheet](https://angelospizza.ie/wp-content/uploads/fusion-styles/4105703f5426c5eee28fa53f8cca29f9.min.css).
- The seed contains 35 menu entries across slices, full pies, Roman-style 12-inch pizzas, dips, sweets and drinks. The published menu uses the same Marinara name for entries with different allergen codes and prices, so the second listing retains the codes in its name. Where the source omits allergens, the interface says confirmation is pending. The published menu does not establish branch-specific pricing or inventory, so both branches begin with those published prices. Full pies use the corresponding slice photo. Demo collection starts with a 20-minute estimate and no published opening-hours claim. [Official menu](https://angelospizza.ie/menu/).
- In the supplied hardware photos, `IMG_9583.jpeg` identifies the handheld as **Ingenico AXIUM DX8000**. The back shows a rear camera and charging contacts. `IMG_9584.jpeg` identifies the dock as **AXIUM DX8000-BASE-C**, with a visible 5 V/2 A input and a separate `DXBASE-001-RBS` sticker. Worldline documents an Android 10 DX8000 variant with an integrated printer. The photos do not establish installed firmware, provider provisioning or regional app compatibility. [Worldline DX8000 specifications](https://worldline.com/en/home/main-navigation/solutions/merchants/terminals/axium-dx8000-portable-pinpad).
- Worldline lists the DX8000 for WPI, an Android intent interface between a business app and a provisioned payment app. Native work requires confirming the device and regional programme with Worldline, enrolling in SmartPOS, validating an appropriately signed Android app and obtaining approval for distribution. The browser simulator uses Socket.IO and no device APIs. [SmartPOS WPI overview](https://docs.smartpos.worldline-solutions.com/SmartPOS/Partner-Center/WPI/index).
- Checkout uses the in-process demo adapter. The optional webhook endpoint verifies HMAC over raw request bytes and journals deduplicated events without changing order payment state. Worldline Hosted Checkout remains a separate sandbox integration requiring a test merchant account, hosted session creation, server-side status reconciliation, and mapping provider payments to order amount, currency and reference. [Worldline Hosted Checkout](https://docs.direct.worldline-solutions.com/en/integration/basic-integration-methods/hosted-checkout-page), [Worldline webhooks](https://docs.direct.worldline-solutions.com/en/integration/api-developer-guide/webhooks).
