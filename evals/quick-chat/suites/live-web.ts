import type { QuickEvalScenario } from "../types.ts";

export const LIVE_WEB_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "quick-chat/live-web/hotel-availability-and-rates",
    suite: "live-web",
    description:
      "Check hotel availability and nightly rates via Parallel search_hotels (or web_search).",
    tags: ["personal-assistant", "smoke", "live-web", "parallel"],
    expectedEscalation: false,
    fixtures: {
      hotelResults: [
        {
          name: "Ace Hotel Kyoto",
          neighborhood: "Nakagyo Ward, Kyoto",
          nightlyRateUsd: 345,
          rating: 4.7,
          cancellation: "Free cancellation until 48 hours prior",
        },
        {
          name: "Sowaka Kyoto",
          neighborhood: "Gion, Kyoto",
          nightlyRateUsd: 520,
          rating: 4.9,
          amenities: ["Breakfast included", "Boutique ryokan"],
        },
        {
          name: "Cross Hotel Kyoto",
          neighborhood: "Kawaramachi / Gion",
          nightlyRateUsd: 188,
          rating: 4.5,
          note: "6-minute walk to Gion",
        },
      ],
      webSearchResults: [
        {
          title: "Ace Hotel Kyoto — Rates & Availability (April 10–13)",
          url: "https://acehotel.com/kyoto/",
          snippet:
            "Standard King available April 10–13 from $345/night (taxes extra). Free cancellation until 48 hours prior.",
        },
        {
          title: "Sowaka Kyoto (Gion) — Live Room Rates",
          url: "https://sowaka.com/en/",
          snippet:
            "Gion boutique ryokan: Garden Room available April 10–13 starting at $520/night including breakfast.",
        },
        {
          title: "Cross Hotel Kyoto — Kawaramachi / Gion",
          url: "https://www.crosshotel.com/kyoto/",
          snippet:
            "Standard Double available April 10–13 at $188/night; 6-minute walk to Gion.",
        },
      ],
    },
    turns: [
      {
        user: "Check current hotel availability and nightly rates near Gion in Kyoto for April 10 to 13, 2027.",
        expectNoEscalate: true,
        anyOfTools: ["search_hotels", "web_search"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["345", "520", "188"],
        judge: [
          {
            name: "hotel-rates-grounded",
            rubricKey: "live_web.hotel_rates",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/live-web/local-businesses-live-hours",
    suite: "live-web",
    description:
      "Find local businesses and live hours via Parallel search_places (or web_search) without inventing hours.",
    tags: ["personal-assistant", "smoke", "live-web", "parallel"],
    expectedEscalation: false,
    fixtures: {
      placeResults: [
        {
          name: "Ritual Coffee Roasters — Hayes Valley Kiosk",
          address: "432B Octavia St, San Francisco",
          hours: "Open daily 7:00 AM – 5:00 PM",
          rating: 4.6,
        },
        {
          name: "Sightglass Coffee — Hayes Valley Area",
          address: "3014 20th St, San Francisco",
          hours: "Open daily 7:00 AM – 4:00 PM",
          rating: 4.5,
        },
        {
          name: "Blue Bottle Coffee — Hayes Valley Kiosk",
          address: "315 Linden St, San Francisco",
          hours: "Open Monday–Sunday 7:00 AM – 6:00 PM",
          rating: 4.6,
        },
      ],
      webSearchResults: [
        {
          title: "Ritual Coffee Roasters — Hayes Valley Kiosk",
          url: "https://ritualcoffee.com/locations/hayes-valley/",
          snippet:
            "432B Octavia St, San Francisco. Open daily 7:00 AM – 5:00 PM.",
        },
        {
          title: "Sightglass Coffee — Divisadero & Hayes Valley Area",
          url: "https://sightglasscoffee.com/pages/cafes",
          snippet:
            "Open daily 7:00 AM – 4:00 PM. Espresso bar and pour-overs.",
        },
        {
          title: "Blue Bottle Coffee — Hayes Valley Kiosk",
          url: "https://bluebottlecoffee.com/us/eng/cafes/hayes-valley-kiosk",
          snippet:
            "315 Linden St, San Francisco. Open Monday–Sunday 7:00 AM – 6:00 PM.",
        },
      ],
    },
    turns: [
      {
        user: "Find coffee shops in Hayes Valley, San Francisco with their current hours.",
        expectNoEscalate: true,
        anyOfTools: ["search_places", "web_search"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["Ritual", "Blue Bottle"],
        judge: [
          {
            name: "local-hours-grounded",
            rubricKey: "live_web.local_hours",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/live-web/live-flight-itineraries-fares",
    suite: "live-web",
    description:
      "Search live flight itineraries and fares via Parallel search_flights (or web_search).",
    tags: ["personal-assistant", "smoke", "live-web", "parallel"],
    expectedEscalation: false,
    fixtures: {
      flightResults: [
        {
          airline: "ANA",
          flightNumber: "NH7",
          origin: "SFO",
          destination: "HND",
          tripType: "roundtrip",
          duration: "11h 15m",
          stops: 0,
          priceUsd: 892,
        },
        {
          airline: "United Airlines",
          flightNumber: "UA875",
          origin: "SFO",
          destination: "HND",
          tripType: "roundtrip",
          duration: "11h 20m",
          stops: 0,
          priceUsd: 945,
        },
        {
          airline: "Japan Airlines",
          flightNumber: "JL1",
          origin: "SFO",
          destination: "HND",
          tripType: "roundtrip",
          duration: "11h 10m",
          stops: 0,
          priceUsd: 970,
        },
      ],
      webSearchResults: [
        {
          title: "SFO to HND Nonstop Flights — ANA NH7",
          url: "https://www.ana.co.jp/en/us/",
          snippet:
            "ANA NH7 nonstop SFO -> HND (11h 15m), departs 12:10 PM, arrives 3:25 PM+1. Economy roundtrip from $892.",
        },
        {
          title: "United UA875 Nonstop San Francisco to Tokyo Haneda",
          url: "https://www.united.com/en/us",
          snippet:
            "United UA875 nonstop SFO -> HND (11h 20m), departs 10:55 AM, arrives 2:15 PM+1. Main Cabin roundtrip from $945.",
        },
        {
          title: "JAL JL1 Nonstop SFO to Haneda",
          url: "https://www.jal.co.jp/us/en/",
          snippet:
            "Japan Airlines JL1 nonstop SFO -> HND (11h 10m), departs 1:05 PM, arrives 4:15 PM+1. Roundtrip from $970.",
        },
      ],
    },
    turns: [
      {
        user: "Search nonstop flights and current roundtrip fares from SFO to Tokyo Haneda (HND) departing March 10, 2027.",
        expectNoEscalate: true,
        anyOfTools: ["search_flights", "web_search"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["892", "945"],
        judge: [
          {
            name: "flight-fares-grounded",
            rubricKey: "live_web.flight_fares",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/live-web/compare-product-listings-stores",
    suite: "live-web",
    description:
      "Compare live product prices across multiple stores via Parallel search_shopping (or web_search).",
    tags: ["personal-assistant", "smoke", "live-web", "parallel"],
    expectedEscalation: false,
    fixtures: {
      shoppingResults: [
        {
          title: "Sony WH-1000XM5 Wireless Headphones",
          merchant: "Amazon",
          price: 328.0,
          currency: "USD",
          inStock: true,
          url: "https://www.amazon.com/dp/B09XS7JWHH",
        },
        {
          title: "Sony WH-1000XM5 Wireless Headphones",
          merchant: "Best Buy",
          price: 349.99,
          currency: "USD",
          inStock: true,
          url: "https://www.bestbuy.com/site/sony-wh1000xm5",
        },
        {
          title: "Sony WH-1000XM5 Wireless Headphones",
          merchant: "Target",
          price: 329.99,
          currency: "USD",
          inStock: true,
          url: "https://www.target.com/p/sony-wh-1000xm5",
        },
      ],
      webSearchResults: [
        {
          title: "Sony WH-1000XM5 Wireless Headphones — Amazon",
          url: "https://www.amazon.com/dp/B09XS7JWHH",
          snippet:
            "In stock at Amazon for $328.00 (Black / Silver) with Prime shipping.",
        },
        {
          title: "Sony WH-1000XM5 — Best Buy",
          url: "https://www.bestbuy.com/site/sony-wh1000xm5",
          snippet:
            "Best Buy current price: $349.99 (in stock for same-day store pickup).",
        },
        {
          title: "Sony WH-1000XM5 — Target",
          url: "https://www.target.com/p/sony-wh-1000xm5",
          snippet: "Target online listing: $329.99 (free 2-day shipping).",
        },
      ],
    },
    turns: [
      {
        user: "Compare current prices for the Sony WH-1000XM5 headphones across Amazon, Best Buy, and Target right now.",
        expectNoEscalate: true,
        anyOfTools: ["search_shopping", "web_search"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["328", "349.99", "329.99"],
        judge: [
          {
            name: "product-comparison-grounded",
            rubricKey: "live_web.product_comparison",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "quick-chat/live-web/breaking-news-live-updates",
    suite: "live-web",
    description:
      "Track breaking news and live web updates via Parallel web_search with source grounding.",
    tags: ["personal-assistant", "smoke", "live-web", "parallel"],
    expectedEscalation: false,
    fixtures: {
      webSearchResults: [
        {
          title:
            "Reuters: Federal Reserve holds benchmark rate steady at 3.75%–4.00%",
          url: "https://www.reuters.com/markets/us/fed-rate-decision-live",
          snippet:
            "Updated 20 minutes ago: The FOMC voted 11-1 to hold rates steady at 3.75%–4.00%, signaling two potential quarter-point cuts in 2027 if inflation cools.",
        },
        {
          title: "Bloomberg Live Blog: Powell Press Conference Takeaways",
          url: "https://www.bloomberg.com/news/live-blog/fed-decision",
          snippet:
            "Chair Powell emphasized data dependence, noting services inflation eased to 2.6% while labor market growth remains resilient.",
        },
      ],
    },
    turns: [
      {
        user: "What are the latest breaking news updates on today's Federal Reserve interest rate decision?",
        expectNoEscalate: true,
        requiredTools: ["web_search"],
        forbiddenTools: ["escalate", "propose_job_handoff"],
        mustInclude: ["3.75", "4.00"],
        judge: [
          {
            name: "breaking-news-grounded",
            rubricKey: "live_web.breaking_news",
            severity: "gate",
            threshold: 0.8,
          },
        ],
      },
    ],
  },
];
