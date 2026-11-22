-- ============================================================================
-- DRIVE YOUR DREAMS (DYD) - Seed Data (Synchronized 13-Vehicle Fleet)
-- Non-destructive upsert: preserves existing IDs and updates catalog fields.
-- ============================================================================

INSERT INTO vehicles (
    slug, name, variant, year, category, body_type, fuel, transmission, seats,
    daily_price, km_per_day, extra_km_rate, deposit_note, engine, mileage,
    image_primary, image_rear, image_side, image_interior, is_available, is_featured
) VALUES
('mahindra-scorpio-n', 'Mahindra Scorpio N', 'Scorpio N', 2024, 'SUV & Family', 'SUV', 'Diesel', 'Manual', 7, 5500, 220, 20, 'To be discussed manually', '2.2L mHawk Diesel (175 HP)', '14.0 km/l', '/images/vehicles/mahindra-scorpio-n/primary.jpg', '/images/vehicles/mahindra-scorpio-n/rear.jpg', NULL, NULL, TRUE, TRUE),
('hyundai-creta', 'Hyundai Creta', 'SX', 2025, 'SUV & Family', 'SUV', 'Diesel', 'Manual', 5, 5000, 220, 20, 'To be discussed manually', '1.5L CRDi Diesel (116 HP)', '18.0 km/l', '/images/vehicles/hyundai-creta/primary.jpg', '/images/vehicles/hyundai-creta/rear.jpg', '/images/vehicles/hyundai-creta/side.jpg', '/images/vehicles/hyundai-creta/interior.jpg', TRUE, TRUE),
('hyundai-verna', 'Hyundai Verna', 'SX (Petrol)', 2025, 'SUV & Family', 'Sedan', 'Petrol', 'Manual', 5, 4500, 220, 20, 'To be discussed manually', '1.5L Turbo GDi (160 HP)', '17.0 km/l', '/images/vehicles/hyundai-verna/primary.jpg', '/images/vehicles/hyundai-verna/rear.jpg', '/images/vehicles/hyundai-verna/side.jpg', NULL, TRUE, FALSE),
('mahindra-xuv700', 'Mahindra XUV700', 'XUV700', 2024, 'SUV & Family', 'SUV', 'Diesel', 'Manual', 7, 7500, 220, 20, 'To be discussed manually', '2.2L mHawk CRDe (185 HP)', '13.5 km/l', '/images/vehicles/mahindra-xuv700/primary.jpg', '/images/vehicles/mahindra-xuv700/rear.jpg', NULL, '/images/vehicles/mahindra-xuv700/interior.jpg', TRUE, TRUE),
('honda-city', 'Honda City', 'VX', 2025, 'SUV & Family', 'Sedan', 'Petrol', 'Manual', 5, 3500, 220, 15, 'To be discussed manually', '1.5L i-VTEC DOHC (121 HP)', '17.8 km/l', '/images/vehicles/honda-city/primary.jpg', '/images/vehicles/honda-city/rear.jpg', '/images/vehicles/honda-city/side.jpg', '/images/vehicles/honda-city/interior.jpg', TRUE, FALSE),
('mahindra-scorpio-classic', 'Mahindra Scorpio Classic', 'S11', 2021, 'SUV & Family', 'SUV', 'Diesel', 'Manual', 7, 7500, 220, 20, 'To be discussed manually', '2.2L mHawk Diesel (132 HP)', '14.5 km/l', '/images/vehicles/mahindra-scorpio-classic/primary.jpg', '/images/vehicles/mahindra-scorpio-classic/rear.jpg', NULL, NULL, TRUE, FALSE),
('kia-sonet', 'Kia Sonet', 'HTK+', 2025, 'SUV & Family', 'Hatchback', 'Petrol', 'Manual', 5, 3500, 220, 15, 'To be discussed manually', '1.2L Smartstream (83 HP)', '18.4 km/l', '/images/vehicles/kia-sonet/primary.jpg', '/images/vehicles/kia-sonet/rear.jpg', NULL, '/images/vehicles/kia-sonet/interior.jpg', TRUE, FALSE),
('maruti-suzuki-ciaz', 'Maruti Suzuki Ciaz', 'Alpha', 2019, 'SUV & Family', 'Sedan', 'Petrol', 'Manual', 5, 4000, 220, 15, 'To be discussed manually', '1.5L K15 Smart Hybrid (105 HP)', '20.6 km/l', '/images/vehicles/maruti-suzuki-ciaz/primary.jpg', '/images/vehicles/maruti-suzuki-ciaz/rear.jpg', '/images/vehicles/maruti-suzuki-ciaz/side.jpg', '/images/vehicles/maruti-suzuki-ciaz/interior.jpg', TRUE, FALSE),
('kia-carens', 'Kia Carens', 'Prestige', 2026, 'SUV & Family', 'MUV', 'Diesel', 'Manual', 7, 7000, 220, 15, 'To be discussed manually', '1.5L CRDi VGT (115 HP)', '16.8 km/l', '/images/vehicles/kia-carens/primary.jpg', '/images/vehicles/kia-carens/rear.jpg', NULL, '/images/vehicles/kia-carens/interior.jpg', TRUE, FALSE),
('hyundai-venue', 'Hyundai Venue', 'S (Petrol)', 2024, 'SUV & Family', 'SUV', 'Petrol', 'Manual', 5, 3500, 220, 15, 'To be discussed manually', '1.2L Kappa Petrol (83 HP)', '17.5 km/l', '/images/vehicles/hyundai-venue/primary.jpg', '/images/vehicles/hyundai-venue/rear.jpg', NULL, '/images/vehicles/hyundai-venue/interior.jpg', TRUE, FALSE),
('audi-a6-matrix', 'Audi A6 Matrix', 'A6 Matrix', 2019, 'Luxury', 'Luxury', 'Diesel', 'Automatic', 5, 29999, 200, 50, 'To be discussed manually', '2.0L TDI Ultra (190 HP)', '16.5 km/l', '/images/vehicles/audi-a6-matrix/primary.jpg', '/images/vehicles/audi-a6-matrix/rear.jpg', '/images/vehicles/audi-a6-matrix/side.jpg', '/images/vehicles/audi-a6-matrix/interior.jpg', TRUE, TRUE),
('bmw-520d', 'BMW 520d', 'F10', 2017, 'Luxury', 'Luxury', 'Diesel', 'Automatic', 5, 25999, 200, 40, 'To be discussed manually', '2.0L TwinPower Turbo (190 HP)', '18.2 km/l', '/images/vehicles/bmw-520d/primary.jpg', '/images/vehicles/bmw-520d/rear.jpg', NULL, '/images/vehicles/bmw-520d/interior.jpg', TRUE, TRUE),
('mahindra-thar-roxx', 'Mahindra Thar ROXX', 'AX7 L (4x4)', 2026, 'SUV & Family', 'SUV', 'Diesel', 'Manual', 5, 6500, 220, 25, 'To be discussed manually', '2.2L mHawk 4x4 Diesel (175 HP)', '13.8 km/l', '/images/vehicles/mahindra-thar-roxx/primary.jpg', '/images/vehicles/mahindra-thar-roxx/rear.jpg', '/images/vehicles/mahindra-thar-roxx/side.jpg', NULL, TRUE, TRUE)
ON CONFLICT (slug) DO UPDATE SET
    name = EXCLUDED.name,
    variant = EXCLUDED.variant,
    year = EXCLUDED.year,
    category = EXCLUDED.category,
    body_type = EXCLUDED.body_type,
    fuel = EXCLUDED.fuel,
    transmission = EXCLUDED.transmission,
    seats = EXCLUDED.seats,
    daily_price = EXCLUDED.daily_price,
    km_per_day = EXCLUDED.km_per_day,
    extra_km_rate = EXCLUDED.extra_km_rate,
    deposit_note = EXCLUDED.deposit_note,
    engine = EXCLUDED.engine,
    mileage = EXCLUDED.mileage,
    image_primary = EXCLUDED.image_primary,
    image_rear = EXCLUDED.image_rear,
    image_side = EXCLUDED.image_side,
    image_interior = EXCLUDED.image_interior,
    is_featured = EXCLUDED.is_featured,
    updated_at = NOW();

