// A screenshot handed over in the address, as "#img=<base64>". The fragment stays on the phone.
(function (root) {
  'use strict';

  /** The picture's bytes, or null when the fragment holds none. Throws when it is damaged. */
  function imageFromHash(hash) {
    if (!hash.startsWith('#img=')) return null;
    let text = hash.slice(5);
    // Shortcuts and Safari may escape the text, wrap it in lines or turn "+" into a space.
    try { text = decodeURIComponent(text); } catch { /* a stray "%": leave it to atob */ }
    text = text.replace(/^data:[^,]*,/, '').replace(/[\r\n\t]/g, '').replace(/ /g, '+')
      .replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    if (!text) return null;
    const binary = atob(text.padEnd(Math.ceil(text.length / 4) * 4, '='));
    return Uint8Array.from(binary, c => c.charCodeAt(0));
  }

  const api = { imageFromHash };
  if (typeof module !== 'undefined') module.exports = api; else root.Link = api;
})(this);
