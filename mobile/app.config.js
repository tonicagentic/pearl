const base = require("./app.json");

/**
 * Dynamic Expo config wrapping app.json.
 * Strips dev-only NSAppTransportSecurity HTTP exceptions in production builds
 * so App Store Review never flags cleartext/local-networking ATS overrides.
 */
module.exports = () => {
  const isProd =
    process.env.EAS_BUILD_PROFILE === "production" ||
    process.env.PEARL_PROD_BUILD === "1";

  const expo = {
    ...base.expo,
    ios: {
      ...base.expo.ios,
      infoPlist: {
        ...base.expo.ios.infoPlist,
      },
    },
  };

  if (isProd && expo.ios.infoPlist) {
    delete expo.ios.infoPlist.NSAppTransportSecurity;
  }

  return { expo };
};
