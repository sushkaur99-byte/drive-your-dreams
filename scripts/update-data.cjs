const fs = require('fs');
let content = fs.readFileSync('src/data.ts', 'utf8');

// Update Vehicle type if not already updated
if (!content.includes('export type VehicleBodyType')) {
  content = content.replace(
    'export type Vehicle = {',
    'export type VehicleBodyType = "Luxury" | "SUV" | "Sedan" | "MUV" | "Hatchback";\n\nexport type Vehicle = {\n  bodyType?: VehicleBodyType;\n  engine?: string;\n  mileage?: string;'
  );
}

// Body types & specs mapping for the 13 vehicles
const specs = {
  'mahindra-scorpio-n': { bodyType: 'SUV', engine: '2.2L mHawk Diesel (175 HP)', mileage: '14.0 km/l' },
  'hyundai-creta': { bodyType: 'SUV', engine: '1.5L CRDi Diesel (116 HP)', mileage: '18.0 km/l' },
  'hyundai-verna': { bodyType: 'Sedan', engine: '1.5L Turbo GDi (160 HP)', mileage: '17.0 km/l' },
  'mahindra-xuv700': { bodyType: 'SUV', engine: '2.2L mHawk CRDe (185 HP)', mileage: '13.5 km/l' },
  'honda-city': { bodyType: 'Sedan', engine: '1.5L i-VTEC DOHC (121 HP)', mileage: '17.8 km/l' },
  'mahindra-scorpio-classic': { bodyType: 'SUV', engine: '2.2L mHawk Diesel (132 HP)', mileage: '14.5 km/l' },
  'kia-sonet': { bodyType: 'Hatchback', engine: '1.2L Smartstream (83 HP)', mileage: '18.4 km/l' },
  'maruti-suzuki-ciaz': { bodyType: 'Sedan', engine: '1.5L K15 Smart Hybrid (105 HP)', mileage: '20.6 km/l' },
  'kia-carens': { bodyType: 'MUV', engine: '1.5L CRDi VGT (115 HP)', mileage: '16.8 km/l' },
  'hyundai-venue': { bodyType: 'SUV', engine: '1.2L Kappa Petrol (83 HP)', mileage: '17.5 km/l' },
  'audi-a6-matrix': { bodyType: 'Luxury', engine: '2.0L TDI Ultra (190 HP)', mileage: '16.5 km/l' },
  'bmw-520d': { bodyType: 'Luxury', engine: '2.0L TwinPower Turbo (190 HP)', mileage: '18.2 km/l' },
  'mahindra-thar-roxx': { bodyType: 'SUV', engine: '2.2L mHawk 4x4 Diesel (175 HP)', mileage: '13.8 km/l' }
};

for (const [slug, spec] of Object.entries(specs)) {
  const target = '"slug": "' + slug + '",';
  if (!content.includes('"bodyType": "' + spec.bodyType + '"')) {
    const replacement = '"slug": "' + slug + '",\n    "bodyType": "' + spec.bodyType + '",\n    "engine": "' + spec.engine + '",\n    "mileage": "' + spec.mileage + '",';
    content = content.replace(target, replacement);
  }
}

// Add Offers data at the end if not already present
if (!content.includes('export const offers')) {
  const offersData = `

export type Offer = {
  code: string;
  title: string;
  discount: string;
  description: string;
  validity: string;
  minDays: number;
  badge: string;
  category?: string;
};

export const offers: Offer[] = [
  {
    code: "NAWABI15",
    title: "Nawabi Luxury Special",
    discount: "15% OFF",
    description: "Experience royal travel with 15% discount on our flagship Luxury Sedans (Audi A6 Matrix & BMW 520d) for 2+ days rentals.",
    validity: "Valid till 31 Dec 2026",
    minDays: 2,
    badge: "Most Popular",
    category: "Luxury",
  },
  {
    code: "AIRPORT10",
    title: "Airport Concierge Special",
    discount: "10% OFF",
    description: "Complimentary VIP curbside delivery at Chaudhary Charan Singh International Airport (Amausi) with 10% off your booking.",
    validity: "All year round",
    minDays: 1,
    badge: "Airport Special",
    category: "All",
  },
  {
    code: "WEEKEND20",
    title: "Weekend Expressway Escape",
    discount: "20% OFF",
    description: "Rent any of our 7-seater SUVs (Scorpio N, XUV700, Carens) for a 3-day weekend road trip across UP.",
    validity: "Friday to Monday",
    minDays: 3,
    badge: "Family & SUV",
    category: "SUV & Family",
  },
  {
    code: "WEDDINGLKO",
    title: "Awadh Royal Wedding Package",
    discount: "₹5,000 FLAT OFF",
    description: "Chauffeur-driven luxury bridal car convoy package with floral decoration concierge and priority dispatch.",
    validity: "Wedding Season 2026",
    minDays: 1,
    badge: "Weddings",
    category: "Luxury",
  },
];
`;
  content += offersData;
}

fs.writeFileSync('src/data.ts', content, 'utf8');
console.log('src/data.ts updated successfully');
