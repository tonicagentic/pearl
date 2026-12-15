const { withAppDelegate } = require("expo/config-plugins");

// Include the entire directory: SQLite creates WAL and shared-memory siblings.
module.exports = function withOfflineStorage(config) {
  return withAppDelegate(config, (mod) => {
    const delegate = mod.modResults;
    if (delegate.contents.includes("pearl-private")) return mod;
    const launch = /didFinishLaunchingWithOptions[^{}]*\{/;
    if (delegate.language !== "swift" || !launch.test(delegate.contents)) {
      throw new Error("Cannot install Pearl's offline directory backup exclusion.");
    }
    delegate.contents = delegate.contents.replace(launch, `$&
    do {
      var directory = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
        appropriateFor: nil, create: true).appendingPathComponent("pearl-private", isDirectory: true)
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      var attributes = URLResourceValues()
      attributes.isExcludedFromBackup = true
      try directory.setResourceValues(attributes)
    } catch {
      NSLog("Could not exclude offline data from backup: %@", error.localizedDescription)
    }`);
    return mod;
  });
};
