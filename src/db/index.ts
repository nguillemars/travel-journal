// Point d'accès unique à la base : partout ailleurs, on importe `db` depuis ce fichier.
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';
import * as schemaAuth from './schema-auth';
import * as schemaBudget from './schema-budget';

export const db = drizzle(env.DB, { schema: { ...schema, ...schemaAuth, ...schemaBudget } });
