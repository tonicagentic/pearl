/**
 * Open-Meteo geocode + current weather for the session-free local chat path.
 * No API key required.
 */

type GeocodeHit = {
  readonly name?: string;
  readonly country?: string;
  readonly admin1?: string;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly timezone?: string;
};

type ForecastResponse = {
  readonly current?: {
    readonly time?: string;
    readonly temperature_2m?: number;
    readonly weather_code?: number;
    readonly wind_speed_10m?: number;
    readonly relative_humidity_2m?: number;
  };
  readonly current_units?: {
    readonly temperature_2m?: string;
    readonly wind_speed_10m?: string;
  };
};

const WMO_LABELS: Readonly<Record<number, string>> = {
  0: "Clear",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Dense drizzle",
  61: "Slight rain",
  63: "Rain",
  65: "Heavy rain",
  71: "Slight snow",
  73: "Snow",
  75: "Heavy snow",
  80: "Rain showers",
  81: "Rain showers",
  82: "Violent rain showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Thunderstorm with heavy hail",
};

function weatherLabel(code: number | undefined): string {
  if (typeof code !== "number" || !Number.isFinite(code)) return "Unknown";
  return WMO_LABELS[code] ?? `Code ${code}`;
}

export type LocalWeatherResult =
  | {
      readonly ok: true;
      readonly city: string;
      readonly place: string;
      readonly timezone: string | null;
      readonly observedAt: string | null;
      readonly condition: string;
      readonly temperatureC: number | null;
      readonly temperatureF: number | null;
      readonly humidityPercent: number | null;
      readonly windSpeedKmh: number | null;
    }
  | { readonly ok: false; readonly error: string };

/** Look up current weather for a city name via Open-Meteo. */
export async function getLocalWeather(
  city: string,
): Promise<LocalWeatherResult> {
  const query = city.trim();
  if (!query) {
    return { ok: false, error: "city is required." };
  }

  try {
    const geoUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
    geoUrl.searchParams.set("name", query);
    geoUrl.searchParams.set("count", "1");
    geoUrl.searchParams.set("language", "en");
    geoUrl.searchParams.set("format", "json");

    const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(15_000) });
    if (!geoRes.ok) {
      return {
        ok: false,
        error: `Geocoding failed (${geoRes.status}).`,
      };
    }
    const geo = (await geoRes.json()) as { results?: readonly GeocodeHit[] };
    const hit = geo.results?.[0];
    if (
      !hit ||
      typeof hit.latitude !== "number" ||
      typeof hit.longitude !== "number"
    ) {
      return { ok: false, error: `Could not find a place named "${query}".` };
    }

    const forecastUrl = new URL("https://api.open-meteo.com/v1/forecast");
    forecastUrl.searchParams.set("latitude", String(hit.latitude));
    forecastUrl.searchParams.set("longitude", String(hit.longitude));
    forecastUrl.searchParams.set(
      "current",
      "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m",
    );
    forecastUrl.searchParams.set("temperature_unit", "celsius");
    forecastUrl.searchParams.set("wind_speed_unit", "kmh");
    forecastUrl.searchParams.set("timezone", hit.timezone || "auto");

    const forecastRes = await fetch(forecastUrl, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!forecastRes.ok) {
      return {
        ok: false,
        error: `Weather forecast failed (${forecastRes.status}).`,
      };
    }
    const forecast = (await forecastRes.json()) as ForecastResponse;
    const current = forecast.current;
    const tempC =
      typeof current?.temperature_2m === "number"
        ? current.temperature_2m
        : null;
    const tempF =
      tempC === null ? null : Math.round(((tempC * 9) / 5 + 32) * 10) / 10;

    const placeParts = [hit.name, hit.admin1, hit.country].filter(
      (part): part is string => Boolean(part?.trim()),
    );

    return {
      ok: true,
      city: hit.name?.trim() || query,
      place: placeParts.join(", ") || query,
      timezone: hit.timezone ?? null,
      observedAt: current?.time ?? null,
      condition: weatherLabel(current?.weather_code),
      temperatureC: tempC,
      temperatureF: tempF,
      humidityPercent:
        typeof current?.relative_humidity_2m === "number"
          ? current.relative_humidity_2m
          : null,
      windSpeedKmh:
        typeof current?.wind_speed_10m === "number"
          ? current.wind_speed_10m
          : null,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Weather lookup failed.",
    };
  }
}
