import { auth0 } from './lib/auth0';

// Proxy (dawniej middleware) obsługuje trasy logowania i odświeża sesję.
// To wygoda, nie ochrona: uprawnienia sprawdzają serwisy w server/services.
export async function proxy(request: Request) {
  return auth0.middleware(request);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)'],
};
