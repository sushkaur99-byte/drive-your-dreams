# Drive Your Dreams (DYD) — Luxury Car Rental

Premium car rental website for **Lucknow, Uttar Pradesh, India**. Built with HTML5, CSS3, vanilla JavaScript, and a Node.js/Express backend prepared for Supabase integration.

## 📁 Project Structure

```
drive your dreams/
├── public/
│   ├── index.html      # Homepage (all sections)
│   ├── styles.css      # Complete responsive styling
│   └── app.js          # Frontend functionality
├── database/
│   ├── schema.sql      # PostgreSQL/Supabase schema
│   └── seed.sql        # Sample vehicle & service data
├── server.js           # Express backend entry point
├── package.json        # Dependencies and scripts
├── .env.example        # Environment variable template
└── README.md           # This file
```

## 🚀 Quick Start

### 1. Install Dependencies

Open the VS Code terminal in the project folder and run:

```bash
npm install
```

### 2. Configure Environment

Copy the example environment file:

```bash
cp .env.example .env
```

Edit `.env` and add your database connection string (Supabase/PostgreSQL):

```
DATABASE_URL="postgresql://postgres:password@db.xxx.supabase.co:5432/postgres"
WHATSAPP_NUMBER=916390000439
PORT=3000
NODE_ENV=development
```

### 3. Set Up the Database

Run the schema and seed files against your PostgreSQL/Supabase database:

```bash
# Schema
psql -d your_database -f database/schema.sql

# Seed data
psql -d your_database -f database/seed.sql
```

### 4. Run the Server

```bash
# Production
npm start

# Development (with auto-restart)
npm run dev
```

The server will start at **http://localhost:3000**.

### 5. Open the Website

Visit **http://localhost:3000** in your browser.

## 🎨 Design Features

- **Color Palette:** Navy blue (#1a1a2e), champagne gold (#d4af37), ivory (#f5f5f0), maroon (#800020)
- **Typography:** Cormorant Garamond (display) + Inter (body)
- **Fully responsive:** Desktop, tablet, and mobile
- **Lucknow-themed:** Rumi Darwaza, Bara Imambara, Gomti Nagar, Hazratganj references

## 🚗 Features

### Homepage
- Luxury hero banner with Lucknow landmarks
- Company introduction
- Featured vehicle grid
- Promotional offers
- Service categories

### Vehicle Listings
- BMW 520d, Audi A6, Scorpio Classic, Hyundai Creta, Kia Carens, and more
- Images, model, year, fuel, transmission, seating, daily price, extra KM charges
- **All inventory and prices are demonstration data**

### Booking
- Pickup/drop locations, date & time selection
- Rental duration calculation
- Estimated rental with extra KM charges
- Booking enquiry routed to WhatsApp (+91 6390000439)
- **No online payment gateway** — all payments discussed directly with owner

### Customer
- Registration & login interface
- Profile & KYC interface (driving licence, Aadhaar via secure storage only)
- Booking history, upcoming bookings, invoices
- Booking extensions

### Admin Dashboard
- Manage vehicles, bookings, customers, prices, availability

### Vendor Dashboard
- Vehicle registration, booking records, earnings overview

### Services
- Self-drive, chauffeur-driven, weddings, airport transfers, corporate, outstation, monthly

### WhatsApp Integration
- Owner number: **+91 6390000439**
- Every booking enquiry auto-includes: customer name, vehicle, pickup/drop locations, dates, estimated rental
- WhatsApp link: https://wa.me/916390000439

## ⚠️ Important Rules

- **No online payments** — no card, UPI, or bank information is collected
- **No Aadhaar or driving licence documents in localStorage** — KYC uses secure storage only
- **All sample data is demonstration** — no live availability until real database integration
- **No secrets or API keys exposed** — use `.env` for sensitive values

## 🔧 Backend API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/vehicles` | List available vehicles |
| GET | `/api/vehicles/:slug` | Get single vehicle |
| GET | `/api/services` | List services |
| POST | `/api/bookings` | Create booking enquiry |
| GET | `/api/bookings` | List all bookings |
| GET | `/api/bookings/:reference` | Get single booking |

## 📄 License

All inventory, prices, and images are demonstration data for visual planning only.