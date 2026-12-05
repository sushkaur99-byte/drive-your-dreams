import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowIcon,
  BookingSearchPanel,
  DoorstepAddressField,
  type DoorstepCoordinates,
  DROP_LOCATION_OPTIONS,
  FleetFilterControls,
  type FleetFilterValues,
  PICKUP_LOCATION_OPTIONS,
  PageIntro,
  Photo,
  SAME_AS_PICKUP_VALUE,
  SectionHeading,
  TimeSlotPicker,
  TextLink,
  VehicleCard,
  formatLocalIsoDate,
  isDoorstepLocation,
  parseTimeToMinutes,
} from "./components";
import { useAuth } from "./auth";
import { EditorialCarousel } from "./EditorialCarousel";
import { HeroServicesWidget } from "./HeroServicesWidget";
import {
  calculateGstBreakdown,
  featuredVehicleSlugs,
  formatINR,
  GST_RATE_PERCENT,
  services,
  vehicles,
  offers,
  type Vehicle,
} from "./data";
import {
  AnimatedCounter,
  LUXURY_EASE,
  ParallaxBackdrop,
  Reveal,
  SPRING_TACTILE,
  StaggerGroup,
  StaggerItem,
  TACTILE_TAP,
  VIEWPORT_ONCE,
  cinematicImageVariant,
  fadeSlideXVariant,
  fadeUpVariant,
  scaleRevealVariant,
  staggerContainer,
} from "./motion";
import type { PlatformDialogMode } from "./workspaces";
import { Icon, type IconName } from "./icons";
import {
  Car,
  Fuel,
  Users,
  Gauge,
  MapPin,
  ShieldCheck,
  CheckCircle2,
  Phone,
  Sparkles,
  ArrowRight,
  Tag,
  Plane,
  Receipt,
} from "lucide-react";

const homeServices: {
  icon: IconName;
  label: string;
  number: string;
  desc: string;
  image: string;
  alt: string;
}[] = [
  {
    icon: "steering",
    label: "Self-Drive Rentals",
    number: "01",
    desc: "Total freedom across Lucknow and regional highways.",
    image: "/images/services/self-drive-tile.jpg",
    alt: "Self-Drive Car Rentals editorial illustration",
  },
  {
    icon: "chauffeur",
    label: "Chauffeur Driven",
    number: "02",
    desc: "Attentive, uniformed chauffeurs for effortless journeys.",
    image: "/images/services/chauffeur-driven-tile.jpg",
    alt: "Chauffeur-Driven Car Service editorial illustration",
  },
  {
    icon: "rings",
    label: "Wedding Cars",
    number: "03",
    desc: "Regal convoys and flagship luxury sedans for ceremonies.",
    image: "/images/services/wedding-cars-tile.jpg",
    alt: "Wedding Car Rentals editorial illustration",
  },
  {
    icon: "plane",
    label: "Airport Transfers",
    number: "04",
    desc: "VIP curb greeting at CCS International Airport (Amausi).",
    image: "/images/services/airport-transfers-tile.jpg",
    alt: "Airport Transfers editorial illustration",
  },
  {
    icon: "briefcase",
    label: "Corporate Rentals",
    number: "05",
    desc: "Executive sedans for summit delegations & executives.",
    image: "/images/services/corporate-rentals-tile.jpg",
    alt: "Corporate Car Rentals editorial illustration",
  },
  {
    icon: "route",
    label: "Outstation Trips",
    number: "06",
    desc: "Expressway touring to Ayodhya, Varanasi, Agra & Delhi.",
    image: "/images/services/outstation-trips-tile.jpg",
    alt: "Outstation Trips editorial illustration",
  },
];

const whyChooseUsPoints: {
  id: string;
  icon: "car" | "steering" | "plane" | "receipt";
  title: string;
  copy: string;
}[] = [
  {
    id: "fleet",
    icon: "car",
    title: "Handpicked Luxury Fleet",
    copy: "Showroom-ready BMWs, Audis and premium SUVs.",
  },
  {
    id: "comfort",
    icon: "steering",
    title: "Self-Drive & Chauffeur Comfort",
    copy: "Drive yourself, or relax with a trained chauffeur.",
  },
  {
    id: "handover",
    icon: "plane",
    title: "Airport & Doorstep Handover",
    copy: "Delivered at Amausi Airport or anywhere in Lucknow.",
  },
  {
    id: "rates",
    icon: "receipt",
    title: "Transparent & Predictable Rates",
    copy: "Clear daily rates with no hidden charges.",
  },
];

const lucknowHubs = [
  {
    name: "CCS International Airport",
    area: "Amausi, Terminal 2 & 3",
    desc: "Direct curb handover upon landing in Lucknow. Step off your flight and straight into your waiting car.",
  },
  {
    name: "Hazratganj & Downtown",
    area: "Central Lucknow",
    desc: "Heritage shopping, royal dining, and business meetings in the historic heart of the Nawabi capital.",
  },
  {
    name: "Gomti Nagar & Shaheed Path",
    area: "Modern Lucknow & IT City",
    desc: "Expansive boulevards, luxury hotels, upscale residences, and fast highway access.",
  },
  {
    name: "Outstation Expeditions",
    area: "Ayodhya · Varanasi · Agra · Kanpur",
    desc: "Intercity luxury rentals for pilgrimage circuits, wedding convoys, and expressway touring.",
  },
];

const serviceIconNames: Record<string, IconName> = {
  "01": "steering",
  "02": "chauffeur",
  "03": "rings",
  "04": "plane",
  "05": "briefcase",
  "06": "route",
  "07": "car",
};

const priceBounds = {
  minimum: Math.min(...vehicles.map((vehicle) => vehicle.dailyPrice)),
  maximum: Math.max(...vehicles.map((vehicle) => vehicle.dailyPrice)),
};

const featuredVehicles = featuredVehicleSlugs.map((slug) => {
  const vehicle = vehicles.find((item) => item.slug === slug);
  if (!vehicle) throw new Error(`Featured vehicle "${slug}" is missing from the vehicle data.`);
  return vehicle;
});

const ITINERARY_KEYS = [
  "pickup",
  "drop",
  "pickupAddress",
  "dropAddress",
  "pickupLat",
  "pickupLng",
  "dropLat",
  "dropLng",
  "from",
  "to",
  "pickupTime",
  "returnTime",
] as const;

type PriceBounds = { minimum: number; maximum: number };

function readFleetFilters(params: URLSearchParams, bounds: PriceBounds = priceBounds): FleetFilterValues {
  const rawCategory = params.get("category");
  const category = rawCategory || "All";
  const rawFuel = params.get("fuel");
  const fuel: FleetFilterValues["fuel"] = rawFuel === "Petrol" || rawFuel === "Diesel" ? rawFuel : "All";
  const rawTransmission = params.get("transmission");
  const transmission: FleetFilterValues["transmission"] =
    rawTransmission === "Manual" || rawTransmission === "Automatic" ? rawTransmission : "All";
  const rawSeats = params.get("seats");
  const seats: FleetFilterValues["seats"] = rawSeats === "5" || rawSeats === "7" ? rawSeats : "All";
  const rawSort = params.get("sort");
  const sort: FleetFilterValues["sort"] = rawSort === "price-asc" || rawSort === "price-desc" ? rawSort : "default";

  const parsePrice = (key: string, fallback: number) => {
    const rawValue = params.get(key);
    if (rawValue === null || rawValue.trim() === "") return fallback;
    const value = Number(rawValue);
    return Number.isFinite(value) ? Math.min(bounds.maximum, Math.max(bounds.minimum, value)) : fallback;
  };
  let minPrice = parsePrice("minPrice", bounds.minimum);
  let maxPrice = parsePrice("maxPrice", bounds.maximum);
  if (minPrice > maxPrice) {
    minPrice = bounds.minimum;
    maxPrice = bounds.maximum;
  }

  return {
    query: params.get("q") ?? "",
    category,
    fuel,
    transmission,
    seats,
    minPrice,
    maxPrice,
    sort,
  };
}

function buildFleetParams(
  values: FleetFilterValues,
  currentParams?: URLSearchParams,
  bounds: PriceBounds = priceBounds
): URLSearchParams {
  const params = new URLSearchParams();
  if (currentParams) {
    for (const key of ITINERARY_KEYS) {
      const existing = currentParams.get(key);
      if (existing) params.set(key, existing);
    }
  }
  if (values.query.trim()) params.set("q", values.query);
  if (values.category !== "All" && values.category !== "All Cars") params.set("category", values.category);
  if (values.fuel !== "All") params.set("fuel", values.fuel);
  if (values.transmission !== "All") params.set("transmission", values.transmission);
  if (values.seats !== "All") params.set("seats", values.seats);
  if (values.minPrice !== bounds.minimum) params.set("minPrice", String(values.minPrice));
  if (values.maxPrice !== bounds.maximum) params.set("maxPrice", String(values.maxPrice));
  if (values.sort !== "default") params.set("sort", values.sort);
  return params;
}

