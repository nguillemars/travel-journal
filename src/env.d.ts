// Types partagés par les pages : ce que le middleware dépose dans `Astro.locals`.
declare namespace App {
  interface Locals {
    // Renseigné sur les pages /admin quand le propriétaire est connecté
    proprietaire?: { email: string };
  }
}
