// Stands in for Node's own modules (fs, path, url, crypto, module) that HiGHS's loader names for its Node mode.
// They are never reached in a browser. Aliased in package.json so Parcel does not write a file named _empty.js,
// which the artifact service cannot publish (names starting with _ are reserved).
export default {};
export const createRequire = () => () => ({});
