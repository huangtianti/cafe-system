// A pop-up from the bottom of the screen. The phone's Back button closes it,
// and does not leave the menu.
import { openDialog } from '/shared/form.js';

export function openSheet(...content) {
  const dialog = openDialog(...content);
  dialog.classList.add('sheet');

  // An extra step in the browser's history, for the Back button to use up.
  history.pushState({ sheet: true }, '');
  const onBack = () => dialog.close();
  addEventListener('popstate', onBack);
  dialog.addEventListener('close', () => {
    removeEventListener('popstate', onBack);
    // Closed in another way, such as the Close button: remove the extra step.
    if (history.state?.sheet) history.back();
  });
  return dialog;
}
