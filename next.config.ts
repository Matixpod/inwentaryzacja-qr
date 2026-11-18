import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDFKit czyta swoje pliki danych z dysku: nie może być wciągnięty do paczki serwera.
  serverExternalPackages: ["pdfkit"],
  // Plik importu (do 2 MB) przechodzi przez akcję serwerową; domyślny limit to 1 MB.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
  // Czcionki do PDF muszą trafić do funkcji serwerowych na Vercelu.
  outputFileTracingIncludes: { "/api/pdf/**": ["./assets/fonts/**"] },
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
