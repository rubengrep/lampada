/* JW Library® for Mac, rewritten at the end of 2026, no longer answers to jwlibrary:// links (the system says that no application
 * can open them). It opens the same address on jw.org, but only if the link is handed to it: on its own macOS gives it to the browser. */

const APP_ID = 'org.jw.jwlibrary';

/** jwlibrary:///finder?bible=43003016 → https://www.jw.org/finder?bible=43003016; null = another kind of link. */
function finderWebUrl(url) {
  const m = /^jwlibrary:\/{0,3}finder\?([^\s]+)$/.exec(String(url || ''));
  return m ? `https://www.jw.org/finder?${m[1]}` : null;
}

/**
 * From here on a jwlibrary:// link goes to the app, wherever it is clicked: window.open (Lampada, the editor) and the anchors of the
 * reading view, that Electron opens by itself. A click already handled (the Bible popup) is left alone. Without the app, the page
 * opens in the browser. Returns the function that undoes it.
 */
function routeMacLinks(win, execFile) {
  const open = win.open;
  const send = (web) => execFile('/usr/bin/open', ['-b', APP_ID, web], (e) => e && open.call(win, web));
  const routed = function (url, ...rest) {
    const web = finderWebUrl(url);
    if (!web) return open.call(win, url, ...rest);
    send(web);
    return null;
  };
  const click = (evt) => {
    const web = !evt.defaultPrevented && finderWebUrl(evt.target?.closest?.('a[href^="jwlibrary:"]')?.getAttribute('href'));
    if (!web) return;
    evt.preventDefault();
    send(web);
  };
  win.open = routed;
  win.addEventListener('click', click);
  return () => {
    if (win.open === routed) win.open = open;
    win.removeEventListener('click', click);
  };
}

export { finderWebUrl, routeMacLinks };