function vehicleMatchesFilters(vehicle: Vehicle, filters: FleetFilterValues): boolean {
  const searchText = `${vehicle.name} ${vehicle.variant} ${vehicle.bodyType || ""} ${vehicle.fuel} ${vehicle.transmission} ${vehicle.year}`.toLocaleLowerCase();

  const categoryMatch = (() => {
    if (!filters.category || filters.category === "All" || filters.category === "All Cars") return true;
    if (filters.category === "Luxury") return vehicle.category === "Luxury" || vehicle.bodyType === "Luxury";
    if (filters.category === "SUV") return vehicle.bodyType === "SUV";
    if (filters.category === "Sedan") return vehicle.bodyType === "Sedan";
    if (filters.category === "MUV") return vehicle.bodyType === "MUV";
    if (filters.category === "Hatchback") return vehicle.bodyType === "Hatchback";
    return vehicle.category === filters.category || vehicle.bodyType === filters.category;
  })();

  return (
    (!filters.query.trim() || searchText.includes(filters.query.trim().toLocaleLowerCase())) &&
    categoryMatch &&
    (filters.fuel === "All" || vehicle.fuel === filters.fuel) &&
    (filters.transmission === "All" || vehicle.transmission === filters.transmission) &&
    (filters.seats === "All" || vehicle.seats === Number(filters.seats)) &&
    vehicle.dailyPrice >= filters.minPrice &&
    vehicle.dailyPrice <= filters.maxPrice
  );
}

