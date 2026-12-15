import { defineTool } from "eve/tools";
import { z } from "zod";
import { getLocalWeather } from "@/lib/agent/weather-api";

// The runtime tool name comes from the filename, so the model sees this as
// `get_weather`. Tool filenames must be snake_case ASCII.
export default defineTool({
  description: "Get current weather for a city via Open-Meteo. Prefer this over web_search for current conditions.",
  inputSchema: z.object({ city: z.string().trim().min(1).max(160) }),
  async execute({ city }) {
    return getLocalWeather(city);
  },
});
