import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDFKit czyta swoje pliki danych z dysku: nie może być wciągnięty do paczki serwera.
  serverExternalPackages: ["pdfkit"],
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
