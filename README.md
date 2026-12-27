# Online store: Phase 1 (MVP)

A single-vendor online shop for perfumes, cosmetics and electronics, with an admin dashboard for the owner.

- **Frontend:** plain HTML, CSS and JavaScript (ES modules). No framework and no build step.
- **Backend:** Node.js (22.13 or newer) with zero npm dependencies.
- **Database:** SQLite, one file at `data/index.db`, using Node's built-in `node:sqlite`.

## Quick start

```bash
npm run seed      # optional: loads sample products, orders and a sample customer
npm start         # http://localhost:3000   admin: http://localhost:3000/admin
```

On first start the server creates an admin account. Unless `ADMIN_PASSWORD` is set in `.env`, the login is written to `data/initial-admin.txt`. Log in, change the password in **Settings**, then delete that file. Running `npm run seed` also writes a sample customer login to `data/sample-logins.txt`.

| Command | What it does |
| --- | --- |
| `npm start` | Runs the shop |
| `npm run dev` | Runs the shop and restarts when server files change |
| `npm run seed` | Adds sample data to an empty shop (`-- --reset` deletes the database first) |
| `npm run create-admin -- email password "Name"` | Creates an admin or resets an admin password |
| `npm run backup` | Writes a safe copy of the database to `backups/` |

## What is included (Phase 1)

**Customer website**
- Home page: full-width hero with a background image and featured products, category ticker, categories, banners, product carousels (featured, special offers, new arrivals, best sellers) and a special offer banner with a countdown
- Shop: search, filters (category, brand, price, in stock, on offer), sorting (recommended, newest, popular, price) and pages
- Product page: image gallery with hover zoom, variants (volume, shade, colour), regular and sale prices, stock status, category-specific details (perfume notes, skin type, warranty and so on), batch and expiry, related products carousel, WhatsApp question link
- Cart: stored in the browser, re-priced by the server every time, delivery estimate for inside or outside Dhaka
- Checkout: guest or logged in, saved addresses, Bangladeshi mobile number validation, cash on delivery and SSLCommerz online payment
- Order page and tracking: status steps and update history; guests track with order number + phone; customers can cancel while the order is pending
- Accounts: register, log in with email or phone, password reset by email, profile, addresses, order history
- Editable pages: About, Contact, FAQ, Privacy, Terms, Delivery, Returns. Each has a page menu, a table of contents and a reading progress bar; the FAQ opens as an accordion and Contact shows contact cards
- Design: built-in logo mark, sticky header that turns transparent over the home hero, slide-in mobile menu, dark footer, scroll-in animations, an add-to-cart animation and page transitions. Motion is switched off for visitors who ask their device for reduced motion

**Admin dashboard** (`/admin`)
- Dashboard: sales, orders, pending orders, customers, products, sales chart, low stock, recent orders, best sellers
- Orders: status tabs, search, filters, CSV export, order detail with the status workflow, payment status, courier and tracking number, serial numbers, private notes, updates shown to the customer, printable invoice
- Products: add, edit, hide, feature, delete (products with orders are hidden instead of deleted), multiple images (resized in the browser before upload), variants with SKU, price, sale price, stock, low-stock level, batch and expiry
- Inventory: stock by variant, reserved by pending orders, low, out-of-stock and expiring filters, add, remove or set stock with a reason, full stock history
- Customers: everyone who ordered or registered, grouped by phone; repeat buyers, total spent, order history, most-bought products, private notes, CSV export, disable account
- Categories, brands, home banners, page editor
- Settings: store details, home text, logo and home page background image, special offer banner (text, link, image, end time), contact, social links, delivery charges and times, free delivery, payment methods, low-stock level, sample notice

### Order and stock rules

```
Pending → Confirmed → Processing → Packed → Shipped → Delivered
Also: Cancelled, Failed delivery, Returned, Refunded
```

- **Stock is taken out when the owner confirms an order**, not when it is placed. Pending orders are shown as *reserved* in Inventory. If there is not enough stock, the system refuses to confirm and says which item is short.
- **When cancelling or returning a confirmed order**, the owner chooses whether to put the items back in stock. They might be damaged. Every change is recorded in the stock history.
- **Cash-on-delivery orders are marked paid when they are delivered.** Online payments are marked paid only after SSLCommerz confirms them server to server.
- Prices, stock and delivery charges are always calculated on the server. The browser's cart is only a list of item IDs and quantities.

