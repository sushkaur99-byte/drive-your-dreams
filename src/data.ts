export type VehicleCategory = "SUV & Family" | "Luxury";
export type VehicleFuel = "Petrol" | "Diesel";
export type VehicleTransmission = "Manual" | "Automatic";
export type VehiclePhotoView = "primary" | "rear" | "side" | "interior" | "dashboard";

export type VehiclePhoto = {
  view: VehiclePhotoView;
  src: string;
  width: number;
  height: number;
};

export type VehicleBodyType = "Luxury" | "SUV" | "Sedan" | "MUV" | "Hatchback";

export type Vehicle = {
  bodyType?: VehicleBodyType;
  engine?: string;
  mileage?: string;
  slug: string;
  name: string;
  variant: string;
  year: number;
  category: VehicleCategory;
  fuel: VehicleFuel;
  transmission: VehicleTransmission;
  seats: 5 | 7;
  dailyPrice: number;
  kmPerDay: number;
  extraKm: number;
  deposit: string;
  securityDeposit?: number | null;
  availableForDates?: boolean;
  unavailableReason?: string | null;
  photos?: VehiclePhoto[];
};

export const vehicles: Vehicle[] = [
  {
    "slug": "mahindra-scorpio-n",
    "bodyType": "SUV",
    "engine": "2.2L mHawk Diesel (175 HP)",
    "mileage": "14.0 km/l",
    "name": "Mahindra Scorpio N",
    "variant": "Scorpio N",
    "year": 2024,
    "category": "SUV & Family",
    "fuel": "Diesel",
    "transmission": "Manual",
    "seats": 7,
    "dailyPrice": 5500,
    "kmPerDay": 220,
    "extraKm": 20,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/mahindra-scorpio-n/primary.jpg",
        "width": 1280,
        "height": 652
      },
      {
        "view": "rear",
        "src": "/images/vehicles/mahindra-scorpio-n/rear.jpg",
        "width": 1280,
        "height": 675
      }
    ]
  },
  {
    "slug": "hyundai-creta",
    "bodyType": "SUV",
    "engine": "1.5L CRDi Diesel (116 HP)",
    "mileage": "18.0 km/l",
    "name": "Hyundai Creta",
    "variant": "SX",
    "year": 2025,
    "category": "SUV & Family",
    "fuel": "Diesel",
    "transmission": "Manual",
    "seats": 5,
    "dailyPrice": 5000,
    "kmPerDay": 220,
    "extraKm": 20,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/hyundai-creta/primary.jpg",
        "width": 1280,
        "height": 768
      },
      {
        "view": "side",
        "src": "/images/vehicles/hyundai-creta/side.jpg",
        "width": 1229,
        "height": 553
      },
      {
        "view": "rear",
        "src": "/images/vehicles/hyundai-creta/rear.jpg",
        "width": 1095,
        "height": 845
      },
      {
        "view": "interior",
        "src": "/images/vehicles/hyundai-creta/interior.jpg",
        "width": 1280,
        "height": 853
      }
    ]
  },
  {
    "slug": "hyundai-verna",
    "bodyType": "Sedan",
    "engine": "1.5L Turbo GDi (160 HP)",
    "mileage": "17.0 km/l",
    "name": "Hyundai Verna",
    "variant": "SX (Petrol)",
    "year": 2025,
    "category": "SUV & Family",
    "fuel": "Petrol",
    "transmission": "Manual",
    "seats": 5,
    "dailyPrice": 4500,
    "kmPerDay": 220,
    "extraKm": 20,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/hyundai-verna/primary.jpg",
        "width": 1280,
        "height": 714
      },
      {
        "view": "side",
        "src": "/images/vehicles/hyundai-verna/side.jpg",
        "width": 1280,
        "height": 710
      },
      {
        "view": "rear",
        "src": "/images/vehicles/hyundai-verna/rear.jpg",
        "width": 1280,
        "height": 700
      }
    ]
  },
  {
    "slug": "mahindra-xuv700",
    "bodyType": "SUV",
    "engine": "2.2L mHawk CRDe (185 HP)",
    "mileage": "13.5 km/l",
    "name": "Mahindra XUV700",
    "variant": "XUV700",
    "year": 2024,
    "category": "SUV & Family",
    "fuel": "Diesel",
    "transmission": "Manual",
    "seats": 7,
    "dailyPrice": 7500,
    "kmPerDay": 220,
    "extraKm": 20,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/mahindra-xuv700/primary.jpg",
        "width": 1280,
        "height": 640
      },
      {
        "view": "rear",
        "src": "/images/vehicles/mahindra-xuv700/rear.jpg",
        "width": 1280,
        "height": 689
      },
      {
        "view": "interior",
        "src": "/images/vehicles/mahindra-xuv700/interior.jpg",
        "width": 1280,
        "height": 607
      }
    ]
  },
  {
    "slug": "honda-city",
    "bodyType": "Sedan",
    "engine": "1.5L i-VTEC DOHC (121 HP)",
    "mileage": "17.8 km/l",
    "name": "Honda City",
    "variant": "VX",
    "year": 2025,
    "category": "SUV & Family",
    "fuel": "Petrol",
    "transmission": "Manual",
    "seats": 5,
    "dailyPrice": 3500,
    "kmPerDay": 220,
    "extraKm": 15,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/honda-city/primary.jpg",
        "width": 1280,
        "height": 720
      },
      {
        "view": "side",
        "src": "/images/vehicles/honda-city/side.jpg",
        "width": 1280,
        "height": 853
      },
      {
        "view": "rear",
        "src": "/images/vehicles/honda-city/rear.jpg",
        "width": 1280,
        "height": 914
      },
      {
        "view": "interior",
        "src": "/images/vehicles/honda-city/interior.jpg",
        "width": 1280,
        "height": 853
      }
    ]
  },
  {
    "slug": "mahindra-scorpio-classic",
    "bodyType": "SUV",
    "engine": "2.2L mHawk Diesel (132 HP)",
    "mileage": "14.5 km/l",
    "name": "Mahindra Scorpio Classic",
    "variant": "S11",
    "year": 2021,
    "category": "SUV & Family",
    "fuel": "Diesel",
    "transmission": "Manual",
    "seats": 7,
    "dailyPrice": 7500,
    "kmPerDay": 220,
    "extraKm": 20,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/mahindra-scorpio-classic/primary.jpg",
        "width": 1280,
        "height": 960
      },
      {
        "view": "rear",
        "src": "/images/vehicles/mahindra-scorpio-classic/rear.jpg",
        "width": 1280,
        "height": 777
      }
    ]
  },
  {
    "slug": "kia-sonet",
    "bodyType": "Hatchback",
    "engine": "1.2L Smartstream (83 HP)",
    "mileage": "18.4 km/l",
    "name": "Kia Sonet",
    "variant": "HTK+",
    "year": 2025,
    "category": "SUV & Family",
    "fuel": "Petrol",
    "transmission": "Manual",
    "seats": 5,
    "dailyPrice": 3500,
    "kmPerDay": 220,
    "extraKm": 15,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/kia-sonet/primary.jpg",
        "width": 1280,
        "height": 768
      },
      {
        "view": "rear",
        "src": "/images/vehicles/kia-sonet/rear.jpg",
        "width": 1280,
        "height": 853
      },
      {
        "view": "interior",
        "src": "/images/vehicles/kia-sonet/interior.jpg",
        "width": 964,
        "height": 542
      }
    ]
  },
  {
    "slug": "maruti-suzuki-ciaz",
    "bodyType": "Sedan",
    "engine": "1.5L K15 Smart Hybrid (105 HP)",
    "mileage": "20.6 km/l",
    "name": "Maruti Suzuki Ciaz",
    "variant": "Alpha",
    "year": 2019,
    "category": "SUV & Family",
    "fuel": "Petrol",
    "transmission": "Manual",
    "seats": 5,
    "dailyPrice": 4000,
    "kmPerDay": 220,
    "extraKm": 15,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/maruti-suzuki-ciaz/primary.jpg",
        "width": 1280,
        "height": 751
      },
      {
        "view": "side",
        "src": "/images/vehicles/maruti-suzuki-ciaz/side.jpg",
        "width": 1280,
        "height": 708
      },
      {
        "view": "rear",
        "src": "/images/vehicles/maruti-suzuki-ciaz/rear.jpg",
        "width": 1280,
        "height": 775
      },
      {
        "view": "interior",
        "src": "/images/vehicles/maruti-suzuki-ciaz/interior.jpg",
        "width": 1280,
        "height": 811
      }
    ]
  },
  {
    "slug": "kia-carens",
    "bodyType": "MUV",
    "engine": "1.5L CRDi VGT (115 HP)",
    "mileage": "16.8 km/l",
    "name": "Kia Carens",
    "variant": "Prestige",
    "year": 2026,
    "category": "SUV & Family",
    "fuel": "Diesel",
    "transmission": "Manual",
    "seats": 7,
    "dailyPrice": 7000,
    "kmPerDay": 220,
    "extraKm": 15,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/kia-carens/primary.jpg",
        "width": 1280,
        "height": 768
      },
      {
        "view": "rear",
        "src": "/images/vehicles/kia-carens/rear.jpg",
        "width": 1280,
        "height": 721
      },
      {
        "view": "interior",
        "src": "/images/vehicles/kia-carens/interior.jpg",
        "width": 1280,
        "height": 768
      }
    ]
  },
  {
    "slug": "hyundai-venue",
    "bodyType": "SUV",
    "engine": "1.2L Kappa Petrol (83 HP)",
    "mileage": "17.5 km/l",
    "name": "Hyundai Venue",
    "variant": "S (Petrol)",
    "year": 2024,
    "category": "SUV & Family",
    "fuel": "Petrol",
    "transmission": "Manual",
    "seats": 5,
    "dailyPrice": 3500,
    "kmPerDay": 220,
    "extraKm": 15,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/hyundai-venue/primary.jpg",
        "width": 1280,
        "height": 715
      },
      {
        "view": "rear",
        "src": "/images/vehicles/hyundai-venue/rear.jpg",
        "width": 1280,
        "height": 753
      },
      {
        "view": "interior",
        "src": "/images/vehicles/hyundai-venue/interior.jpg",
        "width": 1280,
        "height": 960
      }
    ]
  },
  {
    "slug": "audi-a6-matrix",
    "bodyType": "Luxury",
    "engine": "2.0L TDI Ultra (190 HP)",
    "mileage": "16.5 km/l",
    "name": "Audi A6 Matrix",
    "variant": "A6 Matrix",
    "year": 2019,
    "category": "Luxury",
    "fuel": "Diesel",
    "transmission": "Automatic",
    "seats": 5,
    "dailyPrice": 29999,
    "kmPerDay": 200,
    "extraKm": 50,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/audi-a6-matrix/primary.jpg",
        "width": 1280,
        "height": 775
      },
      {
        "view": "side",
        "src": "/images/vehicles/audi-a6-matrix/side.jpg",
        "width": 1280,
        "height": 853
      },
      {
        "view": "rear",
        "src": "/images/vehicles/audi-a6-matrix/rear.jpg",
        "width": 1280,
        "height": 856
      },
      {
        "view": "interior",
        "src": "/images/vehicles/audi-a6-matrix/interior.jpg",
        "width": 1280,
        "height": 960
      }
    ]
  },
  {
    "slug": "bmw-520d",
    "bodyType": "Luxury",
    "engine": "2.0L TwinPower Turbo (190 HP)",
    "mileage": "18.2 km/l",
    "name": "BMW 520d",
    "variant": "F10",
    "year": 2017,
    "category": "Luxury",
    "fuel": "Diesel",
    "transmission": "Automatic",
    "seats": 5,
    "dailyPrice": 25999,
    "kmPerDay": 200,
    "extraKm": 40,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/bmw-520d/primary.jpg",
        "width": 1280,
        "height": 960
      },
      {
        "view": "rear",
        "src": "/images/vehicles/bmw-520d/rear.jpg",
        "width": 1280,
        "height": 643
      },
      {
        "view": "interior",
        "src": "/images/vehicles/bmw-520d/interior.jpg",
        "width": 1280,
        "height": 654
      }
    ]
  },
  {
    "slug": "mahindra-thar-roxx",
    "bodyType": "SUV",
    "engine": "2.2L mHawk 4x4 Diesel (175 HP)",
    "mileage": "13.8 km/l",
    "name": "Mahindra Thar ROXX",
    "variant": "AX7 L (4x4)",
    "year": 2026,
    "category": "SUV & Family",
    "fuel": "Diesel",
    "transmission": "Manual",
    "seats": 5,
    "dailyPrice": 6500,
    "kmPerDay": 220,
    "extraKm": 25,
    "deposit": "To be discussed manually",
    "photos": [
      {
        "view": "primary",
        "src": "/images/vehicles/mahindra-thar-roxx/primary.jpg",
        "width": 1280,
        "height": 720
      },
      {
        "view": "side",
        "src": "/images/vehicles/mahindra-thar-roxx/side.jpg",
        "width": 1280,
        "height": 1059
      },
      {
        "view": "rear",
        "src": "/images/vehicles/mahindra-thar-roxx/rear.jpg",
        "width": 1280,
        "height": 913
      }
    ]
  }
];

