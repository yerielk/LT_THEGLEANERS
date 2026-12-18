/** First-visit tours cover the page, so browser walkthroughs start with all of them marked as seen by the demo user. */
export const skipTours = (context) => context.addInitScript(() => {
  for (const id of ["home", "discover", "curations", "me", "editor", "editor-reason", "curation-own", "curation-other"]) localStorage.setItem(`lecta.tour.${id}.v1:u_demo`, "e2e");
});
