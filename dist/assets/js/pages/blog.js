/* Articles: a copy button under each ready-made message. Without JavaScript the button stays hidden. */
document.addEventListener('DOMContentLoaded', () => {
  if (!navigator.clipboard) return;
  document.querySelectorAll('[data-copy]').forEach((b) => {
    const was = b.textContent;
    b.hidden = false;
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.parentNode.querySelector('[data-say]').textContent); b.textContent = 'Copied'; } catch (e) { b.textContent = 'Couldn’t copy. Select the text instead'; }
      setTimeout(() => { b.textContent = was; }, 2500);
    });
  });
});