export const featuredVehicleSlugs = [
  "audi-a6-matrix",
  "bmw-520d",
  "mahindra-thar-roxx",
  "mahindra-xuv700",
] as const;

export const GST_RATE_PERCENT = 18;

export function calculateGstBreakdown(baseAmount: number, ratePercent: number = GST_RATE_PERCENT) {
  const safeBase = Math.round((Number(baseAmount) || 0) * 100) / 100;
  const safeRate = Number.isFinite(ratePercent) && ratePercent > 0 ? ratePercent : GST_RATE_PERCENT;
  const gstAmount = Math.round((safeBase * safeRate) / 100);
  const totalWithGst = Math.round((safeBase + gstAmount) * 100) / 100;
  return {
    baseAmount: safeBase,
    gstRatePercent: safeRate,
    gstAmount,
    totalWithGst,
  };
}

export function formatINR(amount: number): string {
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(amount)}`;
}

export type Service = {
  number: string;
  title: string;
  description: string;
  image: string;
};

export const services: Service[] = [
  {
    number: "01",
    title: "Self-drive",
    description: "The keys are yours. Choose your pace, your playlist and your own way there.",
    image: "/images/services/self-drive.jpg",
  },
  {
    number: "02",
    title: "Chauffeur-driven",
    description: "A thoughtful, professional service that lets you settle in and enjoy the ride.",
    image: "/images/services/chauffeur.jpg",
  },
  {
    number: "03",
    title: "Wedding journeys",
    description: "A considered arrival for a day that deserves to feel like no other.",
    image: "/images/services/wedding.jpg",
  },
  {
    number: "04",
    title: "Airport transfers",
    description: "From terminal to destination, without the waiting or the wondering.",
    image: "/images/services/airport.jpg",
  },
  {
    number: "05",
    title: "Corporate",
    description: "Polished, dependable travel for meetings, roadshows and visiting teams.",
    image: "/images/services/corporate.jpg",
  },
  {
    number: "06",
    title: "Outstation",
    description: "Take the scenic route, with the right car for every mile beyond the city.",
    image: "/images/services/outstation.jpg",
  },
  {
    number: "07",
    title: "Monthly",
    description: "A more considered way to have the right car around for longer.",
    image: "/images/services/monthly.jpg",
  },
];


export type Offer = {
  code: string;
  tag?: string;
  title: string;
  discount: string;
  description: string;
  validity: string;
  minDays: number;
  badge: string;
  category?: string;
  ctaLabel?: string;
  ctaTo?: string;
};

// Curated concierge-backed service packages (no unbacked coupon codes or fabricated discounts).
export const offers: Offer[] = [
  {
    code: "wedding-fleet",
    tag: "CONCIERGE",
    title: "Wedding Fleet Package",
    discount: "WEDDING",
    description:
      "Coordinated luxury sedans and SUVs for bridal arrivals, baraat processions, and family guest transfers in Lucknow.",
    validity: "Custom concierge quote",
    minDays: 1,
    badge: "Weddings",
    category: "Luxury",
    ctaLabel: "Enquire Now",
    ctaTo: "/contact",
  },
  {
    code: "outstation-travel",
    tag: "MULTI-DAY",
    title: "Outstation Travel Package",
    discount: "OUTSTATION",
    description:
      "Spacious SUVs and sedans prepared for intercity family journeys and highway itineraries across Uttar Pradesh.",
    validity: "Transparent daily rates",
    minDays: 2,
    badge: "Family & SUV",
    category: "SUV & Family",
    ctaLabel: "Explore Fleet",
    ctaTo: "/fleet",
  },
  {
    code: "corporate-monthly",
    tag: "MONTHLY",
    title: "Corporate Monthly Package",
    discount: "CORPORATE",
    description:
      "Dedicated executive vehicles and recurring scheduling for visiting leadership and business delegations in Lucknow.",
    validity: "Tailored scheduling",
    minDays: 7,
    badge: "Corporate",
    category: "Luxury",
    ctaLabel: "Contact Desk",
    ctaTo: "/contact",
  },
  {
    code: "airport-transfer",
    tag: "LKO · CITY",
    title: "Airport Transfer Package",
    discount: "AIRPORT",
    description:
      "Planned pickups and drop-offs for Chaudhary Charan Singh International Airport (LKO) and city destinations.",
    validity: "Scheduled transfers",
    minDays: 1,
    badge: "Airport Special",
    category: "SUV & Family",
    ctaLabel: "Explore Fleet",
    ctaTo: "/fleet",
  },
];


export type Testimonial = {
  id: string;
  rating: number;
  quote: string;
  customerName: string;
  initials: string;
  serviceCategory: string;
  location: string;
  verifiedBooking: boolean;
  isSample?: boolean;
};

export const sampleTestimonials: Testimonial[] = [
  {
    id: "sample-1",
    rating: 5,
    customerName: "Sample Guest — Wedding",
    initials: "WG",
    serviceCategory: "Wedding & Chauffeur Service",
    location: "Gomti Nagar, Lucknow",
    quote:
      "Sample preview quote: Highlight a guest's experience with bridal sedan presentation, chauffeur etiquette, and punctual airport handover in Lucknow.",
    verifiedBooking: false,
    isSample: true,
  },
  {
    id: "sample-2",
    rating: 5,
    customerName: "Sample Guest — Corporate",
    initials: "CG",
    serviceCategory: "Corporate Chauffeur Drive",
    location: "Hazratganj, Lucknow",
    quote:
      "Sample preview quote: Share genuine business traveller feedback covering vehicle comfort, quiet cabins, and seamless schedule coordination.",
    verifiedBooking: false,
    isSample: true,
  },
  {
    id: "sample-3",
    rating: 5,
    customerName: "Sample Guest — Outstation",
    initials: "OG",
    serviceCategory: "Self-Drive Outstation",
    location: "Lucknow · Ayodhya Route",
    quote:
      "Sample preview quote: Feature authentic family journey reviews noting transparent kilometre allowances, spotless interiors, and road support.",
    verifiedBooking: false,
    isSample: true,
  },
];
