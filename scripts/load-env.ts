/**
 * Side-effect import: loads .env as soon as it is imported. ESM runs imports before the importing module's own code,
 * so an entry point whose imports read env at load time (the db pool, the auth config) must import this first.
 */
import { loadEnv } from "./env";

loadEnv();
