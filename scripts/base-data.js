// Data every installation needs: core categories, editable pages and a first admin account.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { q, now } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { config } from '../src/config.js';

const PAGES = [
  {
    slug: 'about',
    title: 'About us',
    body: `We are an online shop for perfumes, cosmetics and electronics, run from Bangladesh.

## What we sell
- Perfumes and attars
- Skincare and make-up
- Everyday electronics and accessories

## How to reach us
Call, email or message us on WhatsApp. Our details are on the Contact page.`,
  },
  {
    slug: 'contact',
    title: 'Contact us',
    body: `Questions about a product or an order? Message us and we will reply as soon as we can.

Please include your order number if you are asking about an order.`,
  },
  {
    slug: 'faq',
    title: 'Frequently asked questions',
    body: `## How do I place an order?
Add products to your cart, open the cart and choose Checkout. You can order as a guest or with an account.

## Which payment methods do you accept?
Cash on delivery, and online payment when it is available at checkout.

## How much is delivery?
Delivery charges for inside and outside Dhaka are shown in your cart and at checkout before you place the order.

## How can I track my order?
Open Track order and enter your order number and phone number. If you have an account, your orders are listed under My account.

## Can I cancel my order?
You can cancel from the order page while the order is still pending. After it is confirmed, contact us.`,
  },
  {
    slug: 'privacy',
    title: 'Privacy policy',
    body: `This policy explains what information we collect and how we use it. The store owner should review this page before launch.

## Information we collect
- Name, phone number, email and delivery address you enter at checkout or in your account
- Your order history
- Technical information needed to keep you logged in (a session cookie)

## How we use it
We use your information to process and deliver orders, contact you about your orders and provide customer support. We do not sell your personal information.

## Payments
Online payments are processed by our payment provider. We do not store your card or mobile wallet details.

## Your choices
You can update your profile and saved addresses in My account. Contact us to ask for your data to be removed.`,
  },
  {
    slug: 'terms',
    title: 'Terms and conditions',
    body: `By using this website and placing an order you agree to these terms. The store owner should review this page before launch.

## Orders
An order is accepted when we confirm it. We may cancel an order if a product is unavailable or the details cannot be verified, and we will tell you if that happens.

## Prices
Prices are in Bangladeshi Taka (BDT). Delivery charges are shown before you place your order.

## Product information
We try to show products accurately. Colours may look slightly different on different screens.`,
  },
  {
    slug: 'delivery',
    title: 'Delivery policy',
    body: `We deliver across Bangladesh. Delivery charges and estimated times for inside and outside Dhaka are shown at checkout.

## Delivery
We will call or message you before delivery. Please check the parcel when you receive it.

## Cash on delivery
Please keep the exact amount ready if you chose cash on delivery.`,
  },
  {
    slug: 'returns',
    title: 'Return and refund policy',
    body: `The store owner needs to complete this policy before launch. Replace the text in brackets.

## Damaged or wrong items
If you receive a damaged, defective or wrong item, contact us within [number] days of delivery with photos of the item and the parcel.

## Items that cannot be returned
[List items that cannot be returned, for example opened perfumes and cosmetics for hygiene reasons.]

## Refunds
[Explain how and when refunds are paid, for example to the original payment method within a number of days.]`,
  },
];

const CATEGORIES = [
  { name: 'Perfumes', slug: 'perfumes', kind: 'perfume', description: 'Eau de parfum, eau de toilette and attars', sort_order: 1 },
  { name: 'Cosmetics', slug: 'cosmetics', kind: 'cosmetic', description: 'Skincare, make-up and body care', sort_order: 2 },
  { name: 'Electronics', slug: 'electronics', kind: 'electronic', description: 'Audio, wearables and accessories', sort_order: 3 },
];

export function ensureBaseData() {
  for (const p of PAGES) {
    if (!q.get('SELECT 1 FROM pages WHERE slug = ?', p.slug)) q.run('INSERT INTO pages(slug, title, body, updated_at) VALUES (?,?,?,?)', p.slug, p.title, p.body, now());
  }
  if (!q.get('SELECT 1 FROM categories LIMIT 1')) {
    for (const c of CATEGORIES) q.run('INSERT INTO categories(name, slug, kind, description, sort_order) VALUES (?,?,?,?,?)', c.name, c.slug, c.kind, c.description, c.sort_order);
  }
  if (!q.get("SELECT 1 FROM users WHERE role = 'admin'")) {
    const email = (process.env.ADMIN_EMAIL || 'admin@store.local').toLowerCase();
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    q.run('INSERT INTO users(role, name, email, phone, password_hash, created_at) VALUES (?,?,?,?,?,?)', 'admin', 'Store admin', email, '', hashPassword(password), now());
    if (!process.env.ADMIN_PASSWORD) {
      const file = path.join(path.dirname(config.dbFile), 'initial-admin.txt');
      fs.writeFileSync(file, `Admin login created ${now()}\nEmail: ${email}\nPassword: ${password}\n\nLog in at /admin/login, change this password in Settings, then delete this file.\n`, { mode: 0o600 });
      console.log(`\nCreated admin account ${email}. The generated password is in ${path.relative(process.cwd(), file)}\n`);
    } else {
      console.log(`\nCreated admin account ${email} using ADMIN_PASSWORD.\n`);
    }
  }
}
