const base = require("./app.json");

/**
 * Dynamic Expo config wrapping app.json.
 * Strips dev-only NSAppTransportSecurity HTTP exceptions and `expo-dev-client`
 * (which injects NSLocalNetworkUsageDescription / NSBonjourServices / exp+pearl)
 * in both `production` and `preview` EAS builds.
 */
module.exports = () => {
  const profile = process.env.EAS_BUILD_PROFILE;
  const isNonDevBuild =
    profile === "production" ||
    profile === "preview" ||
    process.env.PEARL_PROD_BUILD === "1";

  const plugins = Array.isArray(base.expo.plugins)
    ? base.expo.plugins.filter((plugin) => {
        if (!isNonDevBuild) return true;
        const name = Array.isArray(plugin) ? plugin[0] : plugin;
        return name !== "expo-dev-client";
      })
    : base.expo.plugins;

  const expo = {
    ...base.expo,
    plugins,
    ios: {
      ...base.expo.ios,
      infoPlist: {
        ...base.expo.ios.infoPlist,
      },
    },
  };

  if (isNonDevBuild && expo.ios.infoPlist) {
    delete expo.ios.infoPlist.NSAppTransportSecurity;
  }

  return { expo };
};
