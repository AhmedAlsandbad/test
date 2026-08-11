/** @type {import('next').NextConfig} */
const nextConfig = {
  // The intelligence core is written to run under `node --experimental-strip-types`
  // as well as inside Next, so its imports carry explicit .ts extensions.
  // Webpack needs to be told those resolve to real files.
  webpack: (config) => {
    config.resolve.extensionAlias = {
      '.ts': ['.ts', '.tsx'],
      '.js': ['.js', '.ts', '.tsx'],
    };
    return config;
  },
};
export default nextConfig;