function ServiceRevealSlot({
  index,
  children,
}: {
  index: number;
  children: ReactNode;
}) {
  const slotRef = useRef<HTMLDivElement>(null);
  const [isRevealed, setIsRevealed] = useState<boolean>(() =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  useEffect(() => {
    if (isRevealed) return;
    const node = slotRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setIsRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isRevealed]);

  return (
    <div
      className={`service-feature-slot service-reveal${isRevealed ? " is-revealed" : ""}`}
      ref={slotRef}
      style={{ "--service-reveal-delay": `${(index % 3) * 110}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

// ============================================================================
// 1. HOME PAGE
// ============================================================================

export function HomePage({
  onOpenDialog,
}: {
  onOpenDialog: (mode: PlatformDialogMode) => void;
}) {
  const promoRef = useRef<HTMLElement>(null);
  const shouldReduceMotion = useReducedMotion();

  return (
    <div className="home-page">
      {/* Hero Section: Deep Navy & Electric Cobalt Cinema Composition */}
      <section className="home-hero">
        <div aria-hidden="true" className="home-hero-glow" />
        <div className="home-hero-grid">
          <StaggerGroup className="home-hero-content" delayChildren={0} immediate stagger={0.05}>
            <StaggerItem distance={10} duration={0.34}>
              <div className="hero-location-badge">
                <span className="hero-badge-dot">⚜</span>
                <span className="hero-badge-text">LUCKNOW · PREMIER LUXURY CAR RENTALS</span>
              </div>
            </StaggerItem>
            <StaggerItem distance={14} duration={0.38}>
              <h1>
                Your Journey.<br />
                <em>Your Rules.</em>
              </h1>
            </StaggerItem>
            <StaggerItem distance={12} duration={0.36}>
              <p>
                Discover premium self-drive and chauffeur-driven car rentals in Lucknow, designed around your journey.
              </p>
            </StaggerItem>
            <StaggerItem distance={10} duration={0.34}>
              <div className="hero-actions">
                <motion.a
                  className="button button--navy home-hero-cta-primary"
                  href="#booking"
                  whileHover={{ y: -2 }}
                  whileTap={TACTILE_TAP}
                >
                  Book a Car <ArrowRight size={16} />
                </motion.a>
                <motion.div
                  style={{ display: "inline-flex" }}
                  whileHover={{ y: -2 }}
                  whileTap={TACTILE_TAP}
                >
                  <Link className="button button--outline home-hero-cta-secondary" to="/fleet">
                    Explore Fleet <ArrowIcon />
                  </Link>
                </motion.div>
              </div>
            </StaggerItem>
          </StaggerGroup>
          <HeroServicesWidget />
        </div>
      </section>

      {/* Booking Search Panel Below Hero */}
      <BookingSearchPanel onOpenBooking={() => onOpenDialog("booking")} />

      {/* Compact Editorial Quote Transition Band */}
      <motion.section
        aria-label="Drive Your Dreams philosophy"
        className="editorial-quote-band"
        initial={{ opacity: 0, y: 14 }}
        transition={{ duration: 0.48, ease: LUXURY_EASE }}
        viewport={{ once: true, amount: 0.05 }}
        whileInView={{ opacity: 1, y: 0 }}
      >
        <div className="container editorial-quote-inner">
          <div aria-hidden="true" className="editorial-quote-ornament">
            <span className="editorial-quote-line" />
            <span className="editorial-quote-emblem">⚜</span>
            <span className="editorial-quote-line" />
          </div>
          <blockquote className="editorial-quote-main">
            &ldquo;The road is yours. Make every mile memorable.&rdquo;
          </blockquote>
          <p className="editorial-quote-sub">
            From everyday drives to unforgettable getaways, find the perfect car for every journey.
          </p>
          <div aria-hidden="true" className="editorial-quote-divider" />
        </div>
      </motion.section>

      {/* Featured Fleet Carousel */}
      <section className="section section--ivory section--collection" id="collection">
        <div className="container fleet-section-content">
          <motion.div
            className="fleet-heading"
            initial={{ opacity: 0, y: 14 }}
            transition={{ duration: 0.45, ease: LUXURY_EASE }}
            viewport={{ once: true, amount: 0.05 }}
            whileInView={{ opacity: 1, y: 0 }}
          >
            <span className="section-overline">
              <span>OUR FEATURED FLEET</span>
            </span>
            <h2>
              Premium Vehicles.<br />
              Unmatched Experience.
            </h2>
            <TextLink to="/fleet">View All 13 Cars</TextLink>
          </motion.div>
          <EditorialCarousel vehicles={featuredVehicles} />
        </div>
      </section>

      {/* Why Choose Us — Two-Column Split with Full-Bleed Bara Imambara Archways */}
      <section className="section--sand why-choose-split-section" id="why-choose-us">
        <div className="why-choose-split">
          <div className="why-choose-media">
            <motion.img
              alt="Bara Imambara in Lucknow framed through warm sandstone arches at golden hour"
              className="why-choose-media-img"
              decoding="async"
              initial={shouldReduceMotion ? { opacity: 1, scale: 1 } : { opacity: 0.72, scale: 1.05 }}
              loading="lazy"
              src="/images/why-choose/bara-imambara.jpg"
              transition={{ duration: 0.85, ease: LUXURY_EASE }}
              viewport={VIEWPORT_ONCE}
              whileInView={{ opacity: 1, scale: 1 }}
            />
          </div>

          <div className="why-choose-content">
            <div className="why-choose-content-inner">
              <StaggerGroup className="section-title why-choose-heading" stagger={0.08}>
                <StaggerItem distance={12}>
                  <span className="section-overline">
                    <span>THE DYD DISTINCTION</span>
                  </span>
                </StaggerItem>
                <StaggerItem distance={18}>
                  <h2>Why Choose Drive Your Dreams</h2>
                </StaggerItem>
                <StaggerItem distance={14}>
                  <p className="section-subtitle">
                    Crafted for discerning travellers who demand reliability, discretion, and automotive excellence in Lucknow.
                  </p>
                </StaggerItem>
              </StaggerGroup>

              <motion.div
                className="why-us-grid"
                initial="hidden"
                variants={staggerContainer(0.08, 0.04)}
                viewport={VIEWPORT_ONCE}
                whileInView="visible"
              >
                {whyChooseUsPoints.map((item) => (
                  <motion.div
                    className="why-us-item"
                    key={item.id}
                    variants={fadeUpVariant(18, 0.48)}
                  >
                    <span aria-hidden="true" className="why-us-icon-badge">
                      {item.icon === "car" && <Car size={18} strokeWidth={1.85} />}
                      {item.icon === "steering" && <Icon name="steering" width={18} height={18} />}
                      {item.icon === "plane" && <Plane size={18} strokeWidth={1.85} />}
                      {item.icon === "receipt" && <Receipt size={18} strokeWidth={1.85} />}
                    </span>
                    <div className="why-us-body">
                      <h3>{item.title}</h3>
                      <p>{item.copy}</p>
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            </div>
          </div>
        </div>
      </section>

      {/* Services */}
      <section className="section section--ivory services-section" id="services">
        <div className="container">
          <StaggerGroup className="section-title text-center" stagger={0.08}>
            <StaggerItem distance={12}>
              <span className="section-overline">
                <span>OUR RENTAL SERVICES</span>
              </span>
            </StaggerItem>
            <StaggerItem distance={18}>
              <h2>More Than Just a Car Rental</h2>
            </StaggerItem>
            <StaggerItem distance={14}>
              <p className="section-subtitle">
                Tailored mobility solutions for Lucknow airport, business delegates, and grand wedding celebrations.
              </p>
            </StaggerItem>
          </StaggerGroup>
          <div className="service-cards-grid">
            {homeServices.map((service, index) => (
              <ServiceRevealSlot index={index} key={service.number}>
                <article className="service-feature-card">
                  <div className="service-feature-header">
                    <span className="service-feature-num">{service.number}</span>
                    <div className="service-feature-icon">
                      <Icon name={service.icon} />
                    </div>
                  </div>
                  <div className="service-feature-body">
                    <h3 className="service-feature-title-sr">{service.label}</h3>
                    <p>{service.desc}</p>
                    <span className="service-feature-link">
                      Learn more{" "}
                      <span style={{ display: "inline-flex" }}>
                        <ArrowRight size={14} />
                      </span>
                    </span>
                  </div>
                  <div className="service-feature-media">
                    <img
                      alt={service.alt}
                      decoding="async"
                      loading="lazy"
                      src={service.image}
                    />
                  </div>
                </article>
              </ServiceRevealSlot>
            ))}
          </div>
        </div>
      </section>

      {/* Lucknow / Where We Operate */}
      <section className="section section--ivory" id="locations">
        <div className="container">
          <StaggerGroup className="section-title text-center" stagger={0.08}>
            <StaggerItem distance={12}>
              <span className="section-overline">
                <span>WHERE WE OPERATE</span>
              </span>
            </StaggerItem>
            <StaggerItem distance={18}>
              <h2>Across Lucknow &amp; Beyond</h2>
            </StaggerItem>
            <StaggerItem distance={14}>
              <p className="section-subtitle">
                Doorstep handovers, airport concierge, and intercity coverage across Uttar Pradesh.
              </p>
            </StaggerItem>
          </StaggerGroup>
          <motion.div
            className="hubs-grid"
            initial="hidden"
            variants={staggerContainer(0.09, 0.04)}
            viewport={VIEWPORT_ONCE}
            whileInView="visible"
          >
            {lucknowHubs.map((hub) => (
              <motion.div
                className="hub-card"
                key={hub.name}
                variants={scaleRevealVariant(0.95, 0.52)}
                whileHover="hover"
              >
                <motion.div
                  className="hub-icon"
                  transition={{ duration: 0.24, ease: LUXURY_EASE }}
                  variants={{ hover: { scale: 1.15, rotate: 8 } }}
                >
                  ⚜
                </motion.div>
                <div className="hub-content">
                  <span className="hub-area">{hub.area}</span>
                  <h3>{hub.name}</h3>
                  <p>{hub.desc}</p>
                </div>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* Promo Banner with scroll-linked Parallax Backdrop */}
      <section className="promo-banner" ref={promoRef}>
        <ParallaxBackdrop className="promo-parallax-layer" containerRef={promoRef} speed={28}>
          <Photo
            alt="Luxury car on Lucknow expressway"
            className="promo-image"
            src="/images/promo/campaign-road.jpg"
            width={2400}
            height={1028}
          />
        </ParallaxBackdrop>
        <div className="promo-shade-light" />
        <StaggerGroup className="promo-content" stagger={0.1}>
          <StaggerItem distance={14}>
            <span className="panel-badge">RESERVE YOUR CAR</span>
          </StaggerItem>
          <StaggerItem distance={22}>
            <h2>Luxury on Your Terms</h2>
          </StaggerItem>
          <StaggerItem distance={16}>
            <p>
              From city drives in Lucknow to outstation tours across Uttar Pradesh,<br className="desktop-break" />
              experience unmatched prestige, pristine maintenance, and complete comfort.
            </p>
          </StaggerItem>
          <StaggerItem distance={14}>
            <motion.a
              className="button button--navy"
              href="#booking"
              whileHover={{ y: -2 }}
              whileTap={TACTILE_TAP}
            >
              Book Your Dream Car <ArrowRight size={16} />
            </motion.a>
          </StaggerItem>
        </StaggerGroup>
      </section>
    </div>
  );
}

// ============================================================================
// 2. FLEET COLLECTION PAGE
// ============================================================================

function mergeApiVehicle(rv: any): Vehicle {
  const base = vehicles.find((item) => item.slug === rv.slug);
  return {
    slug: rv.slug,
    name: rv.name ?? base?.name ?? "Vehicle",
    variant: rv.variant ?? base?.variant ?? "Standard",
    year: Number(rv.year ?? base?.year ?? 2025),
    category: (rv.category as Vehicle["category"]) ?? base?.category ?? "SUV & Family",
    bodyType: (rv.body_type as Vehicle["bodyType"]) ?? base?.bodyType,
    fuel: (rv.fuel as Vehicle["fuel"]) ?? base?.fuel ?? "Diesel",
    transmission: (rv.transmission as Vehicle["transmission"]) ?? base?.transmission ?? "Manual",
    seats: Number(rv.seats ?? base?.seats ?? 5) as 5 | 7,
    dailyPrice: Number(rv.daily_price ?? rv.dailyPrice ?? base?.dailyPrice ?? 5000),
    kmPerDay: Number(rv.km_per_day ?? rv.kmPerDay ?? base?.kmPerDay ?? 220),
    extraKm: Number(rv.extra_km_rate ?? rv.extraKm ?? base?.extraKm ?? 20),
    deposit: String(rv.deposit_note ?? base?.deposit ?? "To be discussed manually"),
    securityDeposit:
      rv.security_deposit !== undefined && rv.security_deposit !== null ? Number(rv.security_deposit) : null,
    availableForDates: rv.available_for_dates !== undefined ? Boolean(rv.available_for_dates) : true,
    unavailableReason: rv.unavailable_reason ?? null,
    engine: rv.engine ?? base?.engine,
    mileage: rv.mileage ?? base?.mileage,
    photos:
      base?.photos ??
      (rv.image_primary
        ? [{ view: "primary", src: rv.image_primary, width: 1280, height: 720 }]
        : undefined),
  };
}

export function FleetPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [fleetVehicles, setFleetVehicles] = useState<Vehicle[]>(vehicles);
  const [availabilityChecked, setAvailabilityChecked] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [unavailableCount, setUnavailableCount] = useState(0);

  const activePickup = searchParams.get("pickup");
  const activeFrom = searchParams.get("from");
  const activeTo = searchParams.get("to");
  const activePickupTime = searchParams.get("pickupTime") || "10:00 AM";
  const activeReturnTime = searchParams.get("returnTime") || "10:00 AM";

  useEffect(() => {
    const controller = new AbortController();
    setAvailabilityError(null);

    const apiParams = new URLSearchParams();
    if (activeFrom && activeTo) {
      apiParams.set("from", activeFrom);
      apiParams.set("to", activeTo);
      apiParams.set("pickupTime", activePickupTime);
      apiParams.set("returnTime", activeReturnTime);
    }
    const qs = apiParams.toString();

    fetch(`/api/vehicles${qs ? `?${qs}` : ""}`, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setAvailabilityError(data?.error || "Unable to verify vehicle availability for these dates.");
          setAvailabilityChecked(false);
          return null;
        }
        return data;
      })
      .then((data) => {
        if (data?.vehicles && Array.isArray(data.vehicles)) {
          const mapped = data.vehicles.map(mergeApiVehicle);
          if (data.availabilityChecked) {
            const availableOnly = mapped.filter((v: Vehicle) => v.availableForDates !== false);
            setUnavailableCount(mapped.length - availableOnly.length);
            setFleetVehicles(availableOnly);
            setAvailabilityChecked(true);
          } else {
            const activeOnly = mapped.filter((v: Vehicle) => v.availableForDates !== false);
            setUnavailableCount(0);
            setFleetVehicles(activeOnly.length > 0 ? activeOnly : vehicles);
            setAvailabilityChecked(false);
          }
        }
      })
      .catch(() => {
        // Retain static 13-vehicle fallback if request is aborted or offline
      });
    return () => controller.abort();
  }, [activeFrom, activeTo, activePickupTime, activeReturnTime]);

  const dynamicBounds = useMemo(() => {
    if (fleetVehicles.length === 0) return priceBounds;
    const prices = fleetVehicles.map((v) => v.dailyPrice);
    return { minimum: Math.min(...prices), maximum: Math.max(...prices) };
  }, [fleetVehicles]);

  const filters = useMemo(() => readFleetFilters(searchParams, dynamicBounds), [searchParams, dynamicBounds]);

  const filteredVehicles = useMemo(() => {
    const matches = fleetVehicles.filter((vehicle) => vehicleMatchesFilters(vehicle, filters));
    if (filters.sort === "price-asc") matches.sort((a, b) => a.dailyPrice - b.dailyPrice);
    if (filters.sort === "price-desc") matches.sort((a, b) => b.dailyPrice - a.dailyPrice);
    return matches;
  }, [fleetVehicles, filters]);

  const itinerarySuffix = useMemo(() => {
    const itineraryParams = new URLSearchParams();
    for (const key of ITINERARY_KEYS) {
      const value = searchParams.get(key);
      if (value) itineraryParams.set(key, value);
    }
    const qs = itineraryParams.toString();
    return qs ? `?${qs}` : "";
  }, [searchParams]);

  function updateFilters(changes: Partial<FleetFilterValues>) {
    const next = { ...filters, ...changes };
    next.minPrice = Math.min(dynamicBounds.maximum, Math.max(dynamicBounds.minimum, next.minPrice));
    next.maxPrice = Math.min(dynamicBounds.maximum, Math.max(dynamicBounds.minimum, next.maxPrice));
    if (changes.minPrice !== undefined && next.minPrice > next.maxPrice) next.maxPrice = next.minPrice;
    if (changes.maxPrice !== undefined && next.maxPrice < next.minPrice) next.minPrice = next.maxPrice;
    setSearchParams(buildFleetParams(next, searchParams, dynamicBounds), { replace: true });
  }

  function clearFilters() {
    const kept = new URLSearchParams();
    for (const key of ITINERARY_KEYS) {
      const existing = searchParams.get(key);
      if (existing) kept.set(key, existing);
    }
    setSearchParams(kept, { replace: true });
  }

  function clearItinerary() {
    const next = new URLSearchParams(searchParams);
    for (const key of ITINERARY_KEYS) {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  }

  return (
    <>
      <PageIntro
        className="page-intro--offers-heading"
        eyebrow="The Fleet Collection"
        title={
          <>
            A car for<br />
            <em>your kind of road.</em>
          </>
        }
        copy="Explore all 13 handpicked vehicles in our Lucknow rental fleet—from executive luxury sedans to commanding 7-seater SUVs."
      />
      <section className="section section--ivory">
        <div className="container">
          <AnimatePresence>
            {(activePickup || activeFrom) && (
              <motion.div
                animate={{ opacity: 1, y: 0 }}
                className="fleet-itinerary-bar"
                exit={{ opacity: 0, y: -8 }}
                initial={{ opacity: 0, y: -10 }}
                role="status"
                transition={{ duration: 0.24, ease: LUXURY_EASE }}
              >
                <div>
                  <strong>Active Trip Search:</strong>{" "}
                  {activePickup && <span>Pickup: {activePickup}</span>}
                  {activeFrom && activeTo && (
                    <span>
                      {" "}
                      · Dates: {activeFrom} ({activePickupTime}) to {activeTo} ({activeReturnTime})
                    </span>
                  )}
                  {availabilityChecked && !availabilityError && (
                    <span className="fleet-availability-meta">
                      · {fleetVehicles.length} available
                      {unavailableCount > 0 ? ` (${unavailableCount} already booked)` : ""}
                    </span>
                  )}
                  {availabilityError && (
                    <span className="fleet-availability-meta fleet-availability-meta--warn">
                      · {availabilityError}
                    </span>
                  )}
                </div>
                <button className="text-link" onClick={clearItinerary} type="button">
                  Clear trip
                </button>
              </motion.div>
            )}
          </AnimatePresence>
          <Reveal distance={16} immediate>
            <FleetFilterControls
              maximumPrice={dynamicBounds.maximum}
              minimumPrice={dynamicBounds.minimum}
              onChange={updateFilters}
              onClear={clearFilters}
              resultCount={filteredVehicles.length}
              values={filters}
            />
          </Reveal>
          <div className="vehicle-grid">
            <AnimatePresence mode="popLayout">
              {filteredVehicles.map((vehicle) => (
                <VehicleCard key={vehicle.slug} querySuffix={itinerarySuffix} vehicle={vehicle} />
              ))}
            </AnimatePresence>
          </div>
          <AnimatePresence>
            {filteredVehicles.length === 0 && (
              <motion.div
                animate={{ opacity: 1, scale: 1 }}
                className="fleet-empty-state"
                exit={{ opacity: 0, scale: 0.96 }}
                initial={{ opacity: 0, scale: 0.96 }}
                role="status"
                transition={{ duration: 0.28, ease: LUXURY_EASE }}
              >
                <span className="eyebrow">No matching vehicles</span>
                <h2>Try a different filter or date range</h2>
                <p>
                  {availabilityChecked
                    ? "All matching vehicles are either filtered out or reserved for the selected dates."
                    : `Adjust your search criteria to explore our full ${fleetVehicles.length}-car fleet.`}
                </p>
                <motion.button
                  className="button button--navy"
                  onClick={availabilityChecked && fleetVehicles.length === 0 ? clearItinerary : clearFilters}
                  type="button"
                  whileTap={TACTILE_TAP}
                >
                  {availabilityChecked && fleetVehicles.length === 0 ? "Clear trip dates" : "Clear all filters"}
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>
      <ContactStrip />
    </>
  );
}

// ============================================================================
// 3. VEHICLE DETAILS & BOOKING PAGE
// ============================================================================

type ServerPricingQuote = {
  available: boolean;
  unavailabilityReason: string | null;
  pricing: {
    currency: string;
    rentalDays: number;
    totalHours: number;
    dailyPrice: number;
    baseRental: number;
    includedKmPerDay: number;
    includedKmTotal: number;
    extraKmRate: number;
    additionalCharges: { code: string; label: string; amount: number }[];
    additionalChargesTotal: number;
    subtotalBeforeTax: number;
    taxLabel: string;
    taxRatePercent: number;
    taxAmount: number;
    totalRentalPayable: number;
    refundableSecurityDeposit: {
      amount: number | null;
      note: string;
      isRefundable: true;
    };
  };
};

export function VehicleDetailsPage({ onOpenBooking: _onOpenBooking }: { onOpenBooking: (vehicle: Vehicle) => void }) {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const { user: authUser } = useAuth();
  const todayIso = formatLocalIsoDate(0);
  const staticVehicle = vehicles.find((item) => item.slug === slug);
  const [liveVehicle, setLiveVehicle] = useState<Vehicle | undefined>(staticVehicle);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  // Real Booking Form State (pre-filled from authenticated account & itinerary search params if present)
  const [customerName, setCustomerName] = useState(() => authUser?.fullName || "");
  const [customerEmail, setCustomerEmail] = useState(() => authUser?.email || "");
  const [customerPhone, setCustomerPhone] = useState(() => authUser?.phone || "");

  useEffect(() => {
    if (!authUser) return;
    setCustomerName((prev) => prev || authUser.fullName || "");
    setCustomerEmail((prev) => prev || authUser.email || "");
    setCustomerPhone((prev) => prev || authUser.phone || "");
  }, [authUser]);
  const [pickupLoc, setPickupLoc] = useState(
    () => searchParams.get("pickup") || PICKUP_LOCATION_OPTIONS[0].value
  );
  const [dropLoc, setDropLoc] = useState(
    () => searchParams.get("drop") || DROP_LOCATION_OPTIONS[0].value
  );
  const [pickupAddress, setPickupAddress] = useState(() => searchParams.get("pickupAddress") || "");
  const [dropAddress, setDropAddress] = useState(() => searchParams.get("dropAddress") || "");
  const [pickupCoords, setPickupCoords] = useState<DoorstepCoordinates>(() => {
    const lat = Number(searchParams.get("pickupLat"));
    const lng = Number(searchParams.get("pickupLng"));
    return {
      latitude: searchParams.get("pickupLat") && Number.isFinite(lat) ? lat : null,
      longitude: searchParams.get("pickupLng") && Number.isFinite(lng) ? lng : null,
    };
  });
  const [dropCoords, setDropCoords] = useState<DoorstepCoordinates>(() => {
    const lat = Number(searchParams.get("dropLat"));
    const lng = Number(searchParams.get("dropLng"));
    return {
      latitude: searchParams.get("dropLat") && Number.isFinite(lat) ? lat : null,
      longitude: searchParams.get("dropLng") && Number.isFinite(lng) ? lng : null,
    };
  });
  const [pickupDate, setPickupDate] = useState(() => searchParams.get("from") || formatLocalIsoDate(1));
  const [pickupTime, setPickupTime] = useState(() => searchParams.get("pickupTime") || "10:00 AM");
  const [returnDate, setReturnDate] = useState(() => searchParams.get("to") || formatLocalIsoDate(3));
  const [returnTime, setReturnTime] = useState(() => searchParams.get("returnTime") || "10:00 AM");

  const pickupIsDoorstep = isDoorstepLocation(pickupLoc);
  const dropIsDoorstep = isDoorstepLocation(dropLoc);
  const dropSameAsPickup = dropLoc === SAME_AS_PICKUP_VALUE;

  // Authoritative server quote & availability state
  const [quote, setQuote] = useState<ServerPricingQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState<any>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [quoteRefreshKey, setQuoteRefreshKey] = useState(0);
  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef(
    `dyd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  );

  // Reset idempotency key whenever itinerary or customer details change
  useEffect(() => {
    idempotencyKeyRef.current = `dyd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }, [
    slug,
    customerName,
    customerEmail,
    customerPhone,
    pickupLoc,
    dropLoc,
    pickupAddress,
    dropAddress,
    pickupDate,
    pickupTime,
    returnDate,
    returnTime,
  ]);

  useEffect(() => {
    setActivePhotoIndex(0);
    setBookingSuccess(null);
    setSubmitError(null);
    setLiveVehicle(staticVehicle);
    if (!slug) return;

    const controller = new AbortController();
    fetch(`/api/vehicles/${slug}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.vehicle) {
          setLiveVehicle(mergeApiVehicle(data.vehicle));
        }
      })
      .catch(() => {
        // Keep static fallback vehicle
      });
    return () => controller.abort();
  }, [slug, staticVehicle]);

  // Fetch authoritative server-side pricing quote & real-time availability
  useEffect(() => {
    if (!slug || !pickupDate || !returnDate) return;
    if (parseTimeToMinutes(pickupTime) === null || parseTimeToMinutes(returnTime) === null) {
      setQuote(null);
      setQuoteLoading(false);
      setQuoteError("Please enter your manual pickup and return time to check availability.");
      return;
    }

    const controller = new AbortController();
    setQuoteLoading(true);
    setQuoteError(null);

    fetch("/api/pricing/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        vehicleSlug: slug,
        pickupLocation: pickupLoc,
        dropLocation: dropLoc,
        pickupDate,
        pickupTime,
        returnDate,
        returnTime,
      }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setQuote(null);
          setQuoteError(data?.error || "Please select a valid rental date and time window.");
          return;
        }
        setQuote(data);
        setQuoteError(null);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          setQuoteError("Unable to reach booking server to verify availability.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setQuoteLoading(false);
        }
      });

    return () => controller.abort();
  }, [slug, pickupLoc, dropLoc, pickupDate, pickupTime, returnDate, returnTime, quoteRefreshKey]);

  const vehicle = liveVehicle;

  if (!vehicle) return <NotFoundPage />;

  const photos = vehicle.photos ?? [];
  const activePhoto = photos[activePhotoIndex];
  const relatedVehicles = vehicles
    .filter((item) => item.category === vehicle.category && item.slug !== vehicle.slug)
    .slice(0, 3);

  // Display values come from authoritative server quote when available
  const displayPricing = quote?.pricing;
  const fallbackDays = (() => {
    const start = new Date(pickupDate).getTime();
    const end = new Date(returnDate).getTime();
    const diff = Math.ceil((end - start) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
  })();
  const rentalDays = displayPricing?.rentalDays ?? fallbackDays;
  const baseRental = displayPricing?.baseRental ?? rentalDays * vehicle.dailyPrice;
  const includedKmTotal = displayPricing?.includedKmTotal ?? rentalDays * vehicle.kmPerDay;
  const extraKmRate = displayPricing?.extraKmRate ?? vehicle.extraKm;
  const additionalCharges = displayPricing?.additionalCharges ?? [];
  const additionalChargesTotal =
    displayPricing?.additionalChargesTotal ??
    additionalCharges.reduce((sum, c) => sum + c.amount, 0);
  const fallbackGst = calculateGstBreakdown(baseRental + additionalChargesTotal, GST_RATE_PERCENT);
  const dailyGst = calculateGstBreakdown(vehicle.dailyPrice, GST_RATE_PERCENT);
  const taxRatePercent =
    displayPricing && displayPricing.taxRatePercent > 0
      ? displayPricing.taxRatePercent
      : fallbackGst.gstRatePercent;
  const taxLabel = displayPricing?.taxLabel || "GST";
  const taxAmount =
    displayPricing && displayPricing.taxRatePercent > 0
      ? displayPricing.taxAmount
      : fallbackGst.gstAmount;
  const totalRentalPayable =
    displayPricing && displayPricing.taxRatePercent > 0
      ? displayPricing.totalRentalPayable
      : fallbackGst.totalWithGst;
  const depositAmount = displayPricing?.refundableSecurityDeposit.amount ?? vehicle.securityDeposit ?? null;
  const depositNote = displayPricing?.refundableSecurityDeposit.note ?? vehicle.deposit;

  const canSubmitBooking = !isSubmitting && !quoteLoading && !quoteError && quote?.available === true;

  const handlePickupDateChange = (nextDate: string) => {
    setPickupDate(nextDate);
    setSubmitError(null);
    if (nextDate && returnDate && nextDate > returnDate) {
      setReturnDate(nextDate);
    }
  };

  const handleBookingSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setSubmitError(null);

    if (!canSubmitBooking) {
      setSubmitError(quoteError || quote?.unavailabilityReason || "Please select available dates to continue.");
      return;
    }

    const cleanName = customerName.trim();
    const cleanEmail = customerEmail.trim();
    const cleanPhone = customerPhone.trim();

    if (cleanName.length < 2 || cleanName.length > 100) {
      setSubmitError("Please enter a valid full name (2–100 characters).");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setSubmitError("Please enter a valid email address.");
      return;
    }
    const phoneDigits = cleanPhone.replace(/\D/g, "");
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      setSubmitError("Please enter a valid phone number (10–15 digits).");
      return;
    }

    const cleanPickupAddress = pickupAddress.trim();
    const cleanDropAddress = dropSameAsPickup ? cleanPickupAddress : dropAddress.trim();

    if (pickupIsDoorstep && cleanPickupAddress.length < 10) {
      setSubmitError(
        "Please enter a complete pickup doorstep address (house/building, street, locality, city, and PIN code)."
      );
      return;
    }
    if (dropIsDoorstep && cleanDropAddress.length < 10) {
      setSubmitError(
        "Please enter a complete drop doorstep address (house/building, street, locality, city, and PIN code)."
      );
      return;
    }

    if (returnDate < pickupDate) {
      setSubmitError("Return date must be on or after the pickup date.");
      return;
    }
    const pMins = parseTimeToMinutes(pickupTime);
    const rMins = parseTimeToMinutes(returnTime);
    if (pMins === null || rMins === null) {
      setSubmitError("Please select valid pickup and return times.");
      return;
    }
    if (returnDate === pickupDate && rMins <= pMins) {
      setSubmitError("Return time must be later than pickup time for same-day rentals.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    // Send ONLY itinerary & customer details — server recalculates all prices authoritatively
    const bookingPayload = {
      customerName: cleanName,
      customerEmail: cleanEmail,
      customerPhone: cleanPhone,
      vehicleSlug: vehicle.slug,
      pickupLocation: pickupLoc,
      dropLocation: dropLoc,
      ...(pickupIsDoorstep
        ? {
            pickupAddress: cleanPickupAddress,
            pickupLatitude: pickupCoords.latitude,
            pickupLongitude: pickupCoords.longitude,
          }
        : {}),
      ...(dropIsDoorstep
        ? {
            dropAddress: cleanDropAddress,
            dropLatitude: dropCoords.latitude,
            dropLongitude: dropCoords.longitude,
          }
        : dropSameAsPickup && pickupIsDoorstep
          ? {
              dropAddress: cleanPickupAddress,
              dropLatitude: pickupCoords.latitude,
              dropLongitude: pickupCoords.longitude,
            }
          : {}),
      pickupDate,
      returnDate,
      pickupTime,
      returnTime,
      idempotencyKey: idempotencyKeyRef.current,
    };

    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify(bookingPayload),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        setSubmitError(data?.error || "Could not complete your booking. Please check your details and try again.");
        if (res.status === 409) {
          setQuoteRefreshKey((k) => k + 1);
        }
        return;
      }

      setBookingSuccess(data);
      setQuoteRefreshKey((k) => k + 1);
    } catch {
      setSubmitError("Network error while saving your booking. Please verify your connection and try again.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Reveal className="detail-topline container" direction="left" distance={14} immediate>
        <Link className="back-link" to="/fleet">
          ← Back to Fleet Collection
        </Link>
        <span className="eyebrow">{vehicle.bodyType || vehicle.category}</span>
      </Reveal>

      <div className="container detail-split-layout">
        {/* LEFT SIDE: Crossfade Photo Gallery, Thumbnails, and Staggered Specifications */}
        <div className="detail-left-col">
          <div className="detail-gallery-main-frame">
            <AnimatePresence mode="wait">
              <motion.div
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.99 }}
                initial={{ opacity: 0, scale: 1.03 }}
                key={activePhoto?.src || `${vehicle.slug}-${activePhotoIndex}`}
                transition={{ duration: 0.34, ease: LUXURY_EASE }}
              >
                <Photo
                  alt={`${vehicle.name} photo`}
                  className="detail-gallery-main"
                  height={activePhoto?.height}
                  loading="eager"
                  src={activePhoto?.src}
                  width={activePhoto?.width}
                />
              </motion.div>
            </AnimatePresence>
          </div>

          {photos.length > 1 && (
            <div className="detail-gallery-thumbnails" role="group">
              {photos.map((photo, index) => {
                const isActive = activePhotoIndex === index;
                return (
                  <motion.button
                    aria-pressed={isActive}
                    className={`detail-gallery-thumbnail ${isActive ? "is-active" : ""}`}
                    key={`${vehicle.slug}-${photo.view}`}
                    onClick={() => setActivePhotoIndex(index)}
                    type="button"
                    whileHover={{ y: -2 }}
                    whileTap={TACTILE_TAP}
                  >
                    <Photo alt="" height={photo.height} src={photo.src} width={photo.width} />
                    <span>{photo.view}</span>
                    {isActive && (
                      <motion.span
                        aria-hidden="true"
                        className="detail-thumb-active-bar"
                        layoutId={`gallery-thumb-${vehicle.slug}`}
                        transition={SPRING_TACTILE}
                      />
                    )}
                  </motion.button>
                );
              })}
            </div>
          )}

          <Reveal distance={22}>
            <div className="detail-specs-card">
              <span className="eyebrow">Technical Specifications</span>
              <h2>{vehicle.name} Specifications</h2>
              <StaggerGroup className="spec-grid-rich" stagger={0.05}>
                <SpecItem icon={<Tag size={16} />} label="Model & Variant" value={`${vehicle.variant} (${vehicle.year})`} />
                <SpecItem icon={<Car size={16} />} label="Body Type" value={vehicle.bodyType || vehicle.category} />
                <SpecItem icon={<Fuel size={16} />} label="Engine & Fuel" value={vehicle.engine || `${vehicle.fuel} Powertrain`} />
                <SpecItem icon={<Gauge size={16} />} label="Transmission" value={vehicle.transmission} />
                <SpecItem icon={<Users size={16} />} label="Seating Capacity" value={`${vehicle.seats} Passenger Seats`} />
                <SpecItem icon={<Sparkles size={16} />} label="Fuel Economy / Mileage" value={vehicle.mileage || "16.5 km/l"} />
                <SpecItem icon={<MapPin size={16} />} label="Included Daily KM" value={`${vehicle.kmPerDay} km / day`} />
                <SpecItem icon={<Tag size={16} />} label="Extra KM Rate" value={`₹${vehicle.extraKm} / km`} />
                <SpecItem
                  icon={<ShieldCheck size={16} />}
                  label="Refundable Security Deposit"
                  value={depositAmount !== null ? `${formatINR(depositAmount)} (Refundable)` : `${depositNote} (Refundable)`}
                />
              </StaggerGroup>
            </div>
          </Reveal>
        </div>

        {/* RIGHT SIDE: Interactive Booking Form */}
        <motion.aside
          animate="visible"
          className="detail-right-col"
          id="booking-form"
          initial="hidden"
          variants={fadeSlideXVariant(22, 0.56)}
        >
          <div className="booking-form-card">
            <div className="booking-card-top">
              <span className="badge-navy">RESERVE THIS VEHICLE</span>
              <div className="booking-card-price-stack">
                <div className="booking-card-price">
                  <strong>{formatINR(vehicle.dailyPrice)}</strong>
                  <span> / 24 hours</span>
                </div>
                <span className="price-gst-subline price-gst-subline--light">
                  + {GST_RATE_PERCENT}% GST ({formatINR(dailyGst.gstAmount)}) · {formatINR(dailyGst.totalWithGst)} incl. GST
                </span>
              </div>
            </div>

            <AnimatePresence mode="wait">
              {bookingSuccess ? (
                <motion.div
                  animate={{ opacity: 1, scale: 1 }}
                  className="booking-success-box"
                  exit={{ opacity: 0, scale: 0.97 }}
                  initial={{ opacity: 0, scale: 0.96 }}
                  key="booking-success"
                  transition={{ duration: 0.3, ease: LUXURY_EASE }}
                >
                  <CheckCircle2 size={40} className="text-success" />
                  <h3>Booking Confirmed!</h3>
                  <p>
                    Reference: <strong>{bookingSuccess.booking?.booking_reference}</strong>
                  </p>
                  <div className="booking-success-summary">
                    <div className="breakdown-row">
                      <span>Vehicle:</span>
                      <strong>{bookingSuccess.booking?.vehicle_name}</strong>
                    </div>
                    <div className="breakdown-row">
                      <span>Pickup:</span>
                      <span>
                        {bookingSuccess.booking?.pickup_date} · {bookingSuccess.booking?.pickup_time}
                      </span>
                    </div>
                    {bookingSuccess.booking?.pickup_address && (
                      <div className="breakdown-row">
                        <span>Pickup Address:</span>
                        <span>{bookingSuccess.booking.pickup_address}</span>
                      </div>
                    )}
                    <div className="breakdown-row">
                      <span>Return:</span>
                      <span>
                        {bookingSuccess.booking?.return_date} · {bookingSuccess.booking?.return_time}
                      </span>
                    </div>
                    {bookingSuccess.booking?.drop_address && (
                      <div className="breakdown-row">
                        <span>Drop Address:</span>
                        <span>{bookingSuccess.booking.drop_address}</span>
                      </div>
                    )}
                    <div className="breakdown-row">
                      <span>Base Rental Charges:</span>
                      <strong>
                        {formatINR(
                          bookingSuccess.pricing?.baseRental ??
                            bookingSuccess.booking?.base_rental ??
                            baseRental
                        )}
                      </strong>
                    </div>
                    <div className="breakdown-row">
                      <span>
                        {bookingSuccess.pricing?.taxLabel || "GST"} (
                        {bookingSuccess.pricing?.taxRatePercent ??
                          bookingSuccess.booking?.tax_rate_percent ??
                          GST_RATE_PERCENT}
                        %):
                      </span>
                      <strong>
                        {formatINR(
                          bookingSuccess.pricing?.taxAmount ??
                            bookingSuccess.booking?.tax_amount ??
                            taxAmount
                        )}
                      </strong>
                    </div>
                    <div className="breakdown-row">
                      <span>Final Total Including GST:</span>
                      <strong>
                        {formatINR(
                          bookingSuccess.pricing?.totalRentalPayable ??
                            bookingSuccess.booking?.total_rental_payable ??
                            bookingSuccess.booking?.estimated_rental ??
                            totalRentalPayable
                        )}
                      </strong>
                    </div>
                    <div className="breakdown-row">
                      <span>Refundable Deposit (Separate):</span>
                      <span>
                        {bookingSuccess.pricing?.refundableSecurityDeposit?.amount != null
                          ? formatINR(bookingSuccess.pricing.refundableSecurityDeposit.amount)
                          : bookingSuccess.pricing?.refundableSecurityDeposit?.note || depositNote}
                      </span>
                    </div>
                  </div>
                  <p className="text-muted">
                    Your dates are now reserved. Payment is arranged directly with the vehicle owner or Drive Your
                    Dreams concierge outside this website. Share your booking reference on WhatsApp to coordinate
                    handover and payment:
                  </p>
                  <motion.a
                    href={bookingSuccess.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="button button--gold button--full"
                    whileHover={{ y: -1 }}
                    whileTap={TACTILE_TAP}
                  >
                    <Phone size={16} /> Share Confirmation on WhatsApp
                  </motion.a>
                  <button
                    type="button"
                    className="button button--outline button--sm mt-3"
                    onClick={() => {
                      setBookingSuccess(null);
                      setSubmitError(null);
                    }}
                  >
                    Book Another Date
                  </button>
                </motion.div>
              ) : (
                <motion.form
                  animate={{ opacity: 1 }}
                  className="vehicle-booking-form"
                  exit={{ opacity: 0 }}
                  initial={{ opacity: 0.96 }}
                  key="booking-form-el"
                  onSubmit={handleBookingSubmit}
                  transition={{ duration: 0.22 }}
                >
                  <div className="form-field">
                    <label>Your Full Name</label>
                    <input
                      placeholder="Enter full name"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-field-row">
                    <div className="form-field">
                      <label>Mobile Number</label>
                      <input
                        placeholder="+91 98765 43210"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        required
                      />
                    </div>
                    <div className="form-field">
                      <label>Email Address</label>
                      <input
                        placeholder="you@example.com"
                        type="email"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="form-field">
                    <label>Pickup Location in Lucknow</label>
                    <select
                      value={pickupLoc}
                      onChange={(e) => {
                        setPickupLoc(e.target.value);
                        setSubmitError(null);
                      }}
                    >
                      {PICKUP_LOCATION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {pickupIsDoorstep && (
                    <DoorstepAddressField
                      id="booking-pickup-doorstep"
                      label="Pickup Doorstep Address"
                      onChange={(val) => {
                        setPickupAddress(val);
                        setSubmitError(null);
                      }}
                      onCoordinatesChange={setPickupCoords}
                      value={pickupAddress}
                    />
                  )}

                  <div className="form-field">
                    <label>Drop Location</label>
                    <select
                      value={dropLoc}
                      onChange={(e) => {
                        setDropLoc(e.target.value);
                        setSubmitError(null);
                      }}
                    >
                      {DROP_LOCATION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {dropIsDoorstep && (
                    <DoorstepAddressField
                      id="booking-drop-doorstep"
                      label="Drop Doorstep Address"
                      onChange={(val) => {
                        setDropAddress(val);
                        setSubmitError(null);
                      }}
                      onCoordinatesChange={setDropCoords}
                      value={dropAddress}
                    />
                  )}

                  {dropSameAsPickup && pickupIsDoorstep && pickupAddress.trim() && (
                    <div className="doorstep-mirror-note" role="status">
                      <strong>Drop Address (Same as Pickup):</strong> {pickupAddress.trim()}
                    </div>
                  )}

                  <div className="form-field-row">
                    <div className="form-field">
                      <label>Pickup Date</label>
                      <input
                        type="date"
                        min={todayIso}
                        value={pickupDate}
                        onChange={(e) => handlePickupDateChange(e.target.value)}
                        required
                      />
                    </div>
                    <div className="form-field">
                      <label>Pickup Time</label>
                      <TimeSlotPicker
                        ariaLabel="Pickup Time"
                        onChange={(next) => {
                          setPickupTime(next);
                          setSubmitError(null);
                        }}
                        value={pickupTime}
                      />
                    </div>
                  </div>

                  <div className="form-field-row">
                    <div className="form-field">
                      <label>Return Date</label>
                      <input
                        type="date"
                        min={pickupDate || todayIso}
                        value={returnDate}
                        onChange={(e) => {
                          setReturnDate(e.target.value);
                          setSubmitError(null);
                        }}
                        required
                      />
                    </div>
                    <div className="form-field">
                      <label>Return Time</label>
                      <TimeSlotPicker
                        ariaLabel="Return Time"
                        onChange={(next) => {
                          setReturnTime(next);
                          setSubmitError(null);
                        }}
                        value={returnTime}
                      />
                    </div>
                  </div>

                  {/* Live Availability Status */}
                  {quoteLoading ? (
                    <div className="booking-availability-pill booking-availability-pill--checking" role="status">
                      Checking live vehicle availability &amp; pricing...
                    </div>
                  ) : quoteError ? (
                    <div className="booking-availability-pill booking-availability-pill--unavailable" role="alert">
                      {quoteError}
                    </div>
                  ) : quote?.available ? (
                    <div className="booking-availability-pill booking-availability-pill--available" role="status">
                      <CheckCircle2 size={16} /> Available for selected dates
                    </div>
                  ) : quote && !quote.available ? (
                    <div className="booking-availability-pill booking-availability-pill--unavailable" role="alert">
                      {quote.unavailabilityReason || "This vehicle is unavailable for the selected dates."}
                    </div>
                  ) : null}

                  {/* Transparent Server-Calculated Rental Price Summary */}
                  <div className="booking-price-breakdown">
                    <h4>Rental Cost Summary</h4>
                    <div className="breakdown-row">
                      <span>Duration:</span>
                      <strong>
                        {rentalDays} Day(s)
                        {displayPricing?.totalHours ? ` (${displayPricing.totalHours} hrs)` : ""}
                      </strong>
                    </div>
                    <div className="breakdown-row">
                      <span>
                        Base Rental Charges ({rentalDays} × {formatINR(vehicle.dailyPrice)}):
                      </span>
                      <strong>{formatINR(baseRental)}</strong>
                    </div>
                    <div className="breakdown-row">
                      <span>Included Distance:</span>
                      <strong>
                        {includedKmTotal} km ({vehicle.kmPerDay} km/day)
                      </strong>
                    </div>
                    <div className="breakdown-row">
                      <span>Extra Kilometre Rate:</span>
                      <span>₹{extraKmRate}/km</span>
                    </div>
                    {additionalCharges.map((charge) => (
                      <div className="breakdown-row" key={charge.code}>
                        <span>{charge.label}:</span>
                        <strong>{formatINR(charge.amount)}</strong>
                      </div>
                    ))}
                    <div className="breakdown-row">
                      <span>
                        {taxLabel} ({taxRatePercent}%):
                      </span>
                      <strong>{formatINR(taxAmount)}</strong>
                    </div>
                    <div className="breakdown-total">
                      <span>Final Total Including GST:</span>
                      <motion.strong
                        animate={{ opacity: 1, y: 0 }}
                        initial={{ opacity: 0.45, y: -3 }}
                        key={totalRentalPayable}
                        transition={{ duration: 0.22, ease: LUXURY_EASE }}
                      >
                        {formatINR(totalRentalPayable)}
                      </motion.strong>
                    </div>

                    <div className="breakdown-deposit-box">
                      <div className="breakdown-row">
                        <span>Refundable Security Deposit:</span>
                        <strong>{depositAmount !== null ? formatINR(depositAmount) : depositNote}</strong>
                      </div>
                      <p className="breakdown-deposit-note">
                        Held separately from rental charges and refunded in full upon safe vehicle return.
                      </p>
                    </div>
                  </div>

                  {submitError && (
                    <p className="booking-inline-error" role="alert">
                      {submitError}
                    </p>
                  )}

                  <motion.button
                    type="submit"
                    disabled={!canSubmitBooking}
                    className="button button--navy button--full"
                    whileHover={canSubmitBooking ? { y: -1 } : undefined}
                    whileTap={canSubmitBooking ? TACTILE_TAP : undefined}
                  >
                    {isSubmitting
                      ? "Confirming Reservation..."
                      : quote && !quote.available
                        ? "Unavailable for Selected Dates"
                        : "Confirm Booking"}{" "}
                    <ArrowRight size={16} />
                  </motion.button>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </motion.aside>
      </div>

      {relatedVehicles.length > 0 && (
        <section className="section section--sand mt-5">
          <div className="container">
            <SectionHeading eyebrow="More in this collection" title={vehicle.category} />
            <div className="vehicle-grid related-vehicles">
              {relatedVehicles.map((related) => (
                <VehicleCard key={related.slug} vehicle={related} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function SpecItem({ icon, label, value }: { icon: any; label: string; value: string }) {
  return (
    <motion.div className="spec-rich-item" variants={fadeUpVariant(14, 0.42)}>
      <div className="spec-icon-wrap">{icon}</div>
      <div>
        <span className="spec-label">{label}</span>
        <strong className="spec-val">{value}</strong>
      </div>
    </motion.div>
  );
}

// ============================================================================
// 4. OFFERS PAGE
// ============================================================================

export function OffersPage({ onOpenBooking: _onOpenBooking }: { onOpenBooking?: (vehicle?: Vehicle) => void }) {
  return (
    <>
      <PageIntro
        accentArtwork={
          <div className="page-intro-cream-art page-intro-cream-art--offers">
            <img
              alt="Royal Awadh cream gift box with champagne-gold satin ribbon, blank gift tag, embroidered fabric, and Lucknow monument"
              decoding="async"
              loading="eager"
              src="/images/offers/royal-awadh-offers-cream.jpg"
            />
          </div>
        }
        eyebrow="Special Promotions"
        theme="cream"
        title={
          <>
            Awadh Royal Offers &amp;<br />
            <em>Curated Privileges.</em>
          </>
        }
        copy="Seasonal privileges and curated packages for luxury car rentals in Lucknow."
      />
      <section className="section section--ivory">
        <div className="container">
          {offers.length === 0 ? (
            <div className="offer-showcase-card" style={{ maxWidth: "680px", margin: "0 auto", textAlign: "center" }}>
              <div className="offer-showcase-badge" style={{ margin: "0 auto 0.75rem" }}>
                Coming Soon
              </div>
              <h3>Rewards &amp; Promotional Offers Coming Soon</h3>
              <p>
                Digital promotional codes and our loyalty programme are currently being prepared. All fleet bookings use transparent daily pricing with zero hidden fees. For bespoke wedding or corporate packages, contact our Lucknow concierge desk.
              </p>
              <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap", marginTop: "1.25rem" }}>
                <Link to="/fleet" className="button button--navy button--sm">
                  Explore Fleet <ArrowRight size={14} />
                </Link>
                <Link to="/contact" className="button button--outline button--sm">
                  Contact Concierge
                </Link>
              </div>
            </div>
          ) : (
            <motion.div
              animate="visible"
              className="offers-showcase-grid"
              initial="hidden"
              variants={staggerContainer(0.1, 0.05)}
            >
              {offers.map((offer) => (
                <motion.div
                  className="offer-showcase-card"
                  key={offer.code}
                  variants={scaleRevealVariant(0.96, 0.52)}
                  whileHover={{ y: -6, transition: { duration: 0.24, ease: LUXURY_EASE } }}
                >
                  <div className="offer-showcase-badge">{offer.badge}</div>
                  <div className="offer-showcase-header">
                    <span className="offer-discount">{offer.discount}</span>
                    {offer.tag && (
                      <motion.span
                        className="offer-code-pill"
                        transition={{ duration: 0.2 }}
                        whileHover={{ scale: 1.05 }}
                      >
                        {offer.tag}
                      </motion.span>
                    )}
                  </div>
                  <h3>{offer.title}</h3>
                  <p>{offer.description}</p>
                  <div className="offer-showcase-footer">
                    <span className="offer-validity-text">{offer.validity}</span>
                    <motion.div whileHover={{ scale: 1.02 }} whileTap={TACTILE_TAP}>
                      <Link to={offer.ctaTo || "/fleet"} className="button button--navy button--sm">
                        {offer.ctaLabel || "Explore Fleet"} <ArrowRight size={14} />
                      </Link>
                    </motion.div>
                  </div>
                </motion.div>
              ))}
            </motion.div>
          )}
        </div>
      </section>
      <ContactStrip />
    </>
  );
}

// ============================================================================
// 5. SERVICES PAGE
// ============================================================================

export function ServicesPage() {
  return (
    <>
      <PageIntro
        copy="A considered car and a little more care, for whatever brings you to the road."
        eyebrow="Our services"
        image="/images/services/services-hero.jpg"
        title={
          <>
            Your plans.<br />
            <em>Our kind of drive.</em>
          </>
        }
      />
      <section className="section section--ivory">
        <div className="container">
          <div className="service-list">
            {services.map((service) => (
              <motion.article
                className="service-row"
                id={`service-${service.number}`}
                initial="hidden"
                key={service.number}
                variants={staggerContainer(0.08, 0.02)}
                viewport={VIEWPORT_ONCE}
                whileHover="hover"
                whileInView="visible"
              >
                <motion.span className="service-row-number" variants={fadeSlideXVariant(-16, 0.45)}>
                  {service.number}
                </motion.span>
                <motion.span
                  aria-hidden="true"
                  className="service-row-icon"
                  transition={{ duration: 0.24, ease: LUXURY_EASE }}
                  variants={{
                    hidden: { opacity: 0, scale: 0.85 },
                    visible: { opacity: 1, scale: 1, transition: { duration: 0.45, ease: LUXURY_EASE } },
                    hover: { scale: 1.1, rotate: -4 },
                  }}
                >
                  <Icon name={serviceIconNames[service.number] ?? "car"} />
                </motion.span>
                <motion.div className="service-row-copy" variants={fadeSlideXVariant(-20, 0.54)}>
                  <h2>{service.title}</h2>
                  <p>{service.description}</p>
                  <Link to="/fleet" className="text-link mt-2">
                    Browse cars for this service →
                  </Link>
                </motion.div>
                <motion.div className="service-row-media" variants={cinematicImageVariant}>
                  <Photo alt={`${service.title} service`} className="service-row-thumb" height={400} src={service.image} width={640} />
                </motion.div>
              </motion.article>
            ))}
          </div>
        </div>
      </section>
      <ContactStrip />
    </>
  );
}

// ============================================================================
// 6. ABOUT PAGE
// ============================================================================

export function AboutPage() {
  return (
    <>
      <PageIntro
        accentArtwork={
          <div className="page-intro-cream-art page-intro-cream-art--about">
            <img
              alt="India map with Lucknow travel hub and iconic Indian heritage monuments"
              decoding="async"
              loading="eager"
              src="/images/about/about-cream-skyline.jpg"
            />
          </div>
        }
        eyebrow="About Drive Your Dreams"
        theme="cream"
        title={
          <>
            Rooted in Lucknow.<br />
            <em>Driven by Excellence.</em>
          </>
        }
        copy="Drive Your Dreams brings modern luxury car rental and premium chauffeur hospitality to Lucknow and Uttar Pradesh."
      />
      <section className="section section--ivory">
        <div className="container about-content-block">
          <div className="about-grid">
            <Reveal direction="left" distance={22} immediate>
              <div>
                <span className="section-overline"><span>OUR HERITAGE</span></span>
                <h2>A Nawabi Legacy of Gracious Hospitality</h2>
                <p>
                  Founded in Lucknow, Drive Your Dreams was created with a clear vision: to deliver an international-standard automotive rental experience while honoring the warmth, refinement, and timeless poise of Awadhi culture.
                </p>
                <p>
                  From executive arrivals at Chaudhary Charan Singh International Airport to majestic wedding convoys and expressway tours across Uttar Pradesh, our fleet of 13 handpicked vehicles represents the pinnacle of comfort and performance.
                </p>
              </div>
            </Reveal>
            <Reveal direction="right" distance={22} immediate>
              <div className="about-stats-box">
                <div className="about-stat">
                  <strong>
                    <AnimatedCounter immediate value={13} />
                  </strong>
                  <span>Pristine Vehicles</span>
                </div>
                <div className="about-stat">
                  <strong>
                    <AnimatedCounter immediate suffix="%" value={100} />
                  </strong>
                  <span>Verified Documentation</span>
                </div>
                <div className="about-stat">
                  <strong>24/7</strong>
                  <span>Concierge &amp; Roadside Care</span>
                </div>
                <div className="about-stat">
                  <strong>Lucknow</strong>
                  <span>Amausi · Hazratganj · Gomti Nagar</span>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>
      <ContactStrip />
    </>
  );
}

// ============================================================================
// 7. CONTACT PAGE
// ============================================================================

export function ContactPage() {
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
  }

  return (
    <>
      <PageIntro
        className="page-intro--offers-heading"
        eyebrow="Reach Us in Lucknow"
        title={
          <>
            Tell us where<br />
            <em>you'd like to go.</em>
          </>
        }
        copy="Share a little about your journey in Lucknow. Our team will arrange your vehicle and handover."
      />
      <section className="section section--ivory">
        <div className="container contact-layout">
          <Reveal className="contact-details" direction="left" distance={20} immediate>
            <span className="eyebrow">Direct Assistance</span>
            <h2>We'd love to hear from you.</h2>
            <p>For bookings, airport pickups, wedding convoys, or corporate accounts in Lucknow.</p>
            <div className="contact-item">
              <span className="eyebrow">Location</span>
              <strong>Lucknow, Uttar Pradesh, India</strong>
              <span>Serving Chaudhary Charan Singh Airport, Hazratganj, and Gomti Nagar</span>
            </div>
            <div className="contact-item">
              <span className="eyebrow">Phone &amp; WhatsApp</span>
              <strong>+91 6390000439</strong>
              <span>Direct 24/7 Fleet Dispatch Hotline</span>
            </div>
            <div className="contact-item">
              <span className="eyebrow">Email</span>
              <a href="mailto:hello@driveyourdreams.in">hello@driveyourdreams.in</a>
            </div>
            <motion.a
              className="button button--navy mt-3"
              href="https://wa.me/916390000439?text=Hello%20DRIVE%20YOUR%20DREAMS%2C%20I%20would%20like%20to%20enquire%20about%20your%20car%20rental%20services."
              rel="noreferrer"
              target="_blank"
              whileHover={{ y: -2 }}
              whileTap={TACTILE_TAP}
            >
              Start WhatsApp Chat <ArrowRight size={16} />
            </motion.a>
          </Reveal>
          <Reveal direction="right" distance={20} immediate>
            <form className="enquiry-form" onSubmit={handleSubmit}>
              <span className="eyebrow">Send an Enquiry</span>
              <label>
                Your Name
                <input autoComplete="name" name="name" placeholder="How should we address you?" required />
              </label>
              <label>
                Email Address
                <input autoComplete="email" name="email" placeholder="you@example.com" required type="email" />
              </label>
              <label>
                Phone Number
                <input name="phone" placeholder="+91 98765 43210" required />
              </label>
              <label>
                Journey Type
                <select defaultValue="" name="interest" required>
                  <option disabled value="">Choose a service</option>
                  <option>Self-drive rental</option>
                  <option>Chauffeur-driven</option>
                  <option>Airport transfer (Amausi)</option>
                  <option>Wedding car convoy</option>
                  <option>Corporate or monthly rental</option>
                  <option>Outstation journey</option>
                </select>
              </label>
              <label>
                Your Message
                <textarea name="message" placeholder="Dates, destination, car preference, or special requests..." rows={4} />
              </label>
              <motion.button
                className="button button--navy"
                type="submit"
                whileHover={{ y: -1 }}
                whileTap={TACTILE_TAP}
              >
                Send Enquiry <ArrowIcon />
              </motion.button>
              <AnimatePresence>
                {submitted && (
                  <motion.p
                    animate={{ opacity: 1, y: 0 }}
                    aria-live="polite"
                    className="form-note text-success"
                    exit={{ opacity: 0, y: -4 }}
                    initial={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.24, ease: LUXURY_EASE }}
                  >
                    Thank you! Your enquiry has been received. Our team will contact you shortly.
                  </motion.p>
                )}
              </AnimatePresence>
            </form>
          </Reveal>
        </div>
      </section>
    </>
  );
}

// ============================================================================
// 8. NOT FOUND & CONTACT STRIP
// ============================================================================

export function NotFoundPage() {
  return (
    <Reveal className="not-found" distance={20} immediate>
      <span className="eyebrow">A wrong turn</span>
      <h1>
        This road ends<br />
        <em>somewhere else.</em>
      </h1>
      <p>Let's get you back to the Lucknow fleet collection.</p>
      <Link className="button button--navy" to="/fleet">
        Explore the Fleet <ArrowIcon />
      </Link>
    </Reveal>
  );
}

function ContactStrip() {
  return (
    <section className="contact-strip">
      <Reveal distance={18}>
        <span className="eyebrow">A good place to begin</span>
        <h2>Have a journey in mind in Lucknow?</h2>
      </Reveal>
      <Reveal delay={0.1} distance={14}>
        <Link className="button button--navy" to="/contact">
          Talk to our team <ArrowIcon />
        </Link>
      </Reveal>
    </section>
  );
}
