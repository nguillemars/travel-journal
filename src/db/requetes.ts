// Lectures dans la base pour les pages visiteur.
// Deux requêtes seulement (toutes les étapes, toutes les photos) : pour un voyage de quelques dizaines
// d'étapes, c'est plus simple et plus rapide que d'aller chercher chaque étape séparément.
import { db } from '.';
import { construireParcours } from '../lib/parcours';
import { etapes, photos } from './schema';

export async function chargerParcours() {
  const [lignes, lesPhotos] = await Promise.all([db.select().from(etapes), db.select().from(photos)]);
  return construireParcours(lignes, lesPhotos);
}
