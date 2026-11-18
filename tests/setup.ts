import { config } from 'dotenv';

// Testy zawsze pracują na bazie testowej, niezależnie od lokalnego .env.
config({ path: '.env.test', override: true, quiet: true });
