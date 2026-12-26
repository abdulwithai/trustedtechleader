/* Contact: "Use this" puts an example message in the form. */
document.addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('f-job');
  if (!box) return;
  document.querySelectorAll('[data-use]').forEach((b) => {
    b.hidden = false;
    b.addEventListener('click', () => {
      box.value = b.parentNode.querySelector('blockquote').textContent;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.focus();
      box.scrollIntoView({ block: 'center' });
    });
  });
});
