const { withPodfile } = require("expo/config-plugins");

// RN 0.88 puts static SwiftPM pods in one products directory. Clang only
// allows one umbrella per directory. ExpoIap is Swift-only, so name its
// generated header explicitly and let CocoaPods append the Swift submodule.
const fix = `
    iap = installer.pod_targets.find { |pod| pod.pod_name == 'ExpoIap' }
    if iap && !iap.build_as_framework? && installer.pod_targets.any? { |pod| pod.pod_name == 'posthog-react-native-plugin' }
      map = iap.module_map_path
      original = map.read
      updated = original.sub('umbrella header "ExpoIap-umbrella.h"', 'header "ExpoIap-umbrella.h"')
      if updated != original
        map.write(updated.sub('module * { export * }', ''))
      end
    end`;

module.exports = function withIosIapModuleMap(config) {
  return withPodfile(config, (config) => {
    const podfile = config.modResults;
    const hook = "post_install do |installer|";
    if (!podfile.contents.includes(hook)) {
      throw new Error("Missing iOS post_install hook for the ExpoIap module map");
    }
    if (!podfile.contents.includes(fix)) {
      podfile.contents = podfile.contents.replace(hook, hook + fix);
    }
    return config;
  });
};