-- ------------------------------------------------------------
-- Default Pricing Configuration (No invented taxes or fees)
-- ------------------------------------------------------------
INSERT INTO pricing_config (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------
-- Services (idempotent insert)
-- ------------------------------------------------------------
INSERT INTO services (number, title, description, image, is_active)
SELECT v.number, v.title, v.description, v.image, v.is_active
FROM (VALUES
    ('01', 'Self-drive', 'The keys are yours. Choose your pace, your playlist and your own way through Lucknow and beyond.', '/images/services/self-drive.jpg', TRUE),
    ('02', 'Chauffeur-driven', 'A thoughtful, professional service that lets you settle in and enjoy the ride while we handle the wheel.', '/images/services/chauffeur.jpg', TRUE),
    ('03', 'Wedding journeys', 'A considered arrival for a day that deserves to feel like no other. Premium cars for your special day.', '/images/services/wedding.jpg', TRUE),
    ('04', 'Airport transfers', 'From Lucknow airport (Chaudhary Charan Singh International) to your destination, without waiting.', '/images/services/airport.jpg', TRUE),
    ('05', 'Corporate', 'Polished, dependable travel for meetings, roadshows and visiting teams in Lucknow.', '/images/services/corporate.jpg', TRUE),
    ('06', 'Outstation', 'Take the scenic route beyond Lucknow — Ayodhya, Varanasi, Agra, Delhi and more.', '/images/services/outstation.jpg', TRUE),
    ('07', 'Monthly', 'A more considered way to have the right car around for longer durations in Lucknow.', '/images/services/monthly.jpg', TRUE)
) AS v(number, title, description, image, is_active)
WHERE NOT EXISTS (SELECT 1 FROM services s WHERE s.number = v.number);
