// Added to OpenTTD's own shell page. Tells the parent page about the engine.
'use strict';

(() => {
  const report = (type, detail = '') => {
    parent.postMessage({ source: 'openttd', type, detail }, location.origin);
  };

  const wrap = (name, after) => {
    const original = Module[name];
    Module[name] = function (...args) {
      original?.apply(this, args);
      after(...args);
    };
  };

  wrap('setStatus', text => {
    if (text) report('progress', text);
  });
  wrap('onAbort', () => report('error', 'The game crashed.'));
  wrap('onExit', () => report('ended', 'You left the game.'));
  wrap('onBootstrapFailed', () => report('error', 'The game graphics are missing.'));
  wrap('onRuntimeInitialized', () => {
    // The first frames follow as soon as the browser is idle again.
    setTimeout(() => {
      report('running');
      document.getElementById('canvas').focus();
    }, 500);
  });

  window.addEventListener('load', () => {
    const script = [...document.scripts].find(s => s.src.endsWith('/openttd.js'));
    script?.addEventListener('error', () => report('error', 'Failed to load the game engine.'));
  });
})();
