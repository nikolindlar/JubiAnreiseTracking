// Progressive enhancement for the admin page: every form works without this
// script (plain POSTs); this only adds a confirm() gate on dangerous actions
// (data-confirm, already translated server-side) and a clipboard helper for
// the self-signup link, replacing the inline onclick/<script> Flask used,
// which strict CSP (script-src 'self') does not allow.

for (const trigger of document.querySelectorAll("[data-confirm]")) {
  trigger.addEventListener("click", (event) => {
    if (!confirm(trigger.dataset.confirm)) {
      event.preventDefault();
    }
  });
}

// A table row is its own form with its own save button. Once a row was edited, its button turns
// solid, so an unsaved row stands out before the next row's button is pressed by habit.
function markEdited(event) {
  const form = event.target.form;
  if (!form?.id) {
    return;
  }
  for (const button of document.querySelectorAll(`button[form="${CSS.escape(form.id)}"]`)) {
    if (button.value !== "delete") {
      button.classList.replace("btn-outline", "btn-solid");
    }
  }
}
document.addEventListener("input", markEdited);
document.addEventListener("change", markEdited);

const copyButton = document.getElementById("signup-copy");
const signupUrl = document.getElementById("signup-url");
if (copyButton && signupUrl) {
  // The button's text sits next to its icon, in a <span>
  const copyLabel = copyButton.querySelector("span") ?? copyButton;
  copyButton.addEventListener("click", async () => {
    const label = copyLabel.textContent;
    try {
      if (!navigator.clipboard || !window.isSecureContext) {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(signupUrl.textContent);
      copyLabel.textContent = copyButton.dataset.copied ?? label;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(signupUrl);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      copyLabel.textContent = copyButton.dataset.select ?? label;
    }
  });
}
