-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) - Database Schema
-- Prepared for Supabase / PostgreSQL integration
-- ============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------
-- Table: vehicles
-- Stores the rental fleet inventory. All sample data is demonstration only.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vehicles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    slug VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    variant VARCHAR(100),
    year INTEGER NOT NULL,
    category VARCHAR(50) NOT NULL, -- 'SUV & Family', 'Luxury', etc.
    fuel VARCHAR(20) NOT NULL,     -- 'Petrol', 'Diesel', 'Electric', 'CNG'
    transmission VARCHAR(20) NOT NULL, -- 'Manual', 'Automatic'
    seats INTEGER NOT NULL CHECK (seats IN (4, 5, 6, 7)),
    daily_price DECIMAL(10, 2) NOT NULL,
    km_per_day INTEGER NOT NULL DEFAULT 200,
    extra_km_rate DECIMAL(10, 2) NOT NULL DEFAULT 20,
    deposit_note TEXT DEFAULT 'To be discussed manually',
    image_primary TEXT,
    image_rear TEXT,
    image_side TEXT,
    image_interior TEXT,
    is_available BOOLEAN DEFAULT TRUE,
    is_featured BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ------------------------------------------------------------
-- Table: customers
-- Stores customer profiles. KYC documents are referenced by secure storage URL only.
-- NEVER store Aadhaar or driving licence document contents in this table or localStorage.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(20),
    password_hash VARCHAR(255), -- For future auth integration (Supabase Auth recommended)
    driving_licence_number VARCHAR(50),
    driving_licence_url TEXT, -- Secure storage reference only
    aadhaar_number VARCHAR(20), -- Masked/encrypted only; never plaintext
    aadhaar_url TEXT, -- Secure storage reference only
    kyc_verified BOOLEAN DEFAULT FALSE,
    address TEXT,
    city VARCHAR(50) DEFAULT 'Lucknow',
    state VARCHAR(50) DEFAULT 'Uttar Pradesh',
    pincode VARCHAR(10),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ------------------------------------------------------------
-- Table: bookings
-- Stores booking enquiries. Payments are handled offline via WhatsApp.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bookings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    booking_reference VARCHAR(20) UNIQUE NOT NULL,
    customer_id UUID REFERENCES customers(id),
    vehicle_id UUID REFERENCES vehicles(id),
    customer_name VARCHAR(100) NOT NULL,
    customer_email VARCHAR(255) NOT NULL,
    customer_phone VARCHAR(20) NOT NULL,
    vehicle_name VARCHAR(100) NOT NULL,
    pickup_location VARCHAR(255) NOT NULL,
    drop_location VARCHAR(255) NOT NULL,
    pickup_date DATE NOT NULL,
    return_date DATE NOT NULL,
    pickup_time TIME NOT NULL,
    return_time TIME NOT NULL,
    rental_days INTEGER NOT NULL,
    included_km INTEGER NOT NULL,
    estimated_rental DECIMAL(10, 2) NOT NULL,
    extra_km_rate DECIMAL(10, 2) NOT NULL,
    status VARCHAR(30) DEFAULT 'enquiry', -- 'enquiry', 'confirmed', 'cancelled', 'completed'
    payment_status VARCHAR(30) DEFAULT 'pending_offline', -- 'pending_offline', 'paid_cash', 'paid_transfer'
    whatsapp_message TEXT, -- The auto-generated WhatsApp message
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ------------------------------------------------------------
-- Table: services
-- Service offerings (Self-drive, Chauffeur, Wedding, etc.)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS services (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    number VARCHAR(10) NOT NULL,
    title VARCHAR(100) NOT NULL,
    description TEXT NOT NULL,
    image TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ------------------------------------------------------------
-- Table: testimonials
-- Guest reviews shown on homepage; replaces sample previews automatically
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS testimonials (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_name VARCHAR(120) NOT NULL,
    initials VARCHAR(4) NOT NULL,
    quote TEXT NOT NULL,
    service_category VARCHAR(120) NOT NULL,
    location VARCHAR(120) NOT NULL,
    rating INTEGER NOT NULL DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
    verified_booking BOOLEAN DEFAULT FALSE,
    is_sample BOOLEAN DEFAULT FALSE,
    is_published BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ------------------------------------------------------------
-- Indexes for common queries
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_vehicles_slug ON vehicles(slug);
CREATE INDEX IF NOT EXISTS idx_vehicles_available ON vehicles(is_available);
CREATE INDEX IF NOT EXISTS idx_vehicles_featured ON vehicles(is_featured);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id);
CREATE INDEX IF NOT EXISTS idx_bookings_vehicle ON bookings(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_reference ON bookings(booking_reference);
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);
CREATE INDEX IF NOT EXISTS idx_testimonials_published ON testimonials(is_published);

-- ------------------------------------------------------------
-- Row Level Security (RLS) notes for Supabase:
-- Enable RLS on all tables and create policies as needed.
-- Example: ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
-- ============================================================================