## Going live

1. **Server.** Any Linux VPS with Node 22.13+ works (DigitalOcean, Vultr, a Bangladeshi host). Run the app with a process manager such as `systemd` or `pm2`, behind Nginx or Caddy with HTTPS. Copy `.env.example` to `.env` and fill it in.
2. **Start clean.** Do not run `npm run seed` on the live server. Add the real products in the admin, then turn off the sample notice in Settings. Upload the shop's logo and a home page photo in **Settings → Appearance**, and set or turn off the offer banner.
3. **Write the policies.** The Return policy page has text in [brackets] for the owner to decide. Review Privacy and Terms too.
4. **Payments.** Get SSLCommerz sandbox keys, put them in `.env` with `SSLCZ_SANDBOX=true` and test a payment. Switch to live keys when SSLCommerz approves the store. Their panel needs the IPN URL `https://your-domain/payment/sslcommerz/ipn`.
5. **Email.** Add SMTP details (for example Zoho Mail, Brevo or Gmail with an app password) so password reset emails are sent.

### Where product images are stored

Uploaded images go to the `uploads/` folder on the server. They are resized to at most 1600 px and saved as WebP in the browser before upload, so they are usually 100–300 KB. On one VPS this is fine for thousands of products. Back the folder up together with the database. If you later need a CDN, `uploads/` can be moved to object storage such as Cloudflare R2 or S3. The rest of the app only stores the image path.

### Backups

What to keep: `data/index.db` (everything: products, orders, customers, settings) and `uploads/` (images).

- `npm run backup` makes a consistent copy of the database while the shop is running and keeps the newest 30.
- Schedule it daily with cron: `0 3 * * * cd /srv/store && npm run backup`
- Copy `backups/` and `uploads/` off the server regularly, for example with `rclone` to Google Drive or a storage bucket. A backup on the same machine does not survive a lost server.
- To restore: stop the app, replace `data/index.db` with a backup file, start the app.

### Security measures already in place

- Passwords hashed with scrypt. Sessions are random tokens stored hashed in the database, in `HttpOnly`, `SameSite=Lax` cookies (`Secure` in production).
- Admin pages and every `/api/admin` route check the admin role on the server.
- Cross-site requests to the API are rejected (Origin check plus JSON-only requests).
- Rate limits on login, registration, password reset, checkout and order tracking.
- All input is validated on the server. All SQL uses bound parameters.
- Every value is HTML-escaped when shown, and a strict Content-Security-Policy is sent.
- Uploads are checked by file content (JPG, PNG or WebP only) and stored under random names.
- The database file is outside the public folder and is never served.
- Password reset links expire after one hour and work once. The reset form does not reveal whether an email is registered.
- SSLCommerz payments are verified with the validation API, including the amount and currency.

On the server: keep the OS and Node updated, allow only ports 22, 80 and 443, use SSH keys, and make `data/` readable only by the app user.

## Project layout

```
server.js               HTTP server, routing, static files, security headers
src/
  config.js             .env loading and settings
  db.js                 SQLite connection and schema migrations (data/index.db)
  auth.js               password hashing, sessions, admin guard
  catalog.js            product queries, category-specific fields
  orders.js             cart pricing, order creation, status workflow, stock
  sslcommerz.js         online payment start and verification
  mail.js               minimal SMTP client
  settings.js, validate.js, http.js, router.js
  routes/               public, account, admin and payment API routes
scripts/                seed, sample artwork, backup, create-admin, base data
public/                 storefront pages, admin app (public/admin), CSS, JS, fonts
```

## Not in Phase 1 (planned for later phases)

Coupons and promotions, product reviews and ratings, wishlist, return and refund requests from customers, advanced reports and profit and loss, bulk import and export of products, SMS or WhatsApp notifications, courier API integration, staff accounts with permissions. The database and order workflow are built so these can be added without starting over.

## Licences

The Figtree font is under the SIL Open Font License (`public/assets/fonts/OFL.txt`). The sample product photos in `scripts/sample-photos/` are only for the demo shop (`npm run seed`). Replace them with your own photos before using them anywhere public. To add a photo for a product, name it `<product-slug>-1.webp` (`-2`, `-3` for more); for one variant use `<product-slug>--<variant-slug>.webp`; banners use `banner-1.webp` and `banner-2.webp`.
# ayna-ecommerce
