import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Aplikacja jest w całości dynamiczna i zależna od zalogowanej osoby,
  // dlatego nie włączamy cacheComponents ani częściowego prefetchingu.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
