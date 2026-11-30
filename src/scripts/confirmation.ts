// Ouvre la fenêtre de confirmation commune (DialogueConfirmation.astro) et attend la réponse :
// true si on touche « Supprimer », false si on touche « Annuler » ou qu'on ferme (Échap).
export function demanderConfirmation(question: string): Promise<boolean> {
  const dialogue = document.querySelector<HTMLDialogElement>('[data-confirmation]')!;
  dialogue.querySelector('[data-question]')!.textContent = question; // textContent : aucune injection possible
  const oui = dialogue.querySelector<HTMLButtonElement>('[data-oui]')!;
  const non = dialogue.querySelector<HTMLButtonElement>('[data-non]')!;

  return new Promise((resolve) => {
    let reponse = false;
    const surOui = () => { reponse = true; dialogue.close(); };
    const surNon = () => dialogue.close();
    const surFermeture = () => {
      oui.removeEventListener('click', surOui);
      non.removeEventListener('click', surNon);
      resolve(reponse);
    };
    oui.addEventListener('click', surOui);
    non.addEventListener('click', surNon);
    dialogue.addEventListener('close', surFermeture, { once: true });
    dialogue.showModal();
    non.focus(); // par prudence, le focus va sur « Annuler »
  });
}
