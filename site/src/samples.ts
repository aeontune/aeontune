/** The play buttons of the Instruments page. One sample plays at a time. */
const buttons = document.querySelectorAll<HTMLButtonElement>('[data-sample]');
const notice = document.querySelector('.sample-notice')!;
// Nothing is loaded before the first press.
const audio = new Audio();
let playing: HTMLButtonElement | undefined;

function show(button?: HTMLButtonElement) {
  playing?.setAttribute('aria-pressed', 'false');
  playing = button;
  playing?.setAttribute('aria-pressed', 'true');
}

for (const button of buttons) {
  button.addEventListener('click', () => {
    notice.textContent = '';
    if (playing === button) {
      audio.pause();
      show();
      return;
    }
    show(button);
    audio.src = button.dataset.sample!;
    audio.play().catch((error: unknown) => {
      // Another press ends the wait for this sample, which is no failure.
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (playing !== button) return;
      show();
      notice.textContent = 'Could not play the sample. Try again.';
    });
  });
}
audio.addEventListener('ended', () => show());
// The keys and the controls of the system can pause it too.
audio.addEventListener('pause', () => {
  if (audio.paused) show();
});
